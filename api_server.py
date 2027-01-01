#!/usr/bin/env python3
"""Lokalni API poslužitelj za upload planiranih ruta i Garmin Connect sync."""

from __future__ import annotations

import argparse
import base64
import binascii
import datetime as dt
import hashlib
import hmac
import inspect
import io
import json
import math
import os
import re
import secrets
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import xml.etree.ElementTree as ET
import zipfile
from collections import OrderedDict
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

try:
    import fcntl
except ImportError:  # pragma: no cover - Windows test okruzenje
    fcntl = None  # type: ignore[assignment]

try:
    import defusedxml.ElementTree as SafeET
except ImportError:  # pragma: no cover - fallback ako defusedxml nije instaliran
    SafeET = None  # type: ignore[assignment]

try:
    import fitdecode
except ImportError:  # pragma: no cover - test/CI bez FIT biblioteke
    fitdecode = None  # type: ignore[assignment]

try:
    from garminconnect import Garmin, GarminConnectConnectionError
except ImportError:  # pragma: no cover - test/CI bez Garmin biblioteke
    Garmin = None  # type: ignore[assignment]
    GarminConnectConnectionError = RuntimeError  # type: ignore[assignment,misc]

BASE_DIR = Path("/opt/garmin-map")
PLANNED_DIR = BASE_DIR / "planned_gpx"
COURSES_DIR = BASE_DIR / "courses_gpx"
EXTRA_DIR = BASE_DIR / "extra_gpx"
ARCHIVE_GPX_DIR = BASE_DIR / "archive_gpx"
TOKENSTORE = BASE_DIR / ".garminconnect"
SYNC_PY = Path(sys.executable)
SYNC_SCRIPT = Path(__file__).resolve().parent / "sync_garmin_map.py"
OVERRIDES_FILE = BASE_DIR / "activity_overrides.json"
TRACKS_JS_FILE = BASE_DIR / "www" / "tracks_data.js"
MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MAX_KML_DECOMPRESSED_BYTES = 25 * 1024 * 1024
MAX_JSON_CONTROL_BYTES = 1 * 1024 * 1024
_XML_CTRL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_XML_DANGEROUS_RE = re.compile(r"<!\s*(DOCTYPE|ENTITY)\b", re.I)

SYNC_LOCK = threading.Lock()


class SyncBusyError(RuntimeError):
    """Podiže se kad je sinkronizacija već aktivna i lock nije dostupan u zadanom roku."""


