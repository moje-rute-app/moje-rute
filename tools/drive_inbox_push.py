#!/usr/bin/env python3
"""Garmin most: nove aktivnosti s vlastitog poslužitelja u Google Drive inbox cloud aplikacije.

Nakon Garmin synca pročita tracks_data.js i nove odrađene aktivnosti pošalje kao
moje_rute_inbox_<ts>.json u skriveni appDataFolder korisnikova Google Drivea.
Cloud aplikacija (github.io) ih pri prijavi ili "Sinkroniziraj" spoji u svoj vault
i obriše inbox. Skripta nikad ne čita ni ne mijenja vault.

Token (refresh_token + Desktop OAuth klijent, scope samo drive.appdata) nastaje
jednokratno s tools/drive_login.py i živi u datoteci s pravima 0600.
Bez tokena skripta ne radi ništa i završava s 0, pa je sigurno pozvati je iz
systemd servisa na svakoj instalaciji.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any

SCOPE = "https://www.googleapis.com/auth/drive.appdata"
TOKEN_URL = "https://oauth2.googleapis.com/token"
UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id"
INBOX_PREFIX = "moje_rute_inbox_"
PATCH_PREFIX = "moje_rute_patch_"
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_PER_RUN = 1000
STATE_NAME = "drive_inbox_state.json"
DEFAULT_FIRST_RUN_DAYS = 30

# Polja koja cloud app razumije (sanitizeImportedTrack). Ništa drugo ne napušta poslužitelj.
TRACK_FIELDS = (
    "id", "n", "d", "t", "y", "m", "c", "ty", "km", "dur", "spd", "ele", "cal", "hr", "maxhr",
    "pts", "mine", "maxe", "loop", "g", "desc", "p", "ep", "sp", "cm", "cm_src", "wx",
)


def log(msg: str) -> None:
    print(f"[drive-inbox] {msg}", flush=True)


def load_tracks(tracks_js: Path) -> list[dict[str, Any]]:
    raw = tracks_js.read_text(encoding="utf-8")
    m = re.match(r"\s*window\.GARMIN_MAP_DATA\s*=\s*", raw)
    if not m:
        raise ValueError(f"{tracks_js} nema očekivani format")
    body = raw[m.end():].rstrip().rstrip(";")
    data = json.loads(body)
    tracks = [t for t in (data.get("tracks") or []) if isinstance(t, dict)]
    planned = [{**p, "c": "planned"} for p in (data.get("planned") or []) if isinstance(p, dict)]
    return tracks + planned


def to_inbox_item(t: dict[str, Any]) -> dict[str, Any] | None:
    if not t.get("id") or t.get("p") in (None, "", []):
        return None
    out = {k: t[k] for k in TRACK_FIELDS if k in t and t[k] is not None}
    out["id"] = str(out["id"])[:80]
    # Planirane zadržavaju izvor (npr. "Garmin Connect Courses"), odrađene su uvijek "Garmin Connect".
    out["src"] = str(t.get("src") or "Garmin Connect")[:80] if out.get("c") == "planned" else "Garmin Connect"
    return out


def load_state(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        st = json.loads(path.read_text(encoding="utf-8"))
        return st if isinstance(st, dict) else {}
    except (OSError, ValueError):
        return {}


def save_state(path: Path, state: dict[str, Any]) -> None:
    tmp = path.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(state, f)
    os.replace(tmp, path)


def select_new(tracks: list[dict[str, Any]], state: dict[str, Any], since: str | None, today: dt.date) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Vraća (nove stavke, ažurirano stanje). Prvi put šalje samo aktivnosti od `since`
    (zadano zadnjih 30 dana); starije se samo označe kao poslane, jer ih cloud već ima iz
    bulk uvoza ili ih korisnik ne želi."""
    sent = set(str(x) for x in (state.get("sent_ids") or []))
    first_run = "sent_ids" not in state
    cutoff = since or (today - dt.timedelta(days=DEFAULT_FIRST_RUN_DAYS)).isoformat()
    fresh: list[dict[str, Any]] = []
    for t in tracks:
        tid = str(t.get("id") or "")
        if not tid or tid in sent:
            continue
        if first_run and t.get("c") != "planned" and str(t.get("d") or "") < cutoff:
            sent.add(tid)
            continue
        item = to_inbox_item(t)
        if item is None:
            continue
        fresh.append(item)
    fresh.sort(key=lambda x: (str(x.get("d") or ""), str(x.get("t") or "")))
    new_state = dict(state)
    new_state["sent_ids"] = sorted(sent)
    return fresh[:MAX_PER_RUN], new_state


