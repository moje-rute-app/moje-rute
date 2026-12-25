#!/usr/bin/env python3
"""Sinkroniziraj ili provjeri verziju u site/ i www/ prema jedinom izvoru: VERSION."""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION_FILE = ROOT / "VERSION"


def read_version() -> str:
    ver = VERSION_FILE.read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", ver):
        raise ValueError(f"Neispravan format verzije u VERSION: {ver!r}")
    return ver


def sync_targets(ver: str, check_only: bool = False) -> list[str]:
    rules: list[tuple[Path, list[tuple[str, str]]]] = [
        (
            ROOT / "site" / "index.html",
            [
                (r'("softwareVersion":\s*")\d+\.\d+\.\d+(")', rf"\g<1>{ver}\g<2>"),
                (r"(Moje Rute v)\d+\.\d+\.\d+", rf"\g<1>{ver}"),
            ],
        ),
        (
            ROOT / "site" / "en" / "index.html",
            [
                (r'("softwareVersion":\s*")\d+\.\d+\.\d+(")', rf"\g<1>{ver}\g<2>"),
                (r"(My Routes v)\d+\.\d+\.\d+", rf"\g<1>{ver}"),
            ],
        ),
        (
            ROOT / "www" / "index.html",
            [
                (
                    r'(id="appVersionLink"\s+href="https://github\.com/moje-rute-app/moje-rute/releases/tag/v)\d+\.\d+\.\d+("[^>]*>v)\d+\.\d+\.\d+(</a>)',
                    rf"\g<1>{ver}\g<2>{ver}\g<3>",
                ),
            ],
        ),
        (
            ROOT / "www" / "app-core.js",
            [
                (r'(const APP_VERSION = "v)\d+\.\d+\.\d+(";)', rf"\g<1>{ver}\g<2>"),
            ],
        ),
    ]

    mismatches: list[str] = []
    for path, patterns in rules:
        orig = path.read_text(encoding="utf-8")
        updated = orig
        for pat, repl in patterns:
            new_txt, count = re.subn(pat, repl, updated)
            if count == 0:
                raise RuntimeError(f"Uzorak nije pronađen u {path.relative_to(ROOT)}: {pat}")
            updated = new_txt
        if updated != orig:
            if check_only:
                mismatches.append(str(path.relative_to(ROOT)))
            else:
                path.write_bytes(updated.encode("utf-8"))
    return mismatches


def main() -> int:
    parser = argparse.ArgumentParser(description="Sinkronizacija verzije iz VERSION")
    parser.add_argument("--check", action="store_true", help="Samo provjeri jesu li sve datoteke usklađene")
    args = parser.parse_args()

    ver = read_version()
    mismatches = sync_targets(ver, check_only=args.check)
    if args.check:
        if mismatches:
            print(f"Neusklađena verzija (očekivano {ver}): {', '.join(mismatches)}", file=sys.stderr)
            return 1
        print(f"Sve datoteke su usklađene s VERSION ({ver}).")
        return 0

    print(f"Verzija {ver} sinkronizirana u site/index.html, site/en/index.html, www/index.html i www/app-core.js.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
