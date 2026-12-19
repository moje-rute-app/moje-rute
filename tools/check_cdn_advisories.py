#!/usr/bin/env python3
"""Provjeri sve unpkg.com CDN pakete iz www/index.html protiv OSV/GHSA baze ranjivosti."""

from __future__ import annotations

import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX_HTML = ROOT / "www" / "index.html"
OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch"
OSV_VULN_URL = "https://api.osv.dev/v1/vulns/"
UNPKG_RE = re.compile(r"https://unpkg\.com/((?:@[a-z0-9._-]+/)?[a-z0-9._-]+)@([0-9]+(?:\.[0-9]+)*(?:-[0-9A-Za-z.-]+)?)/")


def extract_cdn_packages(html_text: str) -> list[tuple[str, str]]:
    """Vrati sortirani popis jedinstvenih (paket, verzija) parova s unpkg.com."""
    return sorted(set(UNPKG_RE.findall(html_text)))


def post_json(url: str, payload: dict, timeout: int = 20) -> dict:
    """Pošalji JSON POST zahtjev i parsiraj JSON odgovor."""
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json", "User-Agent": "moje-rute-cdn-check/1.0"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def get_json(url: str, timeout: int = 20) -> dict:
    """Dohvati JSON putem HTTP GET zahtjeva."""
    req = urllib.request.Request(url, headers={"User-Agent": "moje-rute-cdn-check/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def format_vuln_details(vuln_id: str, pkg_name: str) -> str:
    """Dohvati detalje ranjivosti (aliase, ozbiljnost i prvu zakrpanu verziju)."""
    try:
        v = get_json(f"{OSV_VULN_URL}{vuln_id}")
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        return f"  - {vuln_id}"

    aliases = [a for a in v.get("aliases", []) if a != vuln_id]
    severity = (v.get("database_specific") or {}).get("severity", "")
    if not severity and v.get("severity"):
        severity = ", ".join(s.get("score", "") for s in v["severity"] if s.get("score"))

    fixed_versions: list[str] = []
    for aff in v.get("affected", []):
        if (aff.get("package") or {}).get("name") != pkg_name:
            continue
        for rng in aff.get("ranges", []):
            for ev in rng.get("events", []):
                if "fixed" in ev:
                    fixed_versions.append(ev["fixed"])

    parts = [f"  - {vuln_id}"]
    if aliases:
        parts.append(f"({', '.join(aliases)})")
    if severity:
        parts.append(f"[{severity}]")
    if fixed_versions:
        parts.append(f"-> fixed: {', '.join(sorted(set(fixed_versions)))}")
    return " ".join(parts)


def main() -> int:
    if not INDEX_HTML.exists():
        print(f"GREŠKA: nedostaje {INDEX_HTML}", file=sys.stderr)
        return 2

    packages = extract_cdn_packages(INDEX_HTML.read_text(encoding="utf-8"))
    if not packages:
        print("GREŠKA: nije pronađen nijedan unpkg.com paket u www/index.html", file=sys.stderr)
        return 2

    payload = {"queries": [{"package": {"name": pkg, "ecosystem": "npm"}, "version": ver} for pkg, ver in packages]}
    try:
        res = post_json(OSV_BATCH_URL, payload)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"GREŠKA pri upitu na OSV API: {exc}", file=sys.stderr)
        return 2

    results = res.get("results", [])
    if len(results) != len(packages):
        print("GREŠKA: neočekivan broj rezultata iz OSV API-ja", file=sys.stderr)
        return 2

    vulnerable = False
    for (pkg, ver), entry in zip(packages, results):
        vulns = entry.get("vulns") or []
        if not vulns:
            print(f"OK: {pkg}@{ver} (0 ranjivosti)")
            continue
        vulnerable = True
        print(f"RANJIVO: {pkg}@{ver} ({len(vulns)} ranjivosti)", file=sys.stderr)
        for v in vulns:
            print(format_vuln_details(v["id"], pkg), file=sys.stderr)

    return 1 if vulnerable else 0


if __name__ == "__main__":
    raise SystemExit(main())
