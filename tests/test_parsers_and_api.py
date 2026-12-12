from __future__ import annotations

import base64
import io
import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import api_server  # noqa: E402
import sync_garmin_map  # noqa: E402


def encode_b64(data: bytes | str) -> str:
    raw = data.encode("utf-8") if isinstance(data, str) else data
    return base64.b64encode(raw).decode("ascii")


class ParserTests(unittest.TestCase):
    def test_kml_linestring_compact_and_whitespace(self) -> None:
        compact = b"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>KML Kompakt</name>
    <Placemark><LineString><coordinates>15.1,45.1,100 15.105,45.105,120</coordinates></LineString></Placemark>
  </Document>
</kml>"""
        pts, name = api_server.parse_kml_or_kmz_bytes(compact, is_kmz=False)
        self.assertEqual(name, "KML Kompakt")
        self.assertEqual(pts, [(45.1, 15.1, 100.0), (45.105, 15.105, 120.0)])

        spaced = b"""<kml xmlns="http://www.opengis.net/kml/2.2">
  <Placemark>
    <name>S razmacima</name>
    <LineString>
      <coordinates>
        15.2,45.2,50
        15.205,45.205,75
      </coordinates>
    </LineString>
  </Placemark>
</kml>"""
        pts2, name2 = api_server.parse_kml_or_kmz_bytes(spaced, is_kmz=False)
        self.assertEqual(name2, "S razmacima")
        self.assertEqual(len(pts2), 2)
        self.assertEqual(pts2[0], (45.2, 15.2, 50.0))

    def test_kml_gx_track_with_segment_and_direct_coord(self) -> None:
        seg_kml = b"""<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Placemark>
    <name>Garmin Track Segment</name>
    <gx:Track>
      <gx:segment>
        <gx:coord>15.3 45.3 200</gx:coord>
        <gx:coord>15.31 45.31 240</gx:coord>
      </gx:segment>
    </gx:Track>
  </Placemark>
</kml>"""
        pts, name = api_server.parse_kml_or_kmz_bytes(seg_kml, is_kmz=False)
        self.assertEqual(name, "Garmin Track Segment")
        self.assertEqual(pts, [(45.3, 15.3, 200.0), (45.31, 15.31, 240.0)])

        direct_kml = b"""<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">
  <Placemark>
    <gx:Track>
      <gx:coord>15.4 45.4 10</gx:coord>
      <gx:coord>15.41 45.41</gx:coord>
    </gx:Track>
  </Placemark>
</kml>"""
        pts_direct, _ = api_server.parse_kml_or_kmz_bytes(direct_kml, is_kmz=False)
        self.assertEqual(pts_direct, [(45.4, 15.4, 10.0), (45.41, 15.41, None)])

    def test_kml_ignores_point_waypoints_and_rejects_multi_track(self) -> None:
        with_waypoint = b"""<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark><name>Izvor vode</name><Point><coordinates>15.5,45.5,300</coordinates></Point></Placemark>
    <Placemark><name>Glavna staza</name><LineString><coordinates>15.5,45.5,300 15.51,45.51,350</coordinates></LineString></Placemark>
  </Document>
</kml>"""
        pts, name = api_server.parse_kml_or_kmz_bytes(with_waypoint, is_kmz=False)
        self.assertEqual(len(pts), 2)
        self.assertEqual(name, "Glavna staza")

        multi = b"""<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <Placemark><LineString><coordinates>15.1,45.1 15.11,45.11</coordinates></LineString></Placemark>
    <Placemark><LineString><coordinates>15.2,45.2 15.21,45.21</coordinates></LineString></Placemark>
  </Document>
</kml>"""
        with self.assertRaises(ValueError):
            api_server.parse_kml_or_kmz_bytes(multi, is_kmz=False)

    def test_kml_multigeometry_pieces_are_chained_without_jumps(self) -> None:
        # Dva dijela iste staze, drugi nacrtan u suprotnom smjeru (tipično za Google My Maps).
        kml = b"""<kml xmlns="http://www.opengis.net/kml/2.2">
  <Placemark><name>Zelena staza</name><MultiGeometry>
    <LineString><coordinates>16.000,43.500 16.001,43.500 16.002,43.500</coordinates></LineString>
    <LineString><coordinates>16.005,43.500 16.004,43.500 16.003,43.500</coordinates></LineString>
  </MultiGeometry></Placemark>
