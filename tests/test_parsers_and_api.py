from __future__ import annotations

import argparse
import base64
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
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

os.environ["MOJE_RUTE_DISABLE_WEATHER"] = "1"
_ORIG_URLOPEN = getattr(urllib.request, "_orig_urlopen_for_tests", urllib.request.urlopen)
urllib.request._orig_urlopen_for_tests = _ORIG_URLOPEN  # type: ignore[attr-defined]


def _blocked_urlopen(url, *args, **kwargs):  # type: ignore[no-untyped-def]
    target = str(getattr(url, "full_url", url) or "")
    host = (urllib.parse.urlparse(target).hostname or "").lower()
    if host in ("127.0.0.1", "localhost", "::1"):
        return _ORIG_URLOPEN(url, *args, **kwargs)
    raise AssertionError(f"Neocekivani mrezni poziv u testovima: {target}")


urllib.request.urlopen = _blocked_urlopen  # type: ignore[assignment]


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

    def test_zero_elevation_artifacts_ignored_when_above_50m_and_all_zero_empty(self) -> None:
        eles = sync_garmin_map.interpolate_eles([400.0, 410.0, 0.0, 430.0, 0.0, 480.0])
        self.assertEqual(len(eles), 6)
        self.assertGreaterEqual(min(eles), 400.0)
        self.assertLess(sync_garmin_map.calc_ele_gain(eles), 100)
        self.assertEqual(sync_garmin_map.interpolate_eles([0.0, 0.0, 0.0]), [])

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
        self.orig_trust_proxy = os.environ.get("MOJE_RUTE_TRUSTED_PROXY")
        self.orig_trust_proxy_legacy = os.environ.get("MOJE_RUTE_TRUST_PROXY")
        self.orig_insecure = api_server.INSECURE_NO_AUTH
        self.test_token = "t" * 36 + "-test-api-token"
        os.environ["MOJE_RUTE_API_TOKEN"] = self.test_token
        os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)
        os.environ.pop("MOJE_RUTE_TRUSTED_PROXY", None)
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
            os.environ["MOJE_RUTE_TRUSTED_PROXY"] = self.orig_trust_proxy
        else:
            os.environ.pop("MOJE_RUTE_TRUSTED_PROXY", None)
        if self.orig_trust_proxy_legacy is not None:
            os.environ["MOJE_RUTE_TRUST_PROXY"] = self.orig_trust_proxy_legacy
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
        self.assertIsInstance(data.get("garmin_connected"), bool)
        self.assertIsInstance(data.get("last_sync_at"), str)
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

            # Spoofani X-Forwarded-Host ignorira se kad MOJE_RUTE_TRUSTED_PROXY != 1 (uključujući uklonjeni alias MOJE_RUTE_TRUST_PROXY)
            os.environ["MOJE_RUTE_TRUST_PROXY"] = "1"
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
            os.environ.pop("MOJE_RUTE_TRUST_PROXY", None)

            # Kanonski MOJE_RUTE_TRUSTED_PROXY=1 s loopback klijenta uvažava X-Forwarded-Host
            os.environ["MOJE_RUTE_TRUSTED_PROXY"] = "1"
            os.environ["MOJE_RUTE_ALLOWED_HOSTS"] = "moje-rute.example.com"
            code_trusted_xfh, _ = self._req(
                "GET",
                "/api/health",
                headers={
                    "Host": f"127.0.0.1:{self.port}",
                    "X-Forwarded-Host": "moje-rute.example.com",
                },
            )
            self.assertEqual(code_trusted_xfh, 200)
            os.environ.pop("MOJE_RUTE_TRUSTED_PROXY", None)
            os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)

            # MOJE_RUTE_ALLOWED_HOSTS=* odbijen bez --insecure-no-auth, dopušten uz njega
            os.environ["MOJE_RUTE_ALLOWED_HOSTS"] = "*"
            ok_star, msg_star = api_server.validate_allowed_hosts(insecure_no_auth=False)
            self.assertFalse(ok_star)
            self.assertIn("MOJE_RUTE_ALLOWED_HOSTS=*", msg_star)
            with self.assertRaises(ValueError):
                api_server.get_allowed_hosts(insecure_no_auth=False)
            with mock.patch("sys.argv", ["api_server.py", "--base-dir", str(self.base)]):
                self.assertEqual(api_server.main(), 2)
            ok_star_dev, _ = api_server.validate_allowed_hosts(insecure_no_auth=True)
            self.assertTrue(ok_star_dev)
            self.assertEqual(api_server.get_allowed_hosts(insecure_no_auth=True), {"*"})
            os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)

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
        self.assertEqual(res["garmin_error_code"], "not_connected")
        self.assertEqual(res["garmin_error"], "Garmin nije povezan (pokreni --login)")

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

    def test_preflight_script_fails_on_missing_htpasswd_env_and_data_dirs(self) -> None:
        script_path = ROOT / "deploy" / "preflight.sh"
        self.assertTrue(script_path.is_file(), "Nedostaje deploy/preflight.sh")
        self.assertGreater(script_path.stat().st_size, 100, "deploy/preflight.sh ne smije biti prazan")
        if (ROOT / ".git").exists():
            idx = subprocess.run(["git", "ls-files", "-s", "deploy/preflight.sh"], cwd=ROOT, capture_output=True, text=True, check=True)
            self.assertIn("100755", idx.stdout, f"deploy/preflight.sh mora imati exec bit 100755: {idx.stdout}")
        bash_bin = shutil.which("bash") or (
            r"C:\Program Files\Git\bin\bash.exe" if Path(r"C:\Program Files\Git\bin\bash.exe").exists() else None
        )
        self.assertIsNotNone(bash_bin, "Potreban je bash za provjeru deploy/preflight.sh")
        syntax = subprocess.run([bash_bin, "-n", str(script_path)], capture_output=True, text=True)
        self.assertEqual(syntax.returncode, 0, syntax.stderr)
        with tempfile.TemporaryDirectory() as td:
            env = dict(os.environ, MOJE_RUTE_PREFLIGHT_DIR=Path(td).as_posix())
            env.pop("OS", None)
            proc = subprocess.run([bash_bin, str(script_path)], cwd=td, env=env, capture_output=True, text=True)
            out = (proc.stdout or "") + "\n" + (proc.stderr or "")
            self.assertNotEqual(proc.returncode, 0, "preflight.sh mora pasti u praznoj mapi")
            self.assertNotIn("unbound variable", out, "preflight.sh ne smije pucati s unbound variable bez $OS")
            self.assertIn(".htpasswd", out)
            self.assertIn("MOJE_RUTE_API_TOKEN", out)
            self.assertIn("data/www", out)

            # I kad .env + data + data/www postoje, bez OS env varijable ne smije pasti na $OS: unbound variable
            p_td = Path(td)
            (p_td / "deploy").mkdir(parents=True, exist_ok=True)
            (p_td / "deploy" / ".htpasswd").write_text("korisnik:$2y$05$hash\n", encoding="utf-8")
            (p_td / ".env").write_text("MOJE_RUTE_API_TOKEN=" + ("a" * 64) + "\n", encoding="utf-8")
            (p_td / "data" / "www").mkdir(parents=True, exist_ok=True)
            proc2 = subprocess.run([bash_bin, str(script_path)], cwd=td, env=env, capture_output=True, text=True)
            out2 = (proc2.stdout or "") + "\n" + (proc2.stderr or "")
            self.assertNotIn("unbound variable", out2, f"Unbound variable na Linuxu bez $OS: {out2}")

    def test_async_sync_garmin_returns_202_and_status_transitions_to_done(self) -> None:
        tok_dir = self.base / ".garminconnect"
        tok_dir.mkdir(parents=True, exist_ok=True)
        (tok_dir / "oauth1_token.json").write_text("{}", encoding="utf-8")

        gate = threading.Event()
        fake_sum = {"total": 12, "planned_count": 2}

        def slow_sync(**_kwargs):
            gate.wait(timeout=2.0)
            return fake_sum

        with mock.patch.object(api_server, "run_sync_script", side_effect=slow_sync):
            code, res = self._req("POST", "/api/sync-garmin", {})
            self.assertEqual(code, 202)
            self.assertTrue(res["ok"])
            self.assertEqual(res["status"], "running")
            self.assertTrue(res.get("job_id"))

            code_s1, st1 = self._req("GET", f"/api/sync-status?job_id={res['job_id']}")
            self.assertEqual(code_s1, 200)
            self.assertEqual(st1["status"], "running")
            self.assertEqual(st1["progress"]["stage"], "Pokretanje sinkronizacije")

            gate.set()
            st2 = {}
            for _ in range(40):
                _, st2 = self._req("GET", f"/api/sync-status?job_id={res['job_id']}")
                if st2.get("status") != "running":
                    break
                time.sleep(0.05)
            self.assertEqual(st2.get("status"), "done")
            self.assertEqual(st2.get("summary"), fake_sum)

    def test_run_sync_script_timeout_has_cli_hint(self) -> None:
        with mock.patch.object(api_server.subprocess, "Popen") as mock_popen:
            proc = mock_popen.return_value
            proc.stdout = io.StringIO("")
            proc.stderr = io.StringIO("")
            proc.wait.side_effect = api_server.subprocess.TimeoutExpired(cmd="sync", timeout=900)
            proc.kill = mock.Mock()
            with self.assertRaises(RuntimeError) as ctx:
                api_server.run_sync_script(incremental=True)
        msg = str(ctx.exception)
        self.assertIn("Sync traje predugo", msg)
        self.assertIn("docker compose run", msg)
        self.assertIn("sync_garmin_map.py", msg)

    def test_incremental_skips_nonempty_gpx_and_redownloads_zero_byte(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            cat_dir = base / "archive_catalog"
            gpx_dir = base / "archive_gpx"
            cat_dir.mkdir(parents=True)
            gpx_dir.mkdir(parents=True)
            (base / ".garminconnect").mkdir()
            (base / ".garminconnect" / "oauth1_token.json").write_text("{}", encoding="utf-8")

            api_cat = {
                "101": {"id": "101", "c": "bike_commute", "d": "2026-12-01", "t": "08:00", "n": "Postojeća", "ty": "cycling", "km": 10.0, "dur": 1800, "ele": 100, "hr": 130, "maxhr": 160, "cal": 300},
                "102": {"id": "102", "c": "bike_commute", "d": "2026-12-02", "t": "08:00", "n": "Prazna", "ty": "cycling", "km": 10.0, "dur": 1800, "ele": 100, "hr": 130, "maxhr": 160, "cal": 300},
            }
            (cat_dir / "api_catalog.json").write_text(json.dumps(api_cat), encoding="utf-8")
            good_gpx = '<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="45.8" lon="15.9"/><trkpt lat="45.81" lon="15.91"/></trkseg></trk></gpx>'
            (gpx_dir / "activity_101.gpx").write_text(good_gpx, encoding="utf-8")
            (gpx_dir / "activity_102.gpx").write_bytes(b"")

            downloaded_ids: list[str] = []

            def fake_dl(_client, aid, out_path, _nogps):
                downloaded_ids.append(aid)
                out_path.write_text(good_gpx, encoding="utf-8")
                return aid, "downloaded"

            ns = sync_garmin_map.argparse.Namespace(
                skip_download=False,
                since="",
                workers=1,
                no_osrm=True,
                no_dem=True,
                no_weather=True,
            )
            fake_client = mock.MagicMock()
            with mock.patch.object(sync_garmin_map, "Garmin", return_value=fake_client), \
                 mock.patch.object(sync_garmin_map, "fetch_api_catalog", return_value=api_cat), \
                 mock.patch.object(sync_garmin_map, "fetch_api_gear", return_value=[]), \
                 mock.patch.object(sync_garmin_map, "download_one_gpx", side_effect=fake_dl):
                sync_garmin_map.build_completed_data(ns, base, cat_dir, gpx_dir, base / ".garminconnect", {})
            self.assertEqual(downloaded_ids, ["102"])

    def test_push_to_garmin_connect_strips_none_and_fills_required_course_fields(self) -> None:
        tok_dir = self.base / ".garminconnect"
        tok_dir.mkdir(parents=True, exist_ok=True)
        (tok_dir / "oauth1_token.json").write_text("{}", encoding="utf-8")

        pts = [(45.0, 15.0, 100.0), (45.01, 15.01, 160.0)]
        gpx_bytes = api_server.to_gpx_bytes("Sintetički Course", pts)
        imported = {
            "courseId": None,
            "courseName": None,
            "rulePK": None,
            "distanceMeter": None,
            "elevationGainMeter": None,
            "elevationLossMeter": None,
            "description": None,
            "startPoint": None,
            "boundingBox": None,
            "coordinateSystem": None,
            "sourceTypeId": None,
            "geoPoints": [
                {"latitude": 45.0, "longitude": 15.0, "elevation": 100.0, "distance": 0.0, "timestamp": None},
                {"latitude": 45.01, "longitude": 15.01, "elevation": 160.0, "distance": 1358.4, "timestamp": None},
            ],
        }
        fake_client = mock.MagicMock()
        fake_client.import_course.return_value = imported
        fake_client.create_course.return_value = {"courseId": "987654"}
        fake_client.get_courses.return_value = []

        with mock.patch.object(api_server, "Garmin", return_value=fake_client):
            cid = api_server.push_to_garmin_connect("Sintetički Course", gpx_bytes, pts, "mountain_biking")

        self.assertEqual(cid, "987654")
        sent = fake_client.create_course.call_args[0][0]
        self.assertFalse(any(v is None for v in sent.values()), f"Payload ne smije imati None polja: {sent}")
        self.assertFalse(any(v is None for pt in sent["geoPoints"] for v in pt.values()))
        self.assertEqual(sent["courseName"], "Sintetički Course")
        self.assertEqual(sent["rulePK"], 2)
        self.assertEqual(sent["activityTypePk"], api_server.ACTIVITY_TYPE_PKS["mountain_biking"])
        self.assertAlmostEqual(sent["distanceMeter"], 1358.4, places=1)
        self.assertEqual(sent["coordinateSystem"], "WGS84")
        self.assertIn("sourceTypeId", sent)
        self.assertIn("startPoint", sent)
        self.assertIn("boundingBox", sent)

    def test_push_to_garmin_connect_logs_http_400_and_uses_fallback(self) -> None:
        tok_dir = self.base / ".garminconnect"
        tok_dir.mkdir(parents=True, exist_ok=True)
        (tok_dir / "oauth1_token.json").write_text("{}", encoding="utf-8")

        pts = [(45.0, 15.0, 100.0), (45.01, 15.01, 160.0)]
        gpx_bytes = api_server.to_gpx_bytes("Fallback Course", pts)
        err_resp = mock.Mock(status_code=400, text='{"message":"Invalid course payload","geoPoints":[1,2,3]}')
        http_err = RuntimeError("API Error 400")
        http_err.response = err_resp

        fake_client = mock.MagicMock()
        fake_client.import_course.return_value = {
            "geoPoints": [{"latitude": 45.0, "longitude": 15.0, "elevation": 100.0, "distance": 0.0}],
        }
        fake_client.create_course.side_effect = [http_err, {"courseId": "555111"}]
        fake_client.get_courses.return_value = []

        stderr_buf = io.StringIO()
        with mock.patch.object(api_server, "Garmin", return_value=fake_client), \
             mock.patch.object(sys, "stderr", stderr_buf):
            cid = api_server.push_to_garmin_connect("Fallback Course", gpx_bytes, pts, "mountain_biking")

        self.assertEqual(cid, "555111")
        self.assertEqual(fake_client.create_course.call_count, 2)
        log_out = stderr_buf.getvalue()
        self.assertIn("400", log_out)
        self.assertIn("Invalid course payload", log_out)
        self.assertNotIn("[1,2,3]", log_out)

    def test_upload_garmin_error_codes_distinguish_400_network_and_not_connected(self) -> None:
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Kodovi Gresaka</name><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>120</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code0, res0 = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "err0.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
            )
            self.assertEqual(code0, 200)
            self.assertEqual(res0.get("garmin_error_code"), "not_connected")
            self.assertIn("pokreni --login", res0.get("garmin_error", ""))

            tok_dir = self.base / ".garminconnect"
            tok_dir.mkdir(parents=True, exist_ok=True)
            (tok_dir / "oauth1_token.json").write_text("{}", encoding="utf-8")

            with mock.patch.object(api_server, "push_to_garmin_connect", side_effect=api_server.GarminPushError("rejected_400", "Garmin je odbio rutu (HTTP 400)")):
                code4, res4 = self._req(
                    "POST",
                    "/api/upload-planned",
                    {"filename": "err4.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
                )
            self.assertEqual(code4, 200)
            self.assertEqual(res4.get("garmin_error_code"), "rejected_400")
            self.assertIn("HTTP 400", res4.get("garmin_error", ""))

            with mock.patch.object(api_server, "push_to_garmin_connect", side_effect=ConnectionError("DNS fail")):
                code5, res5 = self._req(
                    "POST",
                    "/api/upload-planned",
                    {"filename": "err5.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
                )
            self.assertEqual(code5, 200)
            self.assertEqual(res5.get("garmin_error_code"), "network_error")
            self.assertIn("nedostupan", res5.get("garmin_error", ""))

    def test_upload_garmin_succeeds_even_when_sync_fails_and_dedups_courses_gpx(self) -> None:
        tok_dir = self.base / ".garminconnect"
        tok_dir.mkdir(parents=True, exist_ok=True)
        (tok_dir / "oauth1_token.json").write_text("{}", encoding="utf-8")

        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Garmin Course Rollback Test</name><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>140</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        pts = [(45.0, 15.0, 100.0), (45.01, 15.01, 140.0)]
        canonical = api_server.to_gpx_bytes("Garmin Course Rollback Test", pts)

        def fake_push(*_args, **_kwargs):
            api_server.COURSES_DIR.mkdir(parents=True, exist_ok=True)
            (api_server.COURSES_DIR / "course_777888.gpx").write_bytes(canonical)
            (api_server.COURSES_DIR / "courses_index.json").write_text('[{"courseId": "777888"}]', encoding="utf-8")
            return "777888"

        # 1) Push uspije, ali regeneracija karte padne -> 200 ok:true, garmin_synced:true, warning
        with mock.patch.object(api_server, "push_to_garmin_connect", side_effect=fake_push), \
             mock.patch.object(api_server, "run_sync_script", side_effect=RuntimeError("boom")):
            code, res = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "c1.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
            )
        self.assertEqual(code, 200)
        self.assertTrue(res["ok"])
        self.assertTrue(res["garmin_synced"])
        self.assertEqual(res["garmin_course_id"], "777888")
        self.assertIn("Course #777888", res.get("warning", ""))
        self.assertTrue((api_server.COURSES_DIR / "course_777888.gpx").exists())

        # 2) Ponovljen upload istog GPX-a -> SHA dedup na courses_gpx/ bez novog pusha
        with mock.patch.object(api_server, "push_to_garmin_connect") as mocked_push, \
             mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code2, res2 = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "c1.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
            )
        mocked_push.assert_not_called()
        self.assertEqual(code2, 200)
        self.assertTrue(res2["garmin_synced"])
        self.assertEqual(res2["garmin_course_id"], "777888")

    def test_configure_paths_ignores_untrusted_code_inside_base_dir(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            untrusted = Path(td)
            (untrusted / "sync_garmin_map.py").write_text("print('pwned')\n", encoding="utf-8")
            (untrusted / ".venv" / "bin").mkdir(parents=True)
            (untrusted / ".venv" / "Scripts").mkdir(parents=True)
            (untrusted / ".venv" / "bin" / "python").write_text("x", encoding="utf-8")
            (untrusted / ".venv" / "Scripts" / "python.exe").write_text("x", encoding="utf-8")
            try:
                api_server.configure_paths(untrusted)
                self.assertEqual(api_server.SYNC_SCRIPT, Path(api_server.__file__).resolve().parent / "sync_garmin_map.py")
                self.assertEqual(api_server.SYNC_PY, Path(sys.executable))
            finally:
                api_server.configure_paths(self.base)

    def test_corrupt_meta_json_triggers_gpx_rollback(self) -> None:
        api_server.PLANNED_DIR.mkdir(parents=True, exist_ok=True)
        (api_server.PLANNED_DIR / "meta.json").write_text("{corrupt-json", encoding="utf-8")
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Koruptirani Meta</name><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>110</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        code, res = self._req(
            "POST",
            "/api/upload-planned",
            {"filename": "meta_err.gpx", "data_b64": encode_b64(gpx), "sync_garmin": False},
        )
        self.assertEqual(code, 500)
        self.assertFalse(res.get("ok"))
        self.assertFalse((api_server.PLANNED_DIR / "Koruptirani_Meta.gpx").exists(), "Korumpirani meta.json ne smije ostaviti .gpx siroče")

    def _write_garmin_activity(self) -> None:
        api_server.TRACKS_JS_FILE.write_text(
            'window.GARMIN_MAP_DATA = {"summary":{"total":1},"tracks":[{"id":"123","n":"Stari naziv","c":"walk","ty":"walking","km":2.5}],"planned":[]};\n',
            encoding="utf-8",
        )

    def test_update_activity_with_unreadable_overrides_changes_nothing(self) -> None:
        self._write_garmin_activity()
        tracks_before = api_server.TRACKS_JS_FILE.read_bytes()
        for broken in (b'{"111": {"n": "Ranija izmjena"}, "222": {"n": ', b"", b'["nije objekt"]', b"\xff\xfe"):
            with self.subTest(broken=broken):
                api_server.OVERRIDES_FILE.write_bytes(broken)
                with mock.patch.object(api_server, "has_garmin_tokenstore", return_value=True), \
                        mock.patch.object(api_server, "Garmin") as garmin_cls:
                    code, res = self._req(
                        "POST",
                        "/api/update-activity",
                        {"id": "123", "name": "Novi naziv", "activity_type": "hiking", "sync_garmin": True},
                    )
                self.assertEqual(code, 500)
                self.assertFalse(res["ok"])
                self.assertIn("activity_overrides.json", res["error"])
                garmin_cls.assert_not_called()
                self.assertEqual(api_server.OVERRIDES_FILE.read_bytes(), broken)
                self.assertEqual(api_server.TRACKS_JS_FILE.read_bytes(), tracks_before)

    def test_update_activity_keeps_earlier_overrides_and_file_modes(self) -> None:
        self._write_garmin_activity()
        api_server.OVERRIDES_FILE.write_text('{"111": {"n": "Ranija izmjena"}}', encoding="utf-8")
        written: list[Path] = []
        real_write = api_server._atomic_write_text

        def _spy(path: Path, *args, **kwargs) -> None:  # type: ignore[no-untyped-def]
            written.append(path)
            real_write(path, *args, **kwargs)

        # Umask 0 dokazuje da prava dolaze iz eksplicitnog chmoda, a ne iz okoline.
        old_umask = os.umask(0)
        try:
            with mock.patch.dict(os.environ, {"MOJE_RUTE_DATA_FILE_MODE": "0644"}), \
                    mock.patch.object(api_server, "_atomic_write_text", side_effect=_spy):
                code, _ = self._req(
                    "POST",
                    "/api/update-activity",
                    {"id": "123", "name": "Novi naziv", "activity_type": "hiking", "sync_garmin": False},
                )
        finally:
            os.umask(old_umask)
        self.assertEqual(code, 200)
        overrides = json.loads(api_server.OVERRIDES_FILE.read_text(encoding="utf-8"))
        self.assertEqual(overrides["111"], {"n": "Ranija izmjena"})
        self.assertEqual(overrides["123"]["n"], "Novi naziv")
        self.assertIn("Novi naziv", api_server.TRACKS_JS_FILE.read_text(encoding="utf-8"))
        self.assertEqual(written, [api_server.OVERRIDES_FILE, api_server.TRACKS_JS_FILE])
        self.assertEqual(list(self.base.rglob("*.tmp")), [])
        if os.name != "nt":
            self.assertEqual(api_server.OVERRIDES_FILE.stat().st_mode & 0o777, 0o640)
            self.assertEqual(api_server.TRACKS_JS_FILE.stat().st_mode & 0o777, 0o644)

    def test_failed_delete_restores_gpx_and_meta(self) -> None:
        api_server.PLANNED_DIR.mkdir(parents=True, exist_ok=True)
        gpx_file = api_server.PLANNED_DIR / "Moja_ruta.gpx"
        meta_file = api_server.PLANNED_DIR / "meta.json"
        gpx_file.write_bytes(b"<gpx>original</gpx>")
        good_meta = b'{"Moja_ruta": {"n": "Moja ruta"}, "Druga": {"n": "Druga"}}'

        for meta_bytes in (good_meta, b"{corrupt-json"):
            with self.subTest(meta=meta_bytes):
                meta_file.write_bytes(meta_bytes)
                with mock.patch.object(api_server, "run_sync_script", side_effect=RuntimeError("boom")):
                    code, res = self._req("POST", "/api/delete-planned", {"id": "plan_Moja_ruta"})
                self.assertEqual(code, 500)
                self.assertFalse(res["ok"])
                self.assertTrue(gpx_file.exists(), "Neuspjelo brisanje ne smije obrisati GPX")
                self.assertEqual(gpx_file.read_bytes(), b"<gpx>original</gpx>")
                self.assertEqual(meta_file.read_bytes(), meta_bytes)
                self.assertEqual(sorted(p.name for p in api_server.PLANNED_DIR.iterdir()), ["Moja_ruta.gpx", "meta.json"])

        meta_file.write_bytes(good_meta)

        def _sync_sees_route_gone(**_kwargs) -> dict:  # type: ignore[no-untyped-def]
            self.assertEqual(list(api_server.PLANNED_DIR.glob("*.gpx")), [])
            return {"planned_count": 0}

        with mock.patch.object(api_server, "run_sync_script", side_effect=_sync_sees_route_gone):
            code_ok, _ = self._req("POST", "/api/delete-planned", {"id": "plan_Moja_ruta"})
        self.assertEqual(code_ok, 200)
        self.assertEqual([p.name for p in api_server.PLANNED_DIR.iterdir()], ["meta.json"])
        self.assertEqual(json.loads(meta_file.read_text(encoding="utf-8")), {"Druga": {"n": "Druga"}})

    def test_sync_without_garmin_reports_error_when_planned_only_fails(self) -> None:
        api_server.PLANNED_DIR.mkdir(parents=True, exist_ok=True)
        (api_server.PLANNED_DIR / "lokalna.gpx").write_text("<gpx/>", encoding="utf-8")
        with mock.patch.object(api_server, "run_sync_script", side_effect=RuntimeError("boom")):
            code, res = self._req("POST", "/api/sync-garmin", {})
        self.assertNotEqual(code, 200)
        self.assertFalse(res.get("ok"))
        self.assertTrue(res.get("error") or res.get("warning"))

    def test_delete_garmin_course_validation_and_backup(self) -> None:
        api_server.COURSES_DIR.mkdir(parents=True, exist_ok=True)
        idx_file = api_server.COURSES_DIR / "courses_index.json"
        gpx_123 = api_server.COURSES_DIR / "course_12345.gpx"
        gpx_123.write_bytes(b'<gpx><trk><trkseg><trkpt lat="45.0" lon="15.0"/></trkseg></trk></gpx>')
        idx_file.write_text(
            json.dumps([{"courseId": 12345, "courseName": "Test Course"}, {"courseId": 99999, "courseName": "Protected"}]),
            encoding="utf-8",
        )
        cfg_file = self.base / "routes_config.json"
        cfg_file.write_text(json.dumps({"mtb_planning_course_ids": ["99999"]}), encoding="utf-8")

        # Bez delete_garmin: true -> 400
        c_no_confirm, _ = self._req("POST", "/api/delete-planned", {"id": "course_12345"})
        self.assertEqual(c_no_confirm, 400)
        self.assertTrue(gpx_123.exists())

        # Neispravan course ID -> 400
        c_bad, _ = self._req("POST", "/api/delete-planned", {"id": "course_abc", "delete_garmin": True})
        self.assertEqual(c_bad, 400)

        # Zaštićena ruta (mtb_planning_course_ids) -> 403
        c_prot, r_prot = self._req("POST", "/api/delete-planned", {"id": "course_99999", "delete_garmin": True})
        self.assertEqual(c_prot, 403)
        self.assertFalse(r_prot["ok"])

        # Greška Garmina -> 502, lokalni GPX i courses_index.json ostaju netaknuti
        with (
            mock.patch.object(api_server, "has_garmin_tokenstore", return_value=True),
            mock.patch.object(api_server, "Garmin", object()),
            mock.patch.object(api_server, "delete_garmin_course", side_effect=RuntimeError("garmin down")),
        ):
            c_err, r_err = self._req("POST", "/api/delete-planned", {"id": "course_12345", "delete_garmin": True})
        self.assertEqual(c_err, 502)
        self.assertFalse(r_err["ok"])
        self.assertTrue(gpx_123.exists())
        self.assertEqual(len(json.loads(idx_file.read_text(encoding="utf-8"))), 2)

        # Uspjeh -> 200, backup u courses_gpx/trash/, uklonjeno iz courses_index.json
        with (
            mock.patch.object(api_server, "has_garmin_tokenstore", return_value=True),
            mock.patch.object(api_server, "Garmin", object()),
            mock.patch.object(api_server, "delete_garmin_course") as m_del,
            mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}),
        ):
            c_ok, r_ok = self._req("POST", "/api/delete-planned", {"id": "course_12345", "delete_garmin": True})
        self.assertEqual(c_ok, 200)
        self.assertTrue(r_ok["garmin_deleted"])
        m_del.assert_called_once_with("12345")
        self.assertFalse(gpx_123.exists())
        self.assertTrue((api_server.COURSES_DIR / "trash" / "course_12345.gpx").is_file())
        self.assertEqual(
            [c["courseId"] for c in json.loads(idx_file.read_text(encoding="utf-8"))],
            [99999],
        )
        self.assertEqual(r_ok["backup"], "courses_gpx/trash/course_12345.gpx")

    def _delete_course_req(self, cid: str, client: mock.Mock) -> tuple[int, dict]:
        with (
            mock.patch.object(api_server, "has_garmin_tokenstore", return_value=True),
            mock.patch.object(api_server, "Garmin", return_value=client),
            mock.patch.object(api_server, "run_sync_script", return_value={}),
        ):
            return self._req("POST", "/api/delete-planned", {"id": f"course_{cid}", "delete_garmin": True})

    def test_delete_garmin_course_fail_closed_on_bad_config(self) -> None:
        api_server.COURSES_DIR.mkdir(parents=True, exist_ok=True)
        gpx = api_server.COURSES_DIR / "course_99999.gpx"
        gpx.write_bytes(b"<gpx><trkpt/></gpx>")
        for bad in ('{"mtb_planning_course_ids": ["99999"],}', '[]', '{"mtb_planning_course_ids": "99999"}'):
            (self.base / "routes_config.json").write_text(bad, encoding="utf-8")
            client = mock.Mock()
            code, res = self._delete_course_req("99999", client)
            self.assertEqual(code, 500, bad)
            self.assertFalse(res["ok"])
            client.delete_course.assert_not_called()
            self.assertTrue(gpx.exists())

    def test_delete_garmin_course_requires_usable_backup(self) -> None:
        good = b"<gpx><trkpt/></gpx>"
        trash = api_server.COURSES_DIR / "trash"
        # Nema lokalnog GPX-a i preuzimanje ne uspije ili je prazno -> ništa se ne briše
        for dl in ({"side_effect": RuntimeError("down")}, {"return_value": b"<gpx/>"}):
            client = mock.Mock()
            client.download_course = mock.Mock(**dl)
            code, _ = self._delete_course_req("555", client)
            self.assertEqual(code, 500)
            client.delete_course.assert_not_called()
        # Lokalni GPX nedostaje, ali ga Garmin da -> kopija pa brisanje
        client = mock.Mock()
        client.download_course = mock.Mock(return_value=good)
        code, _ = self._delete_course_req("555", client)
        self.assertEqual(code, 200)
        client.delete_course.assert_called_once_with(555)
        self.assertEqual((trash / "course_555.gpx").read_bytes(), good)

    def test_delete_garmin_course_already_gone_on_garmin(self) -> None:
        api_server.COURSES_DIR.mkdir(parents=True, exist_ok=True)
        gpx = api_server.COURSES_DIR / "course_777.gpx"
        for status, expected, left in ((500, 502, True), (404, 200, False)):
            gpx.write_bytes(b"<gpx><trkpt/></gpx>")
            exc = RuntimeError("garmin")
            exc.response = mock.Mock(status_code=status, text="x")  # type: ignore[attr-defined]
            client = mock.Mock()
            client.delete_course.side_effect = exc
            code, _ = self._delete_course_req("777", client)
            self.assertEqual(code, expected)
            self.assertEqual(gpx.exists(), left)

    def test_upload_uses_internal_name_from_gpx_tcx_kml_when_custom_name_empty(self) -> None:
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Meta GPX Naziv</name></metadata>
  <trk><name>Unutarnji GPX Naziv</name><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>110</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code, res = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "pogresno_ime_datoteke.gpx", "data_b64": encode_b64(gpx), "name": "", "sync_garmin": False},
            )
        self.assertEqual(code, 200)
        self.assertEqual(res["name"], "Unutarnji GPX Naziv")

        # 2) Genericki metadata (<metadata><name>Created with gpxfix.eu</name>) bez trk name -> ime datoteke
        gpx_generic = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="gpxfix.eu" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>Created with gpxfix.eu</name></metadata>
  <trk><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>110</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            c_gen, r_gen = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "Benkovac Fuzinski - Tuhobic.gpx", "data_b64": encode_b64(gpx_generic), "name": "", "sync_garmin": False},
            )
        self.assertEqual(c_gen, 200)
        self.assertEqual(r_gen["name"], "Benkovac Fuzinski - Tuhobic")
        self.assertFalse(api_server.is_generic_route_name("GPX Kalnik"))
        for gen_name in ("GPX", "GPX Track", "GPX File", "Track", "Route", "Untitled"):
            self.assertTrue(api_server.is_generic_route_name(gen_name), gen_name)

        # 3) Samo <wpt><name>START</name> bez trk/meta name -> ime datoteke, nikad waypoint!
        gpx_wpt = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="45.0" lon="15.0"><name>START</name></wpt>
  <trk><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>110</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            c_wpt, r_wpt = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "Staza Bez Trk Naziva.gpx", "data_b64": encode_b64(gpx_wpt), "name": "", "sync_garmin": False},
            )
        self.assertEqual(c_wpt, 200)
        self.assertEqual(r_wpt["name"], "Staza Bez Trk Naziva")

    def test_upload_during_active_sync_returns_409_quickly_without_writing_file(self) -> None:
        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>S3 Zauzeti Upload</name><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>110</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        held = threading.Event()
        release = threading.Event()

        def hold_lock():
            with api_server.acquire_sync_lock():
                held.set()
                release.wait(timeout=6.0)

        t = threading.Thread(target=hold_lock, daemon=True)
        t.start()
        self.assertTrue(held.wait(timeout=2.0))
        try:
            t0 = time.monotonic()
            code, res = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "s3_test.gpx", "data_b64": encode_b64(gpx), "sync_garmin": False},
            )
            elapsed = time.monotonic() - t0
        finally:
            release.set()
            t.join(timeout=2.0)

        self.assertLess(elapsed, 3.5)
        self.assertEqual(code, 409)
        self.assertFalse(res.get("ok"))
        self.assertIn("Sinkronizacija je u tijeku", res.get("error", ""))
        self.assertFalse((api_server.PLANNED_DIR / "S3_Zauzeti_Upload.gpx").exists())

    def test_run_sync_script_uses_summary_marker_and_separates_stderr(self) -> None:
        with mock.patch.object(api_server.subprocess, "Popen") as mock_popen:
            proc = mock_popen.return_value
            proc.stdout = io.StringIO(
                '{"ignored": true}\n'
                '@@MOJE_RUTE_SUMMARY@@{"total": 42, "planned_count": 3}\n'
                '{not-json-after\n'
            )
            proc.stderr = io.StringIO('{"stderr_before": 1}\n{stderr_after\n')
            proc.returncode = 0
            proc.wait.return_value = 0
            summary = api_server.run_sync_script(incremental=True)
        self.assertEqual(summary, {"total": 42, "planned_count": 3})

    def test_sanitize_error_body_redacts_truncated_geopoints_coords_and_bearer(self) -> None:
        raw = (
            '{"message":"Bad course","Authorization":"Bearer secret-jwt-token",'
            '"startPoint":{"latitude":45.123456,"longitude":15.654321},'
            '"boundingBox":{"lowerLeft":{"latitude":45.1,"longitude":15.6}},'
            '"geoPoints":[{"latitude":45.99999,"longitude":15.88888,"elevation":120'
        )
        san = api_server._sanitize_error_body(raw)
        self.assertNotIn("secret-jwt-token", san)
        self.assertNotIn("45.123456", san)
        self.assertNotIn("15.654321", san)
        self.assertNotIn("45.99999", san)
        self.assertNotIn("15.88888", san)
        self.assertIn("[redacted]", san)

        raw_geojson = (
            '{"type":"LineString","lat":"45.81","longitude":"15.91",'
            '"coordinates":[[15.92,45.82],[15.93,45.83]]}'
        )
        san_geo = api_server._sanitize_error_body(raw_geojson)
        for leaked in ("45.81", "15.91", "15.92", "45.82", "15.93", "45.83"):
            self.assertNotIn(leaked, san_geo, san_geo)

        raw_trunc_coords = '{"geometry":{"coordinates":[[15.94,45.84],[15.95,45.'
        san_trunc = api_server._sanitize_error_body(raw_trunc_coords)
        for leaked in ("15.94", "45.84", "15.95", "45."):
            self.assertNotIn(leaked, san_trunc, san_trunc)

    def test_run_sync_script_reports_stage_transitions_to_progress_cb(self) -> None:
        stages: list[dict[str, object]] = []
        with mock.patch.object(api_server.subprocess, "Popen") as mock_popen:
            proc = mock_popen.return_value
            proc.stdout = io.StringIO(
                "Preuzimanje 10 GPX datoteka (2 dretve)...\n"
                "  Napredak: 10/10 (ok=10, no_gps=0, err=0)\n"
                "[stage] Obrada ruta\n"
                "[stage] Generiranje karte\n"
                '@@MOJE_RUTE_SUMMARY@@{"total": 10, "planned_count": 2}\n'
            )
            proc.stderr = io.StringIO("")
            proc.returncode = 0
            proc.wait.return_value = 0
            api_server.run_sync_script(incremental=True, progress_cb=lambda p: stages.append(p))
        self.assertIn("Obrada ruta", [s["stage"] for s in stages])
        self.assertIn("Generiranje karte", [s["stage"] for s in stages])
        self.assertEqual(stages[-1], {"done": 0, "total": 0, "stage": "Generiranje karte"})

    def test_course_dedup_repushes_when_course_deleted_on_garmin(self) -> None:
        tok_dir = self.base / ".garminconnect"
        tok_dir.mkdir(parents=True, exist_ok=True)
        (tok_dir / "oauth1_token.json").write_text("{}", encoding="utf-8")

        gpx = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Obrisani Course</name><trkseg>
    <trkpt lat="45.0" lon="15.0"><ele>100</ele></trkpt>
    <trkpt lat="45.01" lon="15.01"><ele>140</ele></trkpt>
  </trkseg></trk>
