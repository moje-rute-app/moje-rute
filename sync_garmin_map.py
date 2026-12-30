#!/usr/bin/env python3
"""Sync svih biciklističkih i pješačkih/hiking GPX ruta u punoj rezoluciji za Garmin Map."""

from __future__ import annotations

import argparse
import datetime as dt
import getpass
import hashlib
import json
import math
import os
import re
import struct
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zlib
from concurrent.futures import ThreadPoolExecutor, as_completed
from contextlib import contextmanager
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
    from garminconnect import Garmin
except ImportError:  # pragma: no cover - test/CI bez Garmin biblioteke
    Garmin = None  # type: ignore[assignment]

BIKE_ROAD_TYPES = {"road_biking", "virtual_ride"}
BIKE_GRAVEL_TYPES = {"gravel_cycling", "cyclocross"}
BIKE_MTB_TYPES = {"mountain_biking", "e_bike_mountain"}
BIKE_RIDE_TYPES = {"cycling", "biking", "e_bike_fitness"}
BIKE_ALL_CATS = ("bike_road", "bike_gravel", "bike_mtb", "bike_ride")
COMPLETED_CATS = ("bike_road", "bike_gravel", "bike_mtb", "bike_ride", "hike", "walk")
HIKE_TYPES = {"hiking", "mountaineering"}
WALK_TYPES = {"walking", "casual_walking"}

# Opcionalna osobna konfiguracija ruta ucitava se iz routes_config.json / config/routes.local.json
FORCE_INCLUDE_IDS: dict[str, str] = {}
KNOWN_ROUTES: list[tuple[str, str]] = []
MTB_PLANNING_COURSE_IDS: set[str] = set()
SKIP_COURSE_SUBSTRINGS: tuple[str, ...] = ()
START_SPLICE_FIXES: dict[str, dict[str, Any]] = {}
# id aktivnosti -> broj početnih segmenata koji se zadržavaju (sve iza prvog/N-tog prekida se briše)
KEEP_SEGMENTS: dict[str, int] = {}
SKIP_GAP_ROUTING_IDS: set[str] = set()
BRIDGE_GAP_OVERRIDES: dict[str, float] = {}
PRIVACY_ZONES: list[dict[str, float]] = []
COMMUTE_PLACES: list[dict[str, Any]] = []


def get_data_file_mode() -> int:
    raw = os.environ.get("MOJE_RUTE_DATA_FILE_MODE", "0640").strip()
    try:
        return int(raw, 8)
    except ValueError:
        return 0o640


def ensure_secure_tokenstore(tokenstore: Path) -> None:
    """Osiguraj restriktivne dozvole (0700/0600) na Garmin OAuth spremniku."""
    if os.name == "nt" or not tokenstore.exists():
        return
    try:
        st_mode = tokenstore.stat().st_mode & 0o777
        if st_mode & 0o077:
            os.chmod(tokenstore, 0o700)
        for child in tokenstore.iterdir():
            if child.is_file():
                cm = child.stat().st_mode & 0o777
                if cm & 0o077:
                    os.chmod(child, 0o600)
    except Exception as exc:
        print(f"[upozorenje] Nije moguce stegnuti dozvole za {tokenstore}: {exc}", file=sys.stderr, flush=True)


def has_garmin_tokenstore(tokenstore: Path) -> bool:
    return tokenstore.is_dir() and any(tokenstore.iterdir())


def interactive_garmin_login(base: Path) -> int:
    """Interaktivna jednokratna prijava na Garmin Connect i sigurno spremanje tokena u .garminconnect/."""
    if Garmin is None:
        print("[login] GREŠKA: garminconnect biblioteka nije instalirana.", file=sys.stderr, flush=True)
        return 2
    tokenstore = base / ".garminconnect"
    tokenstore.mkdir(parents=True, exist_ok=True)
    if os.name != "nt":
        os.chmod(tokenstore, 0o700)
    email = input("Garmin Connect e-mail: ").strip()
    password = getpass.getpass("Garmin Connect lozinka: ")
    if not email or not password:
        print("[login] GREŠKA: E-mail i lozinka su obavezni.", file=sys.stderr, flush=True)
        return 2
    try:
        client = Garmin(
            email=email,
            password=password,
            prompt_mfa=lambda: input("Garmin MFA kod (ostavi prazno ako nije potreban): ").strip(),
        )
        client.login(tokenstore=str(tokenstore))
    finally:
        password = ""
    ensure_secure_tokenstore(tokenstore)
    print(f"Garmin Connect prijava uspjesna. Tokeni spremljeni u {tokenstore} (0700).")
    return 0


def _effective_privacy_zones() -> list[dict[str, float]]:
    merged: list[dict[str, float]] = [dict(z) for z in PRIVACY_ZONES]
    for pl in COMMUTE_PLACES:
        lat, lon = float(pl["lat"]), float(pl["lon"])
        rad = max(50.0, float(pl.get("radius_m") or 300.0))
        matched = next((z for z in merged if dist_m((lat, lon), (z["lat"], z["lon"])) <= 10.0), None)
        if matched is not None:
            matched["radius_m"] = max(matched["radius_m"], rad)
        else:
            merged.append({"lat": lat, "lon": lon, "radius_m": rad})
    return merged


def apply_privacy_zones_to_segments(
    segs: list[list[tuple[float, float]]],
    zones: list[dict[str, float]] | None = None,
) -> list[list[tuple[float, float]]]:
    """Odrezi pocetak i kraj trase unutar konfiguriranih privacy zona (npr. kucna adresa i commute_places)."""
    z_list = _effective_privacy_zones() if zones is None else zones
    if not z_list or not segs:
        return segs

    def _in_zone(pt: tuple[float, float]) -> bool:
        return any(dist_m(pt, (z["lat"], z["lon"])) <= z["radius_m"] for z in z_list)

    trimmed = [list(seg) for seg in segs if seg]
    while trimmed:
        first = trimmed[0]
        idx = 0
        while idx < len(first) and _in_zone(first[idx]):
            idx += 1
        if idx >= len(first):
            trimmed.pop(0)
            continue
        if idx > 0:
            trimmed[0] = first[idx:]
        break

    while trimmed:
        last = trimmed[-1]
        end_idx = len(last)
        while end_idx > 0 and _in_zone(last[end_idx - 1]):
            end_idx -= 1
        if end_idx <= 0:
            trimmed.pop()
            continue
        if end_idx < len(last):
            trimmed[-1] = last[:end_idx]
        break

    return [seg for seg in trimmed if len(seg) >= 2]


def load_routes_config(base: Path) -> None:
    """Učitaj osobnu konfiguraciju ruta iz vanjske JSON datoteke ako postoji."""
    global FORCE_INCLUDE_IDS, KNOWN_ROUTES, MTB_PLANNING_COURSE_IDS, SKIP_COURSE_SUBSTRINGS, START_SPLICE_FIXES, KEEP_SEGMENTS, SKIP_GAP_ROUTING_IDS, BRIDGE_GAP_OVERRIDES, PRIVACY_ZONES, COMMUTE_PLACES
    candidates: list[Path] = []
    env_cfg = os.environ.get("MOJE_RUTE_ROUTES_CONFIG", "").strip()
    if env_cfg:
        candidates.append(Path(env_cfg))
    candidates.append(base / "routes_config.json")
    candidates.append(Path(__file__).resolve().parent / "config" / "routes.local.json")

    cfg_path = next((p for p in candidates if p.exists()), None)
    if cfg_path is None:
        FORCE_INCLUDE_IDS = {}
        KNOWN_ROUTES = []
        MTB_PLANNING_COURSE_IDS = set()
        SKIP_COURSE_SUBSTRINGS = ()
        START_SPLICE_FIXES = {}
        KEEP_SEGMENTS = {}
        SKIP_GAP_ROUTING_IDS = set()
        BRIDGE_GAP_OVERRIDES = {}
        PRIVACY_ZONES = []
        COMMUTE_PLACES = []
        return

    data = json.loads(cfg_path.read_text(encoding="utf-8"))
    FORCE_INCLUDE_IDS = {str(k): str(v) for k, v in (data.get("force_include_ids") or {}).items()}
    KNOWN_ROUTES = [
        (str(pair[0]).lower(), str(pair[1]))
        for pair in (data.get("known_routes") or [])
        if isinstance(pair, (list, tuple)) and len(pair) >= 2
    ]
    MTB_PLANNING_COURSE_IDS = {str(x) for x in (data.get("mtb_planning_course_ids") or [])}
    SKIP_COURSE_SUBSTRINGS = tuple(str(x).lower() for x in (data.get("skip_course_substrings") or []))
    START_SPLICE_FIXES = {
        str(k): dict(v)
        for k, v in (data.get("start_splice_fixes") or {}).items()
        if isinstance(v, dict)
    }
    KEEP_SEGMENTS = {
        str(k): int(v)
        for k, v in (data.get("keep_segments") or {}).items()
        if isinstance(v, (int, float)) and int(v) >= 1
    }
    SKIP_GAP_ROUTING_IDS = {str(x) for x in (data.get("skip_gap_routing_ids") or [])}
    BRIDGE_GAP_OVERRIDES = {
        str(k): float(v)
        for k, v in (data.get("bridge_gap_overrides") or {}).items()
        if isinstance(v, (int, float)) and float(v) > 0
    }
    raw_zones = data.get("privacy_zones") or []
    PRIVACY_ZONES = [
        {"lat": float(z["lat"]), "lon": float(z["lon"]), "radius_m": max(50.0, float(z.get("radius_m") or 400.0))}
        for z in raw_zones
        if isinstance(z, dict) and z.get("lat") is not None and z.get("lon") is not None
    ]
    raw_places = data.get("commute_places") or []
    COMMUTE_PLACES = [
        {
            "name": str(pl.get("name") or f"Mjesto {idx + 1}"),
            "lat": float(pl["lat"]),
            "lon": float(pl["lon"]),
            "radius_m": max(50.0, float(pl.get("radius_m") or 300.0)),
        }
        for idx, pl in enumerate(raw_places)
        if isinstance(pl, dict) and pl.get("lat") is not None and pl.get("lon") is not None
    ]


def classify_activity(type_key: str | None, km: float = 0.0) -> str | None:
    t = (type_key or "").lower().strip()
    if t in BIKE_ROAD_TYPES:
        return "bike_road"
    if t in BIKE_GRAVEL_TYPES:
        return "bike_gravel"
    if t in BIKE_MTB_TYPES:
        return "bike_mtb"
    if t in BIKE_RIDE_TYPES:
        return "bike_ride"
    if t in HIKE_TYPES:
        return "hike"
    if t in WALK_TYPES:
        return "walk"
    return None


def normalize_category(
    c: str | None,
    ty: str | None = "",
    cm: Any = None,
    cm_src: str | None = None,
) -> tuple[str, int]:
    c_str = (c or "").strip()
    ty_low = (ty or "").strip().lower()
    cm_val = 1 if (cm_src in ("manual", "places") and cm) else 0
    if c_str == "bike_commute":
        mapped = classify_activity(ty_low)
        cat = mapped if mapped in BIKE_ALL_CATS else "bike_ride"
        return cat, cm_val
    if c_str == "bike_mtb":
        if ty_low in BIKE_ROAD_TYPES:
            return "bike_road", cm_val
        if ty_low in BIKE_GRAVEL_TYPES:
            return "bike_gravel", cm_val
        if ty_low in BIKE_RIDE_TYPES:
            return "bike_ride", cm_val
        return "bike_mtb", cm_val
    if c_str in COMPLETED_CATS:
        return c_str, cm_val
    mapped = classify_activity(ty_low)
    return (mapped or "bike_ride"), cm_val


def _reclassify_catalog_item(item: dict[str, Any]) -> str:
    cls = classify_activity(item.get("ty"))
    if cls:
        return cls
    old_c = str(item.get("c") or "").strip()
    if old_c in ("hike", "walk"):
        return old_c
    return "bike_ride"


def compute_auto_commute(pts: list[tuple[float, float]], places: list[dict[str, Any]] | None = None) -> int:
    pl_list = COMMUTE_PLACES if places is None else places
    if len(pl_list) < 2 or len(pts) < 2:
        return 0
    start_pt = pts[0]
    end_pt = pts[-1]
    start_idx = next(
        (i for i, pl in enumerate(pl_list) if dist_m(start_pt, (float(pl["lat"]), float(pl["lon"]))) <= float(pl.get("radius_m") or 300.0)),
        None,
    )
    if start_idx is None:
        return 0
    end_idx = next(
        (i for i, pl in enumerate(pl_list) if dist_m(end_pt, (float(pl["lat"]), float(pl["lon"]))) <= float(pl.get("radius_m") or 300.0)),
        None,
    )
    if end_idx is None or end_idx == start_idx:
        return 0
    return 1


def local_name(tag: str) -> str:
    return tag.split("}", 1)[-1] if "}" in tag else tag


def dist_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1 = math.radians(a[0]), math.radians(a[1])
    la2, lo2 = math.radians(b[0]), math.radians(b[1])
    dlat, dlon = la2 - la1, lo2 - lo1
    h = math.sin(dlat / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlon / 2) ** 2
    return 6371000.0 * 2.0 * math.atan2(math.sqrt(h), math.sqrt(max(0.0, 1.0 - h)))


# Razmak (m) do kojeg se segmenti nakon splita ponovno spajaju ravnom linijom (GPS dropout,
# kratka pauza snimanja). Veći skokovi ostaju odvojeni segmenti (stvarni teleport / prijevoz).
BRIDGE_GAP_M = 2200.0
# Segment kraći od ovoga (m) između dva bliska kraja smatra se lažnim GPS "otokom".
ISLAND_MAX_M = 300.0


