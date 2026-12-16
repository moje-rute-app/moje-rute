#!/usr/bin/env python3
"""Generira _pages/sitemap.xml (landing + docs HR/EN s hreflang parovima).

Pokreće se u Pages workflowu NAKON oba mkdocs builda. /app/ se namjerno
izostavlja (aplikacija ima noindex).
"""
import html
import json
import pathlib
import sys

BASE = "https://moje-rute-app.github.io/moje-rute/"
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "_pages")
# HR slug -> EN slug (ista mapa kao overrides/main.html; test čuva usklađenost).
HR_TO_EN = {k + "/": v + "/" for k, v in json.loads((pathlib.Path(__file__).with_name("docs_en_slugs.json")).read_text(encoding="utf-8")).items()}
EN_TO_HR = {v: k for k, v in HR_TO_EN.items()}


def pages(sub):
    d = root / sub
    out = []
    for p in sorted(d.rglob("index.html")):
        rel = p.parent.relative_to(d).as_posix()
        if sub == "docs" and (rel == "en" or rel.startswith("en/")):
            continue
        # Preusmjerenja starih EN URL-ova (meta refresh) nisu stranice za sitemap.
        if 'http-equiv="refresh"' in p.read_text(encoding="utf-8", errors="ignore")[:2000]:
            continue
        out.append("" if rel == "." else rel + "/")
    return out


hr, en = pages("docs"), pages("docs/en")
assert hr and en, "Docs nisu izgrađeni prije generiranja sitemapa"

entries = []
landing = [("hr", BASE), ("en", BASE + "en/"), ("x-default", BASE)]
for u in (BASE, BASE + "en/"):
    entries.append((u, landing))
for rel in hr:
    erel = HR_TO_EN.get(rel, rel)
    hu, eu = BASE + "docs/" + rel, BASE + "docs/en/" + erel
    entries.append((hu, [("hr", hu), ("en", eu), ("x-default", eu)] if erel in en else []))
for rel in en:
    hrel = EN_TO_HR.get(rel, rel)
    hu, eu = BASE + "docs/" + hrel, BASE + "docs/en/" + rel
    entries.append((eu, [("hr", hu), ("en", eu), ("x-default", eu)] if hrel in hr else []))

lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
    'xmlns:xhtml="http://www.w3.org/1999/xhtml">',
]
for loc, alts in entries:
    lines.append("  <url>")
    lines.append(f"    <loc>{html.escape(loc)}</loc>")
    for lang, href in alts:
        lines.append(f'    <xhtml:link rel="alternate" hreflang="{lang}" href="{html.escape(href)}"/>')
    lines.append("  </url>")
lines.append("</urlset>")
(root / "sitemap.xml").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"sitemap.xml: {len(entries)} URL-ova")
