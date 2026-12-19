#!/usr/bin/env python3
"""Ispis agregatnih događaja iz Cloudflare Analytics Enginea (moje_rute_cta).

Koristi okolišne varijable CLOUDFLARE_API_TOKEN i CLOUDFLARE_ACCOUNT_ID.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request


def main() -> int:
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    account_id = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    missing = [
        name
        for name, val in (("CLOUDFLARE_API_TOKEN", token), ("CLOUDFLARE_ACCOUNT_ID", account_id))
        if not val
    ]
    if missing:
        print(f"Nedostaje okolišna varijabla: {', '.join(missing)}.", file=sys.stderr)
        return 2

    days = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    sql = (
        "SELECT index1 AS event, blob2 AS lang, blob3 AS path, blob4 AS target, "
        "SUM(_sample_interval * double1) AS total "
        f"FROM moje_rute_cta WHERE timestamp >= NOW() - INTERVAL '{days}' DAY "
        "GROUP BY event, lang, path, target ORDER BY total DESC LIMIT 100"
    )
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql",
        data=sql.encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "text/plain"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8")).get("data", [])
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"GREŠKA: {exc}", file=sys.stderr)
        return 1

    if not data:
        print(f"Nema događaja u zadnjih {days} dana.")
        return 0

    for row in data:
        tgt = f" ({row['target']})" if row.get("target") else ""
        print(f"{int(row['total']):>6}  {row['event']:<24} [{row['lang']}] {row['path']}{tgt}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