</kml>"""
        pts, name = api_server.parse_kml_or_kmz_bytes(kml, is_kmz=False)
        self.assertEqual(name, "Zelena staza")
        self.assertEqual([p[1] for p in pts], [16.0, 16.001, 16.002, 16.003, 16.004, 16.005])

    def test_gps_dropout_gaps_are_bridged_but_teleports_stay_split(self) -> None:
        def line(lat0: float, lon0: float, n: int, step: float = 0.0005) -> list[tuple[float, float]]:
            return [(lat0, lon0 + k * step) for k in range(n)]

        a = line(43.5, 16.000, 20)          # ~0.8 km
        b = line(43.5, 16.0145, 20)         # prekid ~650 m (izgubljen signal)
        c = line(43.5, 16.0290, 20)         # prekid ~650 m
        segs = sync_garmin_map.clean_and_split_segments(a + b + c)
        self.assertEqual(len(segs), 1, "kratki GPS prekidi moraju biti premošćeni")
        self.assertEqual(len(segs[0]), 60)
        legacy = sync_garmin_map.clean_and_split_segments(a + b + c, bridge_m=0)
        self.assertEqual(len(legacy), 3)

        far = line(43.5, 16.070, 20)          # ~3 km dalje (veći prekid > BRIDGE_GAP_M)
        segs_far = sync_garmin_map.clean_and_split_segments(a + far)
        self.assertEqual(len(segs_far), 2, "stvarni teleport/pauza >2.2 km mora ostati odvojen")

        bridge_2100 = line(43.5, 16.0355, 20)  # ~2090 m od kraja a (<= 2200 m)
        segs_2100 = sync_garmin_map.clean_and_split_segments(a + bridge_2100)
        self.assertEqual(len(segs_2100), 1, "prekid ~2.1 km mora biti premošten")

        # Lažni GPS "otok" od 3 točke daleko od staze, pa povratak na stazu.
        island = [(43.52, 16.01), (43.5201, 16.0101), (43.5202, 16.0102)]
        rest = line(43.5, a[-1][1] + 0.0005, 20)
        segs_isl = sync_garmin_map.clean_and_split_segments(a + island + rest)
        self.assertEqual(len(segs_isl), 1)
        self.assertNotIn(island[0], segs_isl[0])

    def test_keep_leading_segments_drops_part_after_gap(self) -> None:
        a = [(43.5, 16.0 + k * 0.0005) for k in range(20)]
        b = [(43.5, 16.02 + k * 0.0005) for k in range(20)]  # prekid ~850 m (inače bi se premostio)
        eles = [float(i) for i in range(40)]
        pts, el = sync_garmin_map.keep_leading_segments(a + b, eles, 1)
        self.assertEqual(pts, a)
        self.assertEqual(el, eles[:20])
        same, _ = sync_garmin_map.keep_leading_segments(a, eles[:20], 1)
        self.assertEqual(same, a)

    def test_route_mtb_gaps_with_osrm_uses_cache_and_respects_skips(self) -> None:
        p1, p2 = (43.53737, 16.04330), (43.54001, 16.04902)
        key = f"{p1[0]:.5f},{p1[1]:.5f}->{p2[0]:.5f},{p2[1]:.5f}"
        with tempfile.TemporaryDirectory() as td:
            cache_file = Path(td) / "gap_routes_cache.json"
            cache_file.write_text(
                json.dumps({key: [[43.5382, 16.0451], [43.5391, 16.0472]]}),
                encoding="utf-8",
            )
            mtb_ok = {"id": "101", "c": "bike_mtb", "d": "2025-06-13", "n": "Zelena", "pts": 2, "p": sync_garmin_map.encode_polyline([p1, p2])}
            mtb_skip = {"id": "999001", "c": "bike_mtb", "d": "2021-08-15", "n": "Skip", "pts": 2, "p": sync_garmin_map.encode_polyline([p1, p2])}
            hike_t = {"id": "202", "c": "hike", "d": "2025-06-13", "n": "Hike", "pts": 2, "p": sync_garmin_map.encode_polyline([p1, p2])}
            orig_skips = sync_garmin_map.SKIP_GAP_ROUTING_IDS
            try:
                sync_garmin_map.SKIP_GAP_ROUTING_IDS = {"999001"}
                routed = sync_garmin_map.route_mtb_gaps_with_osrm([mtb_ok, mtb_skip, hike_t], cache_file)
            finally:
                sync_garmin_map.SKIP_GAP_ROUTING_IDS = orig_skips
            self.assertEqual(routed, 1)
            self.assertEqual(mtb_ok["pts"], 4)
            self.assertEqual(mtb_skip["pts"], 2)
            self.assertEqual(hike_t["pts"], 2)

    def test_kmz_prefers_doc_kml_and_enforces_size_limit(self) -> None:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("extra/other.kml", "<kml><Placemark><LineString><coordinates>1,1 2,2</coordinates></LineString></Placemark></kml>")
            zf.writestr("doc.kml", "<kml><Placemark><name>Prava</name><LineString><coordinates>15.1,45.1 15.11,45.11</coordinates></LineString></Placemark></kml>")
        pts, name = api_server.parse_kml_or_kmz_bytes(buf.getvalue(), is_kmz=True)
        self.assertEqual(name, "Prava")
        self.assertEqual(len(pts), 2)

        orig_limit = api_server.MAX_KML_DECOMPRESSED_BYTES
        try:
            api_server.MAX_KML_DECOMPRESSED_BYTES = 20
            with self.assertRaises(ValueError):
                api_server.parse_kml_or_kmz_bytes(buf.getvalue(), is_kmz=True)
        finally:
            api_server.MAX_KML_DECOMPRESSED_BYTES = orig_limit

    def test_tcx_prefers_name_over_id(self) -> None:
        tcx = b"""<?xml version="1.0" encoding="UTF-8"?>