def clean_and_split_segments(
    pts: list[tuple[float, float]], max_jump_m: float = 350.0, bridge_m: float = BRIDGE_GAP_M
) -> list[list[tuple[float, float]]]:
    """Uklanja V-spike šilje, razdvaja na skokovima > max_jump_m, izbacuje fragmente < 3 točke
    i zatim premošćuje kratke GPS prekide (<= bridge_m) da ruta ne bude rascjepkana."""
    if len(pts) < 2:
        return [pts] if pts else []

    cleaned: list[tuple[float, float]] = [pts[0]]
    i = 1
    n = len(pts)
    while i < n:
        prev = cleaned[-1]
        if dist_m(prev, pts[i]) > 250.0:
            if i + 1 < n and dist_m(prev, pts[i + 1]) < 150.0:
                i += 1
                continue
            if i + 2 < n and dist_m(prev, pts[i + 2]) < 150.0:
                i += 2
                continue
        cleaned.append(pts[i])
        i += 1

    segments: list[list[tuple[float, float]]] = [[cleaned[0]]]
    for pt in cleaned[1:]:
        if dist_m(segments[-1][-1], pt) > max_jump_m:
            segments.append([pt])
        else:
            segments[-1].append(pt)

    filtered = [seg for seg in segments if len(seg) >= 3]
    if filtered:
        return bridge_segment_gaps(filtered, bridge_m)
    ge2 = [seg for seg in segments if len(seg) >= 2]
    if ge2:
        return [max(ge2, key=len)]
    return [cleaned] if len(cleaned) >= 2 else []


def _seg_len_m(seg: list[tuple[float, float]]) -> float:
    return sum(dist_m(seg[k], seg[k + 1]) for k in range(len(seg) - 1))


def bridge_segment_gaps(
    segs: list[list[tuple[float, float]]], bridge_m: float = BRIDGE_GAP_M
) -> list[list[tuple[float, float]]]:
    """Ponovno spaja segmente razdvojene kratkim GPS prekidom.

    Split na > max_jump_m služi za stvarne teleporte (pauza + prijevoz autom, lažni GPS fix),
    ali gubitak signala u šumi/kanjonu ili kratka pauza snimanja na stazi također daje skok
    od par stotina metara. Takve rupe Garmin Connect crta kao ravnu liniju, pa to radimo i mi:
      1. kratki "otok" (< ISLAND_MAX_M puta) između dva segmenta čiji su krajevi blizu
         je lažni GPS fix -> izbacuje se;
      2. susjedni segmenti s razmakom <= bridge_m spajaju se u jedan.
    """
    if bridge_m <= 0 or len(segs) < 2:
        return segs
    out = [list(s) for s in segs]
    i = 1
    while 0 < i < len(out) - 1:
        prev_end, nxt_start = out[i - 1][-1], out[i + 1][0]
        if _seg_len_m(out[i]) < ISLAND_MAX_M and dist_m(prev_end, nxt_start) <= bridge_m:
            del out[i]
            continue
        i += 1
    merged = [out[0]]
    for seg in out[1:]:
        if dist_m(merged[-1][-1], seg[0]) <= bridge_m:
            merged[-1].extend(seg)
        else:
            merged.append(seg)
    return merged


def keep_leading_segments(
    pts: list[tuple[float, float]], eles: list[float | None], keep_n: int
) -> tuple[list[tuple[float, float]], list[float | None]]:
    """Zadrži samo prvih keep_n segmenata (bez premošćivanja) i odreži sve sirove točke iza njih.

    Za rute gdje je dio iza prekida smeće (zaboravljen stop, vožnja autom kući):
    keep_segments u routes konfiguraciji, npr. {"12345678": 1}.
    """
    segs = clean_and_split_segments(pts, bridge_m=0)
    if keep_n >= len(segs) or not segs:
        return pts, eles
    kept = [p for seg in segs[:keep_n] for p in seg]
    j, cut = 0, len(pts) - 1
    for i, p in enumerate(pts):  # zadržane točke su podniz sirovih, redom
        if p == kept[j]:
            j += 1
            if j == len(kept):
                cut = i
                break
    return pts[: cut + 1], eles[: cut + 1]


_XML_DANGEROUS_RE = re.compile(r"<!\s*(DOCTYPE|ENTITY)\b", re.I)
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_MAX_PNG_DIM = 4096
_MAX_PNG_UNCOMPRESSED = 64 * 1024 * 1024


def _parse_xml_safe(text: str) -> ET.Element:
    if _XML_DANGEROUS_RE.search(text):
        raise ValueError("XML sadrži nedozvoljenu DOCTYPE/ENTITY deklaraciju")
    if SafeET is not None:
        return SafeET.fromstring(text)
    return ET.fromstring(text)


def _atomic_write_text(path: Path, text: str, mode: int | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    if mode is not None:
        os.chmod(tmp, mode)
    os.replace(tmp, path)


@contextmanager
def _process_sync_lock(base: Path):
    if fcntl is None or os.environ.get("MOJE_RUTE_LOCK_HELD") == "1":
        yield
        return
    base.mkdir(parents=True, exist_ok=True)
    lp = base / ".sync.lock"
    with lp.open("a+", encoding="utf-8") as lf:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)


def extract_gpx_meta(gpx_path: Path) -> tuple[str | None, str | None]:
    """Dohvaća naziv i prvo ISO vrijeme iz GPX datoteke."""
    try:
        text = gpx_path.read_text(encoding="utf-8-sig", errors="replace").strip()
        if not text:
            return None, None
        root = _parse_xml_safe(text)
    except (ET.ParseError, ValueError):
        return None, None
    name: str | None = None
    iso_time: str | None = None
    for elem in root.iter():
        ln = local_name(elem.tag)
        if ln == "name" and name is None and elem.text and elem.text.strip():
            name = elem.text.strip()
        elif ln == "time" and iso_time is None and elem.text and len(elem.text.strip()) >= 10:
            iso_time = elem.text.strip()
        if name and iso_time:
            break
    return name, iso_time


def encode_polyline(points: list[tuple[float, float]]) -> str:
    """Google Encoded Polyline (precision 5 ≈ 1.1 m), puna rezolucija bez izbacivanja točaka."""
    out: list[str] = []
    prev_lat = 0
    prev_lon = 0
    for lat, lon in points:
        ilat = round(lat * 1e5)
        ilon = round(lon * 1e5)
        for v in (ilat - prev_lat, ilon - prev_lon):
            sv = ~(v << 1) if v < 0 else (v << 1)
            while sv >= 0x20:
                out.append(chr((0x20 | (sv & 0x1F)) + 63))
                sv >>= 5
            out.append(chr(sv + 63))
        prev_lat = ilat
        prev_lon = ilon
    return "".join(out)


def load_archive_catalog(archive_dir: Path) -> dict[str, dict[str, Any]]:
    catalog: dict[str, dict[str, Any]] = {}
    if not archive_dir.exists():
        return catalog

    for jf in sorted(archive_dir.glob("*summarizedActivities.json")):
        data = json.loads(jf.read_text(encoding="utf-8"))
        if not (isinstance(data, list) and data and isinstance(data[0], dict)):
            continue
        for a in data[0].get("summarizedActivitiesExport", []):
            if a.get("startLatitude") is None or a.get("startLongitude") is None:
                continue
            km = round(float(a.get("distance") or 0.0) / 100000.0, 2)
            tkey = a.get("activityType") or ""
            cat = FORCE_INCLUDE_IDS.get(str(a["activityId"])) or classify_activity(tkey, km)
            if not cat:
                continue

            ts_local = float(a.get("startTimeLocal") or a.get("startTimeGmt") or 0.0)
            dt_obj = dt.datetime.fromtimestamp(ts_local / 1000.0, tz=dt.timezone.utc)
            dur_s = int(round(float(a.get("duration") or 0.0) / 1000.0))
            spd_kmh = round(float(a.get("avgSpeed") or 0.0) * 36.0, 1)
            if spd_kmh <= 0 and dur_s > 0 and km > 0:
                spd_kmh = round(km / (dur_s / 3600.0), 1)
            ele_m = int(round(float(a.get("elevationGain") or 0.0) / 100.0))
            cal_kj = float(a.get("calories") or 0.0)
            cal_kcal = int(round(cal_kj / 4.184)) if cal_kj > 0 else 0

            aid = str(a["activityId"])
            catalog[aid] = {
                "id": aid,
                "d": dt_obj.strftime("%Y-%m-%d"),
                "t": dt_obj.strftime("%H:%M"),
                "y": dt_obj.year,
                "m": dt_obj.month,
                "n": (a.get("name") or tkey).strip(),
                "c": cat,
                "ty": tkey,
                "km": km,
                "dur": dur_s,
                "spd": spd_kmh,
                "ele": ele_m,
                "cal": cal_kcal,
                "hr": int(round(float(a.get("avgHr") or 0.0))),
                "maxhr": int(round(float(a.get("maxHr") or 0.0))),
            }
    return catalog


def fetch_api_catalog(client: Garmin, start_date: str, end_date: str) -> dict[str, dict[str, Any]]:
    out: dict[str, dict[str, Any]] = {}
    items = client.get_activities_by_date(start_date, end_date) or []
    for a in items:
        if not a.get("hasPolyline", True):
            continue
        tkey = (a.get("activityType") or {}).get("typeKey") or ""
        km = round(float(a.get("distance") or 0.0) / 1000.0, 2)
        cat = classify_activity(tkey, km)
        if not cat:
            continue

        start_local = (a.get("startTimeLocal") or a.get("startTimeGMT") or "").strip()
        date_str = start_local[:10] if len(start_local) >= 10 else start_date
        time_str = start_local[11:16] if len(start_local) >= 16 else "00:00"
        year, mon = int(date_str[:4]), int(date_str[5:7])

        dur_s = int(round(float(a.get("duration") or 0.0)))
        spd_kmh = round(float(a.get("averageSpeed") or 0.0) * 3.6, 1)
        if spd_kmh <= 0 and dur_s > 0 and km > 0:
            spd_kmh = round(km / (dur_s / 3600.0), 1)

        aid = str(a["activityId"])
        out[aid] = {
            "id": aid,
            "d": date_str,
            "t": time_str,
            "y": year,
            "m": mon,
            "n": (a.get("activityName") or tkey).strip(),
            "c": cat,
            "ty": tkey,
            "km": km,
            "dur": dur_s,
            "spd": spd_kmh,
            "ele": int(round(float(a.get("elevationGain") or 0.0))),
            "cal": int(round(float(a.get("calories") or 0.0))),
            "hr": int(round(float(a.get("averageHR") or 0.0))),
            "maxhr": int(round(float(a.get("maxHR") or 0.0))),
        }
    return out


def _valid_lat_lon(lat: float, lon: float) -> bool:
    return math.isfinite(lat) and math.isfinite(lon) and -90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0


def parse_gpx_full(gpx_path: Path) -> tuple[list[tuple[float, float]], list[float | None], str | None, str | None, bool]:
    """Jedan XML prolaz za tocke, visine, naziv, ISO vrijeme i tip rute."""
    text = gpx_path.read_text(encoding="utf-8-sig", errors="replace").strip()
    if not text:
        return [], [], None, None, False
    root = _parse_xml_safe(text)
    pts: list[tuple[float, float]] = []
    eles: list[float | None] = []
    name: str | None = None
    iso_time: str | None = None
    has_trkpt = False
    has_rtept = False
    for elem in root.iter():
        ln = local_name(elem.tag)
        if ln == "name" and name is None and elem.text and elem.text.strip():
            name = elem.text.strip()
        elif ln == "time" and iso_time is None and elem.text and len(elem.text.strip()) >= 10:
            iso_time = elem.text.strip()
        elif ln in ("trkpt", "rtept"):
            if ln == "trkpt":
                has_trkpt = True
            else:
                has_rtept = True
            lat = elem.attrib.get("lat")
            lon = elem.attrib.get("lon")
            if lat is None or lon is None:
                continue
            try:
                la_f = float(lat)
                lo_f = float(lon)
            except ValueError:
                continue
            if not _valid_lat_lon(la_f, lo_f):
                continue
            pts.append((la_f, lo_f))
            ele_val = None
            for child in elem:
                if local_name(child.tag) == "ele" and child.text:
                    try:
                        v = float(child.text.strip())
                        ele_val = v if math.isfinite(v) else None
                    except ValueError:
                        ele_val = None
                    break
            eles.append(ele_val)
    return pts, eles, name, iso_time, (has_rtept and not has_trkpt)


def parse_gpx(gpx_path: Path) -> tuple[list[tuple[float, float]], list[float | None]]:
    pts, eles, _, _, _ = parse_gpx_full(gpx_path)
    return pts, eles


def interpolate_eles(eles: list[float | None]) -> list[float]:
    """Popuni nedostajuce <ele> vrijednosti linearnom interpolacijom kako bi duzina odgovarala pts."""
    finite_vals = [float(e) for e in eles if e is not None and math.isfinite(e)]
    if not finite_vals or all(v == 0.0 for v in finite_vals):
        return []
    has_high = any(v > 50.0 for v in finite_vals)
    valid = [
        (i, float(e))
        for i, e in enumerate(eles)
        if e is not None and math.isfinite(e) and not (has_high and float(e) == 0.0)
    ]
    if not valid:
        return []
    if len(valid) == 1:
        return [valid[0][1]] * len(eles)

    out: list[float] = [0.0] * len(eles)
    for i, e in valid:
        out[i] = e
    for (i0, e0), (i1, e1) in zip(valid, valid[1:]):
        span = i1 - i0
        for i in range(i0 + 1, i1):
            out[i] = e0 + (e1 - e0) * (i - i0) / span

    first_i, first_e = valid[0]
    last_i, last_e = valid[-1]
    for i in range(first_i):
        out[i] = first_e
    for i in range(last_i + 1, len(out)):
        out[i] = last_e
    return out


def downsample_profile(eles: list[float], buckets: int = 24) -> list[int]:
    if len(eles) < 2:
        return []
    if len(eles) <= buckets:
        return [int(round(e)) for e in eles]
    step = (len(eles) - 1) / (buckets - 1)
    return [int(round(eles[round(i * step)])) for i in range(buckets)]


def calc_ele_gain(eles: list[float], threshold: float = 2.0) -> int:
    if len(eles) < 2:
        return 0
    gain = 0.0
    anchor = eles[0]
    for e in eles[1:]:
        diff = e - anchor
        if diff >= threshold:
            gain += diff
            anchor = e
        elif diff <= -threshold:
            anchor = e
    return int(round(gain))


