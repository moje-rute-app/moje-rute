#!/usr/bin/env python3
"""Sinkroniziraj CACHE_NAME u www/sw.js i ?v= u www/index.html prema SHA-256 hash-u www/app.js."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP_JS = ROOT / "www" / "app.js"
CLOUD_ACCOUNT_JS = ROOT / "www" / "cloud-account.js"
SW_JS = ROOT / "www" / "sw.js"
INDEX_HTML = ROOT / "www" / "index.html"


def main() -> int:
    app_bytes = APP_JS.read_bytes()
    h8 = hashlib.sha256(app_bytes).hexdigest()[:8]
    acc8 = hashlib.sha256(CLOUD_ACCOUNT_JS.read_bytes()).hexdigest()[:8] if CLOUD_ACCOUNT_JS.exists() else ""

    sw_txt = SW_JS.read_text(encoding="utf-8")
    new_sw = re.sub(
        r'const CACHE_NAME = "moje-rute-v\d+(?:-[a-f0-9]+)?";',
        f'const CACHE_NAME = "moje-rute-v68-{h8}";',
        sw_txt,
        count=1,
    )
    if new_sw != sw_txt:
        SW_JS.write_bytes(new_sw.encode("utf-8"))

    idx_txt = INDEX_HTML.read_text(encoding="utf-8")
    new_idx = re.sub(
        r'<script src="app\.js(?:\?v=[a-f0-9]+)?"></script>',
        f'<script src="app.js?v={h8}"></script>',
        idx_txt,
        count=1,
    )
    if acc8:
        new_idx = re.sub(
            r'<script src="cloud-account\.js(?:\?v=[a-f0-9]+)?"></script>',
            f'<script src="cloud-account.js?v={acc8}"></script>',
            new_idx,
            count=1,
        )
    if new_idx != idx_txt:
        INDEX_HTML.write_bytes(new_idx.encode("utf-8"))

    print(f"app.js sha256={h8}, cloud-account.js sha256={acc8} -> sw.js & index.html updated")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