def chunk_items(items: list[dict[str, Any]], max_bytes: int = MAX_FILE_BYTES) -> list[list[dict[str, Any]]]:
    chunks: list[list[dict[str, Any]]] = []
    cur: list[dict[str, Any]] = []
    size = 0
    for it in items:
        n = len(json.dumps(it, ensure_ascii=False, separators=(",", ":")).encode("utf-8")) + 1
        if cur and size + n > max_bytes:
            chunks.append(cur)
            cur, size = [], 0
        cur.append(it)
        size += n
    if cur:
        chunks.append(cur)
    return chunks


def http_json(req: urllib.request.Request, timeout: int = 60) -> dict[str, Any]:
    with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 (fiksni https Google URL-ovi)
        return json.loads(r.read().decode("utf-8"))


def access_token(tok: dict[str, Any]) -> str:
    body = urllib.parse.urlencode({
        "client_id": tok["client_id"],
        "client_secret": tok["client_secret"],
        "refresh_token": tok["refresh_token"],
        "grant_type": "refresh_token",
    }).encode()
    j = http_json(urllib.request.Request(TOKEN_URL, data=body, method="POST"))
    if j.get("scope") and j["scope"] != SCOPE:
        raise RuntimeError(f"Neočekivan scope tokena: {j['scope']}")
    return str(j["access_token"])


def upload_inbox(token: str, name: str, items: list[dict[str, Any]]) -> str:
    return upload_json(token, name, {"version": 2, "kind": "garmin_inbox", "created_at": now_utc(), "tracks": items})


def now_utc() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def upload_json(token: str, name: str, obj: dict[str, Any]) -> str:
    boundary = "mr_inbox_" + uuid.uuid4().hex
    meta = json.dumps({"name": name, "parents": ["appDataFolder"], "mimeType": "application/json"})
    payload = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    body = (
        f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n"
        f"--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{payload}\r\n"
        f"--{boundary}--\r\n"
    ).encode("utf-8")
    req = urllib.request.Request(UPLOAD_URL, data=body, method="POST", headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": f"multipart/related; boundary={boundary}",
    })
    return str(http_json(req).get("id") or "")


def check_token_file(path: Path) -> dict[str, Any] | None:
    if not path.exists():
        return None
    st = path.stat()
    if os.name == "posix" and (st.st_mode & 0o077):
        raise PermissionError(f"{path} mora imati prava 0600 (sada {oct(st.st_mode & 0o777)})")
    tok = json.loads(path.read_text(encoding="utf-8"))
    for k in ("client_id", "client_secret", "refresh_token"):
        if not isinstance(tok.get(k), str) or not tok[k]:
            raise ValueError(f"{path} nema polje {k}")
    if tok.get("scope", SCOPE) != SCOPE:
        raise ValueError(f"{path}: dopušten je samo scope {SCOPE}")
    return tok


