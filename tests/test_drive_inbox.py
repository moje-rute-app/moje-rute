from __future__ import annotations

import datetime as dt
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))

import drive_inbox_push as dip  # noqa: E402


def _track(i: int, d: str, **kw):
    t = {"id": str(i), "n": f"Voznja {i}", "d": d, "t": "07:30", "c": "cycling", "km": 20.5, "dur": 3600, "p": "_p~iF~ps|U_ulLnnqC"}
    t.update(kw)
    return t


class DriveInboxTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        (self.base / "www").mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def write_tracks(self, tracks):
        payload = {"tracks": tracks, "planned": [{"id": "pl1", "c": "planned", "p": "x"}]}
        (self.base / "www" / "tracks_data.js").write_text("window.GARMIN_MAP_DATA = " + json.dumps(payload) + ";\n", encoding="utf-8")

    def write_token(self, mode=0o600, **kw):
        tok = {"client_id": "cid", "client_secret": "sec", "refresh_token": "rt", "scope": dip.SCOPE}
        tok.update(kw)
        p = self.base / "token.json"
        p.write_text(json.dumps(tok), encoding="utf-8")
        os.chmod(p, mode)
        return p

    def test_first_run_sends_only_recent_then_only_new(self):
        today = dt.date(2026, 12, 13)
        tracks = [_track(1, "2026-10-01"), _track(2, "2026-12-01"), _track(3, "", c="planned", ty="planned")]
        items, state = dip.select_new(tracks, {}, None, today)
        self.assertEqual(sorted(x["id"] for x in items), ["2", "3"])
        self.assertIn("1", state["sent_ids"])
        state["sent_ids"] = sorted(set(state["sent_ids"]) | {"2", "3"})
        items2, _ = dip.select_new(tracks + [_track(4, "2026-12-13")], state, None, today)
        self.assertEqual([x["id"] for x in items2], ["4"])

    def test_since_overrides_first_run_window(self):
        items, _ = dip.select_new([_track(1, "2026-10-01")], {}, "2026-09-01", dt.date(2026, 12, 13))
        self.assertEqual(len(items), 1)

    def test_inbox_item_whitelists_fields(self):
        item = dip.to_inbox_item(_track(5, "2026-12-01", secret_note="x", raw_gpx="/data/a.gpx", hr=140))
        self.assertNotIn("secret_note", item)
        self.assertNotIn("raw_gpx", item)
        self.assertEqual(item["hr"], 140)
        self.assertEqual(item["src"], "Garmin Connect")
        self.assertIsNone(dip.to_inbox_item(_track(6, "2026-12-01", p="")))

    def test_chunking_respects_size(self):
        items = [_track(i, "2026-12-01", desc="x" * 300) for i in range(50)]
        chunks = dip.chunk_items(items, max_bytes=2000)
        self.assertGreater(len(chunks), 1)
        self.assertEqual(sum(len(c) for c in chunks), 50)

    def test_no_token_is_noop(self):
        self.write_tracks([_track(1, "2026-12-12")])
        rc = dip.main(["--base-dir", str(self.base), "--token", str(self.base / "nema.json")])
        self.assertEqual(rc, 0)
        self.assertFalse((self.base / dip.STATE_NAME).exists())

    def test_token_permissions_and_scope_enforced(self):
        if os.name != "posix":
            self.skipTest("posix prava")
        self.write_tracks([_track(1, "2026-12-12")])
        loose = self.write_token(mode=0o644)
        self.assertEqual(dip.main(["--base-dir", str(self.base), "--token", str(loose)]), 1)
        wide = self.write_token(scope="https://www.googleapis.com/auth/drive")
        self.assertEqual(dip.main(["--base-dir", str(self.base), "--token", str(wide)]), 1)

    def test_upload_marks_sent_only_after_success(self):
        today = dt.date.today().isoformat()
        self.write_tracks([_track(1, today), _track(2, today, t="17:00")])
        tok = self.write_token()
        calls = []
        with mock.patch.object(dip, "access_token", return_value="at"), \
             mock.patch.object(dip, "upload_inbox", side_effect=lambda t, n, items: calls.append((n, items)) or "fid"):
            self.assertEqual(dip.main(["--base-dir", str(self.base), "--token", str(tok)]), 0)
        self.assertEqual(len(calls), 1)
        self.assertTrue(calls[0][0].startswith(dip.INBOX_PREFIX) and calls[0][0].endswith(".json"))
        st = json.loads((self.base / dip.STATE_NAME).read_text())
        self.assertEqual(set(st["sent_ids"]) & {"1", "2", "pl1"}, {"1", "2", "pl1"})
        # drugi prolaz: ništa novo
        with mock.patch.object(dip, "access_token") as at, mock.patch.object(dip, "upload_inbox") as up:
            self.assertEqual(dip.main(["--base-dir", str(self.base), "--token", str(tok)]), 0)
            at.assert_not_called()
            up.assert_not_called()

    def test_failed_upload_keeps_items_for_next_run(self):
        today = dt.date.today().isoformat()
        self.write_tracks([_track(1, today)])
        tok = self.write_token()
        with mock.patch.object(dip, "access_token", return_value="at"), \
             mock.patch.object(dip, "upload_inbox", side_effect=RuntimeError("mreza")):
            self.assertEqual(dip.main(["--base-dir", str(self.base), "--token", str(tok)]), 1)
        st_path = self.base / dip.STATE_NAME
        sent = json.loads(st_path.read_text())["sent_ids"] if st_path.exists() else []
        self.assertNotIn("1", sent)

    def test_state_file_is_private(self):
        if os.name != "posix":
            self.skipTest("posix prava")
        self.write_tracks([])
        tok = self.write_token()
        # write_tracks uvijek dodaje planiranu rutu pl1, pa bez mocka test ide na pravi Google token endpoint.
        with mock.patch.object(dip, "access_token", return_value="at"), mock.patch.object(dip, "upload_inbox"):
            dip.main(["--base-dir", str(self.base), "--token", str(tok)])
        self.assertEqual(os.stat(self.base / dip.STATE_NAME).st_mode & 0o777, 0o600)

    def test_commute_patch_sends_only_manual_marks_without_track(self):
        self.write_tracks([
            _track(1, "2026-05-02", cm=1, cm_src="manual"),
            _track(2, "2026-05-03", cm=1, cm_src="places"),
            _track(3, "2026-05-04", cm=1),
            _track(4, "2026-05-05", cm=0, cm_src="manual"),
            _track(5, "2026-05-01", cm=1, cm_src="manual", n="Tajno ime", ty="mountain_biking", c="bike_mtb"),
        ])
        self.write_token()
        calls = []
        with mock.patch.object(dip, "access_token", return_value="at"), \
             mock.patch.object(dip, "upload_json", side_effect=lambda t, n, obj: calls.append((n, obj)) or "fid"):
            rc = dip.main(["--base-dir", str(self.base), "--token", str(self.base / "token.json"), "--commute-patch"])
        self.assertEqual(rc, 0)
        self.assertEqual(len(calls), 1)
        name, obj = calls[0]
        self.assertTrue(name.startswith(dip.PATCH_PREFIX) and name.endswith(".json"))
        self.assertEqual(obj["kind"], "commute_patch")
        self.assertEqual([m["id"] for m in obj["commute"]], ["5", "1"])
        for m in obj["commute"]:
            self.assertEqual(set(m), {"id", "d", "t", "km", "dur", "cm"})
        # Stanje poslanih ID-eva za svakodnevni most se ne dira.
        self.assertFalse((self.base / dip.STATE_NAME).exists())

    def test_commute_patch_dry_run_uploads_nothing(self):
        self.write_tracks([_track(1, "2026-05-02", cm=1, cm_src="manual")])
        self.write_token()
        with mock.patch.object(dip, "access_token") as at, mock.patch.object(dip, "upload_json") as up:
            rc = dip.main(["--base-dir", str(self.base), "--token", str(self.base / "token.json"), "--commute-patch", "--dry-run"])
        self.assertEqual(rc, 0)
        at.assert_not_called()
        up.assert_not_called()


if __name__ == "__main__":
    unittest.main()