<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2">
  <Courses>
    <Course>
      <Id>2026-12-01T08:00:00Z</Id>
      <Name>Sljeme XC Loop</Name>
      <Track>
        <Trackpoint><Position><LatitudeDegrees>45.85</LatitudeDegrees><LongitudeDegrees>15.95</LongitudeDegrees></Position><AltitudeMeters>250</AltitudeMeters></Trackpoint>
        <Trackpoint><Position><LatitudeDegrees>45.86</LatitudeDegrees><LongitudeDegrees>15.96</LongitudeDegrees></Position><AltitudeMeters>310</AltitudeMeters></Trackpoint>
      </Track>
    </Course>
  </Courses>
</TrainingCenterDatabase>"""
        pts, name = api_server.parse_tcx_bytes(tcx)
        self.assertEqual(name, "Sljeme XC Loop")
        self.assertEqual(pts, [(45.85, 15.95, 250.0), (45.86, 15.96, 310.0)])

    def test_privacy_zones_trim_start_and_end_without_affecting_middle(self) -> None:
        segs = [[
            (45.8000, 15.9000),  # inside zone (~0 m)
            (45.8015, 15.9000),  # inside zone (~167 m)
            (45.8060, 15.9000),  # outside (~667 m)
            (45.8150, 15.9000),  # middle (~1668 m)
            (45.8050, 15.9000),  # outside (~556 m)
            (45.8010, 15.9000),  # inside zone end (~111 m)
        ]]
        zones = [{"lat": 45.8000, "lon": 15.9000, "radius_m": 400.0}]
        trimmed = sync_garmin_map.apply_privacy_zones_to_segments(segs, zones)
        self.assertEqual(len(trimmed), 1)
        self.assertEqual(trimmed[0], [(45.8060, 15.9000), (45.8150, 15.9000), (45.8050, 15.9000)])

        fully_inside = [[(45.8000, 15.9000), (45.8010, 15.9005)]]
        self.assertEqual(sync_garmin_map.apply_privacy_zones_to_segments(fully_inside, zones), [])

    def test_planned_route_applies_privacy_zone_and_keeps_full_metrics(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            (base / "routes_config.json").write_text(
                json.dumps({"privacy_zones": [{"lat": 45.90, "lon": 15.80, "radius_m": 400}]}),
                encoding="utf-8",
            )
            pdir = base / "planned_gpx"
            pdir.mkdir(parents=True, exist_ok=True)
            pts_xml = "\n".join(
                f'<trkpt lat="{45.90 + i * 0.0005:.6f}" lon="15.800000"><ele>{100 + i * 5}</ele></trkpt>'
                for i in range(60)
            )
            (pdir / "jutro.gpx").write_text(
                f'<?xml version="1.0"?><gpx version="1.1"><trk><name>Jutarnji Plan</name><trkseg>{pts_xml}</trkseg></trk></gpx>',
                encoding="utf-8",
            )
            rc = sync_garmin_map.main_args(["--base-dir", str(base), "--planned-only"])
            self.assertEqual(rc, 0)
            raw_js = (base / "www" / "tracks_data.js").read_text(encoding="utf-8")
            payload = json.loads(raw_js[raw_js.index("{"):raw_js.rindex("}") + 1])
            self.assertEqual(len(payload["planned"]), 1)
            pl = payload["planned"][0]
            # Puna udaljenost (~3.28 km) i visina (100..395 m) ostaju iz punog traga
            self.assertGreater(pl["km"], 3.0)
            self.assertEqual(pl["mine"], 100)
            self.assertEqual(pl["maxe"], 395)
            # Dekodirani javni polyline nema točke unutar 400 m od (45.90, 15.80)
            pub_pts = sync_garmin_map._decode_polyline_pts(pl["p"])
            self.assertLess(len(pub_pts), 60)
            for la, lo in pub_pts:
                self.assertGreater(sync_garmin_map.dist_m((la, lo), (45.90, 15.80)), 400.0)

    def test_planned_only_works_without_garmin_or_catalog(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            pdir = base / "planned_gpx"
            pdir.mkdir(parents=True, exist_ok=True)
            (pdir / "ruta.gpx").write_text(
                '<?xml version="1.0"?><gpx version="1.1"><trk><name>Test Plan</name><trkseg>'
                '<trkpt lat="45.80" lon="15.90"><ele>120</ele></trkpt>'
                '<trkpt lat="45.81" lon="15.91"><ele>180</ele></trkpt>'
                '</trkseg></trk></gpx>',
                encoding="utf-8",
            )
            with mock.patch.object(sync_garmin_map, "Garmin") as mocked_garmin:
                rc = sync_garmin_map.main_args(["--base-dir", str(base), "--planned-only"])
            mocked_garmin.assert_not_called()
            self.assertEqual(rc, 0)
            out_js = (base / "www" / "tracks_data.js").read_text(encoding="utf-8")
            payload = json.loads(out_js[out_js.index("{"):out_js.rindex("}") + 1])
            self.assertEqual(payload["summary"]["planned_count"], 1)
            self.assertEqual(payload["planned"][0]["n"], "Test Plan")

    def test_interactive_garmin_login_uses_getpass_and_saves_tokenstore(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            fake_client = mock.MagicMock()
            with mock.patch.object(sync_garmin_map, "Garmin", return_value=fake_client) as mocked_ctor, \
                 mock.patch("builtins.input", side_effect=["user@example.com", "123456"]), \
                 mock.patch("sync_garmin_map.getpass.getpass", return_value="secret-pass"):
                rc = sync_garmin_map.interactive_garmin_login(base)
            self.assertEqual(rc, 0)
            mocked_ctor.assert_called_once()
            self.assertEqual(mocked_ctor.call_args.kwargs["email"], "user@example.com")
            self.assertEqual(mocked_ctor.call_args.kwargs["password"], "secret-pass")
            self.assertTrue(callable(mocked_ctor.call_args.kwargs["prompt_mfa"]))
            fake_client.login.assert_called_once_with(tokenstore=str(base / ".garminconnect"))
            self.assertTrue((base / ".garminconnect").is_dir())

    def test_no_hardcoded_personal_cutoff_date(self) -> None:
        src = Path(__file__).resolve().parent.parent.joinpath("sync_garmin_map.py").read_text(encoding="utf-8")
        self.assertNotIn("2026-08-01", src)
        self.assertNotIn("new_since_2026_08_02", src)

    def test_parse_gpx_alignment_and_interpolate_eles(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "partial.gpx"
            p.write_text(
                """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><trkseg>
    <trkpt lat="45.10" lon="15.10"><ele>100</ele></trkpt>
    <trkpt lat="45.11" lon="15.11"></trkpt>
    <trkpt lat="45.12" lon="15.12"><ele>200</ele></trkpt>
    <trkpt lat="45.13" lon="15.13"></trkpt>
    <trkpt lat="bad" lon="15.14"><ele>999</ele></trkpt>
    <trkpt lat="99.0" lon="15.15"><ele>999</ele></trkpt>
  </trkseg></trk>