@contextmanager
def acquire_sync_lock(timeout_s: float | None = None):
    """Serijaliziraj pristup sinkronizaciji unutar procesa i izmedju API-ja i crona."""
    if timeout_s is not None:
        with _SYNC_STATUS_LOCK:
            if _SYNC_JOB["status"] == "running":
                raise SyncBusyError("Sinkronizacija je u tijeku, pokušaj za koju minutu")
        if not SYNC_LOCK.acquire(timeout=timeout_s):
            raise SyncBusyError("Sinkronizacija je u tijeku, pokušaj za koju minutu")
    else:
        SYNC_LOCK.acquire()

    try:
        if fcntl is None:
            yield
            return
        BASE_DIR.mkdir(parents=True, exist_ok=True)
        lock_path = BASE_DIR / ".sync.lock"
        with lock_path.open("a+", encoding="utf-8") as lf:
            if timeout_s is not None:
                deadline = time.monotonic() + timeout_s
                while True:
                    try:
                        fcntl.flock(lf.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                        break
                    except BlockingIOError:
                        if time.monotonic() >= deadline:
                            raise SyncBusyError("Sinkronizacija je u tijeku, pokušaj za koju minutu")
                        time.sleep(0.05)
            else:
                fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(lf.fileno(), fcntl.LOCK_UN)
    finally:
        SYNC_LOCK.release()


def _atomic_write_text(path: Path, text: str, mode: int | None = 0o640) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    if mode is not None and os.name != "nt":
        os.chmod(tmp, mode)
    os.replace(tmp, path)


def _atomic_write_bytes(path: Path, data: bytes, mode: int | None = 0o640) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_bytes(data)
    if mode is not None and os.name != "nt":
        os.chmod(tmp, mode)
    os.replace(tmp, path)


def _parse_xml_safe(xml_text: str) -> ET.Element:
    """Parsiraj XML sigurno uz blokiranje DTD/ENTITY ekspanzije."""
    if _XML_DANGEROUS_RE.search(xml_text):
        raise ValueError("XML dokument sadrži nedozvoljenu DOCTYPE/ENTITY deklaraciju")
    if SafeET is not None:
        return SafeET.fromstring(xml_text)
    return ET.fromstring(xml_text)


def _finite_ele(val: float | None) -> float | None:
    if val is None:
        return None
    return val if math.isfinite(val) else None


def configure_paths(base_dir: Path) -> None:
    """Konfiguriraj bazne putanje za podatke, sinkronizaciju i API spremnik."""
    global BASE_DIR, PLANNED_DIR, COURSES_DIR, EXTRA_DIR, ARCHIVE_GPX_DIR, TOKENSTORE, SYNC_PY, SYNC_SCRIPT, OVERRIDES_FILE, TRACKS_JS_FILE
    BASE_DIR = base_dir
    PLANNED_DIR = BASE_DIR / "planned_gpx"
    COURSES_DIR = BASE_DIR / "courses_gpx"
    EXTRA_DIR = BASE_DIR / "extra_gpx"
    ARCHIVE_GPX_DIR = BASE_DIR / "archive_gpx"
    TOKENSTORE = BASE_DIR / ".garminconnect"
    OVERRIDES_FILE = BASE_DIR / "activity_overrides.json"
    TRACKS_JS_FILE = BASE_DIR / "www" / "tracks_data.js"

    env_py = os.environ.get("MOJE_RUTE_PYTHON", "").strip()
    SYNC_PY = Path(env_py) if env_py else Path(sys.executable)

    env_script = os.environ.get("MOJE_RUTE_SYNC_SCRIPT", "").strip()
    SYNC_SCRIPT = Path(env_script) if env_script else (Path(__file__).resolve().parent / "sync_garmin_map.py")


configure_paths(Path(os.environ.get("MOJE_RUTE_BASE_DIR", "/opt/garmin-map")))

INSECURE_NO_AUTH = False
BIND_HOST = os.environ.get("MOJE_RUTE_API_HOST", "127.0.0.1")
MIN_API_TOKEN_LEN = 32
SESSION_COOKIE_NAME = "moje_rute_session"
SESSION_COOKIE_DEFAULT_HOURS = 720
SESSION_COOKIE_MIN_HOURS = 1
SESSION_COOKIE_MAX_HOURS = 720
SESSION_COOKIE_MAX_CANDIDATES = 5
SESSION_CLOCK_SKEW_S = 60
_SESSION_VAL_RE = re.compile(r"v1\.([0-9]{1,12})\.([0-9a-f]{64})", re.ASCII)
_ASCII_INT_RE = re.compile(r"[0-9]+", re.ASCII)
_LOOPBACK_HOSTS = ("127.0.0.1", "::1", "localhost")
_WEAK_API_TOKENS = {
    "promijeni-ovaj-token",
    "tajni-token",
    "jaki-nasumicni-token",
    "change-me",
    "changeme",
    "default",
    "secret",
    "token",
    "admin",
}


def has_garmin_tokenstore() -> bool:
    return TOKENSTORE.is_dir() and any(TOKENSTORE.iterdir())


def get_api_token() -> str:
    """Vrati konfigurirani API token."""
    return os.environ.get("MOJE_RUTE_API_TOKEN", "").strip()


def validate_api_token(token: str, insecure_no_auth: bool = False, bind_host: str = "") -> tuple[bool, str]:
    """Provjeri je li API token postavljen i dovoljno jak (fail-closed osim uz --insecure-no-auth na localhostu)."""
    if insecure_no_auth:
        if bind_host and _extract_hostname(bind_host) not in ("127.0.0.1", "::1", "localhost"):
            return False, "--insecure-no-auth dopusten je iskljucivo kad je host 127.0.0.1 ili ::1"
        return True, ""
    if not token:
        return False, "MOJE_RUTE_API_TOKEN nije postavljen (postavi min. 32 znaka ili koristi --insecure-no-auth)"
    if token.lower() in _WEAK_API_TOKENS:
        return False, "MOJE_RUTE_API_TOKEN koristi zadani nesigurni token; postavi nasumicni token >= 32 znaka"
    if len(token) < MIN_API_TOKEN_LEN:
        return False, f"MOJE_RUTE_API_TOKEN mora imati najmanje {MIN_API_TOKEN_LEN} znakova"
    return True, ""


def _extract_hostname(raw_host: str) -> str:
    host_part = (raw_host or "").split(",")[0].strip().lower()
    if not host_part:
        return ""
    if host_part.startswith("["):
        end_br = host_part.find("]")
        return host_part[1:end_br] if end_br != -1 else host_part
    if ":" in host_part:
        return host_part.rsplit(":", 1)[0]
    return host_part


def _entry_has_port(entry: str) -> bool:
    if entry.startswith("["):
        return "]:" in entry
    return entry.count(":") == 1


def _host_matches_allowed(cand_host_port: str, allowed: set[str], allow_bare_host: bool = False) -> bool:
    if "*" in allowed:
        return True
    cand_hp = (cand_host_port or "").split(",")[0].strip().lower()
    if not cand_hp:
        return False
    cand_name = _extract_hostname(cand_hp)
    for entry in allowed:
        if cand_hp == entry:
            return True
        if not _entry_has_port(entry) and cand_name == entry:
            return True
        if allow_bare_host and not _entry_has_port(cand_hp) and cand_name == _extract_hostname(entry):
            return True
    return False


def _has_wildcard_allowed_hosts() -> bool:
    raw = os.environ.get("MOJE_RUTE_ALLOWED_HOSTS", "").strip()
    if not raw:
        return False
    return any(item.strip() == "*" for item in raw.split(","))


def validate_session_hours(raw: str | None = None) -> tuple[bool, int, str]:
    """Provjeri MOJE_RUTE_SESSION_HOURS (zadano 720 h, raspon 1–720)."""
    val = os.environ.get("MOJE_RUTE_SESSION_HOURS") if raw is None else raw
    s = (val or "").strip()
    if not s:
        return True, SESSION_COOKIE_DEFAULT_HOURS, ""
    if not _ASCII_INT_RE.fullmatch(s):
        return False, 0, f"MOJE_RUTE_SESSION_HOURS mora biti cijeli broj od {SESSION_COOKIE_MIN_HOURS} do {SESSION_COOKIE_MAX_HOURS}"
    hours = int(s)
    if not (SESSION_COOKIE_MIN_HOURS <= hours <= SESSION_COOKIE_MAX_HOURS):
        return False, 0, f"MOJE_RUTE_SESSION_HOURS mora biti u rasponu {SESSION_COOKIE_MIN_HOURS}–{SESSION_COOKIE_MAX_HOURS}"
    return True, hours, ""


def get_session_max_age_s() -> int:
    ok, hours, err = validate_session_hours()
    if not ok:
        raise ValueError(err)
    return hours * 3600


def _sign_session_value(token: str, expires_at: int) -> str:
    msg = f"moje-rute-session:v1:{expires_at}".encode("ascii")
    sig = hmac.new(token.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    return f"v1.{expires_at}.{sig}"


def verify_session_value(value: str, token: str, max_age_s: int, now: int | None = None) -> bool:
    if not value or not token:
        return False
    m = _SESSION_VAL_RE.fullmatch(value)
    if not m:
        return False
    exp_s, sig_hex = m.group(1), m.group(2)
    exp = int(exp_s)
    cur = int(time.time()) if now is None else int(now)
    if exp <= cur or exp > cur + max_age_s + SESSION_CLOCK_SKEW_S:
        return False
    expected_msg = f"moje-rute-session:v1:{exp_s}".encode("ascii")
    expected_sig = hmac.new(token.encode("utf-8"), expected_msg, hashlib.sha256).hexdigest()
    return secrets.compare_digest(sig_hex, expected_sig)


def _format_session_cookie(value: str, max_age_s: int, secure: bool) -> str:
    parts = [
        f"{SESSION_COOKIE_NAME}={value}",
        "HttpOnly",
        "SameSite=Strict",
        "Path=/api/",
        f"Max-Age={max_age_s}",
    ]
    if secure:
        parts.append("Secure")
    return "; ".join(parts)


def _extract_session_cookies(cookie_headers: list[str] | None, limit: int = SESSION_COOKIE_MAX_CANDIDATES) -> list[str]:
    if not cookie_headers:
        return []
    found: list[str] = []
    prefix = f"{SESSION_COOKIE_NAME}="
    for hdr in cookie_headers:
        for chunk in hdr.split(";"):
            item = chunk.strip()
            if item.startswith(prefix):
                found.append(item[len(prefix):])
                if len(found) >= limit:
                    return found
    return found


def validate_allowed_hosts(insecure_no_auth: bool = False) -> tuple[bool, str]:
    if _has_wildcard_allowed_hosts() and not insecure_no_auth:
        return False, "MOJE_RUTE_ALLOWED_HOSTS=* nije dopušten bez --insecure-no-auth; navedite eksplicitne hostove."
    return True, ""


def get_allowed_hosts(insecure_no_auth: bool | None = None) -> set[str]:
    """Vrati dopustene Host/Origin unose za zastitu od DNS rebindinga."""
    allow_wildcard = INSECURE_NO_AUTH if insecure_no_auth is None else bool(insecure_no_auth)
    raw = os.environ.get("MOJE_RUTE_ALLOWED_HOSTS", "").strip()
    if raw:
        hosts: set[str] = set()
        for item in raw.split(","):
            item_clean = item.strip().lower()
            if item_clean == "*":
                if allow_wildcard:
                    return {"*"}
                raise ValueError("MOJE_RUTE_ALLOWED_HOSTS=* nije dopušten bez --insecure-no-auth")
            if item_clean:
                hosts.add(item_clean)
        if hosts:
            return hosts
    defaults = {"127.0.0.1", "localhost", "::1"}
    bh = _extract_hostname(BIND_HOST)
    if bh and bh not in ("0.0.0.0", "::", "*"):
        defaults.add(bh)
    return defaults


def get_data_file_mode() -> int:
    raw = os.environ.get("MOJE_RUTE_DATA_FILE_MODE", "0640").strip()
    try:
        return int(raw, 8)
    except ValueError:
        return 0o640


ACTIVITY_TYPE_PKS = {
    "mountain_biking": 5,
    "road_biking": 10,
    "gravel_cycling": 143,
    "cycling": 2,
    "hiking": 3,
}

ACTIVITY_TYPE_DTOS = {
    "mountain_biking": (5, "mountain_biking", 2),
    "e_bike_mountain": (5, "e_bike_mountain", 2),
    "gravel_cycling": (143, "gravel_cycling", 2),
    "cyclocross": (143, "cyclocross", 2),
    "road_biking": (10, "road_biking", 2),
    "virtual_ride": (10, "virtual_ride", 2),
    "cycling": (2, "cycling", 17),
    "biking": (2, "biking", 17),
    "e_bike_fitness": (2, "e_bike_fitness", 17),
    "hiking": (3, "hiking", 17),
    "walking": (9, "walking", 17),
}
COMPLETED_CATS = ("bike_road", "bike_gravel", "bike_mtb", "bike_ride", "hike", "walk")


def classify_type_key(type_key: str, km: float = 0.0) -> str:
    t = (type_key or "").strip().lower()
    if t in ("road_biking", "virtual_ride"):
        return "bike_road"
    if t in ("gravel_cycling", "cyclocross"):
        return "bike_gravel"
    if t in ("mountain_biking", "e_bike_mountain"):
        return "bike_mtb"
    if t == "hiking":
        return "hike"
    if t == "walking":
        return "walk"
    return "bike_ride"


def ln(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def hav(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1 = math.radians(a[0]), math.radians(a[1])
    la2, lo2 = math.radians(b[0]), math.radians(b[1])
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371000.0 * 2.0 * math.atan2(math.sqrt(h), math.sqrt(max(0.0, 1.0 - h)))


def safe_stem(name: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9čćžšđČĆŽŠĐ_-]+", "_", name.strip()).strip("_")
    return s[:80] or "ruta"


def _valid_lat_lon(lat: float, lon: float) -> bool:
    return math.isfinite(lat) and math.isfinite(lon) and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0


def is_generic_route_name(name: str | None, creator: str = "") -> bool:
    s = (name or "").strip()
    if not s:
        return True
    low = s.lower()
    if low.startswith("created with") or low.startswith("exported from"):
        return True
    if re.fullmatch(r"(?:gpx|gpx track|gpx file|track|route|untitled)", low):
        return True
    cr = (creator or "").strip().lower()
    return bool(cr and low == cr)


def _extract_gpx_element_pts(container: ET.Element) -> list[tuple[float, float, float | None]]:
    pts: list[tuple[float, float, float | None]] = []
    for el in container.iter():
        t = ln(el.tag)
        if t in ("trkpt", "rtept"):
            la, lo = el.attrib.get("lat"), el.attrib.get("lon")
            if la is None or lo is None:
                continue
            try:
                la_f, lo_f = float(la), float(lo)
            except ValueError:
                continue
            if not _valid_lat_lon(la_f, lo_f):
                continue
            ele = None
            for ch in el:
                if ln(ch.tag) == "ele" and ch.text:
                    try:
                        ele = _finite_ele(float(ch.text.strip()))
                    except ValueError:
                        pass
                    break
            pts.append((la_f, lo_f, ele))
    return pts


def parse_gpx_tracks(raw: bytes) -> list[tuple[list[tuple[float, float, float | None]], str | None]]:
    """Vrati listu pojedinačnih <trk>/<rte> zapisa iz GPX datoteke (svaki s >= 2 točke)."""
    rt = _parse_xml_safe(raw.decode("utf-8-sig", errors="replace").strip())
    creator = (rt.attrib.get("creator") or "").strip()
    meta_name: str | None = None
    for el in rt:
        if ln(el.tag) == "metadata":
            for ch in el:
                if ln(ch.tag) == "name" and ch.text and ch.text.strip():
                    cand = ch.text.strip()
                    if not is_generic_route_name(cand, creator):
                        meta_name = cand
                    break
            break
    tracks: list[tuple[list[tuple[float, float, float | None]], str | None]] = []
    for el in rt:
        if ln(el.tag) not in ("trk", "rte"):
            continue
        trk_name: str | None = None
        for ch in el:
            if ln(ch.tag) == "name" and ch.text and ch.text.strip():
                trk_name = ch.text.strip()
                break
        pts = _extract_gpx_element_pts(el)
        if len(pts) >= 2:
            tracks.append((pts, trk_name or meta_name))
    return tracks


def parse_gpx_bytes(raw: bytes) -> tuple[list[tuple[float, float, float | None]], str | None]:
    rt = _parse_xml_safe(raw.decode("utf-8-sig", errors="replace").strip())
    top_tracks = [el for el in rt if ln(el.tag) in ("trk", "rte")]
    if len(top_tracks) > 1:
        raise ValueError(
            f"GPX datoteka sadrži {len(top_tracks)} različitih ruta/tragova (npr. grupni izvoz s Garmin Explorea). Učitaj pojedinačnu rutu."
        )
    creator = (rt.attrib.get("creator") or "").strip()
    trk_name: str | None = None
    meta_name: str | None = None
    for el in rt:
        tl = ln(el.tag)
        if tl == "metadata":
            for ch in el:
                if ln(ch.tag) == "name" and ch.text and ch.text.strip():
                    cand = ch.text.strip()
                    if not is_generic_route_name(cand, creator):
                        meta_name = cand
                    break
        elif tl in ("trk", "rte"):
            for ch in el:
                if ln(ch.tag) == "name" and ch.text and ch.text.strip():
                    trk_name = ch.text.strip()
                    break
    name = trk_name or meta_name
    pts = _extract_gpx_element_pts(rt)
    return pts, name


def _parse_coord_pair_tokens(text: str) -> list[tuple[float, float, float | None]]:
    out: list[tuple[float, float, float | None]] = []
    for tok in text.split():
        sp = tok.split(",")
        if len(sp) < 2:
            continue
        try:
            lo_f = float(sp[0])
            la_f = float(sp[1])
            ele = _finite_ele(float(sp[2])) if len(sp) >= 3 and sp[2] else None
        except ValueError:
            continue
        if _valid_lat_lon(la_f, lo_f):
            out.append((la_f, lo_f, ele))
    return out


def _chain_line_pieces(
    pieces: list[list[tuple[float, float, float | None]]],
) -> list[tuple[float, float, float | None]]:
    """Spaja dijelove MultiGeometry/višestrukih LineStringova u jedan neprekinut trag.

    Alati poput Google My Maps često spremaju stazu kao više LineStringova u proizvoljnom
    redoslijedu i smjeru; slijepo lijepljenje tada daje skokove (vidljive prekide na karti).
    Pohlepno se na kraj traga dodaje najbliži preostali dio, po potrebi okrenut.
    """
    rest = [p for p in pieces if p]
    if not rest:
        return []
    chain = list(rest.pop(0))

    def _d(a: tuple[float, float, float | None], b: tuple[float, float, float | None]) -> float:
        return hav((a[0], a[1]), (b[0], b[1]))

    if rest:
        # Prvi dio okreni ako mu je početak bliži ostatku staze nego kraj.
        near_end = min(min(_d(chain[-1], p[0]), _d(chain[-1], p[-1])) for p in rest)
        near_start = min(min(_d(chain[0], p[0]), _d(chain[0], p[-1])) for p in rest)
        if near_start < near_end:
            chain.reverse()
    while rest:
        tail = chain[-1]
        best_i, best_rev, best_d = 0, False, float("inf")
        for i, p in enumerate(rest):
            d_fwd, d_rev = _d(tail, p[0]), _d(tail, p[-1])
            if d_fwd < best_d:
                best_i, best_rev, best_d = i, False, d_fwd
            if d_rev < best_d:
                best_i, best_rev, best_d = i, True, d_rev
        nxt = rest.pop(best_i)
        if best_rev:
            nxt = list(reversed(nxt))
        if chain and nxt and (chain[-1][0], chain[-1][1]) == (nxt[0][0], nxt[0][1]):
            nxt = nxt[1:]
        chain.extend(nxt)
    return chain


def parse_kml_or_kmz_bytes(raw: bytes, is_kmz: bool) -> tuple[list[tuple[float, float, float | None]], str | None]:
    if is_kmz:
        with zipfile.ZipFile(io.BytesIO(raw)) as zf:
            kmls = [
                n for n in zf.namelist()
                if not n.startswith("__MACOSX/") and not n.endswith("/") and n.lower().endswith(".kml")
            ]
            if not kmls:
                raise ValueError("KMZ ne sadrži KML datoteku")
            kmls.sort(key=lambda n: (n.lower() != "doc.kml", Path(n).name.lower() != "doc.kml", n))
            info = zf.getinfo(kmls[0])
            if info.file_size > MAX_KML_DECOMPRESSED_BYTES:
                raise ValueError("KMZ datoteka prelazi maksimalnu dopuštenu veličinu")
            with zf.open(info) as fp:
                xml_bytes = fp.read(MAX_KML_DECOMPRESSED_BYTES + 1)
            if len(xml_bytes) > MAX_KML_DECOMPRESSED_BYTES:
                raise ValueError("KMZ datoteka prelazi maksimalnu dopuštenu veličinu")
    else:
        xml_bytes = raw

    rt = _parse_xml_safe(xml_bytes.decode("utf-8-sig", errors="replace").strip())
    ignore_names = {"doc.kml", "tracks", "track"}
    doc_name: str | None = None
    for el in rt.iter():
        if ln(el.tag) == "name" and el.text and el.text.strip():
            cand = el.text.strip()
            if cand.lower() not in ignore_names:
                doc_name = cand
                break

    features = [el for el in rt.iter() if ln(el.tag) == "Placemark"]
    if not features:
        features = [rt]

    routes: list[tuple[list[tuple[float, float, float | None]], str | None]] = []
    for feat in features:
        f_name: str | None = None
        f_pts: list[tuple[float, float, float | None]] = []
        line_pieces: list[list[tuple[float, float, float | None]]] = []
        for el in feat.iter():
            t = ln(el.tag)
            if t == "name" and f_name is None and el.text and el.text.strip():
                cand = el.text.strip()
                if cand.lower() not in ignore_names:
                    f_name = cand
            elif t == "Track":
                for sub in el.iter():
                    if ln(sub.tag) == "coord" and sub.text:
                        sp = sub.text.strip().split()
                        if len(sp) >= 2:
                            try:
                                lo_f = float(sp[0])
                                la_f = float(sp[1])
                                ele = _finite_ele(float(sp[2])) if len(sp) >= 3 else None
                            except ValueError:
                                continue
                            if _valid_lat_lon(la_f, lo_f):
                                f_pts.append((la_f, lo_f, ele))
            elif t == "LineString":
                piece: list[tuple[float, float, float | None]] = []
                for sub in el.iter():
                    if ln(sub.tag) == "coordinates" and sub.text:
                        piece.extend(_parse_coord_pair_tokens(sub.text))
                if piece:
                    line_pieces.append(piece)
        if line_pieces:
            f_pts.extend(_chain_line_pieces(line_pieces))
        if len(f_pts) >= 2:
            routes.append((f_pts, f_name))

    if not routes:
        return [], doc_name
    if len(routes) > 1:
        raise ValueError(
            f"KML datoteka sadrži {len(routes)} različitih ruta/tragova. Učitaj pojedinačnu rutu."
        )
    return routes[0][0], (routes[0][1] or doc_name)


def parse_tcx_bytes(raw: bytes) -> tuple[list[tuple[float, float, float | None]], str | None]:
    rt = _parse_xml_safe(raw.decode("utf-8-sig", errors="replace").strip())
    pts: list[tuple[float, float, float | None]] = []
    preferred_name: str | None = None
    fallback_id: str | None = None
    for el in rt.iter():
        t = ln(el.tag)
        if t == "Name" and preferred_name is None and el.text and el.text.strip():
            preferred_name = el.text.strip()
        elif t == "Id" and fallback_id is None and el.text and el.text.strip():
            fallback_id = el.text.strip()
        elif t == "Trackpoint":
            la = lo = ele = None
            for ch in el:
                ct = ln(ch.tag)
                if ct == "AltitudeMeters" and ch.text:
                    try:
                        ele = _finite_ele(float(ch.text.strip()))
                    except ValueError:
                        pass
                elif ct == "Position":
                    for q in ch:
                        qt = ln(q.tag)
                        if qt == "LatitudeDegrees" and q.text:
                            try:
                                la = float(q.text.strip())
                            except ValueError:
                                pass
                        elif qt == "LongitudeDegrees" and q.text:
                            try:
                                lo = float(q.text.strip())
                            except ValueError:
                                pass
            if la is not None and lo is not None and _valid_lat_lon(la, lo):
                pts.append((la, lo, ele))
    return pts, (preferred_name or fallback_id)


def parse_fit_bytes(raw: bytes) -> tuple[list[tuple[float, float, float | None]], str | None]:
    if fitdecode is None:
        raise ValueError("FIT podrška nije instalirana na poslužitelju")
    pts: list[tuple[float, float, float | None]] = []
    name: str | None = None
    semi_to_deg = 180.0 / (2 ** 31)
    with fitdecode.FitReader(io.BytesIO(raw)) as fit:
        for frame in fit:
            if not isinstance(frame, fitdecode.FitDataMessage):
                continue
            if frame.name == "course" and frame.has_field("name"):
                v = frame.get_value("name")
                if isinstance(v, str) and v.strip():
                    name = v.strip()
            elif frame.name in ("record", "course_point"):
                if frame.has_field("position_lat") and frame.has_field("position_long"):
                    lat_s = frame.get_value("position_lat")
                    lon_s = frame.get_value("position_long")
                    if lat_s is None or lon_s is None:
                        continue
                    ele = None
                    if frame.has_field("enhanced_altitude"):
                        ele = frame.get_value("enhanced_altitude")
                    elif frame.has_field("altitude"):
                        ele = frame.get_value("altitude")
                    la_f = float(lat_s) * semi_to_deg
                    lo_f = float(lon_s) * semi_to_deg
                    if _valid_lat_lon(la_f, lo_f):
                        e_val = _finite_ele(float(ele)) if ele is not None else None
                        pts.append((la_f, lo_f, e_val))
    return pts, name


def to_gpx_bytes(name: str, pts: list[tuple[float, float, float | None]]) -> bytes:
    clean_name = _XML_CTRL_RE.sub("", name)
    esc = clean_name.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="Moje Rute PWA" xmlns="http://www.topografix.com/GPX/1/1">',
        "  <metadata>",
        f"    <name>{esc}</name>",
        "  </metadata>",
        "  <trk>",
        f"    <name>{esc}</name>",
        "    <trkseg>",
    ]
    for la, lo, ele in pts:
        if ele is not None and math.isfinite(ele):
            lines.append(f'      <trkpt lat="{la:.6f}" lon="{lo:.6f}"><ele>{ele:.1f}</ele></trkpt>')
        else:
            lines.append(f'      <trkpt lat="{la:.6f}" lon="{lo:.6f}"/>')
    lines += ["    </trkseg>", "  </trk>", "</gpx>", ""]
    return "\n".join(lines).encode("utf-8")


def build_course_payload(name: str, pts: list[tuple[float, float, float | None]], act_type_pk: int) -> dict[str, Any]:
    geo_pts: list[dict[str, Any]] = []
    cum_dist = 0.0
    gain = 0.0
    loss = 0.0
    prev_ele = _finite_ele(pts[0][2]) or 0.0
    min_la = max_la = pts[0][0]
    min_lo = max_lo = pts[0][1]

    for i, (la, lo, ele_raw) in enumerate(pts):
        ele = _finite_ele(ele_raw)
        if i > 0:
            cum_dist += hav((pts[i - 1][0], pts[i - 1][1]), (la, lo))
        e_val = round(ele, 2) if ele is not None else 0.0
        if ele is not None and i > 0:
            diff = ele - prev_ele
            if diff >= 2.0:
                gain += diff
                prev_ele = ele
            elif diff <= -2.0:
                loss += (-diff)
                prev_ele = ele
        min_la, max_la = min(min_la, la), max(max_la, la)
        min_lo, max_lo = min(min_lo, lo), max(max_lo, lo)
        geo_pts.append({
            "latitude": la,
            "longitude": lo,
            "elevation": e_val,
            "distance": round(cum_dist, 2),
        })

    return {
        "courseName": name,
        "description": "Preneseno iz Moje Rute PWA",
        "openStreetMap": False,
        "matchedToSegments": False,
        "rulePK": 2,
        "activityTypePk": act_type_pk,
        "distanceMeter": round(cum_dist, 2),
        "elevationGainMeter": round(gain, 2),
        "elevationLossMeter": round(loss, 2),
        "startPoint": geo_pts[0],
        "boundingBox": {
            "lowerLeft": {"latitude": min_la, "longitude": min_lo},
            "upperRight": {"latitude": max_la, "longitude": max_lo},
            "lowerLeftLatIsSet": True,
            "lowerLeftLongIsSet": True,
            "upperRightLatIsSet": True,
            "upperRightLongIsSet": True,
        },
        "coordinateSystem": "WGS84",
        "targetCoordinateSystem": "WGS84",
        "originalCoordinateSystem": "WGS84",
        "sourceTypeId": 3,
        "hasTurnDetectionDisabled": False,
        "geoPoints": geo_pts,
    }


class GarminPushError(RuntimeError):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def _sanitize_error_body(raw_text: str) -> str:
    txt = re.sub(r'"geoPoints"\s*:\s*\[(?:[^\]]*\]|[\s\S]*$)', '"geoPoints":"[redacted]"', raw_text or "")
    txt = re.sub(r'"coordinates"\s*:\s*\[[0-9.,\[\]\s-]*', '"coordinates":"[redacted]"', txt, flags=re.IGNORECASE)
    txt = re.sub(
        r'"(startPoint|boundingBox)"\s*:\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}?',
        r'"\1":"[redacted]"',
        txt,
    )
    txt = re.sub(
        r'"((?:lat|lon)[^"]*)"\s*:\s*(?:-?\d+(?:\.\d+)?|"-?\d+(?:\.\d+)?")',
        r'"\1":"[redacted]"',
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(r'Bearer\s+[A-Za-z0-9._~+/=-]+', 'Bearer [redacted]', txt, flags=re.IGNORECASE)
    txt = re.sub(
        r'"(access_token|refresh_token|authorization|token)"\s*:\s*"[^"]*"',
        r'"\1":"[redacted]"',
        txt,
        flags=re.IGNORECASE,
    )
    txt = re.sub(r"\s+", " ", txt).strip()
    return txt[:500]


def _extract_http_error_summary(exc: BaseException) -> tuple[int | None, str]:
    status_code: int | None = None
    body_text = ""
    for candidate in (exc, getattr(exc, "__cause__", None), getattr(exc, "__context__", None)):
        if candidate is None:
            continue
        resp = getattr(candidate, "response", None)
        if resp is not None:
            sc = getattr(resp, "status_code", None)
            if isinstance(sc, int):
                status_code = sc
            rt = getattr(resp, "text", None)
            if isinstance(rt, str) and rt.strip():
                body_text = rt
                break
    if status_code is None:
        m = re.search(r"\b(4\d\d|5\d\d)\b", str(exc))
        if m:
            status_code = int(m.group(1))
    detail = _sanitize_error_body(body_text or str(exc))
    return status_code, detail


def prepare_course_payload_from_import(
    imported: dict[str, Any],
    name: str,
    pts: list[tuple[float, float, float | None]],
    act_type_pk: int,
) -> dict[str, Any]:
    """Očisti None ključeve iz import_course odgovora i popuni obavezna polja za create_course."""
    fallback = build_course_payload(name, pts, act_type_pk)
    cleaned: dict[str, Any] = {k: v for k, v in imported.items() if v is not None}

    raw_geo = cleaned.get("geoPoints")
    clean_geo: list[dict[str, Any]] = []
    if isinstance(raw_geo, list) and raw_geo:
        for pt in raw_geo:
            if isinstance(pt, dict):
                clean_pt = {pk: pv for pk, pv in pt.items() if pv is not None}
                if clean_pt:
                    clean_geo.append(clean_pt)
    if not clean_geo:
        clean_geo = fallback["geoPoints"]

    last_dist = clean_geo[-1].get("distance") if isinstance(clean_geo[-1], dict) else None
    dist_meter = cleaned.get("distanceMeter")
    if dist_meter is None:
        dist_meter = round(float(last_dist), 2) if isinstance(last_dist, (int, float)) else fallback["distanceMeter"]

    cleaned["courseName"] = name
    cleaned["activityTypePk"] = act_type_pk
    cleaned["rulePK"] = cleaned.get("rulePK") or 2
    cleaned["distanceMeter"] = dist_meter
    cleaned.setdefault("elevationGainMeter", fallback["elevationGainMeter"])
    cleaned.setdefault("elevationLossMeter", fallback["elevationLossMeter"])
    cleaned.setdefault("description", fallback["description"])
    cleaned["startPoint"] = (
        {sk: sv for sk, sv in cleaned["startPoint"].items() if sv is not None}
        if isinstance(cleaned.get("startPoint"), dict)
        else dict(clean_geo[0])
    )
    cleaned.setdefault("boundingBox", fallback["boundingBox"])
    cleaned["coordinateSystem"] = cleaned.get("coordinateSystem") or "WGS84"
    cleaned.setdefault("targetCoordinateSystem", cleaned["coordinateSystem"])
    cleaned.setdefault("originalCoordinateSystem", cleaned["coordinateSystem"])
    cleaned["sourceTypeId"] = cleaned.get("sourceTypeId") or 3
    cleaned["geoPoints"] = clean_geo
    return cleaned


def push_to_garmin_connect(name: str, gpx_bytes: bytes, pts: list[tuple[float, float, float | None]], act_type: str) -> str:
    if Garmin is None:
        raise GarminPushError("network_error", "Garmin Connect biblioteka nije instalirana na poslužitelju")
    client = Garmin()
    try:
        client.login(tokenstore=str(TOKENSTORE))
    except Exception as exc:
        st, detail = _extract_http_error_summary(exc)
        print(f"[api] Garmin login greška (status={st}): {detail}", file=sys.stderr, flush=True)
        raise GarminPushError("network_error", "Garmin nedostupan / mrežna greška") from exc
    act_pk = ACTIVITY_TYPE_PKS.get(act_type, 5)

    cid = None
    with tempfile.NamedTemporaryFile(suffix=".gpx", delete=False) as tf:
        tf.write(gpx_bytes)
        tmp_path = Path(tf.name)
    try:
        try:
            res = client.import_course(str(tmp_path))
            if isinstance(res, dict):
                if res.get("courseId"):
                    cid = str(res["courseId"])
                elif res.get("geoPoints"):
                    payload_imp = prepare_course_payload_from_import(res, name, pts, act_pk)
                    saved = client.create_course(payload_imp)
                    if isinstance(saved, dict) and saved.get("courseId"):
                        cid = str(saved["courseId"])
        except Exception as exc1:
            st1, detail1 = _extract_http_error_summary(exc1)
            print(
                f"[api] Garmin import_course/create_course greška (status={st1}): {detail1}",
                file=sys.stderr,
                flush=True,
            )
            cid = None

        if not cid:
            payload = build_course_payload(name, pts, act_pk)
            try:
                saved = client.create_course(payload)
            except Exception as exc2:
                st2, detail2 = _extract_http_error_summary(exc2)
                print(
                    f"[api] Garmin fallback create_course greška (status={st2}): {detail2}",
                    file=sys.stderr,
                    flush=True,
                )
                if st2 is not None and 400 <= st2 < 500:
                    raise GarminPushError("rejected_400", f"Garmin je odbio rutu (HTTP {st2})") from exc2
                raise GarminPushError("network_error", "Garmin nedostupan / mrežna greška") from exc2
            if isinstance(saved, dict) and saved.get("courseId"):
                cid = str(saved["courseId"])
    finally:
        tmp_path.unlink(missing_ok=True)

    if not cid or not re.fullmatch(r"[A-Za-z0-9_-]+", cid):
        raise GarminPushError("network_error", "Garmin Connect je vratio neispravan courseId")

    COURSES_DIR.mkdir(parents=True, exist_ok=True)
    _atomic_write_bytes(COURSES_DIR / f"course_{cid}.gpx", gpx_bytes)
    try:
        raw_courses = client.get_courses()
        clist = (raw_courses.get("coursesForUser", raw_courses) if isinstance(raw_courses, dict) else raw_courses) or []
        _atomic_write_text(COURSES_DIR / "courses_index.json", json.dumps(clist, ensure_ascii=False, indent=2))
    except Exception:
        pass
    return cid


def _active_course_ids_from_index_or_garmin() -> set[str] | None:
    """Vrati skup aktivnih Garmin courseId-ova iz courses_index.json ili get_courses()."""
    idx_file = COURSES_DIR / "courses_index.json"
    if idx_file.is_file():
        try:
            items = json.loads(idx_file.read_text(encoding="utf-8"))
            if isinstance(items, list):
                return {str(c.get("courseId")) for c in items if isinstance(c, dict) and c.get("courseId") is not None}
        except Exception:
            pass
    if Garmin is not None and has_garmin_tokenstore():
        try:
            client = Garmin()
            client.login(tokenstore=str(TOKENSTORE))
            raw_courses = client.get_courses()
            clist = (raw_courses.get("coursesForUser", raw_courses) if isinstance(raw_courses, dict) else raw_courses) or []
            if isinstance(clist, list):
                _atomic_write_text(idx_file, json.dumps(clist, ensure_ascii=False, indent=2))
                return {str(c.get("courseId")) for c in clist if isinstance(c, dict) and c.get("courseId") is not None}
        except Exception:
            pass
    return None


def _find_duplicate_course_id(target_digest: bytes) -> str | None:
    """Vrati postojeći Garmin course_id iz courses_gpx/ ako je GPX identičan i Course je još aktivan."""
    if not COURSES_DIR.exists():
        return None
    active_ids: set[str] | None = None
    checked_active = False
    for cand in sorted(COURSES_DIR.glob("course_*.gpx")):
        if not cand.is_file():
            continue
        try:
            if hashlib.sha256(cand.read_bytes()).digest() != target_digest:
                continue
        except OSError:
            continue
        cid = cand.stem[7:]
        if not cid or not re.fullmatch(r"[A-Za-z0-9_-]+", cid):
            continue
        if not checked_active:
            active_ids = _active_course_ids_from_index_or_garmin()
            checked_active = True
        if active_ids is None or cid in active_ids:
            return cid
    return None


def _rollback_planned_write(
    created_gpx: Path | None,
    meta_file: Path,
    prev_meta_bytes: bytes | None,
    had_meta_file: bool,
) -> None:
    if created_gpx is not None:
        created_gpx.unlink(missing_ok=True)
        if prev_meta_bytes is not None:
            _atomic_write_bytes(meta_file, prev_meta_bytes)
        elif not had_meta_file:
            meta_file.unlink(missing_ok=True)


def _load_protected_course_ids() -> set[str]:
    """Vrati zaštićene Garmin course ID-ove (mtb_planning_course_ids); nečitljiva konfiguracija je greška, nikad prazan skup."""
    candidates: list[Path] = []
    env_cfg = os.environ.get("MOJE_RUTE_ROUTES_CONFIG", "").strip()
    if env_cfg:
        candidates.append(Path(env_cfg))
    candidates.append(BASE_DIR / "routes_config.json")
    candidates.append(Path(__file__).resolve().parent / "config" / "routes.local.json")
    cfg_path = next((p for p in candidates if p.is_file()), None)
    if cfg_path is None:
        return set()
    data = json.loads(cfg_path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("očekivan je JSON objekt")
    ids = data.get("mtb_planning_course_ids")
    if ids is None:
        return set()
    if not isinstance(ids, list):
        raise ValueError("mtb_planning_course_ids mora biti popis")
    return {str(x).strip() for x in ids}


def _gpx_has_points(raw: bytes) -> bool:
    return b"<trkpt" in raw or b"<rtept" in raw


def _garmin_course_client() -> Any:
    if Garmin is None:
        raise GarminPushError("network_error", "Garmin Connect biblioteka nije instalirana na poslužitelju")
    client = Garmin()
    try:
        client.login(tokenstore=str(TOKENSTORE))
    except Exception as exc:
        raise GarminPushError("auth_failed", f"Prijava na Garmin Connect nije uspjela: {exc}") from exc
    if not hasattr(client, "delete_course"):
        raise GarminPushError("network_error", "Instalirana verzija garminconnect ne podržava brisanje ruta")
    return client


def download_garmin_course(course_id: str) -> bytes:
    return _garmin_course_client().download_course(int(course_id), fmt="gpx")


def delete_garmin_course(course_id: str) -> None:
    """Obriši rutu na Garminu; ako je tamo više nema (404), cilj je već postignut."""
    client = _garmin_course_client()
    try:
        client.delete_course(int(course_id))
    except Exception as exc:
        status, _ = _extract_http_error_summary(exc)
        if status != 404:
            raise
        print(f"[api] course_{course_id} više ne postoji na Garminu (404), brišem samo lokalno", file=sys.stderr, flush=True)


def _rollback_planned_delete(
    gpx_path: Path,
    trashed_gpx: Path | None,
    meta_file: Path,
    prev_meta_bytes: bytes | None,
) -> None:
    if trashed_gpx is not None:
        os.replace(trashed_gpx, gpx_path)
    if prev_meta_bytes is not None:
        _atomic_write_bytes(meta_file, prev_meta_bytes)


def _load_overrides() -> dict[str, dict[str, Any]]:
    """Učitaj ručne izmjene; nečitljiva datoteka je greška, nikad prazan skup (prepisala bi ranije izmjene)."""
    if not OVERRIDES_FILE.exists():
        return {}
    overrides = json.loads(OVERRIDES_FILE.read_text(encoding="utf-8"))
    if not isinstance(overrides, dict):
        raise ValueError("očekivan je JSON objekt")
    return overrides


def _sync_timeout_seconds(incremental: bool, latest: bool, planned_only: bool) -> int:
    if latest or planned_only:
        raw = os.environ.get("MOJE_RUTE_SHORT_SYNC_TIMEOUT", "180").strip()
        default = 180
    else:
        raw = os.environ.get("MOJE_RUTE_SYNC_TIMEOUT", "900").strip()
        default = 900
    try:
        return max(30, int(raw or default))
    except ValueError:
        return default


def run_sync_script(
    incremental: bool = False,
    planned_only: bool = False,
    latest: bool = False,
    progress_cb: Any | None = None,
) -> dict[str, Any]:
    cmd = [str(SYNC_PY), str(SYNC_SCRIPT), "--base-dir", str(BASE_DIR)]
    if latest:
        cmd.append("--latest")
    elif planned_only:
        cmd.append("--planned-only")
    else:
        cmd.append("--incremental" if incremental else "--skip-download")
    env = dict(os.environ)
    env["MOJE_RUTE_LOCK_HELD"] = "1"
    timeout_s = _sync_timeout_seconds(incremental, latest, planned_only)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
        env=env,
    )
    out_lines: list[str] = []
    err_lines: list[str] = []

    def _consume_output() -> None:
        if proc.stdout is None:
            return
        for raw_line in proc.stdout:
            out_lines.append(raw_line)
            if progress_cb is not None:
                m_start = re.search(r"Preuzimanje\s+(\d+)\s+GPX datoteka", raw_line)
                if m_start:
                    progress_cb({"done": 0, "total": int(m_start.group(1)), "stage": "Preuzimanje GPX datoteka"})
                    continue
                m_prog = re.search(r"Napredak:\s*(\d+)/(\d+)", raw_line)
                if m_prog:
                    progress_cb({"done": int(m_prog.group(1)), "total": int(m_prog.group(2)), "stage": "Preuzimanje GPX datoteka"})
                    continue
                m_stage = re.search(r"\[stage\]\s*(.+)", raw_line)
                if m_stage:
                    progress_cb({"done": 0, "total": 0, "stage": m_stage.group(1).strip()})

    def _consume_stderr() -> None:
        if proc.stderr is None:
            return
        for raw_line in proc.stderr:
            err_lines.append(raw_line)

    reader = threading.Thread(target=_consume_output, daemon=True)
    err_reader = threading.Thread(target=_consume_stderr, daemon=True)
    reader.start()
    err_reader.start()
    try:
        rc = proc.wait(timeout=timeout_s)
    except subprocess.TimeoutExpired as exc:
        try:
            proc.kill()
        except Exception:
            pass
        reader.join(timeout=1.0)
        err_reader.join(timeout=1.0)
        raise RuntimeError(
            "Sync traje predugo (prvi puni sync). Pokreni ga jednokratno iz terminala: "
            "docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental "
            "(Docker) ili sudo -u garmin-map /opt/garmin-map/.venv/bin/python "
            "/opt/garmin-map/sync_garmin_map.py --base-dir /var/lib/garmin-map --incremental (systemd)."
        ) from exc
    reader.join(timeout=2.0)
    err_reader.join(timeout=2.0)
    if rc != 0:
        tail_err = "".join(err_lines[-10:]).strip()
        tail_out = "".join(out_lines[-5:]).strip()
        raise RuntimeError(tail_err or tail_out or f"sync exited {rc}")
    for raw_line in reversed(out_lines):
        s_line = raw_line.strip()
        if s_line.startswith("@@MOJE_RUTE_SUMMARY@@"):
            return json.loads(s_line[len("@@MOJE_RUTE_SUMMARY@@"):])
    txt = "".join(out_lines).strip()
    m = re.search(r"(?m)^\{", txt)
    if m:
        return json.loads(txt[m.start():])
    return {"status": "ok"}


_SYNC_STATUS_LOCK = threading.Lock()
_SYNC_JOB: dict[str, Any] = {
    "job_id": "",
    "status": "idle",
    "progress": {"done": 0, "total": 0, "stage": ""},
    "summary": None,
    "error": None,
}


def _get_sync_status_snapshot() -> dict[str, Any]:
    with _SYNC_STATUS_LOCK:
        return {
            "job_id": _SYNC_JOB["job_id"],
            "status": _SYNC_JOB["status"],
            "progress": dict(_SYNC_JOB["progress"]),
            "summary": _SYNC_JOB["summary"],
            "error": _SYNC_JOB["error"],
        }


def _call_sync_with_optional_progress(progress_cb: Any) -> dict[str, Any]:
    sig = inspect.signature(run_sync_script)
    if "progress_cb" in sig.parameters or any(
        p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
    ):
        return run_sync_script(incremental=True, progress_cb=progress_cb)
    return run_sync_script(incremental=True)


class ApiHandler(BaseHTTPRequestHandler):
    def setup(self) -> None:
        super().setup()
        try:
            self.connection.settimeout(30)
        except Exception:
            pass

    def _drain_small_body(self) -> None:
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if 0 < length <= 65536:
                self.rfile.read(length)
        except Exception:
            pass

    def _send_json(self, code: int, obj: dict[str, Any], extra_headers: list[tuple[str, str]] | None = None) -> None:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        if code >= 400:
            self.close_connection = True
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        if code >= 400:
            self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
        self.wfile.flush()

    def _send_no_content(self, extra_headers: list[tuple[str, str]] | None = None) -> None:
        self.send_response(204)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.flush()

    def log_message(self, fmt: str, *args: Any) -> None:
        return

    def _is_trusted_proxy_client(self) -> bool:
        trusted_flag = os.environ.get("MOJE_RUTE_TRUSTED_PROXY", "").strip() == "1"
        if not trusted_flag:
            return False
        client_ip = (self.client_address[0] if self.client_address else "").strip()
        return client_ip in ("127.0.0.1", "::1")

    def _effective_request_host(self) -> str:
        if self._is_trusted_proxy_client():
            xfh = (self.headers.get("X-Forwarded-Host") or "").split(",")[0].strip()
            if xfh:
                return xfh.lower()
        return (self.headers.get("Host") or "").split(",")[0].strip().lower()

    def _check_host(self) -> bool:
        try:
            allowed = get_allowed_hosts()
        except ValueError as exc:
            if self.command == "POST":
                self._drain_small_body()
            self._send_json(403, {"ok": False, "error": str(exc)})
            return False
        if "*" in allowed:
            return True
        req_hp = self._effective_request_host()
        if not _host_matches_allowed(req_hp, allowed, allow_bare_host=True):
            if self.command == "POST":
                self._drain_small_body()
            self._send_json(403, {"ok": False, "error": "Nedozvoljeni Host header"})
            return False
        return True

    def _allow_insecure_session_cookie(self) -> bool:
        if os.environ.get("MOJE_RUTE_SESSION_COOKIE_INSECURE", "").strip() != "1":
            return False
        req_host = _extract_hostname(self._effective_request_host())
        return req_host in _LOOPBACK_HOSTS

    def _has_token_header(self) -> bool:
        if self.headers.get("X-API-Token") is not None:
            return True
        auth_hdr = (self.headers.get("Authorization") or "").strip().lower()
        return auth_hdr == "bearer" or auth_hdr.startswith("bearer ")

    def _extract_token_from_headers(self) -> str:
        tok = (self.headers.get("X-API-Token") or "").strip()
        if not tok:
            auth_hdr = (self.headers.get("Authorization") or "").strip()
            if auth_hdr.lower().startswith("bearer "):
                tok = auth_hdr[7:].strip()
        return tok

    def _check_strict_origin(self) -> bool:
        sfs_raw = self.headers.get("Sec-Fetch-Site")
        origin_raw = self.headers.get("Origin")
        has_sfs = sfs_raw is not None
        has_origin = origin_raw is not None
        if not has_sfs and not has_origin:
            if self.command == "POST":
                self._drain_small_body()
            self._send_json(403, {"ok": False, "error": "Nedostaje Sec-Fetch-Site ili Origin zaglavlje"})
            return False
        if has_sfs:
            sfs = sfs_raw.strip().lower()
            if sfs != "same-origin":
                if self.command == "POST":
                    self._drain_small_body()
                self._send_json(403, {"ok": False, "error": "Blokiran cross-site zahtjev"})
                return False
        if has_origin:
            origin = origin_raw.strip()
            parsed_o = urllib.parse.urlsplit(origin)
            o_scheme = parsed_o.scheme.lower()
            o_netloc = parsed_o.netloc.lower()
            req_hp = self._effective_request_host()
            if o_scheme not in ("http", "https") or not o_netloc or "@" in o_netloc or not req_hp or o_netloc != req_hp:
                if self.command == "POST":
                    self._drain_small_body()
                self._send_json(403, {"ok": False, "error": "Neodgovarajući Origin zahtjeva"})
                return False
        return True

    def _check_auth(self) -> bool:
        expected = get_api_token()
        if INSECURE_NO_AUTH and not expected:
            return True
        if self._has_token_header():
            ok_tok, err_msg = validate_api_token(expected, insecure_no_auth=INSECURE_NO_AUTH)
            if not ok_tok:
                if self.command == "POST":
                    self._drain_small_body()
                self._send_json(401, {"ok": False, "error": err_msg})
                return False
            tok = self._extract_token_from_headers()
            if expected and tok and secrets.compare_digest(tok.encode("utf-8"), expected.encode("utf-8")):
                return True
            if self.command == "POST":
                self._drain_small_body()
            self._send_json(401, {"ok": False, "error": "Neautoriziran pristup"})
            return False
        ok_tok, err_msg = validate_api_token(expected, insecure_no_auth=INSECURE_NO_AUTH)
        if not ok_tok:
            if self.command == "POST":
                self._drain_small_body()
            self._send_json(401, {"ok": False, "error": err_msg})
            return False
        try:
            max_age_s = get_session_max_age_s()
        except ValueError:
            if self.command == "POST":
                self._drain_small_body()
            self._send_json(500, {"ok": False, "error": "Neispravna konfiguracija trajanja sesije"})
            return False
        candidates = _extract_session_cookies(self.headers.get_all("Cookie"))
        if any(verify_session_value(c, expected, max_age_s) for c in candidates):
            return self._check_strict_origin()
        if self.command == "POST":
            self._drain_small_body()
        self._send_json(401, {"ok": False, "error": "Neautoriziran pristup"})
        return False

    def _check_csrf(self, length: int) -> bool:
        sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        if sfs and sfs not in ("same-origin", "same-site", "none"):
            self._drain_small_body()
            self._send_json(403, {"ok": False, "error": "Blokiran cross-site zahtjev"})
            return False
        origin = (self.headers.get("Origin") or "").strip()
        if origin:
            o_host = urllib.parse.urlsplit(origin).netloc.lower()
            try:
                allowed = get_allowed_hosts()
            except ValueError as exc:
                self._drain_small_body()
                self._send_json(403, {"ok": False, "error": str(exc)})
                return False
            if not o_host or not _host_matches_allowed(o_host, allowed, allow_bare_host=False):
                self._drain_small_body()
                self._send_json(403, {"ok": False, "error": "Neodgovarajući Origin zahtjeva"})
                return False
        if length > 0:
            ctype = (self.headers.get("Content-Type") or "").lower()
            if "application/json" not in ctype:
                self._drain_small_body()
                self._send_json(415, {"ok": False, "error": "Očekivan Content-Type: application/json"})
                return False
        return True

    def do_GET(self) -> None:
        try:
            if not self._check_host():
                return
            if not self._check_auth():
                return
            parsed = urllib.parse.urlsplit(self.path)
            req_path = parsed.path
            if req_path == "/api/health":
                last_ts = 0.0
                for p in (TRACKS_JS_FILE, BASE_DIR / ".last_garmin_sync"):
                    try:
                        if p.is_file():
                            last_ts = max(last_ts, p.stat().st_mtime)
                    except OSError:
                        pass
                last_sync_at = dt.datetime.fromtimestamp(last_ts, tz=dt.timezone.utc).isoformat() if last_ts > 0 else ""
                self._send_json(200, {
                    "ok": True,
                    "garmin_connected": has_garmin_tokenstore(),
                    "last_sync_at": last_sync_at,
                    "features": ["upload", "sync", "sync_status", "sync_latest", "delete_planned", "update_activity", "track_telemetry", "session"],
                })
                return
            if req_path == "/api/sync-status":
                snap = _get_sync_status_snapshot()
                self._send_json(200, {"ok": True, **snap})
                return
            if req_path == "/api/track-telemetry":
                qs = urllib.parse.parse_qs(parsed.query)
                rid = (qs.get("id") or [""])[0].strip()
                if not rid:
                    self._send_json(400, {"ok": False, "error": "Nedostaje ID rute"})
                    return
                try:
                    tel = get_cached_track_telemetry(rid)
                except Exception as exc:
                    print(f"[api] Greška telemetrije ({rid}): {exc}", file=sys.stderr, flush=True)
                    self._send_json(500, {"ok": False, "error": "Greška obrade telemetrije"})
                    return
                if tel is None:
                    self._send_json(404, {"ok": False, "error": "Izvorni GPX nije pronađen"})
                    return
                self._send_json(200, {"ok": True, "id": rid, **tel})
                return
            self._send_json(404, {"ok": False, "error": "Not found"})
        except Exception as exc:
            print(f"[api] Neobrađena GET greška: {exc}", file=sys.stderr, flush=True)
            self._send_json(500, {"ok": False, "error": "Interna greška poslužitelja"})

    def _handle_session_create(self) -> None:
        expected = get_api_token()
        if INSECURE_NO_AUTH and not expected:
            self._drain_small_body()
            self._send_json(400, {"ok": False, "error": "Sesijski kolačić nije dostupan uz --insecure-no-auth bez postavljenog tokena"})
            return
        ok_tok, err_msg = validate_api_token(expected, insecure_no_auth=INSECURE_NO_AUTH)
        if not ok_tok:
            self._drain_small_body()
            self._send_json(401, {"ok": False, "error": err_msg})
            return
        if not self._has_token_header():
            self._drain_small_body()
            self._send_json(401, {"ok": False, "error": "Za otvaranje sesije obavezan je API token u zaglavlju"})
            return
        tok = self._extract_token_from_headers()
        if not tok or not secrets.compare_digest(tok.encode("utf-8"), expected.encode("utf-8")):
            self._drain_small_body()
            self._send_json(401, {"ok": False, "error": "Neautoriziran pristup"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length < 0:
                self._send_json(400, {"ok": False, "error": "Neispravan Content-Length"})
                return
            if not self._check_csrf(length):
                return
            if length > MAX_JSON_CONTROL_BYTES:
                self._send_json(413, {"ok": False, "error": "Zahtjev prelazi maksimalnu veličinu"})
                return
            if length > 0:
                body = json.loads(self.rfile.read(length).decode("utf-8"))
                if not isinstance(body, dict):
                    raise ValueError("JSON tijelo mora biti objekt")
        except Exception as exc:
            print(f"[api] Neispravan POST zahtjev (/api/session): {exc}", file=sys.stderr, flush=True)
            self._send_json(400, {"ok": False, "error": "Neispravan JSON zahtjev"})
            return
        allow_insecure = self._allow_insecure_session_cookie()
        origin = (self.headers.get("Origin") or "").strip()
        if origin and urllib.parse.urlsplit(origin).scheme.lower() == "http" and not allow_insecure:
            self._send_json(
                400,
                {"ok": False, "error": "Sesijski kolačić zahtijeva HTTPS; za lokalni rad postavi MOJE_RUTE_SESSION_COOKIE_INSECURE=1"},
            )
            return
        try:
            max_age_s = get_session_max_age_s()
        except ValueError as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})
            return
        expires_at = int(time.time()) + max_age_s
        cookie_val = _sign_session_value(expected, expires_at)
        cookie_hdr = _format_session_cookie(cookie_val, max_age_s, secure=not allow_insecure)
        self._send_json(200, {"ok": True, "expires_at": expires_at}, extra_headers=[("Set-Cookie", cookie_hdr)])

    def _handle_session_logout(self) -> None:
        if not self._check_strict_origin():
            return
        self._drain_small_body()
        allow_insecure = self._allow_insecure_session_cookie()
        cookie_hdr = _format_session_cookie("", 0, secure=not allow_insecure)
        self._send_no_content(extra_headers=[("Set-Cookie", cookie_hdr)])

    def do_POST(self) -> None:
        try:
            if not self._check_host():
                return
            req_path = urllib.parse.urlsplit(self.path).path
            if req_path == "/api/session":
                self._handle_session_create()
                return
            if req_path == "/api/session/logout":
                self._handle_session_logout()
                return
            if not self._check_auth():
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
                if length < 0:
                    self._send_json(400, {"ok": False, "error": "Neispravan Content-Length"})
                    return
                if not self._check_csrf(length):
                    return
                max_len = (MAX_UPLOAD_BYTES * 2) if req_path == "/api/upload-planned" else MAX_JSON_CONTROL_BYTES
                if length > max_len:
                    self._send_json(413, {"ok": False, "error": "Zahtjev prelazi maksimalnu veličinu"})
                    return
                body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
                if not isinstance(body, dict):
                    raise ValueError("JSON tijelo mora biti objekt")
            except Exception as exc:
                print(f"[api] Neispravan POST zahtjev ({req_path}): {exc}", file=sys.stderr, flush=True)
                self._send_json(400, {"ok": False, "error": "Neispravan JSON zahtjev"})
                return

            if req_path == "/api/upload-planned":
                self._handle_upload(body)
            elif req_path == "/api/sync-garmin":
                self._handle_sync()
            elif req_path == "/api/sync-latest":
                self._handle_sync_latest()
            elif req_path == "/api/delete-planned":
                self._handle_delete(body)
            elif req_path == "/api/update-activity":
                self._handle_update_activity(body)
            else:
                self._send_json(404, {"ok": False, "error": "Nepoznata ruta"})
        except SyncBusyError as exc:
            self._send_json(409, {"ok": False, "error": str(exc)})
        except Exception as exc:
            print(f"[api] Neobrađena POST greška: {exc}", file=sys.stderr, flush=True)
            self._send_json(500, {"ok": False, "error": "Interna greška poslužitelja"})

    def _handle_upload(self, body: dict[str, Any]) -> None:
        filename = Path(str(body.get("filename") or "ruta.gpx")).name
        b64 = str(body.get("data_b64") or "")
        custom_name = str(body.get("name") or "").strip()
        sync_garmin = bool(body.get("sync_garmin", True))
        act_type = str(body.get("activity_type") or "mountain_biking").strip()

        if len(custom_name) > 140:
            self._send_json(400, {"ok": False, "error": "Naziv rute smije imati najviše 140 znakova"})
            return
        if act_type not in ACTIVITY_TYPE_PKS:
            self._send_json(400, {"ok": False, "error": f"Nepodržan tip aktivnosti: {act_type}"})
            return

        if not b64:
            self._send_json(400, {"ok": False, "error": "Nema sadržaja datoteke"})
            return

        try:
            raw = base64.b64decode(b64, validate=True)
            if len(raw) > MAX_UPLOAD_BYTES:
                self._send_json(413, {"ok": False, "error": "Datoteka prelazi limit od 15 MB"})
                return
            ext = Path(filename).suffix.lower()
            part_starts: set[int] = set()
            if ext == ".gpx":
                track_index = body.get("track_index")
                track_indices = body.get("track_indices")
                merge_tracks = body.get("merge") is True
                gpx_tracks = parse_gpx_tracks(raw)
                if track_index is not None and track_indices is not None:
                    self._send_json(400, {"ok": False, "error": "Navedi ili track_index ili track_indices, ne oboje"})
                    return
                if track_indices is not None:
                    if (
                        not isinstance(track_indices, list)
                        or not track_indices
                        or any(not isinstance(i, int) or isinstance(i, bool) or not (0 <= i < len(gpx_tracks)) for i in track_indices)
                        or len(set(track_indices)) != len(track_indices)
                    ):
                        self._send_json(400, {"ok": False, "error": "Neispravan odabir ruta (track_indices)"})
                        return
                    if len(track_indices) == 1:
                        pts, parsed_name = gpx_tracks[track_indices[0]]
                    elif not merge_tracks:
                        self._send_json(400, {"ok": False, "error": "Za spajanje više ruta u jedan zapis postavi merge: true"})
                        return
                    else:
                        pts = []
                        for i in track_indices:
                            if pts:
                                part_starts.add(len(pts))
                            pts.extend(gpx_tracks[i][0])
                        parsed_name = gpx_tracks[track_indices[0]][1]
                elif track_index is not None:
                    if not isinstance(track_index, int) or isinstance(track_index, bool) or not (0 <= track_index < len(gpx_tracks)):
                        self._send_json(400, {"ok": False, "error": "Neispravan odabir rute (track_index)"})
                        return
                    pts, parsed_name = gpx_tracks[track_index]
                elif len(gpx_tracks) > 1:
                    track_opts = []
                    for idx, (tpts, tname) in enumerate(gpx_tracks):
                        tkm = round(
                            sum(hav((tpts[i][0], tpts[i][1]), (tpts[i + 1][0], tpts[i + 1][1])) for i in range(len(tpts) - 1)) / 1000.0,
                            2,
                        )
                        track_opts.append({
                            "index": idx,
                            "name": tname or f"Ruta #{idx + 1}",
                            "pts": len(tpts),
                            "km": tkm,
                            "start": [tpts[0][0], tpts[0][1]],
                            "end": [tpts[-1][0], tpts[-1][1]],
                        })
                    self._send_json(
                        400,
                        {
                            "ok": False,
                            "code": "multiple_tracks",
                            "error": f"GPX datoteka sadrži {len(gpx_tracks)} različitih ruta/tragova. Odaberi jednu ili više ruta za uvoz.",
                            "tracks": track_opts,
                        },
                    )
                    return
                elif len(gpx_tracks) == 1:
                    pts, parsed_name = gpx_tracks[0]
                else:
                    pts, parsed_name = [], None
            elif ext in (".kml", ".kmz"):
                pts, parsed_name = parse_kml_or_kmz_bytes(raw, ext == ".kmz")
            elif ext == ".tcx":
                pts, parsed_name = parse_tcx_bytes(raw)
            elif ext == ".fit":
                pts, parsed_name = parse_fit_bytes(raw)
            else:
                self._send_json(400, {"ok": False, "error": f"Nepodržan format: {ext} (podržani: .gpx, .kml, .kmz, .tcx, .fit)"})
                return
        except ValueError as exc:
            self._send_json(400, {"ok": False, "error": str(exc)})
            return
        except (ET.ParseError, zipfile.BadZipFile, binascii.Error) as exc:
            print(f"[api] Neispravna datoteka ({filename}): {exc}", file=sys.stderr, flush=True)
            self._send_json(400, {"ok": False, "error": "Neispravna ili oštećena datoteka"})
            return
        except Exception as exc:
            print(f"[api] Greška parsiranja ({filename}): {exc}", file=sys.stderr, flush=True)
            self._send_json(400, {"ok": False, "error": "Greška pri parsiranju datoteke"})
            return

        if len(pts) < 2:
            self._send_json(400, {"ok": False, "error": "Datoteka ne sadrži barem 2 GPS točke"})
            return

        route_name = custom_name or parsed_name or Path(filename).stem
        steps = [hav((pts[i - 1][0], pts[i - 1][1]), (pts[i][0], pts[i][1])) for i in range(1, len(pts))]
        # Razmak između spojenih ruta veći od 3 km nije dio rute (sync ih na karti ostavlja odvojene).
        km = round(sum(d for i, d in enumerate(steps, 1) if not (i in part_starts and d > 3000.0)) / 1000.0, 2)
        gpx_bytes = to_gpx_bytes(route_name, pts)
        target_digest = hashlib.sha256(gpx_bytes).digest()

        with acquire_sync_lock(timeout_s=2.0):
            garmin_cid = None
            garmin_err = None
            garmin_err_code = None
            warning_msg = None
            if sync_garmin:
                dup_cid = _find_duplicate_course_id(target_digest)
                if dup_cid:
                    garmin_cid = dup_cid
                    warning_msg = f"Identična ruta već postoji na Garmin Connectu (Course #{dup_cid})."
                elif not has_garmin_tokenstore():
                    garmin_err_code = "not_connected"
                    garmin_err = "Garmin nije povezan (pokreni --login)"
                else:
                    try:
                        garmin_cid = push_to_garmin_connect(route_name, gpx_bytes, pts, act_type)
                    except GarminPushError as exc:
                        print(f"[api] Garmin upload greška ({exc.code}): {exc}", file=sys.stderr, flush=True)
                        garmin_err_code = exc.code
                        garmin_err = str(exc)
                    except Exception as exc:
                        st, detail = _extract_http_error_summary(exc)
                        print(f"[api] Garmin upload greška (status={st}): {detail}", file=sys.stderr, flush=True)
                        if st is not None and 400 <= st < 500:
                            garmin_err_code = "rejected_400"
                            garmin_err = f"Garmin je odbio rutu (HTTP {st})"
                        else:
                            garmin_err_code = "network_error"
                            garmin_err = "Garmin nedostupan / mrežna greška"

            created_gpx: Path | None = None
            meta_file = PLANNED_DIR / "meta.json"
            prev_meta_bytes: bytes | None = None
            had_meta_file = False
            summary: dict[str, Any] | None = None
            try:
                if not garmin_cid:
                    PLANNED_DIR.mkdir(parents=True, exist_ok=True)
                    base_stem = safe_stem(route_name)
                    reused_stem = None
                    candidates = [PLANNED_DIR / f"{base_stem}.gpx", *sorted(PLANNED_DIR.glob(f"{base_stem}_*.gpx"))]
                    for cand in candidates:
                        if cand.is_file() and hashlib.sha256(cand.read_bytes()).digest() == target_digest:
                            reused_stem = cand.stem
                            break
                    if reused_stem:
                        stem = reused_stem
                    else:
                        stem = base_stem
                        suffix = 2
                        while (PLANNED_DIR / f"{stem}.gpx").exists():
                            stem = f"{base_stem}_{suffix}"
                            suffix += 1
                        had_meta_file = meta_file.exists()
                        if had_meta_file:
                            prev_meta_bytes = meta_file.read_bytes()
                        created_gpx = PLANNED_DIR / f"{stem}.gpx"
                        _atomic_write_bytes(created_gpx, gpx_bytes)
                        meta = json.loads(prev_meta_bytes.decode("utf-8")) if prev_meta_bytes is not None else {}
                        meta[stem] = {"n": route_name, "src": "Upload / Planirano"}
                        _atomic_write_text(meta_file, json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
                    new_id = f"plan_{stem}"
                else:
                    new_id = f"course_{garmin_cid}"

                summary = run_sync_script(planned_only=True)
            except Exception as exc:
                print(f"[api] Upload/sync greška: {exc}", file=sys.stderr, flush=True)
                if garmin_cid:
                    warning_msg = f"Spremljeno na Garmin (Course #{garmin_cid}), regeneracija karte nije uspjela, pokreni Sync"
                else:
                    _rollback_planned_write(created_gpx, meta_file, prev_meta_bytes, had_meta_file)
                    self._send_json(500, {"ok": False, "error": "Regeneracija karte nije uspjela; prijenos je poništen"})
                    return

        payload_out: dict[str, Any] = {
            "ok": True,
            "id": new_id,
            "name": route_name,
            "km": km,
            "pts": len(pts),
            "garmin_synced": bool(garmin_cid),
            "garmin_course_id": garmin_cid,
            "garmin_error": garmin_err,
            "garmin_error_code": garmin_err_code,
            "summary": summary,
        }
        if warning_msg:
            payload_out["warning"] = warning_msg
        self._send_json(200, payload_out)

    def _sync_without_garmin(self) -> None:
        summary: dict[str, Any] = {"total": 0, "planned_count": 0}
        with acquire_sync_lock(timeout_s=2.0):
            if PLANNED_DIR.exists() and any(PLANNED_DIR.glob("*.gpx")):
                try:
                    summary = run_sync_script(planned_only=True)
                except Exception as exc:
                    print(f"[api] Lokalni sync bez Garmina greška: {exc}", file=sys.stderr, flush=True)
                    self._send_json(500, {
                        "ok": False,
                        "garmin": "not_connected",
                        "error": "Lokalna regeneracija karte nije uspjela",
                    })
                    return
        self._send_json(200, {
            "ok": True,
            "garmin": "not_connected",
            "message": "Garmin nije povezan, pokreni --login",
            "summary": summary,
        })

    def _handle_sync(self) -> None:
        if not has_garmin_tokenstore():
            self._sync_without_garmin()
            return
        with _SYNC_STATUS_LOCK:
            if _SYNC_JOB["status"] == "running" and _SYNC_JOB["job_id"]:
                self._send_json(202, {
                    "ok": True,
                    "job_id": _SYNC_JOB["job_id"],
                    "status": "running",
                })
                return
            job_id = secrets.token_hex(8)
            _SYNC_JOB.update({
                "job_id": job_id,
                "status": "running",
                "progress": {"done": 0, "total": 0, "stage": "Pokretanje sinkronizacije"},
                "summary": None,
                "error": None,
            })

        def _update_progress(prog: dict[str, Any]) -> None:
            with _SYNC_STATUS_LOCK:
                if _SYNC_JOB["job_id"] == job_id and _SYNC_JOB["status"] == "running":
                    _SYNC_JOB["progress"] = prog

        def _worker() -> None:
            try:
                with acquire_sync_lock():
                    summary = _call_sync_with_optional_progress(_update_progress)
                with _SYNC_STATUS_LOCK:
                    if _SYNC_JOB["job_id"] == job_id:
                        _SYNC_JOB["status"] = "done"
                        _SYNC_JOB["summary"] = summary
                        _SYNC_JOB["error"] = None
            except Exception as exc:
                print(f"[api] Garmin sync greška: {exc}", file=sys.stderr, flush=True)
                err_msg = str(exc) if "Sync traje predugo" in str(exc) else "Sinkronizacija nije uspjela"
                with _SYNC_STATUS_LOCK:
                    if _SYNC_JOB["job_id"] == job_id:
                        _SYNC_JOB["status"] = "error"
                        _SYNC_JOB["error"] = err_msg

        threading.Thread(target=_worker, daemon=True).start()
        self._send_json(202, {"ok": True, "job_id": job_id, "status": "running"})

    def _handle_sync_latest(self) -> None:
        if not has_garmin_tokenstore():
            self._sync_without_garmin()
            return
        with acquire_sync_lock(timeout_s=2.0):
            try:
                summary = run_sync_script(latest=True)
                try:
                    (BASE_DIR / ".last_garmin_sync").write_text(str(int(time.time())), encoding="utf-8")
                except OSError:
                    pass
            except Exception as exc:
                print(f"[api] Garmin sync-latest greška: {exc}", file=sys.stderr, flush=True)
                self._send_json(500, {"ok": False, "error": "Dohvat zadnje aktivnosti nije uspio"})
                return
        self._send_json(200, {"ok": True, "summary": summary})

    def _handle_delete(self, body: dict[str, Any]) -> None:
        rid = str(body.get("id") or "")
        if rid.startswith("course_"):
            self._handle_delete_course(body, rid)
            return
        if not rid.startswith("plan_"):
            self._send_json(400, {"ok": False, "error": "Moguće je brisati samo lokalno uploadane planirane rute ili Garmin Connect rute"})
            return
        stem = rid[5:]
        if not re.match(r"^[a-zA-Z0-9čćžšđČĆŽŠĐ_-]+$", stem):
            self._send_json(400, {"ok": False, "error": "Neispravan ID"})
            return
        with acquire_sync_lock(timeout_s=2.0):
            gpx_path = PLANNED_DIR / f"{stem}.gpx"
            meta_file = PLANNED_DIR / "meta.json"
            trashed_gpx: Path | None = None
            prev_meta_bytes: bytes | None = None
            try:
                if gpx_path.exists():
                    # Preimenovanje umjesto brisanja: sync više ne vidi *.gpx, a sadržaj
                    # ostaje na disku i ako se proces prekine usred synca.
                    trash_path = gpx_path.with_name(f"{gpx_path.name}.deleted")
                    os.replace(gpx_path, trash_path)
                    trashed_gpx = trash_path
                if meta_file.exists():
                    meta_bytes = meta_file.read_bytes()
                    meta = json.loads(meta_bytes.decode("utf-8"))
                    if stem in meta:
                        del meta[stem]
                        prev_meta_bytes = meta_bytes
                        _atomic_write_text(meta_file, json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
                summary = run_sync_script(planned_only=True)
            except Exception as exc:
                print(f"[api] Sync nakon brisanja greška: {exc}", file=sys.stderr, flush=True)
                _rollback_planned_delete(gpx_path, trashed_gpx, meta_file, prev_meta_bytes)
                self._send_json(500, {"ok": False, "error": "Regeneracija karte nije uspjela; brisanje je poništeno"})
                return
            if trashed_gpx is not None:
                trashed_gpx.unlink(missing_ok=True)
        self._send_json(200, {"ok": True, "summary": summary})

    def _handle_delete_course(self, body: dict[str, Any], rid: str) -> None:
        cid = rid[7:]
        if not re.fullmatch(r"[1-9][0-9]{0,19}", cid):
            self._send_json(400, {"ok": False, "error": "Neispravan ID Garmin rute"})
            return
        if body.get("delete_garmin") is not True:
            self._send_json(400, {"ok": False, "error": "Za brisanje Garmin Connect rute potrebna je izričita potvrda (delete_garmin)"})
            return
        try:
            protected_ids = _load_protected_course_ids()
        except Exception as exc:
            print(f"[api] Zaštićene rute nisu pročitane iz konfiguracije: {exc}", file=sys.stderr, flush=True)
            self._send_json(500, {"ok": False, "error": "Konfiguracija ruta nije čitljiva pa se ne zna koje su rute zaštićene; ništa nije obrisano"})
            return
        if cid in protected_ids:
            self._send_json(403, {"ok": False, "error": "Ova je ruta zaštićena (mtb_planning_course_ids) i ne može se obrisati iz aplikacije"})
            return
        if Garmin is None or not has_garmin_tokenstore():
            self._send_json(503, {"ok": False, "garmin": "not_connected", "error": "Garmin Connect nije povezan"})
            return
        with acquire_sync_lock(timeout_s=2.0):
            gpx_path = COURSES_DIR / f"course_{cid}.gpx"
            trash_dir = COURSES_DIR / "trash"
            # Brisanje na Garminu je nepovratno: bez upotrebljive kopije ne briši ništa.
            try:
                raw_gpx = gpx_path.read_bytes() if gpx_path.is_file() else b""
                if not _gpx_has_points(raw_gpx):
                    raw_gpx = download_garmin_course(cid)
                if not _gpx_has_points(raw_gpx):
                    raise ValueError("GPX nema točaka")
                trash_dir.mkdir(parents=True, exist_ok=True)
                _atomic_write_bytes(trash_dir / f"course_{cid}.gpx", raw_gpx)
            except Exception as exc:
                print(f"[api] Backup course_{cid}.gpx nije uspio: {exc}", file=sys.stderr, flush=True)
                self._send_json(500, {"ok": False, "error": "Sigurnosna kopija rute nije uspjela; ništa nije obrisano"})
                return
            try:
                delete_garmin_course(cid)
            except Exception as exc:
                print(f"[api] Brisanje course_{cid} na Garminu nije uspjelo: {exc}", file=sys.stderr, flush=True)
                self._send_json(502, {"ok": False, "error": "Brisanje na Garmin Connectu nije uspjelo; lokalna ruta je sačuvana"})
                return
            idx_file = COURSES_DIR / "courses_index.json"
            if idx_file.is_file():
                try:
                    items = json.loads(idx_file.read_bytes().decode("utf-8"))
                    if isinstance(items, list):
                        filtered = [c for c in items if not (isinstance(c, dict) and str(c.get("courseId")) == cid)]
                        _atomic_write_text(idx_file, json.dumps(filtered, ensure_ascii=False, indent=2) + "\n")
                except Exception as exc:
                    print(f"[api] Ažuriranje courses_index.json za {cid} greška: {exc}", file=sys.stderr, flush=True)
            if gpx_path.is_file():
                gpx_path.unlink(missing_ok=True)
            try:
                summary = run_sync_script(planned_only=True)
            except Exception as exc:
                print(f"[api] Sync nakon brisanja course_{cid} greška: {exc}", file=sys.stderr, flush=True)
                self._send_json(500, {
                    "ok": False,
                    "garmin_deleted": True,
                    "error": "Ruta je obrisana na Garmin Connectu, ali lokalno osvježavanje karte nije uspjelo",
                })
                return
        self._send_json(200, {
            "ok": True,
            "garmin_deleted": True,
            "course_id": cid,
            "backup": f"courses_gpx/trash/course_{cid}.gpx",
            "summary": summary,
        })

    def _handle_update_activity(self, body: dict[str, Any]) -> None:
        rid = str(body.get("id") or "").strip()
        new_name = str(body.get("name") or "").strip()
        new_type = str(body.get("activity_type") or "").strip()
        sync_garmin = bool(body.get("sync_garmin", True))

        if not rid:
            self._send_json(400, {"ok": False, "error": "Nedostaje ID rute"})
            return
        if not new_name or len(new_name) > 140:
            self._send_json(400, {"ok": False, "error": "Naziv rute mora imati 1–140 znakova"})
            return
        if new_type and new_type not in ACTIVITY_TYPE_DTOS:
            self._send_json(400, {"ok": False, "error": f"Nepodržan tip aktivnosti: {new_type}"})
            return

        with acquire_sync_lock(timeout_s=2.0):
            if not TRACKS_JS_FILE.exists():
                self._send_json(500, {"ok": False, "error": "Podatkovna datoteka karte ne postoji"})
                return
            try:
                raw_js = TRACKS_JS_FILE.read_text(encoding="utf-8")
                payload = json.loads(raw_js[raw_js.index("{"):raw_js.rindex("}") + 1])
            except Exception as exc:
                print(f"[api] Greška čitanja tracks_data.js: {exc}", file=sys.stderr, flush=True)
                self._send_json(500, {"ok": False, "error": "Greška čitanja lokalne arhive ruta"})
                return

            target = None
            for item in payload.get("tracks", []):
                if str(item.get("id")) == rid:
                    target = item
                    break
            if target is None:
                for item in payload.get("planned", []):
                    if str(item.get("id")) == rid:
                        target = item
                        break
            if target is None:
                self._send_json(404, {"ok": False, "error": f"Ruta '{rid}' nije pronađena"})
                return

            # Prije Garmina: ako se ranije izmjene ne mogu pročitati, ne mijenjaj ništa nigdje.
            try:
                overrides = _load_overrides()
            except (OSError, ValueError) as exc:
                print(f"[api] Greška čitanja {OVERRIDES_FILE.name}: {exc}", file=sys.stderr, flush=True)
                self._send_json(500, {
                    "ok": False,
                    "error": f"Datoteka {OVERRIDES_FILE.name} je oštećena ili nečitljiva; izmjena nije spremljena",
                })
                return

            is_planned = target.get("c") == "planned"
            is_garmin_act = (not is_planned) and bool(re.fullmatch(r"\d+", rid))

            garmin_synced_act = False
            if is_garmin_act and sync_garmin and has_garmin_tokenstore():
                if Garmin is None:
                    self._send_json(502, {"ok": False, "error": "Garmin Connect biblioteka nije instalirana"})
                    return
                try:
                    client = Garmin()
                    client.login(tokenstore=str(TOKENSTORE))
                    if new_name != target.get("n"):
                        client.set_activity_name(rid, new_name)
                    if new_type and new_type != target.get("ty"):
                        tid, tkey, pid = ACTIVITY_TYPE_DTOS[new_type]
                        client.set_activity_type(rid, tid, tkey, pid)
                    garmin_synced_act = True
                except Exception as exc:
                    print(f"[api] Garmin Connect update greška ({rid}): {exc}", file=sys.stderr, flush=True)
                    self._send_json(502, {"ok": False, "error": "Greška komunikacije s Garmin Connectom"})
                    return

            target["n"] = new_name
            if not is_planned and new_type:
                target["ty"] = new_type
                target["c"] = classify_type_key(new_type, float(target.get("km") or 0.0))
            if not is_planned and "cm" in body and body.get("cm") is not None:
                target["cm"] = 1 if body.get("cm") else 0
                target["cm_src"] = "manual"

            ov_entry: dict[str, Any] = {"n": target["n"], "ty": target.get("ty"), "c": target.get("c")}
            if "cm" in target:
                ov_entry["cm"] = 1 if target.get("cm") else 0
                ov_entry["cm_src"] = target.get("cm_src") or "manual"
            overrides[rid] = ov_entry
            _atomic_write_text(OVERRIDES_FILE, json.dumps(overrides, ensure_ascii=False, indent=2) + "\n")

            if rid.startswith("plan_"):
                stem = rid[5:]
                meta_file = PLANNED_DIR / "meta.json"
                if meta_file.exists():
                    meta = json.loads(meta_file.read_text(encoding="utf-8"))
                    if stem in meta:
                        meta[stem]["n"] = new_name
                        _atomic_write_text(meta_file, json.dumps(meta, ensure_ascii=False, indent=2) + "\n")

            summary = payload.get("summary") or {}
            tracks_list = payload.get("tracks", [])
            for cat_key in COMPLETED_CATS:
                summary[cat_key] = sum(1 for x in tracks_list if x.get("c") == cat_key)
            summary["commute_count"] = sum(1 for x in tracks_list if x.get("cm"))
            summary["commute_km"] = round(sum(float(x.get("km") or 0.0) for x in tracks_list if x.get("cm")), 1)
            payload["summary"] = summary

            _atomic_write_text(
                TRACKS_JS_FILE,
                "window.GARMIN_MAP_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
                mode=get_data_file_mode(),
            )

        self._send_json(200, {
            "ok": True,
            "id": rid,
            "name": target["n"],
            "c": target["c"],
            "ty": target.get("ty"),
            "garmin_synced": garmin_synced_act,
            "summary": payload["summary"],
        })


_TELEMETRY_LOCK = threading.Lock()
_TELEMETRY_CACHE: OrderedDict[tuple[str, int], dict[str, Any]] = OrderedDict()
MAX_TELEMETRY_CACHE = 64


def _resolve_gpx_for_track_id(rid: str) -> Path | None:
    if not re.fullmatch(r"[A-Za-z0-9čćžšđČĆŽŠĐ_-]{1,80}", rid):
        return None
    cand: Path | None = None
    if rid.isdigit():
        cand = ARCHIVE_GPX_DIR / f"activity_{rid}.gpx"
    elif rid.startswith("extra_"):
        cand = EXTRA_DIR / f"{rid[6:]}.gpx"
    elif rid.startswith("plan_"):
        cand = PLANNED_DIR / f"{rid[5:]}.gpx"
    elif rid.startswith("course_"):
        cand = COURSES_DIR / f"{rid}.gpx"
    if cand is None or not cand.exists():
        return None
    try:
        resolved = cand.resolve()
        if not resolved.is_relative_to(BASE_DIR.resolve()):
            return None
        return resolved
    except Exception:
        return None


def extract_gpx_speed_profile(gpx_path: Path, buckets: int = 80) -> dict[str, Any]:
    """Izračunaj zaglađenu stvarnu brzinu (km/h) i distribuciju pulsa iz GPX zapisa."""
    raw_txt = gpx_path.read_text(encoding="utf-8-sig", errors="replace").strip()
    if not raw_txt:
        return {"has_time": False, "speeds": [], "has_hr": False, "hr_dist": []}
    rt = _parse_xml_safe(raw_txt)
    raw_pts: list[tuple[float, float, float | None, int | None]] = []
    for el in rt.iter():
        if ln(el.tag) in ("trkpt", "rtept"):
            la, lo = el.attrib.get("lat"), el.attrib.get("lon")
            if la is None or lo is None:
                continue
            try:
                la_f, lo_f = float(la), float(lo)
            except ValueError:
                continue
            if not _valid_lat_lon(la_f, lo_f):
                continue
            ts_val: float | None = None
            hr_val: int | None = None
            for sub in el.iter():
                tag_l = ln(sub.tag)
                if tag_l == "time" and ts_val is None and sub.text:
                    try:
                        ts_val = dt.datetime.fromisoformat(sub.text.strip().replace("Z", "+00:00")).timestamp()
                    except ValueError:
                        ts_val = None
                elif tag_l == "hr" and hr_val is None and sub.text:
                    try:
                        h_int = int(round(float(sub.text.strip())))
                        if 30 <= h_int <= 235:
                            hr_val = h_int
                    except ValueError:
                        pass
            raw_pts.append((la_f, lo_f, ts_val, hr_val))
    if len(raw_pts) < 3:
        return {"has_time": False, "speeds": [], "has_hr": False, "hr_dist": []}

    samples: list[tuple[float, float]] = []
    hr_hist: dict[int, float] = {}
    cum_km = 0.0
    for i in range(1, len(raw_pts)):
        la0, lo0, t0, hr0 = raw_pts[i - 1]
        la1, lo1, t1, hr1 = raw_pts[i]
        d_m = hav((la0, lo0), (la1, lo1))
        step_km = d_m / 1000.0
        mid_km = cum_km + step_km * 0.5
        cum_km += step_km
        if t0 is not None and t1 is not None:
            dt_s = t1 - t0
            if 0.5 <= dt_s <= 180.0:
                hb = hr1 if hr1 is not None else hr0
                if hb is not None:
                    hr_hist[hb] = hr_hist.get(hb, 0.0) + dt_s
            if 1.0 <= dt_s <= 180.0 and d_m >= 0.8:
                kmh = (d_m / 1000.0) / (dt_s / 3600.0)
                if 0.0 <= kmh <= 110.0:
                    samples.append((mid_km, kmh))

    hr_dist = [[bpm, round(sec, 1)] for bpm, sec in sorted(hr_hist.items())]
    if len(samples) < 3 or cum_km <= 0.01:
        return {"has_time": False, "speeds": [], "has_hr": bool(hr_dist), "hr_dist": hr_dist}

    half_win = max(0.08, cum_km / 36.0)
    out: list[float] = []
    lo_idx = 0
    for b in range(buckets):
        tgt = (b / max(1, buckets - 1)) * cum_km
        while lo_idx < len(samples) and samples[lo_idx][0] < tgt - half_win:
            lo_idx += 1
        acc = 0.0
        wsum = 0.0
        j = lo_idx
        while j < len(samples) and samples[j][0] <= tgt + half_win:
            w = 1.0 - abs(samples[j][0] - tgt) / (half_win * 1.15)
            acc += samples[j][1] * max(0.1, w)
            wsum += max(0.1, w)
            j += 1
        if wsum > 0:
            out.append(round(acc / wsum, 1))
        else:
            nearest = min(samples, key=lambda s: abs(s[0] - tgt))
            out.append(round(nearest[1], 1))

    # Vrsna brzina (3-tockovni klizni prosjek da se filtriraju pojedinacni GPS skokovi)
    peak_km = samples[0][0]
    peak_kmh = samples[0][1]
    if len(samples) >= 3:
        best_tri = -1.0
        for i in range(1, len(samples) - 1):
            tri = (samples[i - 1][1] + samples[i][1] + samples[i + 1][1]) / 3.0
            if tri > best_tri:
                best_tri = tri
                peak_kmh = tri
                peak_km = samples[i][0]
    else:
        peak_km, peak_kmh = max(samples, key=lambda s: s[1])

    return {
        "has_time": True,
        "speeds": out,
        "total_km": round(cum_km, 2),
        "peak_speed": {
            "kmh": round(peak_kmh, 1),
            "frac": round(max(0.0, min(1.0, peak_km / cum_km)), 4),
        },
        "has_hr": bool(hr_dist),
        "hr_dist": hr_dist,
    }


def get_cached_track_telemetry(rid: str) -> dict[str, Any] | None:
    gpx_path = _resolve_gpx_for_track_id(rid)
    if gpx_path is None:
        return None
    mtime_ns = gpx_path.stat().st_mtime_ns
    key = (str(gpx_path), mtime_ns)
    with _TELEMETRY_LOCK:
        cached = _TELEMETRY_CACHE.get(key)
        if cached is not None:
            _TELEMETRY_CACHE.move_to_end(key)
            return cached
    data = extract_gpx_speed_profile(gpx_path)
    with _TELEMETRY_LOCK:
        _TELEMETRY_CACHE[key] = data
        _TELEMETRY_CACHE.move_to_end(key)
        while len(_TELEMETRY_CACHE) > MAX_TELEMETRY_CACHE:
            _TELEMETRY_CACHE.popitem(last=False)
    return data


class HardenedHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32
    allow_reuse_address = True


def check_writable_dirs(base_dir: Path) -> tuple[bool, str]:
    """Provjeri prava pisanja za baznu mapu, www/ i planned_gpx/ pri pokretanju."""
    uid = os.getuid() if hasattr(os, "getuid") else "?"
    targets = [base_dir, base_dir / "www", base_dir / "planned_gpx"]
    for d in targets:
        try:
            d.mkdir(parents=True, exist_ok=True)
            if hasattr(os, "geteuid") and not os.access(d, os.W_OK | os.X_OK):
                raise PermissionError(f"Nema W_OK/X_OK za {d}")
            probe = d / f".write_probe.{os.getpid()}.{threading.get_ident()}"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink(missing_ok=True)
        except OSError as exc:
            return False, (
                f"Nema prava pisanja u {d} (uid={uid}: {exc}). "
                f"Za Docker pokreni: mkdir -p data/www && sudo chown -R 10001:10001 data && "
                f"sudo chown 10001:101 data/www && sudo chmod 751 data && sudo chmod 2750 data/www"
            )
    return True, ""


def _get_or_create_telemetry_instance_id(base_dir: Path) -> str:
    id_file = base_dir / ".telemetry_instance_id"
    try:
        if id_file.exists():
            val = id_file.read_text(encoding="utf-8").strip()
            if re.fullmatch(r"inst_[a-f0-9]{12}", val):
                return val
    except OSError:
        pass
    new_id = "inst_" + secrets.token_hex(6)
    try:
        id_file.write_text(new_id + "\n", encoding="utf-8")
        if hasattr(os, "chmod"):
            os.chmod(id_file, 0o600)
    except OSError:
        pass
    return new_id


def _send_selfhosted_heartbeat_once(base_dir: Path) -> bool:
    if os.environ.get("MOJE_RUTE_TELEMETRY_PING", "").strip() != "1":
        return False
    ver_file = Path(__file__).resolve().parent / "VERSION"
    ver = "unknown"
    try:
        if ver_file.exists():
            v = ver_file.read_text(encoding="utf-8").strip()
            if re.fullmatch(r"\d+\.\d+\.\d+", v):
                ver = v
    except OSError:
        pass
    payload = json.dumps({
        "event": "selfhosted_heartbeat",
        "lang": "hr",
        "path": "/self-hosted/",
        "target": ver,
        "device": "server",
        "uid": _get_or_create_telemetry_instance_id(base_dir),
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://moje-rute-analytics.moje-rute.workers.dev/event",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5):
            return True
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def _start_selfhosted_telemetry_thread(base_dir: Path) -> None:
    if os.environ.get("MOJE_RUTE_TELEMETRY_PING", "").strip() != "1":
        return

    def _loop() -> None:
        while True:
            _send_selfhosted_heartbeat_once(base_dir)
            time.sleep(86400)

    t = threading.Thread(target=_loop, daemon=True, name="telemetry-ping")
    t.start()


def main() -> int:
    global INSECURE_NO_AUTH, BIND_HOST
    if hasattr(os, "umask"):
        os.umask(0o027)
    parser = argparse.ArgumentParser(description="Moje Rute API poslužitelj")
    parser.add_argument("--host", default=os.environ.get("MOJE_RUTE_API_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("MOJE_RUTE_API_PORT", "8089")))
    parser.add_argument("--base-dir", type=Path, default=None)
    parser.add_argument("--insecure-no-auth", action="store_true", help="Iskljuci obavezan API token (samo za lokalni razvoj)")
    args = parser.parse_args()
    if args.base_dir is not None:
        configure_paths(args.base_dir)
    INSECURE_NO_AUTH = bool(args.insecure_no_auth)
    BIND_HOST = args.host
    ok_tok, err_msg = validate_api_token(get_api_token(), insecure_no_auth=INSECURE_NO_AUTH, bind_host=args.host)
    if not ok_tok:
        print(f"[api] GREŠKA: {err_msg}", file=sys.stderr, flush=True)
        return 2
    ok_hosts, host_err = validate_allowed_hosts(insecure_no_auth=INSECURE_NO_AUTH)
    if not ok_hosts:
        print(f"[api] GREŠKA: {host_err}", file=sys.stderr, flush=True)
        return 2
    ok_sess, _, sess_err = validate_session_hours()
    if not ok_sess:
        print(f"[api] GREŠKA: {sess_err}", file=sys.stderr, flush=True)
        return 2
    ok_wr, wr_msg = check_writable_dirs(BASE_DIR)
    if not ok_wr:
        print(f"[api] GREŠKA: {wr_msg}", file=sys.stderr, flush=True)
        return 2
    if INSECURE_NO_AUTH:
        print("[api] UPOZORENJE: pokrenuto uz --insecure-no-auth (API autentifikacija iskljucena).", file=sys.stderr, flush=True)
    _start_selfhosted_telemetry_thread(BASE_DIR)
    srv = HardenedHTTPServer((args.host, args.port), ApiHandler)
    print(f"Garmin Map API listening on {args.host}:{args.port} (base={BASE_DIR})", flush=True)
    srv.serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