def build_description_from_meta(
    act: dict[str, Any],
    is_loop: bool,
    min_e: int | None,
    max_e: int | None,
    custom_descs: dict[str, str],
) -> tuple[str, bool]:
    aid = act["id"]
    if aid in custom_descs:
        return custom_descs[aid], is_loop

    parts: list[str] = []
    name_low = act["n"].lower()
    for kw, blurb in KNOWN_ROUTES:
        if kw in name_low:
            parts.append(blurb)
            break

    km = act["km"]
    ele = act["ele"]
    ele_per_km = (ele / km) if km > 0.5 else 0.0
    if act["c"] == "planned":
        if "highlander" in name_low or "hiking" in name_low or "pješač" in name_low:
            terrain = "Planirana planinarska / trekking ruta"
        elif ele_per_km >= 18:
            terrain = "Planirana brdska biciklistička ruta"
        elif ele_per_km >= 9:
            terrain = "Planirana valovita / gravel ruta"
        else:
            terrain = "Planirana biciklistička / gravel ruta"
    elif act["c"].startswith("bike"):
        if ele_per_km >= 18:
            terrain = "Zahtjevna brdska biciklistička ruta"
        elif ele_per_km >= 9:
            terrain = "Valovita biciklistička ruta"
        elif act.get("cm"):
            terrain = "Vožnja na posao (commute)"
        else:
            terrain = "Ravničarska duža vožnja"
    else:
        if ele_per_km >= 35 or act["c"] == "hike":
            terrain = "Planinarska / trekking tura"
        elif ele_per_km >= 15:
            terrain = "Razgibana pješačka ruta"
        else:
            terrain = "Lagana gradska ili obalna šetnja"

    shape = "kružna trasa (povratak na polazište)" if is_loop else "jednosmjerna trasa (A → B)"
    ele_info = ""
    if min_e is not None and max_e is not None:
        ele_info = f", visina {min_e}–{max_e} m n.v."
    parts.append(f"{terrain}, {shape}{ele_info}.")
    return " ".join(parts), is_loop


def build_description(act: dict[str, Any], pts: list[tuple[float, float]], eles: list[float], custom_descs: dict[str, str]) -> tuple[str, bool]:
    is_loop = len(pts) >= 2 and dist_m(pts[0], pts[-1]) <= 400.0
    min_e = int(round(min(eles))) if eles else None
    max_e = int(round(max(eles))) if eles else None
    return build_description_from_meta(act, is_loop, min_e, max_e, custom_descs)


def _build_code_hash() -> str:
    # Promjena algoritma (čišćenje, privacy trim, auto-commute, enkodiranje) mora poništiti cache.
    try:
        return hashlib.sha256(Path(__file__).read_bytes()).hexdigest()[:16]
    except OSError:
        return "unknown"


def _geo_config_hash() -> str:
    payload = {
        "code": _build_code_hash(),
        "pz": PRIVACY_ZONES,
        "cp": COMMUTE_PLACES,
        "ks": KEEP_SEGMENTS,
        "bg": BRIDGE_GAP_OVERRIDES,
        "bgm": BRIDGE_GAP_M,
        "ss": START_SPLICE_FIXES,
    }
    raw = json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _gpx_sig(paths: list[Path]) -> list[list[Any]]:
    out: list[list[Any]] = []
    for p in paths:
        try:
            st = p.stat()
            out.append([p.name, int(st.st_mtime_ns), int(st.st_size)])
        except OSError:
            out.append([p.name, 0, -1])
    return out