</gpx>"""
        pts = [(45.0, 15.0, 100.0), (45.01, 15.01, 140.0)]
        canonical = api_server.to_gpx_bytes("Obrisani Course", pts)
        api_server.COURSES_DIR.mkdir(parents=True, exist_ok=True)
        (api_server.COURSES_DIR / "course_111222.gpx").write_bytes(canonical)
        (api_server.COURSES_DIR / "courses_index.json").write_text('[{"courseId": "999000"}]', encoding="utf-8")

        fake_client = mock.MagicMock()
        fake_client.get_courses.return_value = [{"courseId": "999000"}]

        with mock.patch.object(api_server, "Garmin", return_value=fake_client), \
             mock.patch.object(api_server, "push_to_garmin_connect", return_value="333444") as mocked_push, \
             mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            code, res = self._req(
                "POST",
                "/api/upload-planned",
                {"filename": "del_course.gpx", "data_b64": encode_b64(gpx), "sync_garmin": True},
            )
        mocked_push.assert_called_once()
        self.assertEqual(code, 200)
        self.assertEqual(res["garmin_course_id"], "333444")

    def test_nginx_configs_serve_cloud_config_js_and_404_missing_assets(self) -> None:
        for rel in ("deploy/nginx_docker.conf", "deploy/nginx_rute.conf"):
            txt = (ROOT / rel).read_text(encoding="utf-8")
            self.assertIn("location = /cloud-config.js", txt, rel)
            self.assertIn("application/javascript", txt, rel)
            self.assertIn("try_files $uri =404;", txt, rel)

    def test_nginx_configs_no_cache_for_html_and_js_preserve_security_headers(self) -> None:
        docker_txt = (ROOT / "deploy/nginx_docker.conf").read_text(encoding="utf-8")
        for asset in ("index\\.html", "sw\\.js", "app(?:-[a-z0-9]+)?\\.js", "cloud-account\\.js"):
            self.assertIn(asset, docker_txt, f"nginx_docker.conf treba no-cache za {asset}")
        self.assertIn("location = / {", docker_txt)
        # Svaki location blok u nginx_docker.conf s add_header Cache-Control mora ponoviti sigurnosne headere
        import re as _re
        for block in _re.findall(r"location[^{]*\{[^}]*add_header\s+Cache-Control[^}]*\}", docker_txt, _re.S):
            self.assertIn("X-Content-Type-Options", block, block)
            self.assertIn("Content-Security-Policy", block, block)

        rute_txt = (ROOT / "deploy/nginx_rute.conf").read_text(encoding="utf-8")
        for asset in ("index\\.html", "app(?:-[a-z0-9]+)?\\.js", "sw\\.js", "cloud-account\\.js"):
            self.assertIn(asset, rute_txt, f"nginx_rute.conf treba expires -1 za {asset}")
        self.assertIn("location = / {", rute_txt)

    def test_nginx_configs_login_works_behind_service_worker(self) -> None:
        import re as _re
        for rel in ("deploy/nginx_docker.conf", "deploy/nginx_rute.conf"):
            txt = (ROOT / rel).read_text(encoding="utf-8")

            def block(name: str) -> str:
                m = _re.search(r"location " + _re.escape(name) + r" \{(.*?)\n    \}", txt, _re.S)
                self.assertIsNotNone(m, f"{rel}: nedostaje location {name}")
                return m.group(1)

            self.assertIn("absolute_redirect off;", txt, rel)
            # Otvaranje stranice bez prijave vodi na adresu koju service worker preskače.
            for page in ("= /", "= /index.html"):
                self.assertIn("error_page 401 = @neprijavljen;", block(page), f"{rel} {page}")
            self.assertIn("return 302 /api/prijava$is_args$args;", block("@neprijavljen"), rel)
            # return se izvršava prije provjere lozinke, pa bi /api/prijava propustio svakoga.
            self.assertNotIn("return", block("= /api/prijava"), rel)
            self.assertNotIn("auth_basic off", block("= /api/prijava"), rel)
            # Bez lozinke smiju biti samo javne datoteke iz repoa.
            public = [m.group(1) for m in _re.finditer(r"location ([^{]+) \{\n        auth_basic off;", txt)]
            self.assertEqual(len(public), txt.count("auth_basic off;"), rel)
            self.assertEqual(
                sorted(public),
                sorted(["= /sw.js", "= /manifest.webmanifest", r"~ ^/(icon\.svg|icon-(192|512)\.png|icon-maskable-(192|512)\.png|apple-touch-icon\.png)$"]),
                rel,
            )

    def test_bike_classification_by_type_and_normalize_category(self) -> None:
        self.assertEqual(sync_garmin_map.classify_activity("road_biking", 5.0), "bike_road")
        self.assertEqual(sync_garmin_map.classify_activity("road_biking", 80.0), "bike_road")
        self.assertEqual(sync_garmin_map.classify_activity("virtual_ride", 12.0), "bike_road")
        self.assertEqual(sync_garmin_map.classify_activity("gravel_cycling", 9.0), "bike_gravel")
        self.assertEqual(sync_garmin_map.classify_activity("cyclocross", 25.0), "bike_gravel")
        self.assertEqual(sync_garmin_map.classify_activity("mountain_biking", 6.0), "bike_mtb")
        self.assertEqual(sync_garmin_map.classify_activity("cycling", 4.0), "bike_ride")
        self.assertEqual(sync_garmin_map.classify_activity("cycling", 45.0), "bike_ride")
        self.assertEqual(api_server.classify_type_key("road_biking", 5.0), "bike_road")
        self.assertEqual(api_server.classify_type_key("gravel_cycling", 5.0), "bike_gravel")
        self.assertEqual(api_server.classify_type_key("cycling", 50.0), "bike_ride")

        cases = [
            (("bike_commute", "cycling", None, None), ("bike_ride", 0)),
            (("bike_commute", "road_biking", None, None), ("bike_road", 0)),
            (("bike_commute", "gravel_cycling", None, None), ("bike_gravel", 0)),
            (("bike_commute", "mountain_biking", None, None), ("bike_mtb", 0)),
            (("bike_commute", "cycling", 1, None), ("bike_ride", 0)),
            (("bike_commute", "cycling", 1, "manual"), ("bike_ride", 1)),
            (("bike_commute", "cycling", 0, "manual"), ("bike_ride", 0)),
            (("bike_mtb", "cycling", None, None), ("bike_ride", 0)),
            (("bike_mtb", "biking", None, None), ("bike_ride", 0)),
            (("bike_mtb", "road_biking", None, None), ("bike_road", 0)),
            (("bike_mtb", "gravel_cycling", None, None), ("bike_gravel", 0)),
            (("bike_mtb", "cyclocross", None, None), ("bike_gravel", 0)),
            (("bike_mtb", "mountain_biking", None, None), ("bike_mtb", 0)),
            (("bike_mtb", "", None, None), ("bike_mtb", 0)),
            (("bike_road", "cycling", None, None), ("bike_road", 0)),
        ]
        for args, expected in cases:
            self.assertEqual(sync_garmin_map.normalize_category(*args), expected, f"args={args}")

    def test_cached_api_catalog_is_reclassified_by_ty_on_incremental_build(self) -> None:
        gpx_tpl = """<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1"><trk><trkseg>
  <trkpt lat="45.800" lon="15.900"><ele>120</ele></trkpt>
  <trkpt lat="45.805" lon="15.905"><ele>130</ele></trkpt>
