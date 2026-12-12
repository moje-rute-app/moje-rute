#!/usr/bin/env python3
"""Ispiše prekide (više segmenata) za rute čiji naziv sadrži zadani tekst.

Primjer:
    python3 tools/diagnose_gaps.py "Sljeme krug"
    python3 tools/diagnose_gaps.py --date 2026-03-17
    python3 tools/diagnose_gaps.py --all              # sve rute s prekidima, najveći prekid prvi
    python3 tools/diagnose_gaps.py --all --min-gap 200 --csv > prekidi.csv
    python3 tools/diagnose_gaps.py primjer --data www/tracks_data.js

Za svaku pogođenu rutu ispisuje broj segmenata te za svaki prekid udaljenost skoka i
koordinate kraja/početka susjednih segmenata (za provjeru na karti). Ako je ruta lokalni
GPX (planned_gpx / extra_gpx / courses_gpx / archive_gpx), --gpx ispisuje i sirove skokove
između uzastopnih točaka veće od praga, prije bilo kakvog čišćenja.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import sync_garmin_map as sgm  # noqa: E402


def load_tracks(data_path: Path) -> list[dict]:
    raw = data_path.read_text(encoding="utf-8")
    payload = json.loads(raw[raw.index("{"): raw.rindex("}") + 1])
    return list(payload.get("tracks", [])) + list(payload.get("planned", []) or [])


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("query", nargs="?", default="", help="dio naziva rute (case-insensitive)")
    ap.add_argument("--date", help="datum aktivnosti YYYY-MM-DD")
    ap.add_argument("--all", action="store_true", help="sve rute s više od jednog segmenta")
    ap.add_argument("--min-gap", type=float, default=0.0, help="uz --all: samo rute s prekidom >= N m")
    ap.add_argument("--csv", action="store_true", help="uz --all: CSV ispis (id;datum;naziv;km;segmenata;prekidi_m)")
    ap.add_argument("--data", type=Path, default=ROOT / "www" / "tracks_data.js")
    ap.add_argument("--gpx", type=Path, help="sirovi GPX za analizu skokova između točaka")
    ap.add_argument("--jump", type=float, default=200.0, help="prag skoka u metrima za --gpx (default 200)")
    args = ap.parse_args()

    if args.gpx:
        pts, _ = sgm.parse_gpx(args.gpx)
        print(f"{args.gpx}: {len(pts)} točaka")
        for k in range(len(pts) - 1):
            d = sgm.dist_m(pts[k], pts[k + 1])
            if d > args.jump:
                print(f"  skok {d:7.0f} m  između #{k} {pts[k]} i #{k + 1} {pts[k + 1]}")
        old = sgm.clean_and_split_segments(pts, bridge_m=0)
        new = sgm.clean_and_split_segments(pts)
        print(f"  segmenata bez premošćivanja: {len(old)}, s premošćivanjem: {len(new)}")
        return 0

    if not args.data.exists():
        print(f"Nema {args.data}", file=sys.stderr)
        return 1
    tracks = load_tracks(args.data)

    def gaps_of(t: dict) -> tuple[list, list[float]]:
        enc = t.get("p")
        segs = [sgm._decode_polyline_pts(e) for e in (enc if isinstance(enc, list) else [enc])]
        return segs, [sgm.dist_m(segs[i][-1], segs[i + 1][0]) for i in range(len(segs) - 1)]

    if args.all:
        rows = []
        for t in tracks:
            if not isinstance(t.get("p"), list):
                continue
            _, gaps = gaps_of(t)
            if gaps and max(gaps) >= args.min_gap:
                rows.append((max(gaps), t, gaps))
        rows.sort(key=lambda r: r[0], reverse=True)
        if args.csv:
            print("id;datum;naziv;km;segmenata;prekidi_m")
        for _, t, gaps in rows:
            gtxt = ", ".join(f"{g:.0f}" for g in gaps)
            if args.csv:
                print(f"{t.get('id')};{t.get('d', 'plan')};{t.get('n')};{t.get('km')};{len(gaps) + 1};{gtxt}")
            else:
                print(f"{t.get('d', 'plan'):10}  {len(gaps) + 1} seg  prekidi [m]: {gtxt:24}  [{t.get('id')}] {t.get('n')}")
        if not args.csv:
            print(f"Ukupno {len(rows)} ruta s prekidima.")
        return 0

    q = args.query.lower()
    hits = [
        t for t in tracks
        if q in str(t.get("n", "")).lower() and (not args.date or str(t.get("d", "")) == args.date)
    ]
    if not hits:
        print("Nema ruta za zadani naziv/datum.")
        return 1
    for t in hits:
        segs, _ = gaps_of(t)
        print(f"[{t.get('id')}] {t.get('n')} ({t.get('d', 'plan')}, {t.get('km')} km) -> {len(segs)} segment(a)")
        for i in range(len(segs) - 1):
            a, b = segs[i][-1], segs[i + 1][0]
            print(f"  prekid {i + 1}: {sgm.dist_m(a, b):7.0f} m  kraj {a} -> početak {b}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