def _load_tracks_build_cache(cache_path: Path, cfg_hash: str) -> dict[str, dict[str, Any]]:
    if not cache_path.exists():
        return {}
    try:
        data = json.loads(cache_path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and data.get("cfg_hash") == cfg_hash and isinstance(data.get("entries"), dict):
            return data["entries"]
    except Exception:
        pass
    return {}


def _save_tracks_build_cache(cache_path: Path, cfg_hash: str, entries: dict[str, dict[str, Any]]) -> None:
    try:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        _atomic_write_text(
            cache_path,
            json.dumps({"version": 1, "cfg_hash": cfg_hash, "entries": entries}, ensure_ascii=False, separators=(",", ":")),
        )
    except Exception:
        pass


def _apply_cached_geometry(act: dict[str, Any], c_ent: dict[str, Any], custom_descs: dict[str, str]) -> None:
    if act["c"].startswith("bike_") and c_ent.get("auto_cm"):
        act["cm"] = 1
        act["cm_src"] = "places"
    else:
        act.pop("cm", None)
        act.pop("cm_src", None)
    desc, is_loop = build_description_from_meta(act, bool(c_ent.get("loop")), c_ent.get("mine"), c_ent.get("maxe"), custom_descs)
    act["pts"] = c_ent.get("pts", 0)
    act["mine"] = c_ent.get("mine")
    act["maxe"] = c_ent.get("maxe")
    act["ep"] = list(c_ent.get("ep") or [])
    act["loop"] = is_loop
    act["desc"] = desc
    act["p"] = list(c_ent["p"]) if isinstance(c_ent["p"], list) else c_ent["p"]


def _find_existing_gpx(gpx_dir: Path, aid: str) -> Path | None:
    """Vrati nepraznu GPX datoteku u archive_gpx/ ako već postoji (po activity_<id> ili <id>)."""
    for cand in (gpx_dir / f"activity_{aid}.gpx", gpx_dir / f"{aid}.gpx"):
        try:
            if cand.is_file() and cand.stat().st_size > 0:
                return cand
        except OSError:
            continue
    return None


def download_one_gpx(client: Garmin, aid: str, out_path: Path, nogps_path: Path) -> tuple[str, str]:
    tmp_gpx = out_path.with_suffix(".gpx.tmp")
    tmp_nogps = nogps_path.with_suffix(".nogps.tmp")
    for attempt in range(4):
        try:
            raw = client.download_activity(aid, dl_fmt=client.ActivityDownloadFormat.GPX)
            if not raw or (b"<trkpt" not in raw and b"<rtept" not in raw):
                tmp_nogps.write_text("no_gps", encoding="utf-8")
                tmp_nogps.replace(nogps_path)
                return aid, "no_gps"
            tmp_gpx.write_bytes(raw)
            tmp_gpx.replace(out_path)
            return aid, "downloaded"
        except Exception as exc:
            tmp_gpx.unlink(missing_ok=True)
            tmp_nogps.unlink(missing_ok=True)
            msg = str(exc).lower()
            if "404" in msg or "204" in msg:
                tmp_nogps.write_text("no_gps", encoding="utf-8")
                tmp_nogps.replace(nogps_path)
                return aid, "no_gps"
            if attempt < 3:
                time.sleep(2.0 * (2 ** attempt))
            else:
                return aid, f"error:{exc}"
    return aid, "error:retries_exhausted"


def fetch_api_gear(client: Garmin) -> list[dict[str, Any]]:
    """Dohvaća svu opremu, statistiku i zadnje aktivnosti iz Garmin Connect API-ja."""
    profile = client.get_user_profile()
    upn = None
    if isinstance(profile, dict):
        upn = (
            profile.get("userProfileNumber")
            or profile.get("id")
            or (profile.get("userData") or {}).get("id")
        )
    if not upn and hasattr(client, "garth") and getattr(client.garth, "profile", None):
        upn = client.garth.profile.get("profileId") or client.garth.profile.get("userProfileNumber")
    if not upn:
        return []

    raw_gear = client.get_gear(upn) or []
    valid_gear = [g for g in raw_gear if isinstance(g, dict) and str(g.get("gearPk") or "")]
    if not valid_gear:
        return []

    def _fetch_one_gear(g: dict[str, Any]) -> dict[str, Any]:
        pk = str(g.get("gearPk") or "")
        uuid = str(g.get("uuid") or "")
        stats: dict[str, Any] = {}
        acts: list[dict[str, Any]] = []
        if uuid:
            try:
                stats = client.get_gear_stats(uuid) or {}
            except Exception:
                stats = {}
            try:
                acts = client.get_gear_activities(uuid, limit=100) or []
            except Exception:
                acts = []
        act_ids = [str(a["activityId"]) for a in acts if isinstance(a, dict) and a.get("activityId")]
        last_used = max(
            (
                str(a.get("startTimeLocal") or "")[:16].replace("T", " ")
                for a in acts
                if isinstance(a, dict) and a.get("startTimeLocal")
            ),
            default="",
        )
        return {
            "id": pk,
            "uuid": uuid,
            "name": (
                g.get("customMakeModel")
                or g.get("displayName")
                or g.get("gearModelName")
                or g.get("modelName")
                or "Oprema"
            ).strip(),
            "type": g.get("gearTypeName") or "Other",
            "status": g.get("gearStatusName") or "active",
            "date_begin": (g.get("dateBegin") or "")[:10],
            "max_km": round(float(g.get("maximumMeters") or 0.0) / 1000.0, 0),
            "api_km": (
                round(float(stats["totalDistance"]) / 1000.0, 1)
                if isinstance(stats, dict) and stats.get("totalDistance") is not None
                else None
            ),
            "api_activities": (
                int(stats["totalActivities"])
                if isinstance(stats, dict) and stats.get("totalActivities") is not None
                else None
            ),
            "last_used": last_used,
            "activity_ids": act_ids,
        }

    if len(valid_gear) == 1:
        return [_fetch_one_gear(valid_gear[0])]
    with ThreadPoolExecutor(max_workers=min(4, len(valid_gear))) as pool:
        return list(pool.map(_fetch_one_gear, valid_gear))


def load_gear_data(archive_dir: Path) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    gear_items: list[dict[str, Any]] = []
    act_to_gear: dict[str, dict[str, Any]] = {}
    if not archive_dir.exists():
        return gear_items, act_to_gear

    by_pk: dict[str, dict[str, Any]] = {}
    for gf in sorted(archive_dir.glob("*gear.json")):
        if gf.name == "api_gear.json":
            continue
        data = json.loads(gf.read_text(encoding="utf-8"))
        if not (isinstance(data, list) and data and isinstance(data[0], dict)):
            continue
        file_by_pk: dict[str, dict[str, Any]] = {}
        for g in data[0].get("gearDTOS", []):
            pk = str(g.get("gearPk"))
            item = by_pk.get(pk)
            if item is None:
                item = {
                    "id": pk,
                    "name": (g.get("customMakeModel") or g.get("displayName") or g.get("modelName") or "Oprema").strip(),
                    "type": g.get("gearTypeName") or "Other",
                    "status": g.get("gearStatusName") or "active",
                    "date_begin": (g.get("dateBegin") or "")[:10],
                    "max_km": round(float(g.get("maximumMeters") or 0.0) / 1000.0, 0),
                    "km": 0.0,
                    "cnt": 0,
                    "last_used": "",
                    "api_km": None,
                    "api_activities": None,
                }
                gear_items.append(item)
                by_pk[pk] = item
            file_by_pk[pk] = item
        for pk_str, links in (data[0].get("gearActivityDTOs") or {}).items():
            if pk_str not in file_by_pk or not isinstance(links, list):
                continue
            for lnk in links:
                aid = str(lnk.get("activityId"))
                if aid:
                    act_to_gear[aid] = file_by_pk[pk_str]

    api_gear_file = archive_dir / "api_gear.json"
    if api_gear_file.exists():
        try:
            raw_api = json.loads(api_gear_file.read_text(encoding="utf-8"))
            api_list = raw_api.get("gear", []) if isinstance(raw_api, dict) else (raw_api if isinstance(raw_api, list) else [])
            for ag in api_list:
                if not isinstance(ag, dict):
                    continue
                pk = str(ag.get("id") or ag.get("gearPk") or "")
                if not pk:
                    continue
                item = by_pk.get(pk)
                if item is None:
                    item = {
                        "id": pk,
                        "name": str(ag.get("name") or "Oprema").strip(),
                        "type": ag.get("type") or "Other",
                        "status": ag.get("status") or "active",
                        "date_begin": str(ag.get("date_begin") or ""),
                        "max_km": float(ag.get("max_km") or 0.0),
                        "km": 0.0,
                        "cnt": 0,
                        "last_used": str(ag.get("last_used") or ""),
                        "api_km": ag.get("api_km"),
                        "api_activities": ag.get("api_activities"),
                    }
                    gear_items.append(item)
                    by_pk[pk] = item
                else:
                    if ag.get("name"):
                        item["name"] = str(ag["name"]).strip()
                    if ag.get("type"):
                        item["type"] = ag["type"]
                    if ag.get("status"):
                        item["status"] = ag["status"]
                    if ag.get("date_begin"):
                        item["date_begin"] = str(ag["date_begin"])
                    if ag.get("max_km") is not None:
                        item["max_km"] = float(ag["max_km"])
                    if ag.get("api_km") is not None:
                        item["api_km"] = ag["api_km"]
                    if ag.get("api_activities") is not None:
                        item["api_activities"] = ag["api_activities"]
                    item["last_used"] = max(item.get("last_used") or "", str(ag.get("last_used") or ""))
                for aid in ag.get("activity_ids") or []:
                    aid_str = str(aid)
                    if aid_str:
                        act_to_gear[aid_str] = item
        except Exception as exc:
            print(f"Upozorenje: ne mogu učitati api_gear.json ({exc})", flush=True)

    return gear_items, act_to_gear


def build_completed_data(
    args: argparse.Namespace,
    base: Path,
    archive_catalog_dir: Path,
    gpx_dir: Path,
    tokenstore: Path,
    custom_descs: dict[str, str],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any], Garmin | None]:
    load_routes_config(base)
    catalog = load_archive_catalog(archive_catalog_dir)
    archive_count = len(catalog)

    api_cache_file = archive_catalog_dir / "api_catalog.json"
    cached_api: dict[str, dict[str, Any]] = {}
    if api_cache_file.exists():
        try:
            cached_api = json.loads(api_cache_file.read_text(encoding="utf-8"))
            catalog.update(cached_api)
        except Exception:
            cached_api = {}

    client: Garmin | None = None
    since_cutoff = (getattr(args, "since", None) or "").strip() or (dt.date.today() - dt.timedelta(days=60)).isoformat()
    if not args.skip_download or not catalog:
        if not has_garmin_tokenstore(tokenstore):
            print("Garmin nije povezan (.garminconnect nije konfiguriran) — preskačem preuzimanje s Garmina.", flush=True)
        else:
            if Garmin is None:
                raise RuntimeError("Garmin Connect biblioteka nije instalirana na poslužitelju")
            client = Garmin()
            client.login(tokenstore=str(tokenstore))
            today_plus = (dt.date.today() + dt.timedelta(days=1)).isoformat()
            start_q = since_cutoff if cached_api else "2010-01-01"
            api_acts = fetch_api_catalog(client, start_q, today_plus)
            cached_api.update(api_acts)
            catalog.update(api_acts)
            archive_catalog_dir.mkdir(parents=True, exist_ok=True)
            api_cache_file.write_text(
                json.dumps({k: {kk: vv for kk, vv in v.items() if kk != "c"} for k, v in cached_api.items()}, ensure_ascii=False),
                encoding="utf-8",
            )

    # Pronađi što treba skinuti (preskoči već postojeće neprazne GPX-ove po activityId)
    to_download: list[str] = []
    for aid in sorted(catalog.keys(), key=lambda k: (catalog[k]["d"], catalog[k]["t"])):
        gpx_file = gpx_dir / f"activity_{aid}.gpx"
        nogps_file = gpx_dir / f"activity_{aid}.nogps"
        existing_gpx = _find_existing_gpx(gpx_dir, aid)
        has_nogps = nogps_file.is_file() and nogps_file.stat().st_size > 0
        if existing_gpx is None and not has_nogps:
            if gpx_file.is_file() and gpx_file.stat().st_size == 0:
                gpx_file.unlink(missing_ok=True)
            to_download.append(aid)

    dl_stats = {"downloaded": 0, "no_gps": 0, "errors": 0}
    if to_download and not args.skip_download:
        if client is None:
            if Garmin is None:
                raise RuntimeError("Garmin Connect biblioteka nije instalirana na poslužitelju")
            client = Garmin()
            client.login(tokenstore=str(tokenstore))
        print(f"Preuzimanje {len(to_download)} GPX datoteka ({args.workers} dretve)...", flush=True)
        done = 0
        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            futs = {
                pool.submit(
                    download_one_gpx,
                    client,
                    aid,
                    gpx_dir / f"activity_{aid}.gpx",
                    gpx_dir / f"activity_{aid}.nogps",
                ): aid
                for aid in to_download
            }
            for fut in as_completed(futs):
                _, status = fut.result()
                done += 1
                if status == "downloaded":
                    dl_stats["downloaded"] += 1
                elif status == "no_gps":
                    dl_stats["no_gps"] += 1
                else:
                    dl_stats["errors"] += 1
                if done % 50 == 0 or done == len(to_download):
                    print(f"  Napredak: {done}/{len(to_download)} (ok={dl_stats['downloaded']}, no_gps={dl_stats['no_gps']}, err={dl_stats['errors']})", flush=True)

    if client is not None:
        try:
            api_gear = fetch_api_gear(client)
            if api_gear:
                archive_catalog_dir.mkdir(parents=True, exist_ok=True)
                (archive_catalog_dir / "api_gear.json").write_text(
                    json.dumps(
                        {
                            "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                            "gear": api_gear,
                        },
                        ensure_ascii=False,
                        indent=2,
                    ),
                    encoding="utf-8",
                )
        except Exception as exc:
            print(f"Upozorenje: fetch_api_gear nije uspio ({exc})", flush=True)

    gear_items, act_to_gear = load_gear_data(archive_catalog_dir)

    merge_file = base / "merged_routes.json"
    merge_groups: dict[str, dict[str, Any]] = {}
    skip_ids: set[str] = set()
    if merge_file.exists():
        for entry in json.loads(merge_file.read_text(encoding="utf-8")):
            ids = [str(x) for x in entry.get("ids", []) if str(x)]
            if len(ids) >= 2:
                merge_groups[ids[0]] = entry
                skip_ids.update(ids[1:])

    cfg_hash = _geo_config_hash()
    build_cache_path = archive_catalog_dir / "tracks_build_cache.json"
    build_cache = _load_tracks_build_cache(build_cache_path, cfg_hash)
    next_cache: dict[str, dict[str, Any]] = {}
    tracks: list[dict[str, Any]] = []
    merged_done = 0

    def _accept(act: dict[str, Any], gear_obj: dict[str, Any] | None) -> None:
        # Oprema i broj spojenih grupa broje se samo za rute koje stvarno uđu u kartu.
        nonlocal merged_done
        if act.get("merged"):
            merged_done += 1
        if gear_obj:
            gear_obj["km"] += act["km"]
            gear_obj["cnt"] += 1
            gear_obj["last_used"] = max(gear_obj.get("last_used") or "", f"{act['d']} {act['t']}".strip())
        tracks.append(act)
    for aid in sorted(catalog.keys(), key=lambda k: (catalog[k]["d"], catalog[k]["t"]), reverse=True):
        if aid in skip_ids:
            continue

        if aid in merge_groups:
            group = merge_groups[aid]
            present_ids = [
                mid for mid in [str(x) for x in group["ids"]]
                if mid in catalog and (gpx_dir / f"activity_{mid}.gpx").exists()
            ]
            if not present_ids:
                continue
            present_ids.sort(key=lambda mid: (catalog[mid]["d"], catalog[mid]["t"]))

            parts = [catalog[mid] for mid in present_ids]
            act = dict(parts[0])
            act["n"] = (group.get("name") or act["n"]).strip()
            act["km"] = round(sum(p["km"] for p in parts), 2)
            act["dur"] = sum(p["dur"] for p in parts)
            act["ele"] = sum(p["ele"] for p in parts)
            act["cal"] = sum(p["cal"] for p in parts)
            act["spd"] = round(act["km"] / (act["dur"] / 3600.0), 1) if act["dur"] > 0 else act["spd"]
            hr_dur = sum(p["dur"] for p in parts if p["hr"] > 0)
            if hr_dur > 0:
                act["hr"] = int(round(sum(p["hr"] * p["dur"] for p in parts if p["hr"] > 0) / hr_dur))
            else:
                hr_vals = [p["hr"] for p in parts if p["hr"] > 0]
                act["hr"] = int(round(sum(hr_vals) / len(hr_vals))) if hr_vals else 0
            act["maxhr"] = max((p["maxhr"] for p in parts), default=0)
            part_cats = [_reclassify_catalog_item(p) for p in parts]
            act["c"] = "bike_mtb" if "bike_mtb" in part_cats else _reclassify_catalog_item(act)
            if len(present_ids) > 1:
                act["merged"] = present_ids

            gear_owner = next((mid for mid in present_ids if mid in act_to_gear), None)
            gear_obj = act_to_gear[gear_owner] if gear_owner else None
            if gear_obj:
                act["g"] = gear_obj["name"]

            sig = _gpx_sig([gpx_dir / f"activity_{mid}.gpx" for mid in present_ids])
            c_ent = build_cache.get(aid)
            if isinstance(c_ent, dict) and c_ent.get("sig") == sig and "p" in c_ent:
                next_cache[aid] = c_ent
                _apply_cached_geometry(act, c_ent, custom_descs)
                _accept(act, gear_obj)
                continue

            all_segs: list[list[tuple[float, float]]] = []
            raw_eles_merged: list[float | None] = []
            for mid in present_ids:
                p_pts, p_raw_eles = parse_gpx(gpx_dir / f"activity_{mid}.gpx")
                all_segs.extend(clean_and_split_segments(p_pts))
                raw_eles_merged.extend(p_raw_eles)
            all_segs = bridge_segment_gaps(all_segs, bridge_m=BRIDGE_GAP_OVERRIDES.get(aid, BRIDGE_GAP_M))
            all_eles = interpolate_eles(raw_eles_merged)
            flat_pts = [pt for seg in all_segs for pt in seg]
            if len(flat_pts) < 2:
                continue

            segs = all_segs
            eles = all_eles
        else:
            gpx_file = _find_existing_gpx(gpx_dir, aid)
            if gpx_file is None:
                continue
            act = dict(catalog[aid])
            act["c"] = _reclassify_catalog_item(act)
            gear_obj = act_to_gear.get(aid)
            if gear_obj:
                act["g"] = gear_obj["name"]

            splice_cfg = START_SPLICE_FIXES.get(aid)
            ref_id = str(splice_cfg.get("ref_id") or "") if splice_cfg else ""
            ref_gpx = gpx_dir / f"activity_{ref_id}.gpx" if ref_id else None
            sig_paths = [gpx_file] + ([ref_gpx] if ref_gpx and ref_gpx.exists() else [])
            sig = _gpx_sig(sig_paths)
            c_ent = build_cache.get(aid)
            if isinstance(c_ent, dict) and c_ent.get("sig") == sig and "p" in c_ent:
                next_cache[aid] = c_ent
                _apply_cached_geometry(act, c_ent, custom_descs)
                _accept(act, gear_obj)
                continue

            pts, raw_eles = parse_gpx(gpx_file)
            keep_n = KEEP_SEGMENTS.get(aid)
            if keep_n:
                pts, raw_eles = keep_leading_segments(pts, raw_eles, keep_n)
            eles = interpolate_eles(raw_eles)
            segs = clean_and_split_segments(pts, bridge_m=BRIDGE_GAP_OVERRIDES.get(aid, BRIDGE_GAP_M))
            if splice_cfg and segs:
                drop_n = int(splice_cfg.get("drop_first") or 0)
                prepend_pts = splice_cfg.get("prepend_points")
                if drop_n > 0 and len(segs[0]) > drop_n:
                    segs[0] = segs[0][drop_n:]
                if isinstance(prepend_pts, list) and prepend_pts and segs[0]:
                    lead = [
                        (float(p[0]), float(p[1]))
                        for p in prepend_pts
                        if isinstance(p, (list, tuple)) and len(p) >= 2
                    ]
                    if lead:
                        segs[0] = lead + segs[0]
                if ref_gpx and ref_gpx.exists() and segs[0]:
                    ref_raw, _ = parse_gpx(ref_gpx)
                    ref_segs = clean_and_split_segments(ref_raw)
                    if ref_segs and ref_segs[0]:
                        ref_pts = ref_segs[0]
                        target_pt = segs[0][0]
                        best_idx = min(range(len(ref_pts)), key=lambda idx: dist_m(ref_pts[idx], target_pt))
                        segs[0] = ref_pts[: best_idx + 1] + segs[0]
            flat_pts = [pt for seg in segs for pt in seg]
            if len(flat_pts) < 2:
                continue

        auto_cm = compute_auto_commute(flat_pts)
        if act["c"].startswith("bike_") and auto_cm:
            act["cm"] = 1
            act["cm_src"] = "places"
        else:
            act.pop("cm", None)
            act.pop("cm_src", None)
        desc, is_loop = build_description(act, flat_pts, eles, custom_descs)
        act["pts"] = len(flat_pts)
        act["mine"] = int(round(min(eles))) if eles else None
        act["maxe"] = int(round(max(eles))) if eles else None
        act["ep"] = downsample_profile(eles, 24)
        act["loop"] = is_loop
        act["desc"] = desc
        pub_segs = apply_privacy_zones_to_segments(segs)
        if not pub_segs:
            continue
        act["p"] = encode_polyline(pub_segs[0]) if len(pub_segs) == 1 else [encode_polyline(s) for s in pub_segs]
        next_cache[aid] = {
            "sig": sig,
            "pts": act["pts"],
            "mine": act["mine"],
            "maxe": act["maxe"],
            "ep": act["ep"],
            "loop": is_loop,
            "auto_cm": auto_cm,
            "p": act["p"],
        }
        _accept(act, gear_obj)

    extra_dir = base / "extra_gpx"
    extra_meta: dict[str, dict[str, Any]] = {}
    if (extra_dir / "meta.json").exists():
        extra_meta = json.loads((extra_dir / "meta.json").read_text(encoding="utf-8"))
    if extra_dir.exists():
        for gf in sorted(extra_dir.glob("*.gpx")):
            pts, raw_eles, meta_name, meta_time, is_route_only = parse_gpx_full(gf)
            eles = interpolate_eles(raw_eles)
            segs = clean_and_split_segments(pts, max_jump_m=3000.0 if is_route_only else 350.0)
            flat_pts = [pt for seg in segs for pt in seg]
            if len(flat_pts) < 2:
                continue
            ov = extra_meta.get(gf.stem, {})
            if ov.get("d"):
                date_str = str(ov["d"])
                time_str = str(ov.get("t") or "09:00")
            elif meta_time and len(meta_time) >= 10:
                date_str = meta_time[:10]
                time_str = meta_time[11:16] if len(meta_time) >= 16 and meta_time[10] in ("T", " ") else "09:00"
            else:
                mtime = dt.datetime.fromtimestamp(gf.stat().st_mtime, tz=dt.timezone.utc)
                date_str = mtime.strftime("%Y-%m-%d")
                time_str = mtime.strftime("%H:%M")
            km = round(
                sum(dist_m(seg[k], seg[k + 1]) for seg in segs for k in range(len(seg) - 1)) / 1000.0,
                2,
            )
            dur_s = int(ov.get("dur") or 0)
            spd_v = float(ov.get("spd") or 0.0)
            if spd_v <= 0 and dur_s > 0 and km > 0:
                spd_v = round(km / (dur_s / 3600.0), 1)
            ele_gain = calc_ele_gain(eles, threshold=2.0)
            raw_ov_c = str(ov.get("c") or "")
            raw_ov_ty = str(ov.get("ty") or "cycling")
            if raw_ov_c:
                cat_val, cm_val = normalize_category(raw_ov_c, raw_ov_ty, ov.get("cm"), ov.get("cm_src") or ("manual" if "cm" in ov else None))
            else:
                cat_val = classify_activity(raw_ov_ty) or "bike_ride"
                cm_val = 1 if ov.get("cm") else compute_auto_commute(flat_pts)
            extra_id = f"extra_{gf.stem}"
            act = {
                "id": extra_id,
                "d": date_str,
                "t": time_str,
                "y": int(date_str[:4]),
                "m": int(date_str[5:7]),
                "n": str(ov.get("n") or meta_name or gf.stem).strip(),
                "c": cat_val,
                "ty": raw_ov_ty,
                "km": km,
                "dur": dur_s,
                "spd": spd_v,
                "ele": ele_gain,
                "cal": 0,
                "hr": 0,
                "maxhr": 0,
                "extra": True,
            }
            if cm_val:
                act["cm"] = 1
                act["cm_src"] = "manual" if ov.get("cm") else "places"
            desc, is_loop = build_description(act, flat_pts, eles, custom_descs)
            act["pts"] = len(flat_pts)
            act["mine"] = int(round(min(eles))) if eles else None
            act["maxe"] = int(round(max(eles))) if eles else None
            act["ep"] = downsample_profile(eles, 24)
            act["loop"] = is_loop
            act["desc"] = desc
            pub_segs = apply_privacy_zones_to_segments(segs)
            if not pub_segs:
                continue
            act["p"] = encode_polyline(pub_segs[0]) if len(pub_segs) == 1 else [encode_polyline(s) for s in pub_segs]
            tracks.append(act)

    tracks.sort(key=lambda t: (t["d"], t["t"]), reverse=True)
    recent_cutoff = (getattr(args, "since", None) or "").strip() or (dt.date.today() - dt.timedelta(days=60)).isoformat()
    recent_cnt = sum(1 for t in tracks if t["d"] >= recent_cutoff)
    summary = {
        "total": len(tracks),
        "planned_count": 0,
        **{ck: sum(1 for t in tracks if t.get("c") == ck) for ck in COMPLETED_CATS},
        "commute_count": sum(1 for t in tracks if t.get("cm")),
        "commute_km": round(sum(float(t.get("km") or 0.0) for t in tracks if t.get("cm")), 1),
        "recent_count": recent_cnt,
        "merged_groups": merged_done,
        "multi_segment_tracks": sum(1 for t in tracks if isinstance(t["p"], list)),
        "min_date": tracks[-1]["d"] if tracks else None,
        "max_date": tracks[0]["d"] if tracks else None,
        "total_km": round(sum(t["km"] for t in tracks), 1),
        "archive_catalog_count": archive_count,
        "download_stats": dl_stats,
    }
    payload_gear = sorted(
        [
            {
                "id": g["id"],
                "name": g["name"],
                "type": g["type"],
                "status": g["status"],
                "date_begin": g["date_begin"],
                "max_km": g["max_km"],
                "km": g["api_km"] if g.get("api_km") is not None else round(g["km"], 1),
                "activities": g["api_activities"] if g.get("api_activities") is not None else g["cnt"],
                "last_used": g.get("last_used") or "",
            }
            for g in gear_items
        ],
        key=lambda item: (item["last_used"] or "", item["date_begin"] or "", item["name"].lower()),
        reverse=True,
    )
    if next_cache != build_cache:
        _save_tracks_build_cache(build_cache_path, cfg_hash, next_cache)
    return tracks, payload_gear, summary, client