</gpx>""",
                encoding="utf-8",
            )
            pts, raw_eles = sync_garmin_map.parse_gpx(p)
            self.assertEqual(len(pts), 4)
            self.assertEqual(len(raw_eles), 4)
            self.assertEqual(raw_eles, [100.0, None, 200.0, None])

            eles = sync_garmin_map.interpolate_eles(raw_eles)
            self.assertEqual(eles, [100.0, 150.0, 200.0, 200.0])

            no_ele_p = Path(td) / "no_ele.gpx"
            no_ele_p.write_text(
                '<gpx><trk><trkseg><trkpt lat="45.1" lon="15.1"/><trkpt lat="45.2" lon="15.2"/></trkseg></trk></gpx>',
                encoding="utf-8",
            )
            pts2, raw2 = sync_garmin_map.parse_gpx(no_ele_p)
            self.assertEqual(len(pts2), 2)
            self.assertEqual(sync_garmin_map.interpolate_eles(raw2), [])

    def test_load_gear_data_merges_archive_and_api_gear(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            adir = Path(td)
            (adir / "user_gear.json").write_text(
                json.dumps(
                    [
                        {
                            "gearDTOS": [
                                {
                                    "gearPk": 1001,
                                    "customMakeModel": "Stari Bajk",
                                    "gearTypeName": "Bike",
                                    "gearStatusName": "active",
                                    "dateBegin": "2020-01-01T00:00:00.0",
                                    "maximumMeters": 5000000.0,
                                }
                            ],
                            "gearActivityDTOs": {"1001": [{"activityId": 5001}]},
                        }
                    ]
                ),
                encoding="utf-8",
            )
            (adir / "api_gear.json").write_text(
                json.dumps(
                    {
                        "gear": [
                            {
                                "id": "1001",
                                "name": "Stari Bajk",
                                "type": "Bike",
                                "status": "active",
                                "date_begin": "2020-01-01",
                                "max_km": 5000.0,
                                "api_km": 123.4,
                                "api_activities": 12,
                                "last_used": "2026-11-18 14:00",
                                "activity_ids": ["5002"],
                            },
                            {
                                "id": "2002",
                                "name": "Bajs",
                                "type": "Bike",
                                "status": "active",
                                "date_begin": "2026-11-09",
                                "max_km": 0.0,
                                "api_km": 21.6,
                                "api_activities": 5,
                                "last_used": "2026-12-01 15:16",
                                "activity_ids": ["6001"],
                            },
                        ]
                    }
                ),
                encoding="utf-8",
            )
            gear_items, act_to_gear = sync_garmin_map.load_gear_data(adir)
            self.assertEqual(len(gear_items), 2)
            by_id = {g["id"]: g for g in gear_items}
            self.assertEqual(by_id["1001"]["api_km"], 123.4)
            self.assertEqual(by_id["1001"]["api_activities"], 12)
            self.assertEqual(by_id["1001"]["last_used"], "2026-11-18 14:00")
            self.assertEqual(by_id["2002"]["name"], "Bajs")
            self.assertEqual(by_id["2002"]["last_used"], "2026-12-01 15:16")
            self.assertEqual(act_to_gear["5001"]["id"], "1001")
            self.assertEqual(act_to_gear["5002"]["id"], "1001")
            self.assertEqual(act_to_gear["6001"]["id"], "2002")

    def test_sync_latest_activities_adds_new_track_and_skips_when_up_to_date(self) -> None:
        gpx_bytes = (
            b'<?xml version="1.0" encoding="UTF-8"?>'
            b'<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">'
            b'<trk><trkseg>'
            b'<trkpt lat="45.8000" lon="15.9700"><ele>120</ele></trkpt>'
            b'<trkpt lat="45.8050" lon="15.9750"><ele>125</ele></trkpt>'
            b'</trkseg></trk></gpx>'
        )

        class FakeGarminClient:
            def __init__(self) -> None:
                self.garth = type("G", (), {"profile": {"profileId": 999}})()

            def get_activities_by_date(self, start_d: str, end_d: str) -> list[dict]:
                return [
                    {
                        "activityId": 900200,
                        "activityName": "Popodnevni đir",
                        "activityType": {"typeKey": "cycling"},
                        "distance": 4200.0,
                        "duration": 900.0,
                        "elevationGain": 25.0,
                        "startTimeLocal": "2026-12-09 15:44:00",
                        "hasPolyline": True,
                    }
                ]

            def download_activity(self, aid: str, dl_fmt: object = None) -> bytes:
                return gpx_bytes

            def get_user_profile(self) -> dict:
                return {"id": 999}

            def get_gear(self, upn: object) -> list[dict]:
                return [
                    {
                        "gearPk": 777,
                        "uuid": "u-777",
                        "customMakeModel": "Test Bajk",
                        "gearTypeName": "Bike",
                        "gearStatusName": "active",
                        "dateBegin": "2026-11-01",
                        "maximumMeters": 0.0,
                    }
                ]

            def get_gear_stats(self, uuid: str) -> dict:
                return {"totalDistance": 12500.0, "totalActivities": 3}

            def get_gear_activities(self, uuid: str, limit: int = 100) -> list[dict]:
                return [{"activityId": 900200, "startTimeLocal": "2026-12-09 15:44:00"}]

            ActivityDownloadFormat = type("Fmt", (), {"GPX": "gpx"})

        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            www = base / "www"
            www.mkdir(parents=True, exist_ok=True)
            (www / "tracks_data.js").write_text(
                'window.GARMIN_MAP_DATA = ' + json.dumps({
                    "summary": {"total": 1, "planned_count": 0, "bike_commute": 1, "bike_mtb": 0, "hike": 0, "walk": 0},
                    "gear": [],
                    "sea_tiles": [],
                    "tracks": [{"id": "900100", "d": "2026-12-01", "t": "10:00", "n": "Stara", "c": "bike_commute", "km": 3.0, "p": "o~dvG_~a_B??"}],
                    "planned": [],
                }) + ';\n',
                encoding="utf-8",
            )
            fake = FakeGarminClient()
            res1 = sync_garmin_map.sync_latest_activities(
                base, base / "archive_catalog", base / "archive_gpx", www, base / ".garminconnect", {}, client=fake
            )
            self.assertIsNotNone(res1)
            self.assertEqual(res1["added_count"], 1)
            self.assertEqual(res1["total"], 2)
            self.assertEqual(res1["latest"]["id"], "900200")

            raw = (www / "tracks_data.js").read_text(encoding="utf-8")
            payload = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
            self.assertEqual(payload["tracks"][0]["id"], "900200")
            self.assertEqual(payload["tracks"][0]["g"], "Test Bajk")
            self.assertEqual(payload["gear"][0]["name"], "Test Bajk")
            self.assertEqual(payload["gear"][0]["activities"], 3)

            res2 = sync_garmin_map.sync_latest_activities(
                base, base / "archive_catalog", base / "archive_gpx", www, base / ".garminconnect", {}, client=fake
            )
            self.assertIsNotNone(res2)
            self.assertEqual(res2["added_count"], 0)
            self.assertEqual(res2["total"], 2)


class ApiIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        (self.base / "www").mkdir(parents=True, exist_ok=True)
        (self.base / "www" / "tracks_data.js").write_text(
            'window.GARMIN_MAP_DATA = {"summary":{"total":1,"planned_count":0,"bike_commute":1,"bike_mtb":0,"hike":0,"walk":0},"tracks":[{"id":"demo1","n":"Stari naziv","c":"walk","ty":"walking","km":2.5}],"planned":[]};\n',
            encoding="utf-8",
        )
        self.orig_env_token = os.environ.get("MOJE_RUTE_API_TOKEN")
        self.orig_allowed_hosts = os.environ.get("MOJE_RUTE_ALLOWED_HOSTS")
        self.orig_trust_proxy = os.environ.get("MOJE_RUTE_TRUST_PROXY")
        self.orig_insecure = api_server.INSECURE_NO_AUTH
        self.test_token = "t" * 36 + "-test-api-token"
        os.environ["MOJE_RUTE_API_TOKEN"] = self.test_token
        os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)
        os.environ.pop("MOJE_RUTE_TRUST_PROXY", None)
        api_server.INSECURE_NO_AUTH = False
        api_server.configure_paths(self.base)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), api_server.ApiHandler)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)
        if self.orig_env_token is not None:
            os.environ["MOJE_RUTE_API_TOKEN"] = self.orig_env_token
        else:
            os.environ.pop("MOJE_RUTE_API_TOKEN", None)
        if self.orig_allowed_hosts is not None:
            os.environ["MOJE_RUTE_ALLOWED_HOSTS"] = self.orig_allowed_hosts
        else:
            os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)
        if self.orig_trust_proxy is not None:
            os.environ["MOJE_RUTE_TRUST_PROXY"] = self.orig_trust_proxy
        else:
            os.environ.pop("MOJE_RUTE_TRUST_PROXY", None)
        api_server.INSECURE_NO_AUTH = self.orig_insecure
        api_server.configure_paths(Path(os.environ.get("MOJE_RUTE_BASE_DIR", "/opt/garmin-map")))
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body: dict | None = None, headers: dict | None = None, include_auth: bool = True) -> tuple[int, dict]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        hdrs = {"Content-Type": "application/json"} if body is not None else {}
        if include_auth:
            hdrs["X-API-Token"] = self.test_token
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            with err:
                return err.code, json.loads(err.read().decode("utf-8"))

    def test_health_and_optional_api_token(self) -> None:
        code401, _ = self._req("GET", "/api/health", include_auth=False)
        self.assertEqual(code401, 401)
        code200, data = self._req("GET", "/api/health")
        self.assertEqual(code200, 200)
        self.assertTrue(data["ok"])
        self.assertIn("sync_latest", data.get("features", []))

        code_bearer, _ = self._req("GET", "/api/health", headers={"Authorization": f"Bearer {self.test_token}"}, include_auth=False)
        self.assertEqual(code_bearer, 200)

        # Fail-closed kad nema tokena ili je token prekratak/zadani
        os.environ.pop("MOJE_RUTE_API_TOKEN", None)
        code_no_tok, _ = self._req("GET", "/api/health", include_auth=False)
        self.assertEqual(code_no_tok, 401)
        self.assertFalse(api_server.validate_api_token("")[0])
        self.assertFalse(api_server.validate_api_token("promijeni-ovaj-token")[0])
        self.assertFalse(api_server.validate_api_token("tajni-token")[0])
        self.assertFalse(api_server.validate_api_token("jaki-nasumicni-token")[0])
        self.assertFalse(api_server.validate_api_token("prekratak")[0])
        self.assertFalse(api_server.validate_api_token("", insecure_no_auth=True, bind_host="0.0.0.0")[0])
        self.assertTrue(api_server.validate_api_token("", insecure_no_auth=True, bind_host="127.0.0.1")[0])

        api_server.INSECURE_NO_AUTH = True
        code_dev, _ = self._req("GET", "/api/health", include_auth=False)
        self.assertEqual(code_dev, 200)

    def test_upload_kml_linestring_and_broken_xml_and_delete_traversal(self) -> None:
        kml = """<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Placemark><name>Velebit Test</name><LineString><coordinates>15.1,44.5,900 15.12,44.52,1020</coordinates></LineString></Placemark>
