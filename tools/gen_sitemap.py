#!/usr/bin/env python3
"""Generira _pages/sitemap.xml (landing + docs HR/EN s hreflang parovima).

Pokreće se u Pages workflowu NAKON oba mkdocs builda. /demo/ se namjerno
izostavlja (aplikacija ima noindex).
"""
import html
import pathlib
import sys

BASE = "https://moje-rute-app.github.io/moje-rute/"
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "_pages")


def pages(sub):
    d = root / sub
    out = []
    for p in sorted(d.rglob("index.html")):
        rel = p.parent.relative_to(d).as_posix()
        if sub == "docs" and (rel == "en" or rel.startswith("en/")):
            continue
        out.append("" if rel == "." else rel + "/")
    return out


hr, en = pages("docs"), pages("docs/en")
assert hr and en, "Docs nisu izgrađeni prije generiranja sitemapa"

entries = []
landing = [("hr", BASE + "?lang=hr"), ("en", BASE + "?lang=en"), ("x-default", BASE)]
for _, u in landing:
    entries.append((u, landing))
for rel in hr:
    hu, eu = BASE + "docs/" + rel, BASE + "docs/en/" + rel
    entries.append((hu, [("hr", hu), ("en", eu), ("x-default", eu)] if rel in en else []))
for rel in en:
    hu, eu = BASE + "docs/" + rel, BASE + "docs/en/" + rel
    entries.append((eu, [("hr", hu), ("en", eu), ("x-default", eu)] if rel in hr else []))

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
