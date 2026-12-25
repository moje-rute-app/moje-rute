#!/usr/bin/env python3
"""Ispis agregatnih događaja iz Cloudflare Analytics Enginea (moje_rute_cta).

Koristi okolišne varijable CLOUDFLARE_API_TOKEN i CLOUDFLARE_ACCOUNT_ID.
Opcija --html [putanja] generira lokalni vizualni HTML dashboard (zadano metrics-report.html).
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


def query_ae(account_id: str, token: str, sql: str) -> list[dict]:
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql",
        data=sql.encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "text/plain"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8")).get("data", [])


def _fmt_delta(curr: int, prev: int) -> str:
    if prev == 0:
        return '<span style="color:#22c55e">novo</span>' if curr > 0 else '<span class="muted">0%</span>'
    pct = round(((curr - prev) / prev) * 100)
    if pct > 0:
        return f'<span style="color:#22c55e">+{pct}%</span>'
    if pct < 0:
        return f'<span style="color:#ef4444">{pct}%</span>'
    return '<span class="muted">0%</span>'


def _build_history_section(daily: list[dict], days: int) -> tuple[str, str]:
    today = dt.datetime.now(dt.timezone.utc).date()
    curr_dates = [(today - dt.timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    prev_dates = [(today - dt.timedelta(days=i)).isoformat() for i in range(2 * days - 1, days - 1, -1)]
    per_day: dict[str, dict[str, int]] = {}
    deep_evs = {
        "app_route_open", "app_stats_or_compare", "app_3d_cube",
        "app_3d_flyover", "app_explorer", "app_import_file", "app_import_zip", "app_share_card",
    }
    for row in daily:
        d = str(row.get("day") or "")
        ev = str(row.get("event") or "")
        cnt = int(float(row.get("total") or 0))
        bucket = per_day.setdefault(d, {"own": 0, "demo": 0, "cta": 0, "deep": 0})
        if ev == "app_session_own":
            bucket["own"] += cnt
        elif ev == "app_session_demo":
            bucket["demo"] += cnt
        elif ev in ("cta_demo", "cta_open_app"):
            bucket["cta"] += cnt
        elif ev in deep_evs:
            bucket["deep"] += cnt

    def _sum_period(dates: list[str]) -> dict[str, int]:
        out = {"sess": 0, "cta": 0, "deep": 0}
        for d in dates:
            b = per_day.get(d, {})
            out["sess"] += b.get("own", 0) + b.get("demo", 0)
            out["cta"] += b.get("cta", 0)
            out["deep"] += b.get("deep", 0)
        return out

    curr_sum = _sum_period(curr_dates)
    prev_sum = _sum_period(prev_dates)
    period_html = (
        f'<div class="muted" style="margin-bottom:10px">'
        f'Usporedba zadnjih {days} d vs prethodnih {days} d: '
        f'Sesije <strong>{curr_sum["sess"]}</strong> (vs {prev_sum["sess"]}, {_fmt_delta(curr_sum["sess"], prev_sum["sess"])}) · '
        f'CTA <strong>{curr_sum["cta"]}</strong> (vs {prev_sum["cta"]}, {_fmt_delta(curr_sum["cta"], prev_sum["cta"])}) · '
        f'Duboke akcije <strong>{curr_sum["deep"]}</strong> (vs {prev_sum["deep"]}, {_fmt_delta(curr_sum["deep"], prev_sum["deep"])})'
        f'</div>'
    )

    max_y = max(
        [per_day.get(d, {}).get("own", 0) + per_day.get(d, {}).get("demo", 0) + per_day.get(d, {}).get("cta", 0) for d in curr_dates]
        + [1]
    )
    w, h = 680, 150
    pad_b = 22
    plot_h = h - pad_b - 10
    col_w = w / max(1, len(curr_dates))
    bar_w = max(4.0, min(22.0, col_w * 0.68))
    bars = []
    cmp_rows = []
    prev_day_sess = None
    for idx, d in enumerate(curr_dates):
        b = per_day.get(d, {"own": 0, "demo": 0, "cta": 0, "deep": 0})
        own, demo, cta, deep = b["own"], b["demo"], b["cta"], b["deep"]
        sess = own + demo
        cx = idx * col_w + (col_w - bar_w) / 2
        y_base = h - pad_b
        for val, col in ((own, "#38bdf8"), (demo, "#22c55e"), (cta, "#f59e0b")):
            if val <= 0:
                continue
            bh = max(2.0, (val / max_y) * plot_h)
            y_base -= bh
            bars.append(
                f'<rect x="{cx:.1f}" y="{y_base:.1f}" width="{bar_w:.1f}" height="{bh:.1f}" rx="2" fill="{col}">'
                f'<title>{html.escape(d)}: vlastite {own}, demo {demo}, CTA {cta}, duboke {deep}</title></rect>'
            )
        if idx == 0 or idx == len(curr_dates) - 1 or idx % max(1, len(curr_dates) // 5) == 0:
            bars.append(
                f'<text x="{cx + bar_w / 2:.1f}" y="{h - 5}" text-anchor="middle" fill="#9fb0c7" font-size="10">{html.escape(d[5:])}</text>'
            )
        delta_day = "-" if prev_day_sess is None else (
            f'<span style="color:#22c55e">+{sess - prev_day_sess}</span>' if sess > prev_day_sess
            else (f'<span style="color:#ef4444">{sess - prev_day_sess}</span>' if sess < prev_day_sess else '<span class="muted">0</span>')
        )
        prev_day_sess = sess
        if sess or cta or deep:
            cmp_rows.append(
                f'<tr><td>{html.escape(d)}</td><td><strong>{sess}</strong> <span class="muted">({own}/{demo})</span></td>'
                f'<td>{cta}</td><td>{deep}</td><td style="text-align:right">{delta_day}</td></tr>'
            )

    svg = (
        f'<svg viewBox="0 0 {w} {h}" style="width:100%;height:155px;display:block;background:#0d1218;border:1px solid #222c3a;border-radius:8px">'
        + "".join(bars)
        + "</svg>"
        + '<div class="muted" style="margin-top:6px;display:flex;gap:14px;flex-wrap:wrap">'
        '<span><span style="color:#38bdf8">■</span> Vlastite sesije</span>'
        '<span><span style="color:#22c55e">■</span> Demo sesije</span>'
        '<span><span style="color:#f59e0b">■</span> Landing CTA</span>'
        "</div>"
    )
    cmp_html = "\n".join(reversed(cmp_rows)) or "<tr><td colspan='5' class='muted'>Nema zabilježenih aktivnosti u odabranom rasponu.</td></tr>"
    return period_html + svg, cmp_html


def summarize_active(rows: list[dict], today: dt.date) -> dict[str, int]:
    """Zbroji app_active (dan/tjedan/mjesec, UTC) za danas, tekući tjedan i tekući mjesec."""
    starts = {
        "day": today,
        "week": today - dt.timedelta(days=today.weekday()),
        "month": today.replace(day=1),
    }
    out = dict.fromkeys(starts, 0)
    for row in rows:
        period = str(row.get("period") or "")
        if period in starts and str(row.get("day") or "")[:10] >= starts[period].isoformat():
            out[period] += int(float(row.get("total") or 0))
    return out


def render_html_dashboard(
    summary: list[dict],
    daily: list[dict],
    devices: list[dict],
    days: int,
    active_now: int = 0,
    active: dict[str, int] | None = None,
    selfhosted: list[dict] | None = None,
) -> str:
    by_ev: dict[str, int] = {}
    by_lang: dict[str, int] = {}
    import_formats: dict[str, int] = {}
    error_cats: dict[str, int] = {}
    ret_new = 0
    ret_back = 0
    for row in summary:
        ev = str(row.get("event") or "")
        tgt = str(row.get("target") or "")
        cnt = int(float(row.get("total") or 0))
        by_ev[ev] = by_ev.get(ev, 0) + cnt
        if ev in ("app_session_demo", "app_session_own"):
            lg = str(row.get("lang") or "hr")
            by_lang[lg] = by_lang.get(lg, 0) + cnt
            if tgt == "new":
                ret_new += cnt
            elif tgt == "returning":
                ret_back += cnt
        elif ev in ("app_import_file", "app_import_zip") and tgt:
            import_formats[tgt] = import_formats.get(tgt, 0) + cnt
        elif ev == "app_error_cat" and tgt:
            error_cats[tgt] = error_cats.get(tgt, 0) + cnt

    sess_own = by_ev.get("app_session_own", 0)
    sess_demo = by_ev.get("app_session_demo", 0)
    sess_total = sess_own + sess_demo
    cta_total = by_ev.get("cta_demo", 0) + by_ev.get("cta_open_app", 0)
    imports = by_ev.get("app_import_file", 0) + by_ev.get("app_import_zip", 0)
    drives = by_ev.get("app_drive_connected", 0)

    dev_counts = {str(r.get("device") or ""): int(float(r.get("total") or 0)) for r in devices}
    mob = dev_counts.get("mobile", 0)
    desk = dev_counts.get("desktop", 0)
    dev_sum = mob + desk
    dev_str = f"{round(mob * 100 / dev_sum)}% / {round(desk * 100 / dev_sum)}%" if dev_sum else "n/a"

    lang_sum = by_lang.get("hr", 0) + by_lang.get("en", 0)
    lang_str = (
        f"{round(by_lang.get('hr', 0) * 100 / lang_sum)}% HR · {round(by_lang.get('en', 0) * 100 / lang_sum)}% EN"
        if lang_sum
        else "n/a"
    )

    feature_rows = [
        ("Otvaranje rute (app_route_open)", by_ev.get("app_route_open", 0), "#38bdf8"),
        ("Statistika / Usporedba", by_ev.get("app_stats_or_compare", 0), "#0ea5e9"),
        ("3D Kocka & Flyover", by_ev.get("app_3d_cube", 0) + by_ev.get("app_3d_flyover", 0), "#f59e0b"),
        ("Explorer kvadrati", by_ev.get("app_explorer", 0), "#a855f7"),
        ("Uvoz datoteka / ZIP", imports, "#22c55e"),
        ("Share Card PNG", by_ev.get("app_share_card", 0), "#ec4899"),
        ("Google Drive spajanje", drives, "#10b981"),
    ]
    max_feat = max([v for _, v, _ in feature_rows] + [1])
    feat_html = "\n".join(
        f'<div class="bar-row"><div class="bar-lbl"><span>{html.escape(lbl)}</span><strong>{val}</strong></div>'
        f'<div class="bar-track"><div class="bar-fill" style="width:{max(3, round(val * 100 / max_feat))}%;background:{col}"></div></div></div>'
        for lbl, val, col in feature_rows
    )

    table_rows = "\n".join(
        f"<tr><td><code>{html.escape(str(r.get('event') or ''))}</code></td>"
        f"<td>{html.escape(str(r.get('lang') or ''))}</td>"
        f"<td><code>{html.escape(str(r.get('path') or ''))}</code></td>"
        f"<td><code>{html.escape(str(r.get('target') or ''))}</code></td>"
        f"<td style='text-align:right;font-weight:700'>{int(float(r.get('total') or 0))}</td></tr>"
        for r in summary
    )

    daily_rows = "\n".join(
        f"<tr><td>{html.escape(str(r.get('day') or ''))}</td>"
        f"<td><code>{html.escape(str(r.get('event') or ''))}</code></td>"
        f"<td style='text-align:right'>{int(float(r.get('total') or 0))}</td></tr>"
        for r in daily
    )

    deep_actions = (
        by_ev.get("app_route_open", 0)
        + by_ev.get("app_stats_or_compare", 0)
        + by_ev.get("app_3d_cube", 0)
        + by_ev.get("app_3d_flyover", 0)
        + by_ev.get("app_explorer", 0)
        + imports
        + by_ev.get("app_share_card", 0)
    )
    funnel_rows = [
        ("Klikovi na landing CTA (Demo + App)", cta_total, "#007cc3"),
        ("Ulazi u /app/ (vlastite + demo)", sess_total, "#38bdf8"),
        ("Duboke akcije u /app/ (rute, 3D, stats, uvoz)", deep_actions, "#22c55e"),
    ]
    max_funnel = max([v for _, v, _ in funnel_rows] + [1])
    funnel_html = "\n".join(
        f'<div class="bar-row"><div class="bar-lbl"><span>{html.escape(lbl)}</span><strong>{val}</strong></div>'
        f'<div class="bar-track"><div class="bar-fill" style="width:{max(3, round(val * 100 / max_funnel))}%;background:{col}"></div></div></div>'
        for lbl, val, col in funnel_rows
    )
    fmt_summary = " · ".join(f"{html.escape(k.upper())}: {v}" for k, v in sorted(import_formats.items(), key=lambda x: -x[1])) or "nema podataka"
    err_summary = " · ".join(f"{html.escape(k)}: {v}" for k, v in sorted(error_cats.items(), key=lambda x: -x[1])) or "0 grešaka"

    sh_list = selfhosted or []
    act = active or {}
    history_svg, day_cmp_rows = _build_history_section(daily, days)
    sh_active = sum(1 for r in sh_list if str(r.get("active_24h") or "") == "1")
    sh_rows = "\n".join(
        f"<tr><td><code>{html.escape(str(r.get('instance_id') or ''))}</code></td>"
        f"<td><code>{html.escape(str(r.get('version') or ''))}</code></td>"
        f"<td>{html.escape(str(r.get('last_seen') or ''))}</td>"
        f"<td style='color:{'#22c55e' if str(r.get('active_24h') or '') == '1' else '#9fb0c7'}'>"
        f"{'Aktivna (<24h)' if str(r.get('active_24h') or '') == '1' else 'Neaktivna'}</td></tr>"
        for r in sh_list
    ) or "<tr><td colspan='4' class='muted'>Nema opt-in self-hosted prijava.</td></tr>"
    ret_sum = ret_new + ret_back
    ret_str = f"{round(ret_new * 100 / ret_sum)}% / {round(ret_back * 100 / ret_sum)}%" if ret_sum else "n/a"

    return f"""<!DOCTYPE html>