WMO_DESCRIPTIONS: dict[int, tuple[str, str]] = {
    0: ("☀️", "Vedro"),
    1: ("🌤️", "Pretežno vedro"),
    2: ("⛅", "Djelomice oblačno"),
    3: ("☁️", "Oblačno"),
    45: ("🌫️", "Magla"),
    48: ("🌫️", "Magla s injem"),
    51: ("🌦️", "Slaba rosulja"),
    53: ("🌦️", "Rosulja"),
    55: ("🌦️", "Jaka rosulja"),
    56: ("🌧️", "Ledena rosulja"),
    57: ("🌧️", "Jaka ledena rosulja"),
    61: ("🌧️", "Slaba kiša"),
    63: ("🌧️", "Kiša"),
    65: ("🌧️", "Jaka kiša"),
    66: ("🌧️", "Ledena kiša"),
    67: ("🌧️", "Jaka ledena kiša"),
    71: ("❄️", "Slab snijeg"),
    73: ("❄️", "Snijeg"),
    75: ("❄️", "Jak snijeg"),
    77: ("❄️", "Snježna zrnca"),
    80: ("🌦️", "Slabi pljuskovi"),
    81: ("🌦️", "Pljuskovi"),
    82: ("⛈️", "Jaki pljuskovi"),
    85: ("🌨️", "Snježni pljuskovi"),
    86: ("🌨️", "Jaki snježni pljuskovi"),
    95: ("⛈️", "Grmljavina"),
    96: ("⛈️", "Grmljavina s tučom"),
    99: ("⛈️", "Jako grmljavinsko nevrijeme"),
}


def _wmo_severity(code: int) -> int:
    if code >= 95:
        return 9
    if code in (82, 65, 67, 75, 86):
        return 8
    if code >= 71:
        return 7
    if code in (61, 63, 66, 80, 81):
        return 6
    if 51 <= code <= 57:
        return 5
    if code in (45, 48):
        return 4
    return code


def _fetch_open_meteo_json(url: str) -> dict[str, Any] | None:
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "GarminMapWeather/1.0"})
            with urllib.request.urlopen(req, timeout=12) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            if exc.code == 429 and attempt < 3:
                time.sleep(1.5 * (attempt + 1))
                continue
            return None
        except Exception:
            if attempt < 2:
                time.sleep(1.0)
                continue
            return None
    return None


def fetch_weather_for_activity(
    lat: float, lon: float, date_str: str, start_hhmm: str, dur_s: int
) -> dict[str, Any] | None:
    try:
        h0 = max(0, min(23, int(start_hhmm[:2])))
    except Exception:
        h0 = 9
    hours_span = max(0, int(round((dur_s or 3600) / 3600.0)))
    h1 = min(23, h0 + hours_span)

    def extract_window(hourly: dict[str, Any], idx_slice: list[int]) -> dict[str, Any] | None:
        temps = [hourly["temperature_2m"][i] for i in idx_slice if hourly["temperature_2m"][i] is not None]
        precs = [hourly["precipitation"][i] for i in idx_slice if hourly["precipitation"][i] is not None]
        winds = [hourly["wind_speed_10m"][i] for i in idx_slice if hourly["wind_speed_10m"][i] is not None]
        codes = [int(hourly["weather_code"][i]) for i in idx_slice if hourly["weather_code"][i] is not None]
        if not temps:
            return None
        best_code = max(codes, key=_wmo_severity) if codes else 0
        ic, txt = WMO_DESCRIPTIONS.get(best_code, ("🌡️", f"WMO {best_code}"))
        return {
            "ic": ic,
            "txt": txt,
            "t1": int(round(min(temps))),
            "t2": int(round(max(temps))),
            "p": round(sum(precs), 1) if precs else 0.0,
            "w": int(round(max(winds))) if winds else 0,
        }

    if not _ISO_DATE_RE.match(date_str):
        return None
    q_date = urllib.parse.quote(date_str, safe="-")
    arc_url = (
        f"https://archive-api.open-meteo.com/v1/archive?"
        f"latitude={lat:.2f}&longitude={lon:.2f}&start_date={q_date}&end_date={q_date}"
        f"&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m&timezone=Europe%2FZagreb"
    )
    data = _fetch_open_meteo_json(arc_url)
    if data and isinstance(data.get("hourly"), dict):
        hourly = data["hourly"]
        n_times = len(hourly.get("time") or [])
        idxs = [i for i in range(h0, min(h1 + 1, n_times))]
        if idxs:
            res = extract_window(hourly, idxs)
            if res is not None:
                return res

    # Fallback za zadnjih nekoliko dana ako jos nije uslo u archive endpoint
    try:
        age_days = (dt.date.today() - dt.date.fromisoformat(date_str)).days
    except Exception:
        age_days = 999
    if age_days <= 7:
        fc_url = (
            f"https://api.open-meteo.com/v1/forecast?"
            f"latitude={lat:.2f}&longitude={lon:.2f}"
            f"&hourly=temperature_2m,precipitation,weather_code,wind_speed_10m"
            f"&past_days=7&forecast_days=1&timezone=Europe%2FZagreb"
        )
        fc = _fetch_open_meteo_json(fc_url)
        if fc and isinstance(fc.get("hourly"), dict):
            hourly = fc["hourly"]
            times = hourly.get("time") or []
            idxs = [
                i for i, ts in enumerate(times)
                if ts.startswith(date_str) and len(ts) >= 13 and h0 <= int(ts[11:13]) <= h1
            ]
            if idxs:
                return extract_window(hourly, idxs)
    return None