</trkseg></trk></gpx>"""
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            cat_dir = base / "archive_catalog"
            gpx_dir = base / "archive_gpx"
            cat_dir.mkdir()
            gpx_dir.mkdir()
            for aid in ("111", "222", "333"):
                (gpx_dir / f"activity_{aid}.gpx").write_text(gpx_tpl, encoding="utf-8")
            cached_api = {
                "111": {"id": "111", "d": "2024-05-01", "t": "08:00", "y": 2024, "m": 5, "n": "Stari commute", "c": "bike_commute", "ty": "cycling", "km": 4.0, "dur": 900, "spd": 16.0, "ele": 10, "cal": 100, "hr": 0, "maxhr": 0},
                "222": {"id": "222", "d": "2024-05-02", "t": "08:00", "y": 2024, "m": 5, "n": "Stari mtb cycling", "c": "bike_mtb", "ty": "cycling", "km": 40.0, "dur": 5400, "spd": 26.0, "ele": 200, "cal": 800, "hr": 0, "maxhr": 0},
                "333": {"id": "333", "d": "2024-05-03", "t": "08:00", "y": 2024, "m": 5, "n": "Stari mtb road", "c": "bike_mtb", "ty": "road_biking", "km": 50.0, "dur": 6000, "spd": 30.0, "ele": 300, "cal": 900, "hr": 0, "maxhr": 0},
            }
            (cat_dir / "api_catalog.json").write_text(json.dumps(cached_api), encoding="utf-8")
            args = sync_garmin_map.argparse.Namespace(
                skip_download=True, skip_dem=True, no_osrm_gaps=True, no_weather=True,
                workers=1, since="", incremental=True, latest=False, planned_only=False,
            )
            orig_pz, orig_cp = list(sync_garmin_map.PRIVACY_ZONES), list(sync_garmin_map.COMMUTE_PLACES)
            try:
                sync_garmin_map.PRIVACY_ZONES = []
                sync_garmin_map.COMMUTE_PLACES = []
                tracks, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".garminconnect", {})
            finally:
                sync_garmin_map.PRIVACY_ZONES = orig_pz
                sync_garmin_map.COMMUTE_PLACES = orig_cp
            by_id = {t["id"]: t for t in tracks}
            self.assertEqual(by_id["111"]["c"], "bike_ride")
            self.assertFalse(by_id["111"].get("cm"))
            self.assertEqual(by_id["222"]["c"], "bike_ride")
            self.assertEqual(by_id["333"]["c"], "bike_road")

    def test_commute_places_act_as_privacy_zones_while_preserving_cm(self) -> None:
        trkpts = "\n".join(
            f'  <trkpt lat="{45.8001 + i * 0.001:.6f}" lon="{15.9001 + i * 0.0025:.6f}"><ele>120</ele></trkpt>'
            for i in range(21)
        )
        gpx = f"""<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1"><trk><trkseg>
{trkpts}
</trkseg></trk></gpx>"""
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            cat_dir = base / "archive_catalog"
            gpx_dir = base / "archive_gpx"
            cat_dir.mkdir()
            gpx_dir.mkdir()
            (gpx_dir / "activity_555.gpx").write_text(gpx, encoding="utf-8")
            (cat_dir / "api_catalog.json").write_text(json.dumps({
                "555": {"id": "555", "d": "2024-06-01", "t": "08:00", "y": 2024, "m": 6, "n": "Na posao", "ty": "cycling", "km": 5.0, "dur": 900, "spd": 20.0, "ele": 10, "cal": 100, "hr": 0, "maxhr": 0},
            }), encoding="utf-8")
            (base / "routes_config.json").write_text(
                json.dumps({
                    "commute_places": [
                        {"name": "Kuca", "lat": 45.8000, "lon": 15.9000, "radius_m": 300.0},
                        {"name": "Posao", "lat": 45.8200, "lon": 15.9500, "radius_m": 300.0},
                    ]
                }),
                encoding="utf-8",
            )
            args = sync_garmin_map.argparse.Namespace(
                skip_download=True, skip_dem=True, no_osrm_gaps=True, no_weather=True,
                workers=1, since="", incremental=True, latest=False, planned_only=False,
            )
            orig_pz, orig_cp = list(sync_garmin_map.PRIVACY_ZONES), list(sync_garmin_map.COMMUTE_PLACES)
            try:
                tracks, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".garminconnect", {})
            finally:
                sync_garmin_map.PRIVACY_ZONES = orig_pz
                sync_garmin_map.COMMUTE_PLACES = orig_cp
            self.assertEqual(len(tracks), 1)
            self.assertEqual(tracks[0].get("cm"), 1)
            pub_pts = sync_garmin_map._decode_polyline_pts(tracks[0]["p"])
            for pt in pub_pts:
                self.assertGreater(sync_garmin_map.dist_m(pt, (45.8000, 15.9000)), 300.0)
                self.assertGreater(sync_garmin_map.dist_m(pt, (45.8200, 15.9500)), 300.0)

    def test_commute_places_and_manual_cm_override(self) -> None:
        places = [
            {"name": "Kuca", "lat": 45.8000, "lon": 15.9000, "radius_m": 300},
            {"name": "Posao", "lat": 45.8200, "lon": 15.9500, "radius_m": 300},
        ]
        self.assertEqual(sync_garmin_map.compute_auto_commute([(45.8005, 15.9005), (45.8205, 15.9505)], []), 0)
        self.assertEqual(sync_garmin_map.compute_auto_commute([(45.8005, 15.9005), (45.8205, 15.9505)], places), 1)
        self.assertEqual(sync_garmin_map.compute_auto_commute([(45.8005, 15.9005), (45.8002, 15.9002)], places), 0)
        # Rucni cm: 0 pobjeduje automatiku
        tracks = [{"id": "10", "c": "bike_road", "ty": "road_biking", "n": "Jutro", "km": 12.0, "cm": 1}]
        with tempfile.TemporaryDirectory() as td:
            ov_p = Path(td) / "activity_overrides.json"
            ov_p.write_text('{"10": {"cm": 0}}', encoding="utf-8")
            summary: dict[str, object] = {}
            sync_garmin_map.apply_activity_overrides(tracks, [], ov_p, summary)
        self.assertEqual(tracks[0].get("cm"), 0)

    def test_network_guard_blocks_unexpected_urlopen(self) -> None:
        with self.assertRaises(AssertionError):
            urllib.request.urlopen("https://archive-api.open-meteo.com/v1/archive")

    def test_tracks_build_cache_skips_reparse_and_invalidates_on_change(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            cat_dir = base / "archive_catalog"
            gpx_dir = base / "archive_gpx"
            cat_dir.mkdir(parents=True, exist_ok=True)
            gpx_dir.mkdir(parents=True, exist_ok=True)
            (cat_dir / "api_catalog.json").write_text(json.dumps({
                "101": {"id": "101", "d": "2026-12-01", "t": "08:00", "y": 2026, "m": 12, "n": "Test", "c": "bike_mtb", "ty": "mountain_biking", "km": 1.0, "dur": 300, "spd": 12.0, "ele": 10, "cal": 50, "hr": 130, "maxhr": 150}
            }), encoding="utf-8")
            gpx = gpx_dir / "activity_101.gpx"
            gpx.write_text('<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="45.800" lon="15.900"><ele>120</ele></trkpt><trkpt lat="45.802" lon="15.902"><ele>125</ele></trkpt></trkseg></trk></gpx>', encoding="utf-8")
            args = argparse.Namespace(skip_download=True, workers=1, since="", no_weather=True, no_osrm=True)
            t1, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".gc", {})
            self.assertEqual(len(t1), 1)
            self.assertTrue((cat_dir / "tracks_build_cache.json").exists())
            with mock.patch.object(sync_garmin_map, "parse_gpx", side_effect=AssertionError("ne smije ponovno parsirati nepromijenjen GPX")):
                t2, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".gc", {})
            self.assertEqual(t2[0]["p"], t1[0]["p"])
            self.assertEqual(t2[0]["pts"], 2)
            # Promjena GPX datoteke mora invalidirati cache
            gpx.write_text('<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="45.800" lon="15.900"><ele>120</ele></trkpt><trkpt lat="45.801" lon="15.901"><ele>122</ele></trkpt><trkpt lat="45.803" lon="15.903"><ele>130</ele></trkpt></trkseg></trk></gpx>', encoding="utf-8")
            t3, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".gc", {})
            self.assertEqual(t3[0]["pts"], 3)
            # Nova verzija koda (drugi hash sync_garmin_map.py) mora ponovno parsirati
            parsed = []
            real_parse = sync_garmin_map.parse_gpx
            with mock.patch.object(sync_garmin_map, "_build_code_hash", return_value="nova-verzija"), \
                 mock.patch.object(sync_garmin_map, "parse_gpx", side_effect=lambda p: parsed.append(p) or real_parse(p)):
                sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".gc", {})
            self.assertEqual(len(parsed), 1, "promjena koda mora poništiti build cache")
            # Promjena privacy zone mora poništiti cache i odrezati početak
            (base / "routes_config.json").write_text(json.dumps({"privacy_zones": [{"lat": 45.8, "lon": 15.9, "radius_m": 60}]}), encoding="utf-8")
            t4, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".gc", {})
            self.assertNotEqual(t4[0]["p"], t3[0]["p"])

    def test_gear_counts_only_tracks_that_reach_the_map(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            cat_dir = base / "archive_catalog"
            gpx_dir = base / "archive_gpx"
            cat_dir.mkdir(parents=True, exist_ok=True)
            gpx_dir.mkdir(parents=True, exist_ok=True)
            row = {"y": 2026, "m": 12, "n": "Test", "c": "bike_mtb", "ty": "mountain_biking", "km": 10.0, "dur": 1800, "spd": 20.0, "ele": 10, "cal": 50, "hr": 130, "maxhr": 150}
            (cat_dir / "api_catalog.json").write_text(json.dumps({
                "101": {**row, "id": "101", "d": "2026-12-01", "t": "08:00"},
                "102": {**row, "id": "102", "d": "2026-12-02", "t": "08:00"},
            }), encoding="utf-8")
            (gpx_dir / "activity_101.gpx").write_text('<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="45.800" lon="15.900"><ele>120</ele></trkpt><trkpt lat="45.802" lon="15.902"><ele>125</ele></trkpt></trkseg></trk></gpx>', encoding="utf-8")
            (gpx_dir / "activity_102.gpx").write_text('<?xml version="1.0"?><gpx version="1.1"><trk><trkseg><trkpt lat="45.800" lon="15.900"><ele>120</ele></trkpt></trkseg></trk></gpx>', encoding="utf-8")
            gear = {"id": "g1", "name": "Bicikl", "type": "Bike", "status": "active", "date_begin": "", "max_km": 0, "km": 0.0, "cnt": 0, "last_used": ""}
            args = argparse.Namespace(skip_download=True, workers=1, since="", no_weather=True, no_osrm=True)
            for run in range(2):  # drugi prolaz ide kroz build cache
                gear.update(km=0.0, cnt=0, last_used="")
                with mock.patch.object(sync_garmin_map, "load_gear_data", return_value=([gear], {"101": gear, "102": gear})):
                    tracks, _, _, _ = sync_garmin_map.build_completed_data(args, base, cat_dir, gpx_dir, base / ".gc", {})
                self.assertEqual([t["id"] for t in tracks], ["101"])
                self.assertEqual((gear["cnt"], gear["km"]), (1, 10.0), f"prolaz {run}: ruta bez trase ne smije ući u kilometražu opreme")

    def test_bump_sw_version_preserves_major_version_prefix(self) -> None:
        import importlib.util
        import hashlib

        mod_path = Path(__file__).resolve().parent.parent / "tools" / "bump_sw_version.py"
        spec = importlib.util.spec_from_file_location("bump_sw_version", mod_path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            www = root / "www"
            www.mkdir(parents=True, exist_ok=True)
            core_bytes = b"const APP_VERSION = 'v0.9.7';\n"
            app_bytes = b"console.log('moje-rute-test');\n"
            acc_bytes = b"console.log('cloud-test');\n"
            core8 = hashlib.sha256(core_bytes).hexdigest()[:8]
            app8 = hashlib.sha256(app_bytes).hexdigest()[:8]
            h8 = hashlib.sha256(core_bytes + app_bytes).hexdigest()[:8]
            acc8 = hashlib.sha256(acc_bytes).hexdigest()[:8]
            (www / "app-core.js").write_bytes(core_bytes)
            (www / "app.js").write_bytes(app_bytes)
            (www / "cloud-account.js").write_bytes(acc_bytes)
            (www / "sw.js").write_text(
                'const CACHE_NAME = "moje-rute-v70-00000000";\nconst STATIC_ASSETS = ["./", "./app.js"];\n',
                encoding="utf-8",
            )
            (www / "index.html").write_text(
                '<script src="cloud-account.js?v=00000000"></script>\n'
                '<script src="app-core.js?v=00000000"></script>\n'
                '<script src="app.js?v=00000000"></script>\n',
                encoding="utf-8",
            )
            with mock.patch.multiple(
                mod,
                ROOT=root,
                APP_JS=www / "app.js",
                CLOUD_ACCOUNT_JS=www / "cloud-account.js",
                SW_JS=www / "sw.js",
                INDEX_HTML=www / "index.html",
            ):
                rc = mod.main()
            self.assertEqual(rc, 0)
            sw_after = (www / "sw.js").read_text(encoding="utf-8")
            self.assertIn(f'const CACHE_NAME = "moje-rute-v70-{h8}";', sw_after)
            self.assertIn(f'"./app-core.js?v={core8}"', sw_after)
            self.assertIn(f'"./app.js?v={app8}"', sw_after)
            idx_after = (www / "index.html").read_text(encoding="utf-8")
            self.assertIn(f'<script src="app-core.js?v={core8}"></script>', idx_after)
            self.assertIn(f'<script src="app.js?v={app8}"></script>', idx_after)
            self.assertIn(f'<script src="cloud-account.js?v={acc8}"></script>', idx_after)

    def test_metrics_report_counts_active_periods_without_ids(self) -> None:
        import datetime as dt

        sys.path.insert(0, str(ROOT / "tools"))
        try:
            import cf_metrics_report as report
        finally:
            sys.path.pop(0)
        rows = [
            {"day": "2026-12-25", "period": "day", "total": "3"},
            {"day": "2026-12-24", "period": "day", "total": "9"},
            {"day": "2026-12-21", "period": "week", "total": 5},
            {"day": "2026-12-20", "period": "week", "total": 7},
            {"day": "2026-12-01", "period": "month", "total": 11},
            {"day": "2026-11-30", "period": "month", "total": 13},
        ]
        active = report.summarize_active(rows, dt.date(2026, 12, 25))
        self.assertEqual(active, {"day": 3, "week": 5, "month": 11})
        page = report.render_html_dashboard([], [], [], 30, active_now=2, active=active)
        self.assertIn("3 / 5 / 11", page)

    def test_selfhosted_telemetry_ping_is_opt_in_only(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            orig = os.environ.pop("MOJE_RUTE_TELEMETRY_PING", None)
            try:
                with mock.patch("urllib.request.urlopen") as m_open:
                    self.assertFalse(api_server._send_selfhosted_heartbeat_once(base))
                    m_open.assert_not_called()
                    self.assertFalse((base / ".telemetry_instance_id").exists())

                os.environ["MOJE_RUTE_TELEMETRY_PING"] = "1"
                resp_cm = mock.MagicMock()
                resp_cm.__enter__.return_value = resp_cm
                with mock.patch("urllib.request.urlopen", return_value=resp_cm) as m_open:
                    self.assertTrue(api_server._send_selfhosted_heartbeat_once(base))
                    m_open.assert_called_once()
                    req = m_open.call_args[0][0]
                    body = json.loads(req.data.decode("utf-8"))
                    self.assertEqual(body["event"], "selfhosted_heartbeat")
                    self.assertEqual(body["device"], "server")
                    self.assertRegex(body["uid"], r"^inst_[a-f0-9]{12}$")
            finally:
                if orig is not None:
                    os.environ["MOJE_RUTE_TELEMETRY_PING"] = orig
                else:
                    os.environ.pop("MOJE_RUTE_TELEMETRY_PING", None)


class SessionCookieTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        (self.base / "www").mkdir(parents=True, exist_ok=True)
        (self.base / "www" / "tracks_data.js").write_text(
            'window.GARMIN_MAP_DATA = {"summary":{"total":0,"planned_count":0},"tracks":[],"planned":[]};\n',
            encoding="utf-8",
        )
        self.orig_env = {
            k: os.environ.get(k)
            for k in (
                "MOJE_RUTE_API_TOKEN",
                "MOJE_RUTE_ALLOWED_HOSTS",
                "MOJE_RUTE_TRUSTED_PROXY",
                "MOJE_RUTE_SESSION_HOURS",
                "MOJE_RUTE_SESSION_COOKIE_INSECURE",
            )
        }
        self.orig_insecure = api_server.INSECURE_NO_AUTH
        self.test_token = "s" * 36 + "-session-api-token"
        os.environ["MOJE_RUTE_API_TOKEN"] = self.test_token
        os.environ.pop("MOJE_RUTE_ALLOWED_HOSTS", None)
        os.environ.pop("MOJE_RUTE_TRUSTED_PROXY", None)
        os.environ.pop("MOJE_RUTE_SESSION_HOURS", None)
        os.environ.pop("MOJE_RUTE_SESSION_COOKIE_INSECURE", None)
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
        for k, v in self.orig_env.items():
            if v is not None:
                os.environ[k] = v
            else:
                os.environ.pop(k, None)
        api_server.INSECURE_NO_AUTH = self.orig_insecure
        api_server.configure_paths(Path(os.environ.get("MOJE_RUTE_BASE_DIR", "/opt/garmin-map")))
        self.tmp.cleanup()

    def _raw_req(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        headers: dict | None = None,
    ) -> tuple[int, dict, str, dict[str, str]]:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        hdrs = {"Content-Type": "application/json"} if body is not None else {}
        if headers:
            hdrs.update(headers)
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, (json.loads(raw) if raw else {}), raw, dict(resp.headers.items())
        except urllib.error.HTTPError as err:
            with err:
                raw = err.read().decode("utf-8")
                return err.code, (json.loads(raw) if raw else {}), raw, dict(err.headers.items())

    def _issue_cookie(self, token: str | None = None, extra_headers: dict | None = None) -> tuple[str, str, dict]:
        hdrs = {"X-API-Token": self.test_token if token is None else token}
        if extra_headers:
            hdrs.update(extra_headers)
        code, data, raw, resp_hdrs = self._raw_req("POST", "/api/session", headers=hdrs)
        self.assertEqual(code, 200, raw)
        set_cookie = resp_hdrs.get("Set-Cookie", "")
        self.assertNotIn(self.test_token, raw)
        for k, v in resp_hdrs.items():
            self.assertNotIn(self.test_token, f"{k}: {v}")
        cookie_pair = set_cookie.split(";", 1)[0]
        return set_cookie, cookie_pair, data

    def test_health_exposes_session_feature(self) -> None:
        code, data, _, _ = self._raw_req("GET", "/api/health", headers={"X-API-Token": self.test_token})
        self.assertEqual(code, 200)
        self.assertIn("session", data.get("features", []))

    def test_cookie_attributes_and_secure_policy(self) -> None:
        set_cookie, pair, data = self._issue_cookie()
        self.assertTrue(data["ok"])
        self.assertIsInstance(data["expires_at"], int)
        self.assertTrue(pair.startswith("moje_rute_session=v1."))
        self.assertIn("HttpOnly", set_cookie)
        self.assertIn("SameSite=Strict", set_cookie)
        self.assertIn("Path=/api/", set_cookie)
        self.assertIn("Max-Age=2592000", set_cookie)
        self.assertIn("Secure", set_cookie)
        self.assertNotIn("Domain=", set_cookie)

        # Origin http:// bez iznimke -> 400 bez kolačića
        code_http, err_http, _, hdrs_http = self._raw_req(
            "POST",
            "/api/session",
            headers={"X-API-Token": self.test_token, "Origin": f"http://127.0.0.1:{self.port}"},
        )
        self.assertEqual(code_http, 400)
        self.assertIn("HTTPS", err_http.get("error", ""))
        self.assertNotIn("Set-Cookie", hdrs_http)

        # Iznimka na loopbacku dopušta kolačić bez Secure
        os.environ["MOJE_RUTE_SESSION_COOKIE_INSECURE"] = "1"
        sc_local, _, _ = self._issue_cookie(extra_headers={"Origin": f"http://127.0.0.1:{self.port}"})
        self.assertNotIn("Secure", sc_local)

        # Iznimka NE vrijedi za non-loopback host
        os.environ["MOJE_RUTE_ALLOWED_HOSTS"] = "example.com"
        code_non_lb, _, _, hdrs_non_lb = self._raw_req(
            "POST",
            "/api/session",
            headers={"X-API-Token": self.test_token, "Host": "example.com", "Origin": "http://example.com"},
        )
        self.assertEqual(code_non_lb, 400)
        self.assertNotIn("Set-Cookie", hdrs_non_lb)

        sc_non_lb, _, _ = self._issue_cookie(extra_headers={"Host": "example.com", "Origin": "https://example.com"})
        self.assertIn("Secure", sc_non_lb)

    def test_cookie_auth_get_post_and_invalid_variants(self) -> None:
        _, pair, _ = self._issue_cookie()
        ok_hdrs = {"Cookie": pair, "Sec-Fetch-Site": "same-origin", "Origin": f"http://127.0.0.1:{self.port}"}

        code_get, data_get, _, _ = self._raw_req("GET", "/api/health", headers=ok_hdrs)
        self.assertEqual(code_get, 200)
        self.assertTrue(data_get["ok"])

        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 0}):
            code_post, _, _, _ = self._raw_req("POST", "/api/sync-garmin", body={}, headers=ok_hdrs)
        self.assertEqual(code_post, 200)

        # Basic Auth ne smeta kolačiću
        basic_hdrs = dict(ok_hdrs)
        basic_hdrs["Authorization"] = "Basic dXNlcjpwYXNz"
        code_basic, _, _, _ = self._raw_req("GET", "/api/health", headers=basic_hdrs)
        self.assertEqual(code_basic, 200)

        # Neispravan X-API-Token ili Bearer uz valjan kolačić -> 401 bez fallbacka
        for bad_hdr in (
            {"X-API-Token": "wrong"},
            {"X-API-Token": ""},
            {"Authorization": "Bearer wrong"},
            {"Authorization": "Bearer "},
        ):
            hdrs = {**ok_hdrs, **bad_hdr}
            code_bad, _, _, _ = self._raw_req("GET", "/api/health", headers=hdrs)
            self.assertEqual(code_bad, 401, f"Očekivano 401 za {bad_hdr}")

        now = int(time.time())
        max_age_s = api_server.get_session_max_age_s()
        expired_val = api_server._sign_session_value(self.test_token, now - 10)
        too_far_val = api_server._sign_session_value(self.test_token, now + max_age_s + 120)
        forged_val = f"v1.{now + 600}." + ("0" * 64)
        good_val = pair.split("=", 1)[1]
        changed_exp_val = f"v1.{now + 700}.{good_val.split('.')[2]}"
        other_tok_val = api_server._sign_session_value("x" * 40, now + 600)
        arabic_digits_val = "v1.\u0661\u0662\u0663." + ("a" * 64)
        self.assertFalse(api_server.verify_session_value(arabic_digits_val, self.test_token, max_age_s))
        bad_values = [
            expired_val,
            too_far_val,
            forged_val,
            changed_exp_val,
            other_tok_val,
            "v2.123." + ("a" * 64),
            "not-a-cookie",
        ]
        for bv in bad_values:
            code_v, _, _, _ = self._raw_req(
                "GET",
                "/api/health",
                headers={**ok_hdrs, "Cookie": f"moje_rute_session={bv}"},
            )
            self.assertEqual(code_v, 401, f"Očekivano 401 za {bv!r}")

        # Promjena tokena na serveru poništava postojeći kolačić
        os.environ["MOJE_RUTE_API_TOKEN"] = "n" * 36 + "-rotated-token"
        code_rot, _, _, _ = self._raw_req("GET", "/api/health", headers=ok_hdrs)
        self.assertEqual(code_rot, 401)

    def test_cookie_strict_origin_checks(self) -> None:
        _, pair, _ = self._issue_cookie()
        cases = [
            {"Cookie": pair, "Sec-Fetch-Site": "cross-site"},
            {"Cookie": pair, "Sec-Fetch-Site": "same-site"},
            {"Cookie": pair, "Sec-Fetch-Site": "none"},
            {"Cookie": pair, "Sec-Fetch-Site": "same-origin", "Origin": f"http://127.0.0.1:{self.port + 1}"},
            {"Cookie": pair, "Origin": f"http://127.0.0.1:{self.port + 1}"},
            {"Cookie": pair, "Origin": "http://127.0.0.1"},
            {"Cookie": pair},
        ]
        for hdrs in cases:
            code_get, _, _, _ = self._raw_req("GET", "/api/health", headers=hdrs)
            self.assertEqual(code_get, 403, f"GET očekivano 403 za {hdrs}")
            code_post, _, _, _ = self._raw_req("POST", "/api/sync-garmin", body={}, headers=hdrs)
            self.assertEqual(code_post, 403, f"POST očekivano 403 za {hdrs}")

    def test_session_endpoint_rejects_cookie_only_weak_and_insecure_no_auth(self) -> None:
        _, pair, _ = self._issue_cookie()
        code_co, _, _, hdrs_co = self._raw_req(
            "POST",
            "/api/session",
            headers={"Cookie": pair, "Sec-Fetch-Site": "same-origin"},
        )
        self.assertEqual(code_co, 401)
        self.assertNotIn("Set-Cookie", hdrs_co)

        for bad_tok in ("", "kratak", "promijeni-ovaj-token"):
            code_w, _, _, hdrs_w = self._raw_req("POST", "/api/session", headers={"X-API-Token": bad_tok})
            self.assertEqual(code_w, 401)
            self.assertNotIn("Set-Cookie", hdrs_w)

        os.environ.pop("MOJE_RUTE_API_TOKEN", None)
        api_server.INSECURE_NO_AUTH = True
        code_insec, _, _, hdrs_insec = self._raw_req("POST", "/api/session")
        self.assertEqual(code_insec, 400)
        self.assertNotIn("Set-Cookie", hdrs_insec)

    def test_multiple_cookies_and_logout(self) -> None:
        _, pair, _ = self._issue_cookie()
        ok_hdrs = {"Sec-Fetch-Site": "same-origin", "Origin": f"http://127.0.0.1:{self.port}"}

        # Prvi neispravan, drugi valjan -> radi
        code_dup, _, _, _ = self._raw_req(
            "GET",
            "/api/health",
            headers={**ok_hdrs, "Cookie": f"moje_rute_session=bad; {pair}"},
        )
        self.assertEqual(code_dup, 200)

        # Najviše prvih 5 kolačića se gleda -> 6. valjani se ignorira
        five_bad = "; ".join(["moje_rute_session=bad"] * 5)
        code_six, _, _, _ = self._raw_req(
            "GET",
            "/api/health",
            headers={**ok_hdrs, "Cookie": f"{five_bad}; {pair}"},
        )
        self.assertEqual(code_six, 401)

        # Cross-site logout -> 403
        code_x_out, _, _, hdrs_x_out = self._raw_req(
            "POST",
            "/api/session/logout",
            headers={"Sec-Fetch-Site": "cross-site"},
        )
        self.assertEqual(code_x_out, 403)
        self.assertNotIn("Set-Cookie", hdrs_x_out)

        # Logout bez sesije uz strogi izvor -> 204 bez tijela, briše kolačić
        code_out, _, raw_out, hdrs_out = self._raw_req("POST", "/api/session/logout", headers=ok_hdrs)
        self.assertEqual(code_out, 204)
        self.assertEqual(raw_out, "")
        sc_out = hdrs_out.get("Set-Cookie", "")
        self.assertIn("moje_rute_session=;", sc_out)
        self.assertIn("Max-Age=0", sc_out)
        self.assertIn("Path=/api/", sc_out)
        self.assertIn("HttpOnly", sc_out)
        self.assertIn("SameSite=Strict", sc_out)
        self.assertIn("Secure", sc_out)

    def test_session_hours_validation_blocks_startup(self) -> None:
        self.assertEqual(api_server.validate_session_hours(""), (True, 720, ""))
        self.assertEqual(api_server.validate_session_hours("1"), (True, 1, ""))
        self.assertEqual(api_server.validate_session_hours("720"), (True, 720, ""))
        for bad in ("0", "721", "-1", "12.5", "abc", "\u0661\u0662"):
            ok, _, _ = api_server.validate_session_hours(bad)
            self.assertFalse(ok, f"Očekivano odbijeno za {bad!r}")

        os.environ["MOJE_RUTE_SESSION_HOURS"] = "999"
        with mock.patch("sys.argv", ["api_server.py", "--base-dir", str(self.base)]):
            self.assertEqual(api_server.main(), 2)

    def test_huge_expiry_cookie_returns_401_and_allows_valid_fallback(self) -> None:
        _, pair, _ = self._issue_cookie()
        ok_hdrs = {"Sec-Fetch-Site": "same-origin", "Origin": f"http://127.0.0.1:{self.port}"}
        huge_exp = "9" * 5000
        huge_cookie = f"moje_rute_session=v1.{huge_exp}." + ("a" * 64)
        code_huge, _, _, _ = self._raw_req("GET", "/api/health", headers={**ok_hdrs, "Cookie": huge_cookie})
        self.assertEqual(code_huge, 401)
        code_huge_ok, _, _, _ = self._raw_req(
            "GET",
            "/api/health",
            headers={**ok_hdrs, "Cookie": f"{huge_cookie}; {pair}"},
        )
        self.assertEqual(code_huge_ok, 200)

    def test_non_ascii_token_returns_401_not_500(self) -> None:
        for bad_hdr in (
            {"X-API-Token": "t\xe9st-token"},
            {"Authorization": "Bearer t\xe9st-token"},
        ):
            code_h, _, _, _ = self._raw_req("GET", "/api/health", headers=bad_hdr)
            self.assertEqual(code_h, 401, f"/api/health očekivano 401 za {bad_hdr}")
            code_s, _, _, hdrs_s = self._raw_req("POST", "/api/session", headers=bad_hdr)
            self.assertEqual(code_s, 401, f"/api/session očekivano 401 za {bad_hdr}")
            self.assertNotIn("Set-Cookie", hdrs_s)

    def test_insecure_no_auth_allows_old_token_headers(self) -> None:
        os.environ.pop("MOJE_RUTE_API_TOKEN", None)
        api_server.INSECURE_NO_AUTH = True
        for old_hdr in (
            {"X-API-Token": "stari-token"},
            {"Authorization": "Bearer stari-token"},
        ):
            code_old, _, _, _ = self._raw_req("GET", "/api/health", headers=old_hdr)
            self.assertEqual(code_old, 200, f"očekivano 200 uz --insecure-no-auth za {old_hdr}")


class CoursesSyncSafetyTests(unittest.TestCase):
    def test_mtb_planning_fallback_skips_route_already_in_planned_gpx(self) -> None:
        gpx = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<gpx version="1.1"><trk><name>{name}</name><trkseg>'
            '<trkpt lat="45.3000" lon="14.4000"><ele>10</ele></trkpt>'
            '<trkpt lat="{lat}" lon="14.4100"><ele>50</ele></trkpt>'
            '</trkseg></trk></gpx>'
        )
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            (base / "courses_gpx").mkdir()
            (base / "planned_gpx").mkdir()
            (base / "planned_gpx" / "kopija.gpx").write_text(gpx.format(name="Ruta A", lat="45.3100"), encoding="utf-8")
            (base / "courses_gpx" / "course_111.gpx").write_text(gpx.format(name="Ruta A", lat="45.3100"), encoding="utf-8")
            (base / "courses_gpx" / "course_112.gpx").write_text(gpx.format(name="Ruta A", lat="45.3200"), encoding="utf-8")
            (base / "routes_config.json").write_text(
                json.dumps({"mtb_planning_course_ids": ["111", "112"]}), encoding="utf-8"
            )
            sync_garmin_map.load_routes_config(base)
            planned, _ = sync_garmin_map.build_planned_tracks(base, None, {}, skip_download=True)
            self.assertEqual({p["id"] for p in planned}, {"plan_kopija", "course_112"})

    def test_build_planned_tracks_keeps_missing_mtb_planning_course_and_sync_latest_prunes_deleted(self) -> None:
        gpx = (
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<gpx version="1.1"><trk><name>{name}</name><trkseg>'
            '<trkpt lat="45.3000" lon="14.4000"><ele>10</ele></trkpt>'
            '<trkpt lat="45.3100" lon="14.4100"><ele>50</ele></trkpt>'
            '</trkseg></trk></gpx>'
        )

        class FakeCoursesClient:
            def __init__(self, courses: list[dict]) -> None:
                self._courses = courses

            def get_courses(self) -> dict:
                return {"coursesForUser": self._courses}

            def get_activities_by_date(self, _s: str, _e: str) -> list[dict]:
                return []

            def get_gear(self, _p: str) -> list[dict]:
                return []

        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            cdir = base / "courses_gpx"
            wdir = base / "www"
            cdir.mkdir(parents=True)
            wdir.mkdir(parents=True)
            (cdir / "course_111.gpx").write_text(gpx.format(name="Adriatic fallback"), encoding="utf-8")
            (cdir / "course_222.gpx").write_text(gpx.format(name="Obrisana ruta #107"), encoding="utf-8")
            (cdir / "course_333.gpx").write_text(gpx.format(name="Živa ruta"), encoding="utf-8")
            (cdir / "courses_index.json").write_text(
                json.dumps([
                    {"courseId": 222, "courseName": "Obrisana ruta #107"},
                    {"courseId": 333, "courseName": "Živa ruta"},
                ]),
                encoding="utf-8",
            )
            (base / "routes_config.json").write_text(
                json.dumps({"mtb_planning_course_ids": ["111"]}),
                encoding="utf-8",
            )
            out_js = wdir / "tracks_data.js"
            out_js.write_text(
                'window.GARMIN_MAP_DATA = ' + json.dumps({
                    "summary": {"total": 0, "planned_count": 2},
                    "gear": [],
                    "sea_tiles": [],
                    "tracks": [],
                    "planned": [
                        {"id": "course_222", "n": "Obrisana ruta #107", "c": "planned", "km": 1.0},
                        {"id": "course_333", "n": "Živa ruta", "c": "planned", "km": 1.0},
                    ],
                }) + ';\n',
                encoding="utf-8",
            )

            sync_garmin_map.load_routes_config(base)
            client = FakeCoursesClient([{"courseId": 333, "courseName": "Živa ruta"}])
            planned, changed = sync_garmin_map.build_planned_tracks(base, client, {}, skip_download=True)
            self.assertTrue(changed)
            ids = {p["id"] for p in planned}
            self.assertIn("course_111", ids)
            self.assertIn("course_333", ids)
            self.assertNotIn("course_222", ids)

            (cdir / "courses_index.json").write_text(
                json.dumps([
                    {"courseId": 222, "courseName": "Obrisana ruta #107"},
                    {"courseId": 333, "courseName": "Živa ruta"},
                ]),
                encoding="utf-8",
            )
            summary = sync_garmin_map.sync_latest_activities(
                base,
                base / "archive_catalog",
                base / "archive_gpx",
                wdir,
                base / ".garminconnect",
                {},
                client=client,
            )
            self.assertIsNotNone(summary)
            raw_after = out_js.read_text(encoding="utf-8")
            payload = json.loads(raw_after[raw_after.index("{"):raw_after.rindex("}") + 1])
            after_ids = {p["id"] for p in payload["planned"]}
            self.assertIn("course_111", after_ids)
            self.assertIn("course_333", after_ids)
            self.assertNotIn("course_222", after_ids)

    def _make_base_with_js(self, td: str, planned_js: list[dict], index_list: list[dict]) -> tuple[Path, Path, Path, Path]:
        base = Path(td)
        cdir = base / "courses_gpx"
        wdir = base / "www"
        cdir.mkdir(parents=True, exist_ok=True)
        wdir.mkdir(parents=True, exist_ok=True)
        (cdir / "courses_index.json").write_text(json.dumps(index_list), encoding="utf-8")
        out_js = wdir / "tracks_data.js"
        out_js.write_text(
            "window.GARMIN_MAP_DATA = " + json.dumps({
                "summary": {"total": 0, "planned_count": len(planned_js)},
                "gear": [],
                "sea_tiles": [],
                "tracks": [],
                "planned": planned_js,
            }) + ";\n",
            encoding="utf-8",
        )
        return base, cdir, wdir, out_js

    def _gpx_bytes(self, name: str) -> bytes:
        return (
            '<?xml version="1.0" encoding="UTF-8"?>'
            f'<gpx version="1.1"><trk><name>{name}</name><trkseg>'
            '<trkpt lat="45.3000" lon="14.4000"><ele>10</ele></trkpt>'
            '<trkpt lat="45.3100" lon="14.4100"><ele>50</ele></trkpt>'
            '</trkseg></trk></gpx>'
        ).encode("utf-8")

    def test_round2_1_new_course_retries_after_download_failure(self) -> None:
        class FlakyDownloadClient:
            def __init__(self, gpx_bytes: bytes) -> None:
                self.fail = True
                self.gpx_bytes = gpx_bytes

            def get_courses(self) -> dict:
                return {"coursesForUser": [{"courseId": 444, "courseName": "Nova ruta"}]}

            def download_course(self, _cid: str, fmt: str = "gpx") -> bytes:
                if self.fail:
                    raise RuntimeError("mrežna greška")
                return self.gpx_bytes

            def get_activities_by_date(self, _s: str, _e: str) -> list[dict]:
                return []

            def get_gear(self, _p: str) -> list[dict]:
                return []

        with tempfile.TemporaryDirectory() as td:
            base, _cdir, wdir, out_js = self._make_base_with_js(td, [], [])
            client = FlakyDownloadClient(self._gpx_bytes("Nova ruta"))
            sync_garmin_map.load_routes_config(base)
            # Prvi pokušaj: index dobije 444, ali download padne
            sync_garmin_map.sync_latest_activities(
                base, base / "archive_catalog", base / "archive_gpx", wdir, base / ".garminconnect", {}, client=client
            )
            # Drugi pokušaj: download uspije -> 444 se mora pojaviti u tracks_data.js
            client.fail = False
            sync_garmin_map.sync_latest_activities(
                base, base / "archive_catalog", base / "archive_gpx", wdir, base / ".garminconnect", {}, client=client
            )
            raw = out_js.read_text(encoding="utf-8")
            payload = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
            self.assertIn("course_444", {p["id"] for p in payload["planned"]})

    def test_round2_2_deleted_course_pruned_even_when_index_already_updated(self) -> None:
        class DeletedClient:
            def get_courses(self) -> dict:
                return {"coursesForUser": [{"courseId": 333, "courseName": "Živa ruta"}]}

            def get_activities_by_date(self, _s: str, _e: str) -> list[dict]:
                return []

            def get_gear(self, _p: str) -> list[dict]:
                return []

        with tempfile.TemporaryDirectory() as td:
            base, cdir, wdir, out_js = self._make_base_with_js(
                td,
                [
                    {"id": "course_222", "n": "Obrisana", "c": "planned", "km": 1.0},
                    {"id": "course_333", "n": "Živa ruta", "c": "planned", "km": 1.0},
                ],
                # Index već sadrži samo 333 (kao da je prethodni sync pao nakon zapisa indexa)
                [{"courseId": 333, "courseName": "Živa ruta"}],
            )
            (cdir / "course_333.gpx").write_bytes(self._gpx_bytes("Živa ruta"))
            sync_garmin_map.load_routes_config(base)
            sync_garmin_map.sync_latest_activities(
                base, base / "archive_catalog", base / "archive_gpx", wdir, base / ".garminconnect", {}, client=DeletedClient()
            )
            raw = out_js.read_text(encoding="utf-8")
            payload = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
            after_ids = {p["id"] for p in payload["planned"]}
            self.assertEqual(after_ids, {"course_333"})

    def test_round2_3_unexpected_get_courses_payload_does_not_break_sync_latest(self) -> None:
        class BadCoursesClient:
            def get_courses(self) -> dict:
                return {"error": "boom"}

            def get_activities_by_date(self, _s: str, _e: str) -> list[dict]:
                return []

            def get_gear(self, _p: str) -> list[dict]:
                return []

        with tempfile.TemporaryDirectory() as td:
            base, cdir, wdir, out_js = self._make_base_with_js(
                td,
                [{"id": "course_333", "n": "Živa ruta", "c": "planned", "km": 1.0}],
                [{"courseId": 333, "courseName": "Živa ruta"}],
            )
            (cdir / "course_333.gpx").write_bytes(self._gpx_bytes("Živa ruta"))
            sync_garmin_map.load_routes_config(base)
            summary = sync_garmin_map.sync_latest_activities(
                base, base / "archive_catalog", base / "archive_gpx", wdir, base / ".garminconnect", {}, client=BadCoursesClient()
            )
            self.assertIsNotNone(summary)
            # Index se ne smije prepisati
            idx_after = json.loads((cdir / "courses_index.json").read_text(encoding="utf-8"))
            self.assertEqual(len(idx_after), 1)
            raw = out_js.read_text(encoding="utf-8")
            payload = json.loads(raw[raw.index("{"):raw.rindex("}") + 1])
            self.assertEqual({p["id"] for p in payload["planned"]}, {"course_333"})

    def test_round2_empty_courses_list_keeps_previous_index_and_planned(self) -> None:
        class EmptyCoursesClient:
            def get_courses(self) -> dict:
                return {"coursesForUser": []}

            def get_activities_by_date(self, _s: str, _e: str) -> list[dict]:
                return []

            def get_gear(self, _p: str) -> list[dict]:
                return []

        with tempfile.TemporaryDirectory() as td:
            base, cdir, _wdir, _out_js = self._make_base_with_js(
                td,
                [{"id": "course_333", "n": "Živa ruta", "c": "planned", "km": 1.0}],
                [{"courseId": 333, "courseName": "Živa ruta"}],
            )
            (cdir / "course_333.gpx").write_bytes(self._gpx_bytes("Živa ruta"))
            sync_garmin_map.load_routes_config(base)
            planned, changed = sync_garmin_map.build_planned_tracks(base, EmptyCoursesClient(), {}, skip_download=True)
            self.assertFalse(changed)
            self.assertEqual({p["id"] for p in planned}, {"course_333"})
            idx_after = json.loads((cdir / "courses_index.json").read_text(encoding="utf-8"))
            self.assertEqual(len(idx_after), 1)


class MultiTrackGpxUploadTests(unittest.TestCase):
    _MULTI_GPX = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<gpx version="1.0" creator="GPS Visualizer">'
        '<trk><name>Marča Route</name><trkseg>'
        '<trkpt lat="45.7030" lon="16.3889"><ele>120</ele></trkpt>'
        '<trkpt lat="45.7130" lon="16.3989"><ele>140</ele></trkpt>'
        '</trkseg></trk>'
        '<trk><name>Shortcut 1</name><trkseg>'
        '<trkpt lat="45.7032" lon="16.4596"><ele>110</ele></trkpt>'
        '<trkpt lat="45.7325" lon="16.4736"><ele>130</ele></trkpt>'
        '</trkseg></trk>'
        '</gpx>'
    )

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        (self.base / "www").mkdir(parents=True, exist_ok=True)
        (self.base / "www" / "tracks_data.js").write_text(
            'window.GARMIN_MAP_DATA = {"summary":{"total":0,"planned_count":0},"tracks":[],"planned":[]};\n',
            encoding="utf-8",
        )
        self.orig_tok = os.environ.get("MOJE_RUTE_API_TOKEN")
        self.orig_insec = api_server.INSECURE_NO_AUTH
        self.tok = "m" * 36 + "-multi-gpx-token"
        os.environ["MOJE_RUTE_API_TOKEN"] = self.tok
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
        if self.orig_tok is not None:
            os.environ["MOJE_RUTE_API_TOKEN"] = self.orig_tok
        else:
            os.environ.pop("MOJE_RUTE_API_TOKEN", None)
        api_server.INSECURE_NO_AUTH = self.orig_insec
        api_server.configure_paths(Path(os.environ.get("MOJE_RUTE_BASE_DIR", "/opt/garmin-map")))
        self.tmp.cleanup()

    def _post(self, body: dict) -> tuple[int, dict]:
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/api/upload-planned",
            data=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-API-Token": self.tok},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                return resp.status, json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as err:
            with err:
                return err.code, json.loads(err.read().decode("utf-8"))

    def test_parse_gpx_bytes_still_rejects_multi_track(self) -> None:
        with self.assertRaises(ValueError):
            api_server.parse_gpx_bytes(self._MULTI_GPX.encode("utf-8"))

    def test_upload_multi_track_returns_choices_and_accepts_track_index(self) -> None:
        b64 = encode_b64(self._MULTI_GPX)
        code, res = self._post({"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False})
        self.assertEqual(code, 400)
        self.assertEqual(res.get("code"), "multiple_tracks")
        self.assertEqual(len(res.get("tracks", [])), 2)
        self.assertEqual(res["tracks"][0]["name"], "Marča Route")
        self.assertEqual(res["tracks"][1]["name"], "Shortcut 1")
        self.assertGreater(res["tracks"][0]["km"], 0)

        for bad_idx in (-1, 2, True, "0"):
            c_bad, _ = self._post({"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_index": bad_idx})
            self.assertEqual(c_bad, 400, f"Očekivano 400 za track_index={bad_idx!r}")

        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            c0, r0 = self._post({"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_index": 0})
            c1, r1 = self._post({"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_index": 1})
        self.assertEqual(c0, 200)
        self.assertEqual(r0["name"], "Marča Route")
        self.assertEqual(c1, 200)
        self.assertEqual(r1["name"], "Shortcut 1")
        self.assertTrue((self.base / "planned_gpx" / "Marča_Route.gpx").is_file())
        self.assertTrue((self.base / "planned_gpx" / "Shortcut_1.gpx").is_file())

    def test_upload_multi_track_merge_and_validation(self) -> None:
        b64 = encode_b64(self._MULTI_GPX)
        # Loši track_indices / nedostaje merge / kombinacija s track_index
        for bad_payload in (
            {"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_indices": [], "merge": True},
            {"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_indices": [0, 0], "merge": True},
            {"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_indices": [0, True], "merge": True},
            {"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_indices": [0, 5], "merge": True},
            {"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_indices": [0, 1]},
            {"filename": "marca.gpx", "data_b64": b64, "sync_garmin": False, "track_index": 0, "track_indices": [0]},
        ):
            code, _ = self._post(bad_payload)
            self.assertEqual(code, 400, f"Očekivano 400 za {bad_payload!r}")

        with mock.patch.object(api_server, "run_sync_script", return_value={"planned_count": 1}):
            c_m, r_m = self._post({
                "filename": "marca.gpx",
                "data_b64": b64,
                "name": "Spojena Marča",
                "sync_garmin": False,
                "track_indices": [0, 1],
                "merge": True,
            })
        self.assertEqual(c_m, 200)
        self.assertEqual(r_m["name"], "Spojena Marča")
        merged_pts, _ = api_server.parse_gpx_bytes((self.base / "planned_gpx" / "Spojena_Marča.gpx").read_bytes())
        self.assertEqual(len(merged_pts), 4)

    def test_upload_merge_far_apart_excludes_gap_from_distance(self) -> None:
        def trk(lat: float) -> str:
            return f'<trk><trkseg><trkpt lat="{lat}" lon="15.9"/><trkpt lat="{lat + 0.01}" lon="15.9"/></trkseg></trk>'

        b64 = encode_b64(f'<gpx version="1.1">{trk(45.1)}{trk(45.5)}</gpx>'.encode())
        with mock.patch.object(api_server, "run_sync_script", return_value={}):
            code, res = self._post({"filename": "d.gpx", "data_b64": b64, "sync_garmin": False, "track_indices": [0, 1], "merge": True})
        self.assertEqual(code, 200)
        self.assertAlmostEqual(res["km"], 2.22, delta=0.05)


if __name__ == "__main__":
    unittest.main()