<html lang="hr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Moje Rute — Telemetrija ({days} d)</title>
  <style>
    body{{margin:0;padding:24px;background:#10141a;color:#e8eef6;font:14px/1.5 system-ui,-apple-system,sans-serif}}
    .wrap{{max-width:1040px;margin:0 auto;display:grid;gap:18px}}
    .kpis{{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}}
    .card{{background:#141b24;border:1px solid #243041;border-radius:12px;padding:16px}}
    .muted{{color:#9fb0c7;font-size:12px}}
    .val{{font-size:24px;font-weight:800;margin:4px 0}}
    .grid2{{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}}
    .bar-row{{margin-bottom:10px}}
    .bar-lbl{{display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:4px}}
    .bar-track{{height:8px;border-radius:99px;background:#0d1218;overflow:hidden}}
    .bar-fill{{height:100%;border-radius:99px}}
    table{{width:100%;border-collapse:collapse;font-size:12.5px}}
    th,td{{padding:7px 8px;border-bottom:1px solid #222c3a;text-align:left}}
    th{{color:#9fb0c7;font-weight:600}}
    code{{background:#0d1218;padding:1px 5px;border-radius:4px;font-size:12px}}
  </style>
</head>
<body>
  <div class="wrap">
    <div>
      <h1 style="margin:0 0 4px;font-size:20px">Moje Rute — Agregatna telemetrija (zadnjih {days} dana)</h1>
      <div class="muted">Izvor: <code>moje_rute_cta</code> · Bez kolačića, IP-a, GPS-a i osobnih identifikatora</div>
    </div>
    <div class="kpis">
      <div class="card"><div class="muted">Aktivne kartice (5 min)</div><div class="val" style="color:#22c55e">{active_now}</div><div class="muted">heartbeat + ulazi u /app/</div></div>
      <div class="card"><div class="muted">Sesije u /app/ ({days} d)</div><div class="val">{sess_total}</div><div class="muted">{sess_own} vlastitih · {sess_demo} demo</div></div>
      <div class="card"><div class="muted">CTA klikovi (landing)</div><div class="val" style="color:#38bdf8">{cta_total}</div><div class="muted">Demo: {by_ev.get('cta_demo',0)} · App: {by_ev.get('cta_open_app',0)}</div></div>
      <div class="card"><div class="muted">Aktivni danas / tjedan / mjesec</div><div class="val" style="color:#f59e0b">{act.get('day', 0)} / {act.get('week', 0)} / {act.get('month', 0)}</div><div class="muted">preglednici, bez ID-a · Novi/Povr: {ret_str}</div></div>
      <div class="card"><div class="muted">Mobitel / Desktop</div><div class="val" style="color:#38bdf8">{dev_str}</div><div class="muted">Mob: {mob} · Desk: {desk} · Jezik: {lang_str}</div></div>
      <div class="card"><div class="muted">Self-hosted (opt-in)</div><div class="val" style="color:#a855f7">{sh_active} / {len(sh_list)}</div><div class="muted">aktivne (&lt;24h) / ukupno prijavljenih</div></div>
    </div>
    <div class="grid2">
      <div class="card">
        <h2 style="margin:0 0 12px;font-size:15px">Lijevak korištenja (Landing → App)</h2>
        {funnel_html}
        <div class="muted" style="margin-top:10px">Formati uvoza: <code>{fmt_summary}</code></div>
        <div class="muted" style="margin-top:4px">Kategorije grešaka: <code>{err_summary}</code></div>
      </div>
      <div class="card"><h2 style="margin:0 0 12px;font-size:15px">Korištenje funkcionalnosti</h2>{feat_html}</div>
    </div>
    <div class="card">
      <h2 style="margin:0 0 10px;font-size:15px">Trend &amp; History ({days} dana)</h2>
      {history_svg}
    </div>
    <div class="grid2">
      <div class="card"><h2 style="margin:0 0 12px;font-size:15px">Usporedba po danima</h2><table><thead><tr><th>Dan</th><th>Sesije (V/D)</th><th>CTA</th><th>Duboke</th><th style="text-align:right">Δ dan</th></tr></thead><tbody>{day_cmp_rows}</tbody></table></div>
      <div class="card"><h2 style="margin:0 0 12px;font-size:15px">Self-hosted instalacije (opt-in)</h2><table><thead><tr><th>Instanca</th><th>Verzija</th><th>Zadnje viđeno</th><th>Status</th></tr></thead><tbody>{sh_rows}</tbody></table></div>
    </div>
    <div class="card"><h2 style="margin:0 0 12px;font-size:15px">Dnevni pregled događaja</h2><table><thead><tr><th>Dan</th><th>Događaj</th><th style="text-align:right">Ukupno</th></tr></thead><tbody>{daily_rows}</tbody></table></div>
    <div class="card">
      <h2 style="margin:0 0 10px;font-size:15px">Svi događaji ({days} dana)</h2>
      <table><thead><tr><th>Događaj</th><th>Jezik</th><th>Putanja</th><th>Oznaka</th><th style="text-align:right">Ukupno</th></tr></thead><tbody>{table_rows}</tbody></table>
    </div>
  </div>
</body>
</html>
"""


def main() -> int:
    parser = argparse.ArgumentParser(description="Izvještaj za moje_rute_cta (Cloudflare Analytics Engine)")
    parser.add_argument("days", nargs="?", type=int, default=30, help="Broj dana unatrag (zadano 30)")
    parser.add_argument("--html", nargs="?", const="metrics-report.html", default=None, help="Spremi lokalni HTML dashboard")
    args = parser.parse_args()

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

    days = max(1, int(args.days))
    sql_summary = (
        "SELECT index1 AS event, blob2 AS lang, blob3 AS path, blob4 AS target, "
        "SUM(_sample_interval * double1) AS total "
        f"FROM moje_rute_cta WHERE timestamp >= NOW() - INTERVAL '{days}' DAY "
        "GROUP BY event, lang, path, target ORDER BY total DESC LIMIT 100"
    )
    try:
        data = query_ae(account_id, token, sql_summary)
        if args.html:
            sql_daily = (
                "SELECT toDate(timestamp) AS day, index1 AS event, SUM(_sample_interval * double1) AS total "
                f"FROM moje_rute_cta WHERE timestamp >= NOW() - INTERVAL '{days * 2}' DAY "
                "GROUP BY day, event ORDER BY day DESC, total DESC LIMIT 400"
            )
            sql_dev = (
                "SELECT blob5 AS device, SUM(_sample_interval * double1) AS total "
                f"FROM moje_rute_cta WHERE timestamp >= NOW() - INTERVAL '{days}' DAY "
                "GROUP BY device ORDER BY total DESC LIMIT 10"
            )
            sql_active = (
                "SELECT SUM(_sample_interval * double1) AS total FROM moje_rute_cta "
                "WHERE timestamp >= NOW() - INTERVAL '5' MINUTE "
                "AND index1 IN ('app_session_demo', 'app_session_own', 'app_heartbeat')"
            )
            sql_periods = (
                "SELECT toDate(timestamp) AS day, blob4 AS period, SUM(_sample_interval * double1) AS total "
                "FROM moje_rute_cta WHERE timestamp >= NOW() - INTERVAL '32' DAY "
                "AND index1 = 'app_active' GROUP BY day, period ORDER BY day DESC LIMIT 200"
            )
            sql_sh = (
                "SELECT blob6 AS instance_id, blob4 AS version, MAX(timestamp) AS last_seen, "
                "IF(MAX(timestamp) >= NOW() - INTERVAL '1' DAY, '1', '0') AS active_24h "
                f"FROM moje_rute_cta WHERE timestamp >= NOW() - INTERVAL '{days}' DAY "
                "AND index1 = 'selfhosted_heartbeat' AND blob6 != '' "
                "GROUP BY instance_id, version ORDER BY last_seen DESC LIMIT 100"
            )
            daily = query_ae(account_id, token, sql_daily)
            devices = query_ae(account_id, token, sql_dev)
            act_rows = query_ae(account_id, token, sql_active)
            period_rows = query_ae(account_id, token, sql_periods)
            sh_rows = query_ae(account_id, token, sql_sh)
            active_now = int(float((act_rows[0] if act_rows else {}).get("total") or 0))
            active = summarize_active(period_rows, dt.datetime.now(dt.timezone.utc).date())
            out_path = Path(args.html)
            out_path.write_text(
                render_html_dashboard(
                    data, daily, devices, days,
                    active_now=active_now, active=active, selfhosted=sh_rows,
                ),
                encoding="utf-8",
            )
            print(f"HTML dashboard spremljen: {out_path}")
            return 0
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