def enrich_weather_for_tracks(tracks: list[dict[str, Any]], base: Path) -> None:
    """Dodaje povijesne vremenske uvjete za sve biciklisticke kategorije (osim commutea) i hike."""
    cache_file = base / "weather_cache.json"
    cache: dict[str, dict[str, Any]] = {}
    if cache_file.exists():
        try:
            cache = json.loads(cache_file.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    todo: list[tuple[dict[str, Any], float, float]] = []
    for t in tracks:
        if t.get("c") not in ("bike_road", "bike_gravel", "bike_mtb", "bike_ride", "hike") or t.get("cm"):
            t.pop("wx", None)
            continue
        aid = t["id"]
        if aid in cache and cache[aid]:
            t["wx"] = cache[aid]
            continue
        poly = t["p"][0] if isinstance(t["p"], list) else t["p"]
        # Dekodiraj samo prvu/srednju tocku lagano
        pts = _decode_polyline_pts(poly)
        if not pts:
            continue
        mid = pts[len(pts) // 2]
        todo.append((t, mid[0], mid[1]))

    if todo:
        print(f"Dohvacanje vremena s Open-Meteo za {len(todo)} MTB/hike ruta...", flush=True)
        fetched = 0
        with ThreadPoolExecutor(max_workers=3) as pool:
            futs = {
                pool.submit(
                    fetch_weather_for_activity, la, lo, t["d"], t["t"], int(t.get("dur") or 3600)
                ): t
                for t, la, lo in todo
            }
            for fut in as_completed(futs):
                t = futs[fut]
                wx = fut.result()
                if wx:
                    t["wx"] = wx
                    cache[t["id"]] = wx
                    fetched += 1
        cache_file.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
        print(f"  Vrijeme dohvaceno i spremljeno u cache: {fetched}/{len(todo)}", flush=True)


_Z14_N = 16384


def _decode_png_rgb(data: bytes) -> tuple[int, int, int, bytearray]:
    """Dekodiraj RGB/RGBA PNG bez vanjskih ovisnosti (PIL)."""
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Neispravan PNG potpis")
    pos = 8
    w = h = ct = 0
    idat = bytearray()
    while pos + 8 <= len(data):
        ln, typ = struct.unpack(">I4s", data[pos:pos + 8])
        if ln > len(data) - (pos + 12):
            raise ValueError("Neispravan PNG chunk")
        chunk = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            if len(chunk) < 10:
                raise ValueError("Neispravan PNG IHDR")
            w, h, _, ct = struct.unpack(">IIBB", chunk[:10])
            if w <= 0 or h <= 0 or w > _MAX_PNG_DIM or h > _MAX_PNG_DIM:
                raise ValueError("PNG dimenzije izvan dopuštenih granica")
        elif typ == b"IDAT":
            if len(idat) + len(chunk) > _MAX_PNG_UNCOMPRESSED:
                raise ValueError("PNG IDAT prelazi sigurnosni limit")
            idat.extend(chunk)
        elif typ == b"IEND":
            break
    if w <= 0 or h <= 0:
        raise ValueError("PNG ne sadrži IHDR")
    bpp = 3 if ct == 2 else (4 if ct == 6 else 1)
    stride = w * bpp
    expected_len = h * (1 + stride)
    if expected_len > _MAX_PNG_UNCOMPRESSED:
        raise ValueError("PNG izvan sigurnosnog limita memorije")
    dec = zlib.decompressobj()
    raw = dec.decompress(bytes(idat), expected_len + 1)
    if len(raw) != expected_len:
        raise ValueError("Neočekivana veličina dekomprimiranog PNG-a")
    out = bytearray(h * stride)
    prev = bytes(stride)
    i = 0
    for y in range(h):
        ft = raw[i]
        i += 1
        row = bytearray(raw[i:i + stride])
        i += stride
        if ft == 1:
            for x in range(bpp, stride):
                row[x] = (row[x] + row[x - bpp]) & 255
        elif ft == 2:
            for x in range(stride):
                row[x] = (row[x] + prev[x]) & 255
        elif ft == 3:
            for x in range(stride):
                a = row[x - bpp] if x >= bpp else 0
                row[x] = (row[x] + ((a + prev[x]) >> 1)) & 255
        elif ft == 4:
            for x in range(stride):
                a = row[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                row[x] = (row[x] + (a if (pa <= pb and pa <= pc) else (b if pb <= pc else c))) & 255
        out[y * stride:(y + 1) * stride] = row
        prev = row
    return w, h, bpp, out


def _decode_polyline_pts(enc: str) -> list[tuple[float, float]]:
    idx = lat = lng = 0
    out: list[tuple[float, float]] = []
    n = len(enc)
    while idx < n:
        shift = res = 0
        while True:
            b = ord(enc[idx]) - 63
            idx += 1
            res |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20 or idx >= n:
                break
        lat += ~(res >> 1) if (res & 1) else (res >> 1)
        shift = res = 0
        while True:
            b = ord(enc[idx]) - 63
            idx += 1
            res |= (b & 0x1F) << shift
            shift += 5
            if b < 0x20 or idx >= n:
                break
        lng += ~(res >> 1) if (res & 1) else (res >> 1)
        out.append((lat * 1e-5, lng * 1e-5))
    return out


def _ll_to_t14(lat: float, lon: float) -> tuple[int, int]:
    c = max(-85.05112878, min(85.05112878, lat))
    s = math.sin(c * math.pi / 180.0)
    my = 0.5 - math.log((1.0 + s) / (1.0 - s)) / (4.0 * math.pi)
    mx = (lon + 180.0) / 360.0
    return max(0, min(_Z14_N - 1, int(mx * _Z14_N))), max(0, min(_Z14_N - 1, int(my * _Z14_N)))


def _t14_center_lat(ty: int) -> float:
    n = math.pi * (1.0 - 2.0 * (ty + 0.5) / _Z14_N)
    return math.atan(math.sinh(n)) * 180.0 / math.pi


def _fetch_z11_sea_blocks(zx: int, zy: int) -> list[list[int]] | None:
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/{zx}/{zy}.png"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "GarminMapSea/1.0"})
            with urllib.request.urlopen(req, timeout=12) as resp:
                w, h, bpp, buf = _decode_png_rgb(resp.read())
            stride = w * bpp
            blocks: list[list[int]] = []
            for bx in range(8):
                for by in range(8):
                    has_land = False
                    for iy in range(by * 32, by * 32 + 32, 2):
                        row_off = iy * stride
                        for ix in range(bx * 32, bx * 32 + 32, 2):
                            o = row_off + ix * bpp
                            ele = (buf[o] * 256.0 + buf[o + 1] + buf[o + 2] / 256.0) - 32768.0
                            if ele > 1.0:
                                has_land = True
                                break
                        if has_land:
                            break
                    if not has_land:
                        blocks.append([bx, by])
            return blocks
        except Exception:
            if attempt < 2:
                time.sleep(0.5 * (attempt + 1))
    return None


def compute_sea_tiles_for_tracks(tracks: list[dict[str, Any]], cache_path: Path) -> list[list[int]]:
    """Prepoznaj cisto morske Z14 kvadrate (0% kopna) u obalnom pojasu uz Terrarium DEM."""
    coastal_visited: set[tuple[int, int]] = set()
    for t in tracks:
        enc_list = t.get("p")
        if not enc_list:
            continue
        encs = enc_list if isinstance(enc_list, list) else [enc_list]
        for enc in encs:
            pts = _decode_polyline_pts(enc)
            if not pts:
                continue
            ptx, pty = _ll_to_t14(*pts[0])
            if _t14_center_lat(pty) < 45.65:
                coastal_visited.add((ptx, pty))
            for la, lo in pts[1:]:
                tx, ty = _ll_to_t14(la, lo)
                steps = min(80, max(abs(tx - ptx), abs(ty - pty)))
                for k in range(1, steps + 1):
                    ix = round(ptx + (tx - ptx) * k / steps)
                    iy = round(pty + (ty - pty) * k / steps)
                    if _t14_center_lat(iy) < 45.65:
                        coastal_visited.add((ix, iy))
                ptx, pty = tx, ty

    if not coastal_visited:
        return []

    z11_needed: set[tuple[int, int]] = set()
    for tx, ty in coastal_visited:
        for dx in (-3, 0, 3):
            for dy in (-3, 0, 3):
                z11_needed.add(((tx + dx) >> 3, (ty + dy) >> 3))

    cache: dict[str, list[list[int]]] = {}
    if cache_path.exists():
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    missing = [(zx, zy) for (zx, zy) in sorted(z11_needed) if f"{zx},{zy}" not in cache]
    if missing:
        print(f"Provjera morskih Z14 kvadrata (Terrarium DEM) za {len(missing)} Z11 plocica...", flush=True)
        updated = 0
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = {pool.submit(_fetch_z11_sea_blocks, zx, zy): (zx, zy) for zx, zy in missing}
            for fut in as_completed(futs):
                zx, zy = futs[fut]
                res = fut.result()
                if res is not None:
                    cache[f"{zx},{zy}"] = res
                    updated += 1
        if updated:
            tmp_c = cache_path.with_suffix(".json.tmp")
            tmp_c.write_text(json.dumps(cache, separators=(",", ":")), encoding="utf-8")
            os.replace(tmp_c, cache_path)

    all_sea: set[tuple[int, int]] = set()
    for zx, zy in z11_needed:
        for bx, by in cache.get(f"{zx},{zy}", ()):
            all_sea.add((zx * 8 + bx, zy * 8 + by))

    near_sea: set[tuple[int, int]] = set()
    for tx, ty in coastal_visited:
        for dx in range(-6, 7):
            for dy in range(-6, 7):
                p = (tx + dx, ty + dy)
                if p in all_sea:
                    near_sea.add(p)

    return sorted([x, y] for (x, y) in near_sea)


_Z12_N = 4096


def _needs_dem_elevation_fix(t: dict[str, Any]) -> bool:
    ele = int(t.get("ele") or 0)
    km = max(0.1, float(t.get("km") or 0.0))
    ep = t.get("ep") or []
    ep_gain = sum(max(0, ep[i + 1] - ep[i]) for i in range(len(ep) - 1)) if len(ep) > 1 else 0
    if str(t.get("id", "")).startswith("extra_mytracks") and ele > 200:
        return True
    if ele > 3500 and (ele / km) > 40.0:
        return True
    if (
        int(t.get("y") or 9999) <= 2016
        and str(t.get("c", "")).startswith("bike")
        and ele > 400
        and ((ele / km) > 42.0 or (ep_gain > 0 and ele > ep_gain * 3.2))
    ):
        return True
    return False


def _fetch_dem_z12_tile(zx: int, zy: int) -> tuple[int, int, int, bytearray] | None:
    url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/{zx}/{zy}.png"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "GarminMapDemFix/1.0"})
            with urllib.request.urlopen(req, timeout=12) as resp:
                return _decode_png_rgb(resp.read())
        except Exception:
            if attempt < 2:
                time.sleep(0.5 * (attempt + 1))
    return None


def _sample_dem_z12_track(
    pts: list[tuple[float, float]],
    tile_mem: dict[tuple[int, int], tuple[int, int, int, bytearray] | None],
) -> list[float]:
    if not pts:
        return []
    sampled = [pts[0]]
    for pt in pts[1:-1]:
        if dist_m(sampled[-1], pt) >= 45.0:
            sampled.append(pt)
    if len(pts) > 1 and sampled[-1] != pts[-1]:
        sampled.append(pts[-1])

    eles: list[float] = []
    for lat, lon in sampled:
        c = max(-85.05112878, min(85.05112878, lat))
        s = math.sin(c * math.pi / 180.0)
        my = 0.5 - math.log((1.0 + s) / (1.0 - s)) / (4.0 * math.pi)
        mx = (lon + 180.0) / 360.0
        px = max(0.0, min(_Z12_N * 256.0 - 1.001, mx * _Z12_N * 256.0))
        py = max(0.0, min(_Z12_N * 256.0 - 1.001, my * _Z12_N * 256.0))
        tx = int(px // 256)
        ty = int(py // 256)
        key = (tx, ty)
        if key not in tile_mem:
            if len(tile_mem) >= 64:
                tile_mem.pop(next(iter(tile_mem)))
            tile_mem[key] = _fetch_dem_z12_tile(tx, ty)
        tile = tile_mem[key]
        if tile is None:
            continue
        w, h, bpp, buf = tile
        stride = w * bpp
        lx = px - tx * 256.0
        ly = py - ty * 256.0
        ix0 = max(0, min(w - 1, int(lx)))
        iy0 = max(0, min(h - 1, int(ly)))
        ix1 = min(w - 1, ix0 + 1)
        iy1 = min(h - 1, iy0 + 1)
        fx = lx - ix0
        fy = ly - iy0

        def pix_ele(ix: int, iy: int) -> float:
            o = iy * stride + ix * bpp
            return max(0.0, (buf[o] * 256.0 + buf[o + 1] + buf[o + 2] / 256.0) - 32768.0)

        e00 = pix_ele(ix0, iy0)
        e10 = pix_ele(ix1, iy0)
        e01 = pix_ele(ix0, iy1)
        e11 = pix_ele(ix1, iy1)
        e0 = e00 + (e10 - e00) * fx
        e1 = e01 + (e11 - e01) * fx
        eles.append(e0 + (e1 - e0) * fy)
    return eles


def fix_corrupted_elevations_with_dem(tracks: list[dict[str, Any]], cache_path: Path) -> int:
    """Korigiraj neispravne visinske podatke (stari GPS/MyTracks) pomocu Terrarium Z12 DEM-a."""
    cache: dict[str, dict[str, Any]] = {}
    if cache_path.exists():
        try:
            cache = json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    fixed = 0
    cache_dirty = False
    tile_mem: dict[tuple[int, int], tuple[int, int, int, bytearray] | None] = {}

    for t in tracks:
        tid = str(t.get("id") or "")
        if not tid:
            continue
        if tid in cache:
            rec = cache[tid]
            t["ele"] = int(rec["ele"])
            t["mine"] = rec.get("mine")
            t["maxe"] = rec.get("maxe")
            t["ep"] = rec.get("ep", [])
            fixed += 1
            continue
        if not _needs_dem_elevation_fix(t):
            continue
        enc_list = t.get("p")
        if not enc_list:
            continue
        encs = enc_list if isinstance(enc_list, list) else [enc_list]
        pts: list[tuple[float, float]] = []
        for enc in encs:
            pts.extend(_decode_polyline_pts(enc))
        if len(pts) < 2:
            continue
        eles = _sample_dem_z12_track(pts, tile_mem)
        if len(eles) < 2:
            continue
        orig_ele = int(t.get("ele") or 0)
        ele_gain = calc_ele_gain(eles, threshold=5.0)
        mine = int(round(min(eles)))
        maxe = int(round(max(eles)))
        ep = downsample_profile(eles, 24)
        cache[tid] = {"ele": ele_gain, "mine": mine, "maxe": maxe, "ep": ep, "orig_ele": orig_ele}
        t["ele"] = ele_gain
        t["mine"] = mine
        t["maxe"] = maxe
        t["ep"] = ep
        cache_dirty = True
        fixed += 1
        print(f"DEM visina korigirana [{t.get('d')} {t.get('n')}]: +{orig_ele} m -> +{ele_gain} m ({mine}..{maxe} m)", flush=True)

    if cache_dirty:
        tmp_c = cache_path.with_suffix(".json.tmp")
        tmp_c.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp_c, cache_path)
    return fixed


def _fetch_osrm_bike_bridge(
    a: tuple[float, float],
    b: tuple[float, float],
    max_ratio: float = 1.6,
    max_snap_m: float = 120.0,
) -> tuple[list[list[float]] | None, str]:
    """Dohvati cestovni/makadamski OSRM spoj izmedju dvije tocke uz kontrolu obilaska i snapa."""
    direct = dist_m(a, b)
    if direct <= 0:
        return None, "zero"
    osrm_base = os.environ.get("MOJE_RUTE_OSRM_URL", "https://router.project-osrm.org").strip().rstrip("/")
    url = (
        f"{osrm_base}/route/v1/bike/"
        f"{a[1]:.6f},{a[0]:.6f};{b[1]:.6f},{b[0]:.6f}"
        f"?overview=full&geometries=geojson"
    )
    req = urllib.request.Request(url, headers={"User-Agent": "MojeRute/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return None, f"err:{exc}"
    if data.get("code") != "Ok" or not data.get("routes"):
        return None, "no_route"
    route = data["routes"][0]
    r_dist = float(route.get("distance") or 0.0)
    coords = route.get("geometry", {}).get("coordinates") or []
    if len(coords) < 3 or r_dist <= 0:
        return None, f"short:{len(coords)}"
    if r_dist > direct * max_ratio:
        return None, f"ratio:{r_dist/direct:.2f}"
    first_pt = (float(coords[0][1]), float(coords[0][0]))
    last_pt = (float(coords[-1][1]), float(coords[-1][0]))
    snap_a = dist_m(a, first_pt)
    snap_b = dist_m(b, last_pt)
    if snap_a > max_snap_m or snap_b > max_snap_m:
        return None, f"snap:{snap_a:.0f}/{snap_b:.0f}"

    mid_pts: list[list[float]] = []
    prev = a
    for lo, la in coords:
        cand = (round(float(la), 5), round(float(lo), 5))
        if dist_m(cand, a) < 8.0 or dist_m(cand, b) < 8.0:
            continue
        if dist_m(cand, prev) >= 5.0:
            mid_pts.append([cand[0], cand[1]])
            prev = cand
    if not mid_pts:
        return None, "empty_mid"
    return mid_pts, f"ok:{r_dist:.0f}m({r_dist/direct:.2f}x,{len(mid_pts)}pts)"


def route_mtb_gaps_with_osrm(
    tracks: list[dict[str, Any]],
    cache_path: Path,
    min_gap_m: float = 350.0,
    max_gap_m: float = 2600.0,
    max_ratio: float = 1.6,
    max_snap_m: float = 120.0,
) -> int:
    """Rekonstruiraj ravne GPS prekide (min_gap..max_gap) po cesti za bike_mtb rute uz lokalni kes."""
    cache: dict[str, list[list[float]] | None] = {}
    if cache_path.exists():
        try:
            loaded = json.loads(cache_path.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                cache = loaded
        except Exception:
            cache = {}

    routed_tracks = 0
    cache_dirty = False
    for t in tracks:
        tid = str(t.get("id") or "")
        if t.get("c") != "bike_mtb" or tid in SKIP_GAP_ROUTING_IDS:
            continue
        enc_val = t.get("p")
        if not enc_val:
            continue
        encs = enc_val if isinstance(enc_val, list) else [enc_val]
        segs = [_decode_polyline_pts(e) for e in encs]
        changed = False
        new_segs: list[list[tuple[float, float]]] = []
        for seg in segs:
            if len(seg) < 2:
                new_segs.append(seg)
                continue
            rebuilt: list[tuple[float, float]] = [seg[0]]
            for idx in range(1, len(seg)):
                prev = rebuilt[-1]
                cur = seg[idx]
                d = dist_m(prev, cur)
                if min_gap_m < d <= max_gap_m:
                    key = f"{prev[0]:.5f},{prev[1]:.5f}->{cur[0]:.5f},{cur[1]:.5f}"
                    if key not in cache:
                        bridge_pts, status = _fetch_osrm_bike_bridge(prev, cur, max_ratio=max_ratio, max_snap_m=max_snap_m)
                        cache[key] = bridge_pts
                        cache_dirty = True
                        print(f"OSRM prekid [{t.get('d')} {t.get('n')} ({tid})] {d:.0f}m -> {status}", flush=True)
                        time.sleep(0.25)
                    cached_pts = cache.get(key)
                    if cached_pts:
                        for p in cached_pts:
                            rebuilt.append((float(p[0]), float(p[1])))
                        changed = True
                rebuilt.append(cur)
            new_segs.append(rebuilt)
        if changed:
            t["p"] = encode_polyline(new_segs[0]) if len(new_segs) == 1 else [encode_polyline(s) for s in new_segs]
            t["pts"] = sum(len(s) for s in new_segs)
            routed_tracks += 1

    if cache_dirty:
        tmp_c = cache_path.with_suffix(".json.tmp")
        tmp_c.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp_c, cache_path)
    return routed_tracks


def apply_activity_overrides(
    tracks: list[dict[str, Any]],
    planned_tracks: list[dict[str, Any]],
    overrides_path: Path,
    summary: dict[str, Any],
) -> int:
    """Primijeni rucne izmjene naziva/kategorija spremljene u activity_overrides.json."""
    if not overrides_path.exists():
        return 0
    try:
        overrides = json.loads(overrides_path.read_text(encoding="utf-8"))
    except Exception:
        return 0
    if not isinstance(overrides, dict) or not overrides:
        return 0
    applied = 0
    for t in tracks:
        ov = overrides.get(str(t.get("id")))
        if not ov:
            continue
        if ov.get("n"):
            t["n"] = ov["n"]
        if ov.get("ty"):
            t["ty"] = ov["ty"]
        if ov.get("c") and ov["c"] != "planned":
            if ov["c"] in COMPLETED_CATS:
                t["c"] = ov["c"]
            else:
                t["c"], legacy_cm = normalize_category(ov["c"], t.get("ty"), ov.get("cm"), ov.get("cm_src") or ("manual" if "cm" in ov else None))
                if legacy_cm and "cm" not in ov:
                    t["cm"] = 1
                    t["cm_src"] = "manual"
        if "cm" in ov and ov["cm"] is not None:
            t["cm"] = 1 if ov["cm"] else 0
            t["cm_src"] = "manual"
        applied += 1
    for p in planned_tracks:
        ov = overrides.get(str(p.get("id")))
        if ov and ov.get("n"):
            p["n"] = ov["n"]
            applied += 1
    for cat_key in COMPLETED_CATS:
        summary[cat_key] = sum(1 for x in tracks if x.get("c") == cat_key)
    summary["commute_count"] = sum(1 for x in tracks if x.get("cm"))
    summary["commute_km"] = round(sum(float(x.get("km") or 0.0) for x in tracks if x.get("cm")), 1)
    return applied


def _brief_track(t: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(t.get("id") or ""),
        "n": str(t.get("n") or ""),
        "d": str(t.get("d") or ""),
        "t": str(t.get("t") or ""),
        "km": t.get("km", 0),
        "c": str(t.get("c") or ""),
    }


def _load_courses_map(course_list: list[dict[str, Any]]) -> dict[str, str]:
    out: dict[str, str] = {}
    for cr in course_list:
        if not isinstance(cr, dict):
            continue
        cid = str(cr.get("courseId") or "").strip()
        cname = (cr.get("courseName") or cr.get("name") or "").strip()
        if cid:
            out[cid] = cname
    return out


def _build_course_track_from_gpx(
    cid: str,
    cname: str,
    cgpx: Path,
    custom_descs: dict[str, str],
    km_api: float = 0.0,
    ele_api: int = 0,
) -> dict[str, Any] | None:
    pts, raw_eles = parse_gpx(cgpx)
    eles = interpolate_eles(raw_eles)
    segs = clean_and_split_segments(pts, max_jump_m=3000.0)
    flat_pts = [pt for seg in segs for pt in seg]
    if len(flat_pts) < 2:
        return None
    km_geo = round(sum(dist_m(seg[k], seg[k + 1]) for seg in segs for k in range(len(seg) - 1)) / 1000.0, 2)
    ele_gain = ele_api if ele_api > 0 else calc_ele_gain(eles, threshold=2.0)
    src_label = "Garmin Explore / MTB Planning" if cid in MTB_PLANNING_COURSE_IDS else "Garmin Connect Courses"
    pact: dict[str, Any] = {
        "id": f"course_{cid}",
        "course_id": cid,
        "n": cname,
        "c": "planned",
        "src": src_label,
        "km": km_api if km_api > 0 else km_geo,
        "ele": ele_gain,
    }
    desc, is_loop = build_description(pact, flat_pts, eles, custom_descs)
    pact["pts"] = len(flat_pts)
    pact["mine"] = int(round(min(eles))) if eles else None
    pact["maxe"] = int(round(max(eles))) if eles else None
    pact["ep"] = downsample_profile(eles, 24)
    pact["loop"] = is_loop
    pact["desc"] = desc
    pub_segs = apply_privacy_zones_to_segments(segs)
    if not pub_segs:
        return None
    pact["p"] = encode_polyline(pub_segs[0]) if len(pub_segs) == 1 else [encode_polyline(s) for s in pub_segs]
    return pact


def build_planned_tracks(
    base: Path,
    client: Any,
    custom_descs: dict[str, str],
    skip_download: bool = False,
) -> tuple[list[dict[str, Any]], bool]:
    """Izgradi listu planiranih ruta iz planned_gpx/ i Garmin Connect courses (uz lokalni fallback za MTB planning)."""
    planned_tracks: list[dict[str, Any]] = []
    planned_dir = base / "planned_gpx"
    planned_meta: dict[str, dict[str, Any]] = {}
    if (planned_dir / "meta.json").exists():
        planned_meta = json.loads((planned_dir / "meta.json").read_text(encoding="utf-8"))
    if planned_dir.exists():
        for pf in sorted(planned_dir.glob("*.gpx")):
            pts, raw_eles, meta_name, _, _ = parse_gpx_full(pf)
            eles = interpolate_eles(raw_eles)
            segs = clean_and_split_segments(pts, max_jump_m=3000.0)
            flat_pts = [pt for seg in segs for pt in seg]
            if len(flat_pts) < 2:
                continue
            ov = planned_meta.get(pf.stem, {})
            km = round(
                sum(dist_m(seg[k], seg[k + 1]) for seg in segs for k in range(len(seg) - 1)) / 1000.0,
                2,
            )
            ele_gain = calc_ele_gain(eles, threshold=2.0)
            pact: dict[str, Any] = {
                "id": f"plan_{pf.stem}",
                "n": str(ov.get("n") or meta_name or pf.stem).strip(),
                "c": "planned",
                "src": str(ov.get("src") or "Lokalno / Planirano"),
                "km": km,
                "ele": ele_gain,
            }
            desc, is_loop = build_description(pact, flat_pts, eles, custom_descs)
            pact["pts"] = len(flat_pts)
            pact["mine"] = int(round(min(eles))) if eles else None
            pact["maxe"] = int(round(max(eles))) if eles else None
            pact["ep"] = downsample_profile(eles, 24)
            pact["loop"] = is_loop
            pact["desc"] = desc
            pub_segs = apply_privacy_zones_to_segments(segs)
            if not pub_segs:
                continue
            pact["p"] = encode_polyline(pub_segs[0]) if len(pub_segs) == 1 else [encode_polyline(s) for s in pub_segs]
            planned_tracks.append(pact)

    courses_dir = base / "courses_gpx"
    courses_dir.mkdir(parents=True, exist_ok=True)
    courses_idx_file = courses_dir / "courses_index.json"
    prev_courses: list[dict[str, Any]] = []
    if courses_idx_file.exists():
        try:
            prev_courses = json.loads(courses_idx_file.read_text(encoding="utf-8"))
        except Exception:
            prev_courses = []
    prev_map = _load_courses_map(prev_courses)

    course_list: list[dict[str, Any]] = []
    courses_changed = False
    if client is not None and hasattr(client, "get_courses"):
        try:
            raw_courses = client.get_courses()
            if isinstance(raw_courses, dict):
                cand = raw_courses.get("coursesForUser")
                valid_courses = cand if isinstance(cand, list) else None
            elif isinstance(raw_courses, list):
                valid_courses = raw_courses
            else:
                valid_courses = None
            if valid_courses is None or not all(isinstance(cr, dict) for cr in valid_courses):
                print("Upozorenje: get_courses je vratio neočekivan oblik — zadržavam prethodni courses_index.json", flush=True)
            else:
                new_map = _load_courses_map(valid_courses)
                # Prazan odgovor dok su prije postojale rute tretiramo kao grešku/prazan cache;
                # posljedica: brisanje baš zadnje rute na Garminu ne prođe automatski.
                if prev_map and not new_map:
                    print("Upozorenje: get_courses je vratio prazan popis dok je prethodni bio pun — zadržavam prethodni courses_index.json", flush=True)
                else:
                    course_list = valid_courses
                    if prev_map or new_map:
                        added_ids = sorted(set(new_map) - set(prev_map))
                        removed_ids = sorted(set(prev_map) - set(new_map))
                        if added_ids:
                            print(
                                f"[courses] Dodano {len(added_ids)}: "
                                + ", ".join(f"{cid} ({new_map[cid]})" for cid in added_ids),
                                flush=True,
                            )
                        if removed_ids:
                            print(
                                f"[courses] Uklonjeno s Garmina {len(removed_ids)}: "
                                + ", ".join(f"{cid} ({prev_map[cid]})" for cid in removed_ids),
                                flush=True,
                            )
                        courses_changed = bool(added_ids or removed_ids)
                    _atomic_write_text(courses_idx_file, json.dumps(course_list, ensure_ascii=False, indent=2))
        except Exception as exc:
            print(f"Upozorenje: get_courses nije uspio ({exc})", flush=True)
    if not course_list and prev_courses:
        course_list = prev_courses

    seen_course_ids: set[str] = set()
    for cr in course_list:
        cid = str(cr.get("courseId") or "")
        cname = (cr.get("courseName") or cr.get("name") or "").strip()
        if not cid or not cname:
            continue
        seen_course_ids.add(cid)
        cname_low = cname.lower()
        if any(sk in cname_low for sk in SKIP_COURSE_SUBSTRINGS):
            continue
        cgpx = courses_dir / f"course_{cid}.gpx"
        if not cgpx.exists() and client is not None and hasattr(client, "download_course") and not skip_download:
            try:
                raw_bytes = client.download_course(cid, fmt="gpx")
                if raw_bytes and (b"<trkpt" in raw_bytes or b"<rtept" in raw_bytes):
                    cgpx.write_bytes(raw_bytes)
            except Exception as exc:
                print(f"Upozorenje: download_course({cid}) neuspjeh ({exc})", flush=True)
        if not cgpx.exists():
            continue
        km_api = round(float(cr.get("distanceInMeters") or 0.0) / 1000.0, 2)
        ele_api = int(round(float(cr.get("elevationGain") or 0.0)))
        pact = _build_course_track_from_gpx(cid, cname, cgpx, custom_descs, km_api=km_api, ele_api=ele_api)
        if pact is not None:
            planned_tracks.append(pact)

    # Lokalni fallback za mtb_planning_course_ids ako su uklonjeni s Garmin Connecta.
    for cid in sorted(str(x) for x in MTB_PLANNING_COURSE_IDS):
        if cid in seen_course_ids:
            continue
        cgpx = courses_dir / f"course_{cid}.gpx"
        if not cgpx.is_file():
            continue
        _, _, gpx_name, _, _ = parse_gpx_full(cgpx)
        cname = (gpx_name or prev_map.get(cid) or f"course_{cid}").strip()
        if any(sk in cname.lower() for sk in SKIP_COURSE_SUBSTRINGS):
            continue
        pact = _build_course_track_from_gpx(cid, cname, cgpx, custom_descs)
        if pact is None:
            continue
        # Ista trasa već postoji u planned_gpx/ (ručno spremljena kopija): ne prikazuj je dvaput.
        if any(p["id"].startswith("plan_") and p.get("p") == pact["p"] for p in planned_tracks):
            continue
        print(
            f"[courses] Upozorenje: mtb_planning ruta course_{cid} više nije na Garminu — zadržana iz lokalne arhive ({cgpx.name}).",
            flush=True,
        )
        planned_tracks.append(pact)

    planned_tracks.sort(
        key=lambda t: (
            0 if "MTB Planning" in t.get("src", "") else (1 if "My Tracks" in t.get("src", "") else 2),
            t["n"].lower(),
        )
    )
    return planned_tracks, courses_changed


def sync_latest_activities(
    base: Path,
    archive_catalog_dir: Path,
    gpx_dir: Path,
    www_dir: Path,
    tokenstore: Path,
    custom_descs: dict[str, str],
    client: Garmin | None = None,
    days: int = 14,
) -> dict[str, Any] | None:
    """Brzo dohvaća najnovije aktivnosti (zadnjih N dana) i dodaje samo nove u tracks_data.js."""
    out_js = www_dir / "tracks_data.js"
    if not out_js.exists():
        return None
    try:
        raw_js = out_js.read_text(encoding="utf-8")
        existing_payload = json.loads(raw_js[raw_js.index("{"):raw_js.rindex("}") + 1])
    except Exception:
        return None
    if not isinstance(existing_payload, dict) or not isinstance(existing_payload.get("tracks"), list):
        return None

    load_routes_config(base)
    tracks: list[dict[str, Any]] = list(existing_payload.get("tracks", []))
    planned_tracks: list[dict[str, Any]] = list(existing_payload.get("planned", []))
    summary: dict[str, Any] = dict(existing_payload.get("summary", {}))

    if client is None:
        if Garmin is None:
            raise RuntimeError("Garmin Connect biblioteka nije instalirana na poslužitelju")
        client = Garmin()
        client.login(tokenstore=str(tokenstore))

    today_plus = (dt.date.today() + dt.timedelta(days=1)).isoformat()
    start_q = (dt.date.today() - dt.timedelta(days=days)).isoformat()
    recent_api = fetch_api_catalog(client, start_q, today_plus)

    archive_catalog_dir.mkdir(parents=True, exist_ok=True)
    api_cache_file = archive_catalog_dir / "api_catalog.json"
    cached_api: dict[str, dict[str, Any]] = {}
    if api_cache_file.exists():
        try:
            cached_api = json.loads(api_cache_file.read_text(encoding="utf-8"))
        except Exception:
            cached_api = {}
    cached_api.update(recent_api)
    api_cache_file.write_text(json.dumps(cached_api, ensure_ascii=False), encoding="utf-8")

    existing_ids: set[str] = set()
    for t in tracks:
        existing_ids.add(str(t.get("id") or ""))
        for mid in t.get("merged") or []:
            existing_ids.add(str(mid))

    new_ids = sorted(
        (aid for aid in recent_api if aid not in existing_ids),
        key=lambda k: (recent_api[k]["d"], recent_api[k]["t"]),
    )

    courses_changed = False
    if hasattr(client, "get_courses"):
        try:
            fresh_planned, _ = build_planned_tracks(base, client, custom_descs, skip_download=False)
            prev_pub_courses = {
                str(p.get("id")): str(p.get("n") or "")
                for p in planned_tracks
                if isinstance(p, dict) and str(p.get("id") or "").startswith("course_")
            }
            cand_planned = [dict(p) for p in fresh_planned]
            apply_activity_overrides([], cand_planned, base / "activity_overrides.json", {})
            new_pub_courses = {
                str(p.get("id")): str(p.get("n") or "")
                for p in cand_planned
                if isinstance(p, dict) and str(p.get("id") or "").startswith("course_")
            }
            if new_pub_courses != prev_pub_courses:
                courses_changed = True
                planned_tracks = fresh_planned
        except Exception as exc:
            print(f"Upozorenje: osvježavanje planiranih ruta nije uspjelo ({exc})", flush=True)

    latest_brief = _brief_track(tracks[0]) if tracks else None
    if not new_ids and not courses_changed:
        summary["added_count"] = 0
        summary["added"] = []
        summary["latest"] = latest_brief
        return summary

    if new_ids:
        gpx_dir.mkdir(parents=True, exist_ok=True)
        for aid in new_ids:
            gpx_file = gpx_dir / f"activity_{aid}.gpx"
            nogps_file = gpx_dir / f"activity_{aid}.nogps"
            if not gpx_file.exists():
                download_one_gpx(client, aid, gpx_file, nogps_file)

        try:
            api_gear = fetch_api_gear(client)
            if api_gear:
                (archive_catalog_dir / "api_gear.json").write_text(
                    json.dumps(
                        {
                            "fetched_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                            "gear": api_gear,
                        },
                        ensure_ascii=False,
                        indent=2,
                    ),
                    encoding="utf-8",
                )
        except Exception as exc:
            print(f"Upozorenje: fetch_api_gear nije uspio ({exc})", flush=True)

    gear_items, act_to_gear = load_gear_data(archive_catalog_dir)

    new_tracks: list[dict[str, Any]] = []
    for aid in new_ids:
        gpx_file = gpx_dir / f"activity_{aid}.gpx"
        if not gpx_file.exists():
            continue
        pts, raw_eles = parse_gpx(gpx_file)
        keep_n = KEEP_SEGMENTS.get(aid)
        if keep_n:
            pts, raw_eles = keep_leading_segments(pts, raw_eles, keep_n)
        eles = interpolate_eles(raw_eles)
        segs = clean_and_split_segments(pts, bridge_m=BRIDGE_GAP_OVERRIDES.get(aid, BRIDGE_GAP_M))
        flat_pts = [pt for seg in segs for pt in seg]
        if len(flat_pts) < 2:
            continue
        act = dict(recent_api[aid])
        act["c"] = _reclassify_catalog_item(act)
        if aid in act_to_gear:
            g_obj = act_to_gear[aid]
            act["g"] = g_obj["name"]
            g_obj["last_used"] = max(g_obj.get("last_used") or "", f"{act['d']} {act['t']}".strip())

        if act["c"].startswith("bike_") and compute_auto_commute(flat_pts):
            act["cm"] = 1
        desc, is_loop = build_description(act, flat_pts, eles, custom_descs)
        act["pts"] = len(flat_pts)
        act["mine"] = int(round(min(eles))) if eles else None
        act["maxe"] = int(round(max(eles))) if eles else None
        act["ep"] = downsample_profile(eles, 24)
        act["loop"] = is_loop
        act["desc"] = desc
        pub_segs = apply_privacy_zones_to_segments(segs)
        if not pub_segs:
            continue
        act["p"] = encode_polyline(pub_segs[0]) if len(pub_segs) == 1 else [encode_polyline(s) for s in pub_segs]
        new_tracks.append(act)

    if not new_tracks and not courses_changed:
        summary["added_count"] = 0
        summary["added"] = []
        summary["latest"] = latest_brief
        return summary

    tracks.extend(new_tracks)
    tracks.sort(key=lambda t: (t.get("d", ""), t.get("t", "")), reverse=True)

    ov_applied = apply_activity_overrides(tracks, planned_tracks, base / "activity_overrides.json", summary)
    if os.environ.get("MOJE_RUTE_DISABLE_WEATHER", "").strip() != "1":
        enrich_weather_for_tracks(new_tracks, base)
    gaps_new = 0
    if os.environ.get("MOJE_RUTE_DISABLE_OSRM", "").strip() != "1":
        gaps_new = route_mtb_gaps_with_osrm(new_tracks, base / "gap_routes_cache.json")
    dem_new = fix_corrupted_elevations_with_dem(new_tracks, base / "dem_ele_cache.json")
    existing_sea = existing_payload.get("sea_tiles") or []
    new_sea = compute_sea_tiles_for_tracks(new_tracks, base / "sea_tiles_cache.json")
    if new_sea:
        seen_sea = {tuple(pair) for pair in existing_sea if len(pair) == 2}
        sea_tiles = list(existing_sea)
        for pair in new_sea:
            tp = (pair[0], pair[1])
            if tp not in seen_sea:
                seen_sea.add(tp)
                sea_tiles.append(pair)
    else:
        sea_tiles = list(existing_sea)

    prev_gear_by_id = {
        str(g.get("id") or ""): g
        for g in (existing_payload.get("gear") or [])
        if isinstance(g, dict) and g.get("id")
    }
    payload_gear = sorted(
        [
            {
                "id": g["id"],
                "name": g["name"],
                "type": g["type"],
                "status": g["status"],
                "date_begin": g["date_begin"],
                "max_km": g["max_km"],
                "km": (
                    g["api_km"]
                    if g.get("api_km") is not None
                    else prev_gear_by_id.get(g["id"], {}).get("km", round(g["km"], 1))
                ),
                "activities": (
                    g["api_activities"]
                    if g.get("api_activities") is not None
                    else prev_gear_by_id.get(g["id"], {}).get("activities", g["cnt"])
                ),
                "last_used": max(
                    g.get("last_used") or "",
                    str(prev_gear_by_id.get(g["id"], {}).get("last_used") or ""),
                ),
            }
            for g in gear_items
        ],
        key=lambda item: (item["last_used"] or "", item["date_begin"] or "", item["name"].lower()),
        reverse=True,
    )
    if not payload_gear and existing_payload.get("gear"):
        payload_gear = list(existing_payload["gear"])

    summary["total"] = len(tracks)
    for cat_key in COMPLETED_CATS:
        summary[cat_key] = sum(1 for t in tracks if t.get("c") == cat_key)
    summary["commute_count"] = sum(1 for t in tracks if t.get("cm"))
    summary["commute_km"] = round(sum(float(t.get("km") or 0.0) for t in tracks if t.get("cm")), 1)
    recent_cutoff = (dt.date.today() - dt.timedelta(days=60)).isoformat()
    summary["recent_count"] = sum(1 for t in tracks if t.get("d", "") >= recent_cutoff)
    summary["multi_segment_tracks"] = sum(1 for t in tracks if isinstance(t.get("p"), list))
    summary["min_date"] = tracks[-1]["d"] if tracks else None
    summary["max_date"] = tracks[0]["d"] if tracks else None
    summary["total_km"] = round(sum(float(t.get("km") or 0.0) for t in tracks), 1)
    summary["overrides_applied"] = ov_applied
    summary["gaps_routed"] = int(summary.get("gaps_routed") or 0) + gaps_new
    summary["dem_ele_fixed"] = int(summary.get("dem_ele_fixed") or 0) + dem_new
    summary["sea_tiles_count"] = len(sea_tiles)
    summary["planned_count"] = len(planned_tracks)
    summary["added_count"] = len(new_tracks)
    summary["added"] = [
        _brief_track(t) for t in sorted(new_tracks, key=lambda x: (x.get("d", ""), x.get("t", "")), reverse=True)
    ]
    summary["latest"] = _brief_track(tracks[0]) if tracks else None

    payload = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "summary": summary,
        "gear": payload_gear,
        "sea_tiles": sea_tiles,
        "tracks": tracks,
        "planned": planned_tracks,
    }
    tmp_js = www_dir / "tracks_data.js.tmp"
    tmp_js.write_text(
        "window.GARMIN_MAP_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    os.chmod(tmp_js, get_data_file_mode())
    os.replace(tmp_js, out_js)
    return summary


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Sinkronizacija svih Garmin GPX aktivnosti za web kartu.")
    parser.add_argument("--base-dir", type=Path, default=Path("/opt/garmin-map"))
    parser.add_argument("--login", action="store_true", help="Interaktivna prijava na Garmin Connect i spremanje tokena u .garminconnect/")
    parser.add_argument("--incremental", action="store_true", help="Dohvati samo zadnjih 60 dana preko API-ja")
    parser.add_argument("--latest", action="store_true", help="Brzo dohvati najnovije aktivnosti (zadnjih 14 dana) bez ponovnog parsiranja cijele arhive")
    parser.add_argument("--skip-download", action="store_true", help="Samo regeneriraj tracks_data.js iz keša")
    parser.add_argument("--planned-only", action="store_true", help="Brzo osvježi samo planirane rute bez ponovnog parsiranja odrađenih")
    parser.add_argument("--since", default=os.environ.get("MOJE_RUTE_SINCE", "").strip() or None, help="Početni YYYY-MM-DD datum za inkrementalni dohvat (zadano zadnjih 60 dana)")
    parser.add_argument("--no-osrm", action="store_true", help="Isključi slanje GPS prekida javnom/vanjskom OSRM poslužitelju")
    parser.add_argument("--no-weather", action="store_true", help="Isključi dohvat povijesnog vremena s Open-Meteo API-ja")
    parser.add_argument("--workers", type=int, default=4)
    return parser


def main_args(argv: list[str] | None = None) -> int:
    if hasattr(os, "umask"):
        os.umask(0o027)
    parser = build_arg_parser()
    args = parser.parse_args(argv)
    if args.no_osrm:
        os.environ["MOJE_RUTE_DISABLE_OSRM"] = "1"
    if args.no_weather:
        os.environ["MOJE_RUTE_DISABLE_WEATHER"] = "1"
    if args.login:
        return interactive_garmin_login(args.base_dir)

    with _process_sync_lock(args.base_dir):
        return _run_main(args)


def main() -> int:
    return main_args(None)


def check_writable_dirs(base_dir: Path) -> tuple[bool, str]:
    """Provjeri prava pisanja za baznu mapu, www/ i planned_gpx/ prije synca."""
    uid = os.getuid() if hasattr(os, "getuid") else "?"
    for d in (base_dir, base_dir / "www", base_dir / "planned_gpx"):
        try:
            d.mkdir(parents=True, exist_ok=True)
            if hasattr(os, "geteuid") and not os.access(d, os.W_OK | os.X_OK):
                raise PermissionError(f"Nema W_OK/X_OK za {d}")
            probe = d / f".write_probe.{os.getpid()}"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink(missing_ok=True)
        except OSError as exc:
            return False, (
                f"Nema prava pisanja u {d} (uid={uid}: {exc}). "
                f"Za Docker pokreni: mkdir -p data/www && sudo chown -R 10001:10001 data && "
                f"sudo chown 10001:101 data/www && sudo chmod 751 data && sudo chmod 2750 data/www"
            )
    return True, ""


def _run_main(args: argparse.Namespace) -> int:
    base = args.base_dir
    ok_wr, wr_msg = check_writable_dirs(base)
    if not ok_wr:
        print(f"[sync] GREŠKA: {wr_msg}", file=sys.stderr, flush=True)
        return 2
    load_routes_config(base)
    archive_catalog_dir = base / "archive_catalog"
    gpx_dir = base / "archive_gpx"
    www_dir = base / "www"
    tokenstore = base / ".garminconnect"
    if not tokenstore.exists():
        tokenstore = Path("~/.garminconnect").expanduser()
    ensure_secure_tokenstore(tokenstore)

    gpx_dir.mkdir(parents=True, exist_ok=True)
    www_dir.mkdir(parents=True, exist_ok=True)

    desc_file = base / "route_descriptions.json"
    custom_descs: dict[str, str] = {}
    if desc_file.exists():
        custom_descs = json.loads(desc_file.read_text(encoding="utf-8"))

    if args.latest:
        latest_summary = sync_latest_activities(
            base, archive_catalog_dir, gpx_dir, www_dir, tokenstore, custom_descs
        )
        if latest_summary is not None:
            print(json.dumps(latest_summary, ensure_ascii=False, indent=2))
            print(f"@@MOJE_RUTE_SUMMARY@@{json.dumps(latest_summary, ensure_ascii=False)}", flush=True)
            return 0
        args.incremental = True

    out_js = www_dir / "tracks_data.js"
    client: Garmin | None = None
    existing_payload: dict[str, Any] | None = None
    if args.planned_only and out_js.exists():
        try:
            raw_js = out_js.read_text(encoding="utf-8")
            existing_payload = json.loads(raw_js[raw_js.index("{"):raw_js.rindex("}") + 1])
        except Exception:
            existing_payload = None

    if existing_payload is not None:
        tracks = existing_payload.get("tracks", [])
        payload_gear = existing_payload.get("gear", [])
        summary = dict(existing_payload.get("summary", {}))
    elif args.planned_only:
        tracks = []
        payload_gear = []
        summary = {
            "total": 0,
            "planned_count": 0,
            **{ck: 0 for ck in COMPLETED_CATS},
            "commute_count": 0,
            "commute_km": 0.0,
            "recent_count": 0,
            "merged_groups": 0,
            "multi_segment_tracks": 0,
            "min_date": None,
            "max_date": None,
            "total_km": 0.0,
        }
    else:
        tracks, payload_gear, summary, client = build_completed_data(
            args, base, archive_catalog_dir, gpx_dir, tokenstore, custom_descs
        )

    # Planirane rute (lokalne planned_gpx + Garmin Connect Courses / MTB Planning)
    planned_tracks, _ = build_planned_tracks(
        base, client, custom_descs, skip_download=bool(getattr(args, "skip_download", False))
    )

    ov_applied = apply_activity_overrides(tracks, planned_tracks, base / "activity_overrides.json", summary)
    summary["overrides_applied"] = ov_applied
    if existing_payload is None:
        print("[stage] Obrada ruta", flush=True)
        if not getattr(args, "no_weather", False) and os.environ.get("MOJE_RUTE_DISABLE_WEATHER", "").strip() != "1":
            enrich_weather_for_tracks(tracks, base)
        gaps_routed = 0
        if not getattr(args, "no_osrm", False) and os.environ.get("MOJE_RUTE_DISABLE_OSRM", "").strip() != "1":
            gaps_routed = route_mtb_gaps_with_osrm(tracks, base / "gap_routes_cache.json")
        summary["gaps_routed"] = gaps_routed
        dem_fixed = fix_corrupted_elevations_with_dem(tracks, base / "dem_ele_cache.json")
        sea_tiles = compute_sea_tiles_for_tracks(tracks, base / "sea_tiles_cache.json")
    else:
        dem_fixed = int(summary.get("dem_ele_fixed") or 0)
        sea_tiles = list(existing_payload.get("sea_tiles") or [])
    print("[stage] Generiranje karte", flush=True)
    summary["dem_ele_fixed"] = dem_fixed
    summary["sea_tiles_count"] = len(sea_tiles)
    summary["planned_count"] = len(planned_tracks)
    payload = {
        "generated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "summary": summary,
        "gear": payload_gear,
        "sea_tiles": sea_tiles,
        "tracks": tracks,
        "planned": planned_tracks,
    }

    tmp_js = www_dir / "tracks_data.js.tmp"
    tmp_js.write_text(
        "window.GARMIN_MAP_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n",
        encoding="utf-8",
    )
    os.chmod(tmp_js, get_data_file_mode())
    os.replace(tmp_js, out_js)
    print(json.dumps(payload["summary"], ensure_ascii=False, indent=2))
    print(f"@@MOJE_RUTE_SUMMARY@@{json.dumps(payload['summary'], ensure_ascii=False)}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