def select_commute_marks(tracks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Ručno označene commute vožnje (cm=1, cm_src=manual) za jednokratni prijenos u cloud.
    Šalje samo podatke za uparivanje i oznaku: bez trase, naziva i vrste aktivnosti."""
    out: list[dict[str, Any]] = []
    for t in tracks:
        if t.get("c") == "planned" or not t.get("id"):
            continue
        if t.get("cm") != 1 or t.get("cm_src") != "manual":
            continue
        out.append({
            "id": str(t["id"])[:80],
            "d": str(t.get("d") or "")[:10],
            "t": str(t.get("t") or "")[:5],
            "km": t.get("km"),
            "dur": t.get("dur"),
            "cm": 1,
        })
    out.sort(key=lambda x: (x["d"], x["t"]))
    return out


def run_commute_patch(args: argparse.Namespace, tok: dict[str, Any] | None, tracks_js: Path) -> int:
    tracks = load_tracks(tracks_js)
    marks = select_commute_marks(tracks)
    other = sum(1 for t in tracks if t.get("c") != "planned" and t.get("cm") == 1 and t.get("cm_src") != "manual")
    if other:
        log(f"napomena: {other} vožnji ima cm=1 bez cm_src=manual (automatske/places); ne šaljem ih")
    years: dict[str, int] = {}
    for m in marks:
        years[m["d"][:4]] = years.get(m["d"][:4], 0) + 1
    log(f"ručno označenih commute vožnji: {len(marks)} (po godinama: {dict(sorted(years.items()))})")
    if marks:
        log(f"prva: {marks[0]['d']} {marks[0]['t']} id={marks[0]['id']}, zadnja: {marks[-1]['d']} {marks[-1]['t']} id={marks[-1]['id']}")
    if not marks or args.dry_run:
        if args.dry_run:
            log("dry-run: ništa nije poslano")
        return 0
    if tok is None:
        log(f"nema tokena ({args.token}), ne mogu poslati")
        return 1
    token = access_token(tok)
    name = f"{PATCH_PREFIX}commute_{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')}.json"
    fid = upload_json(token, name, {"version": 1, "kind": "commute_patch", "created_at": now_utc(), "commute": marks})
    log(f"poslano {len(marks)} oznaka u {name} (Drive id {fid}); cloud ih primijeni pri idućem Sinkroniziraj")
    return 0


def run(args: argparse.Namespace) -> int:
    if args.commute_patch:
        tracks_js = args.www_dir / "tracks_data.js"
        if not tracks_js.exists():
            log(f"nema {tracks_js}")
            return 1
        return run_commute_patch(args, check_token_file(args.token), tracks_js)
    tok = check_token_file(args.token)
    if tok is None:
        log(f"nema tokena ({args.token}), preskačem")
        return 0
    tracks_js = args.www_dir / "tracks_data.js"
    if not tracks_js.exists():
        log(f"nema {tracks_js}, preskačem")
        return 0
    state_path = args.state_dir / STATE_NAME
    state = load_state(state_path)
    items, new_state = select_new(load_tracks(tracks_js), state, args.since, dt.date.today())
    if not items:
        save_state(state_path, new_state)
        log("nema novih aktivnosti")
        return 0
    if args.dry_run:
        log(f"dry-run: poslao bih {len(items)} aktivnosti")
        return 0
    token = access_token(tok)
    sent = set(new_state["sent_ids"])
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    total = 0
    for i, chunk in enumerate(chunk_items(items)):
        upload_inbox(token, f"{INBOX_PREFIX}{stamp}_{i:02d}.json", chunk)
        sent.update(str(x["id"]) for x in chunk)
        total += len(chunk)
        new_state["sent_ids"] = sorted(sent)
        save_state(state_path, new_state)
    log(f"poslano {total} novih aktivnosti u Drive inbox")
    return 0


def build_parser() -> argparse.ArgumentParser:
    base = Path(os.environ.get("MOJE_RUTE_BASE_DIR", "/var/lib/garmin-map"))
    p = argparse.ArgumentParser(description="Šalje nove Garmin aktivnosti u Google Drive inbox cloud aplikacije.")
    p.add_argument("--base-dir", type=Path, default=base)
    p.add_argument("--www-dir", type=Path, default=None, help="mapa s tracks_data.js (zadano <base-dir>/www)")
    p.add_argument("--state-dir", type=Path, default=None, help="mapa za stanje poslanih ID-eva (zadano <base-dir>)")
    p.add_argument("--token", type=Path, default=Path(os.environ.get("MOJE_RUTE_DRIVE_TOKEN", "/opt/garmin-map/.google/drive_token.json")))
    p.add_argument("--since", default=None, help="prvi put pošalji aktivnosti od YYYY-MM-DD (zadano zadnjih 30 dana)")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--commute-patch", action="store_true", help="jednokratno: pošalji ručne Commuting oznake (cm/cm_src) postojećih vožnji u cloud")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    args.www_dir = args.www_dir or args.base_dir / "www"
    args.state_dir = args.state_dir or args.base_dir
    if args.since and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.since):
        log("--since mora biti YYYY-MM-DD")
        return 2
    try:
        return run(args)
    except urllib.error.HTTPError as e:
        log(f"Google API HTTP {e.code}; pokušat ću idući put")
        return 1
    except Exception as e:  # noqa: BLE001 - sync ne smije pasti zbog inboxa
        log(f"greška: {type(e).__name__}: {e}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