</kml>"""
        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code, res = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "test.kml", "data_b64": encode_b64(kml), "sync_garmin": False},
            )
        self.assertEqual(code, 200)
        self.assertTrue(res["ok"])
        self.assertEqual(res["name"], "Velebit Test")
        self.assertTrue((self.base / "planned_gpx" / "Velebit_Test.gpx").exists())

        code_bad, res_bad = self._req(
            "POST",
            "/api/upload-planned",
            {"filename": "broken.kml", "data_b64": encode_b64("<kml><unclosed"), "sync_garmin": False},
        )
        self.assertEqual(code_bad, 400)
        self.assertNotIn("AttributeError", res_bad["error"])

        code_trav, _ = self._req("POST", "/api/delete-planned", {"id": "plan_../../etc/passwd"})
        self.assertEqual(code_trav, 400)

        code_404, _ = self._req(
            "POST",
            "/api/update-activity",
            {"id": "nepostojece", "name": "Novi", "activity_type": "hiking", "sync_garmin": False},
        )
        self.assertEqual(code_404, 404)

    def test_sync_latest_endpoint(self) -> None:
        fake_sum = {"total": 10, "added_count": 1, "added": [{"id": "123", "n": "Popodnevna", "d": "2026-12-09", "km": 4.0}]}
        with mock.patch.object(api_server, "has_garmin_tokenstore", return_value=True), \
             mock.patch.object(api_server, "run_sync_script", return_value=fake_sum) as mocked:
            code, res = self._req("POST", "/api/sync-latest", {})
        self.assertEqual(code, 200)
        self.assertTrue(res["ok"])
        self.assertEqual(res["summary"]["added_count"], 1)
        mocked.assert_called_once_with(latest=True)

    def test_security_csrf_origin_and_xxe_blocking(self) -> None:
        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 0}):
            code_origin, _ = self._req(
                "POST",
                "/api/sync-latest",
                {},
                headers={"Origin": "https://evil.example", "Host": f"127.0.0.1:{self.port}"},
            )
            self.assertEqual(code_origin, 403)

            code_sfs, _ = self._req(
                "POST",
                "/api/sync-latest",
                {},
                headers={"Sec-Fetch-Site": "cross-site"},
            )
            self.assertEqual(code_sfs, 403)

            # DNS rebinding: neprihvaceni Host blokiran na GET i POST
            code_rebind, _ = self._req(
                "GET",
                "/api/health",
                headers={"Host": f"evil.rebind.example:{self.port}"},
            )
            self.assertEqual(code_rebind, 403)

            # Spoofani X-Forwarded-Host ignorira se kad MOJE_RUTE_TRUSTED_PROXY != 1
            code_xfh, _ = self._req(
                "POST",
                "/api/sync-latest",
                {},
                headers={
                    "Host": f"127.0.0.1:{self.port}",
                    "X-Forwarded-Host": "evil.example",
                    "Origin": "https://evil.example",
                },
            )
            self.assertEqual(code_xfh, 403)

            # Origin s host:port (npr. Docker nginx na 127.0.0.1:8080) prolazi prema MOJE_RUTE_ALLOWED_HOSTS
            os.environ["MOJE_RUTE_ALLOWED_HOSTS"] = "127.0.0.1:8080,moje-rute.example.com"
            code_docker_origin, _ = self._req(
                "POST",
                "/api/sync-latest",
                {},
                headers={
                    "Host": "127.0.0.1",
                    "Origin": "http://127.0.0.1:8080",
                },
            )
            self.assertEqual(code_docker_origin, 200)

            # Neobrađena iznimka u endpointu vraća JSON 500 umjesto pucanja veze (502)
            with mock.patch.object(api_server.ApiHandler, "_handle_sync_latest", side_effect=RuntimeError("boom")):
                code_500, res_500 = self._req(
                    "POST",
                    "/api/sync-latest",
                    {},
                    headers={"Host": "127.0.0.1:8080", "Origin": "http://127.0.0.1:8080"},
                )
            self.assertEqual(code_500, 500)
            self.assertFalse(res_500["ok"])
            os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)

            xxe_gpx = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY x "1">]><gpx><trk><trkseg><trkpt lat="45.8" lon="16.0"/><trkpt lat="45.81" lon="16.01"/></trkseg></trk></gpx>'
            code_xxe, _ = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "x.gpx", "data_b64": encode_b64(xxe_gpx), "sync_garmin": False},
            )
            self.assertEqual(code_xxe, 400)

    def test_track_telemetry_endpoint(self) -> None:
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" xmlns:ns3="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <trk><trkseg>
    <trkpt lat="45.8000" lon="16.0000"><ele>120</ele><time>2026-12-10T10:00:00Z</time><extensions><ns3:TrackPointExtension><ns3:hr>132</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
    <trkpt lat="45.8020" lon="16.0000"><ele>130</ele><time>2026-12-10T10:00:40Z</time><extensions><ns3:TrackPointExtension><ns3:hr>148</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
    <trkpt lat="45.8040" lon="16.0000"><ele>140</ele><time>2026-12-10T10:01:20Z</time><extensions><ns3:TrackPointExtension><ns3:hr>148</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
    <trkpt lat="45.8060" lon="16.0000"><ele>150</ele><time>2026-12-10T10:02:00Z</time><extensions><ns3:TrackPointExtension><ns3:hr>162</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
  </trkseg></trk>
</gpx>"""
        arch = self.base / "archive_gpx"
        arch.mkdir(parents=True, exist_ok=True)
        (arch / "activity_999001.gpx").write_text(gpx, encoding="utf-8")

        code, res = self._req("GET", "/api/track-telemetry?id=999001")
        self.assertEqual(code, 200)
        self.assertTrue(res["ok"])
        self.assertTrue(res["has_time"])
        self.assertEqual(len(res["speeds"]), 80)
        self.assertTrue(15.0 <= res["speeds"][0] <= 25.0)
        self.assertIn("peak_speed", res)
        self.assertTrue(15.0 <= res["peak_speed"]["kmh"] <= 25.0)
        self.assertTrue(0.0 <= res["peak_speed"]["frac"] <= 1.0)
        self.assertTrue(res["has_hr"])
        self.assertEqual(dict(res["hr_dist"]), {148: 80.0, 162: 40.0})

        code_missing, _ = self._req("GET", "/api/track-telemetry?id=888888")
        self.assertEqual(code_missing, 404)

        code_bad, _ = self._req("GET", "/api/track-telemetry?id=../secret")
        self.assertEqual(code_bad, 404)

    def test_startup_writable_dir_check_fails_with_clear_chown_hint(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            with mock.patch("pathlib.Path.write_text", side_effect=PermissionError("denied")):
                ok_api, msg_api = api_server.check_writable_dirs(base)
                ok_sync, msg_sync = sync_garmin_map.check_writable_dirs(base)
            self.assertFalse(ok_api)
            self.assertIn("10001", msg_api)
            self.assertIn("chown", msg_api)
            self.assertFalse(ok_sync)
            self.assertIn("10001", msg_sync)
            self.assertIn("chown", msg_sync)

    def test_upload_without_garmin_tokenstore_succeeds_locally(self) -> None:
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Lokalna Planirana</name><trkseg>
    <trkpt lat="45.8000" lon="16.0000"><ele>120</ele></trkpt>
    <trkpt lat="45.8100" lon="16.0100"><ele>150</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        with mock.patch.object(api_server, "Garmin") as mocked_garmin, \
             mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code, res = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "plan.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
            )
        mocked_garmin.assert_not_called()
        self.assertEqual(code, 200)
        self.assertTrue(res["ok"])
        self.assertFalse(res["garmin_synced"])
        self.assertEqual(res["garmin_error"], "Garmin nije povezan")

    def test_sync_garmin_without_tokenstore_returns_not_connected(self) -> None:
        with mock.patch.object(api_server, "run_sync_script", return_value={"total": 0, "planned_count": 0}) as mocked:
            code, res = self._req("POST", "/api/sync-garmin", {})
            code_l, res_l = self._req("POST", "/api/sync-latest", {})
        mocked.assert_not_called()
        self.assertEqual(code, 200)
        self.assertTrue(res["ok"])
        self.assertEqual(res.get("garmin"), "not_connected")
        self.assertIn("Garmin nije povezan", res.get("message", ""))
        self.assertEqual(code_l, 200)
        self.assertEqual(res_l.get("garmin"), "not_connected")
        self.assertIn("Garmin nije povezan", res_l.get("message", ""))

    def test_failed_upload_rolls_back_file_and_deduplicates_identical_gpx(self) -> None:
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Test Rollback</name><trkseg>
    <trkpt lat="45.8000" lon="16.0000"><ele>120</ele></trkpt>
    <trkpt lat="45.8100" lon="16.0100"><ele>150</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        with mock.patch.object(api_server, "run_sync_script", side_effect=RuntimeError("boom")):
            code_fail, _ = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "Test Rollback.gpx", "data_b64": encode_b64(gpx), "sync_garmin": False},
            )
        self.assertEqual(code_fail, 500)
        self.assertFalse((api_server.PLANNED_DIR / "Test_Rollback.gpx").exists(), "Neuspjeli upload ne smije ostaviti GPX datoteku")
        meta_file = api_server.PLANNED_DIR / "meta.json"
        if meta_file.exists():
            self.assertNotIn("Test_Rollback", json.loads(meta_file.read_text(encoding="utf-8")))

        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code_ok, res_ok = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "Test Rollback.gpx", "data_b64": encode_b64(gpx), "sync_garmin": False},
            )
            code_dup, res_dup = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "Test Rollback.gpx", "data_b64": encode_b64(gpx), "sync_garmin": False},
            )
        self.assertEqual(code_ok, 200)
        self.assertEqual(res_ok["id"], "plan_Test_Rollback")
        self.assertTrue((api_server.PLANNED_DIR / "Test_Rollback.gpx").exists())
        self.assertEqual(code_dup, 200)
        self.assertEqual(res_dup["id"], "plan_Test_Rollback")
        self.assertFalse((api_server.PLANNED_DIR / "Test_Rollback_2.gpx").exists())


if __name__ == "__main__":
    unittest.main()
