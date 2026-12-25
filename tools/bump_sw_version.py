#!/usr/bin/env python3
"""Sinkroniziraj CACHE_NAME i STATIC_ASSETS u www/sw.js te ?v= u www/index.html prema SHA-256 hashovima dijelova aplikacije."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "www" / "app.js"
CLOUD_ACCOUNT_JS = ROOT / "www" / "cloud-account.js"
SW_JS = ROOT / "www" / "sw.js"
INDEX_HTML = ROOT / "www" / "index.html"

APP_SCRIPT_RE = re.compile(r'<script\s+src="(app(?:-[a-z0-9]+)?\.js)(?:\?v=[a-f0-9]+)?"></script>')
BASE_STATIC_ASSETS = [
    "./",
    "./index.html",
    "./cloud-account.js",
    "./tracks_data.demo.js",
    "./manifest.webmanifest",
    "./icon.svg",
    "./icon-192.png",
    "./icon-512.png",
    "./icon-maskable-192.png",
    "./icon-maskable-512.png",
    "./apple-touch-icon.png",
]


def main() -> int:
    www_dir = SW_JS.parent
    idx_txt = INDEX_HTML.read_text(encoding="utf-8")
    parts = APP_SCRIPT_RE.findall(idx_txt)
    if not parts and APP_JS.exists():
        parts = ["app.js"]

    combined = bytearray()
    part_hashes: dict[str, str] = {}
    for name in parts:
        data = (www_dir / name).read_bytes()
        combined.extend(data)
        part_hashes[name] = hashlib.sha256(data).hexdigest()[:8]

    h8 = hashlib.sha256(combined).hexdigest()[:8]
    acc8 = hashlib.sha256(CLOUD_ACCOUNT_JS.read_bytes()).hexdigest()[:8] if CLOUD_ACCOUNT_JS.exists() else ""

    def _repl_app(m: re.Match[str]) -> str:
        name = m.group(1)
        return f'<script src="{name}?v={part_hashes[name]}"></script>'

    new_idx = APP_SCRIPT_RE.sub(_repl_app, idx_txt)
    if acc8:
        new_idx = re.sub(
            r'<script src="cloud-account\.js(?:\?v=[a-f0-9]+)?"></script>',
            f'<script src="cloud-account.js?v={acc8}"></script>',
            new_idx,
            count=1,
        )
    if new_idx != idx_txt:
        INDEX_HTML.write_bytes(new_idx.encode("utf-8"))

    static_list = [
        "./",
        "./index.html",
        *[f"./{name}?v={part_hashes[name]}" for name in parts],
        f"./cloud-account.js?v={acc8}" if acc8 else "./cloud-account.js",
        *BASE_STATIC_ASSETS[3:],
    ]

    sw_txt = SW_JS.read_text(encoding="utf-8")
    new_sw = re.sub(
        r'(const CACHE_NAME = "moje-rute-v\d+)(?:-[a-f0-9]+)?";',
        rf'\g<1>-{h8}";',
        sw_txt,
        count=1,
    )
    new_sw = re.sub(
        r"const STATIC_ASSETS = \[[^\]]*\];",
        f"const STATIC_ASSETS = {json.dumps(static_list)};",
        new_sw,
        count=1,
    )
    if new_sw != sw_txt:
        SW_JS.write_bytes(new_sw.encode("utf-8"))

    print(f"app parts ({len(parts)}) sha256={h8}, cloud-account.js sha256={acc8} -> sw.js & index.html updated")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
