const ALLOWED_EVENTS = new Set([
  "cta_open_app",
  "cta_demo",
  "cta_docs",
  "cta_privacy",
  "cta_github",
  "cta_support",
  "cta_lang_switch"
]);

const ALLOWED_LANGS = new Set(["hr", "en"]);

const PERIOD_HOURS = {
  "24h": 24,
  "7d": 24 * 7,
  "30d": 24 * 30
};

function corsHeaders(origin, allowedOrigin) {
  const allow = origin === allowedOrigin ? origin : allowedOrigin;
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

async function timingSafeTokenMatch(provided, expected) {
  if (!provided || !expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(provided)),
    crypto.subtle.digest("SHA-256", enc.encode(expected))
  ]);
  return crypto.subtle.timingSafeEqual(new Uint8Array(a), new Uint8Array(b));
}

function extractToken(request, url) {
  const auth = request.headers.get("Authorization") || "";
  if (auth.startsWith("Bearer ")) return auth.slice(7).trim();
  return (url.searchParams.get("token") || "").trim();
}

function sanitizeStr(val, maxLen, fallback = "") {
  if (typeof val !== "string") return fallback;
  return val.trim().slice(0, maxLen);
}

async function handleEvent(request, env) {
  const origin = request.headers.get("Origin") || "";
  const headers = corsHeaders(origin, env.ALLOWED_ORIGIN);

  if (origin && origin !== env.ALLOWED_ORIGIN) {
    return new Response(JSON.stringify({ ok: false, error: "Forbidden origin" }), {
      status: 403,
      headers: { ...headers, "Content-Type": "application/json" }
    });
  }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) {
      return new Response(JSON.stringify({ ok: false, error: "Payload too large" }), {
        status: 413,
        headers: { ...headers, "Content-Type": "application/json" }
      });
    }
    body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
      status: 400,
      headers: { ...headers, "Content-Type": "application/json" }
    });
  }

  const event = sanitizeStr(body?.event, 32);
  if (!ALLOWED_EVENTS.has(event)) {
    return new Response(JSON.stringify({ ok: false, error: "Unsupported event" }), {
      status: 400,
      headers: { ...headers, "Content-Type": "application/json" }
    });
  }

  const lang = ALLOWED_LANGS.has(body?.lang) ? body.lang : "hr";
  const path = sanitizeStr(body?.path, 120, "/");
  const target = sanitizeStr(body?.target, 64, "");

  if (env.AE) {
    env.AE.writeDataPoint({
      indexes: [event],
      blobs: [event, lang, path, target],
      doubles: [1]
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 202,
    headers: { ...headers, "Content-Type": "application/json" }
  });
}

async function fetchGraphQL(env, sinceIso) {
  const query = `
    query($acc: String!, $site: String!, $since: Time!) {
      viewer {
        accounts(filter: { accountTag: $acc }) {
          paths: rumPageloadEventsAdaptiveGroups(
            limit: 25
            orderBy: [count_DESC]
            filter: { datetime_geq: $since, siteTag: $site }
          ) {
            count
            sum { visits }
            dimensions { requestPath }
          }
          countries: rumPageloadEventsAdaptiveGroups(
            limit: 15
            orderBy: [count_DESC]
            filter: { datetime_geq: $since, siteTag: $site }
          ) {
            count
            sum { visits }
            dimensions { countryName }
          }
          referrers: rumPageloadEventsAdaptiveGroups(
            limit: 15
            orderBy: [count_DESC]
            filter: { datetime_geq: $since, siteTag: $site }
          ) {
            count
            dimensions { refererHost }
          }
          devices: rumPageloadEventsAdaptiveGroups(
            limit: 10
            orderBy: [count_DESC]
            filter: { datetime_geq: $since, siteTag: $site }
          ) {
            count
            dimensions { deviceType }
          }
          daily: rumPageloadEventsAdaptiveGroups(
            limit: 35
            orderBy: [date_ASC]
            filter: { datetime_geq: $since, siteTag: $site }
          ) {
            count
            sum { visits }
            dimensions { date }
          }
          vitals: rumWebVitalsEventsAdaptiveGroups(
            limit: 15
            orderBy: [count_DESC]
            filter: { datetime_geq: $since, siteTag: $site }
          ) {
            count
            quantiles {
              largestContentfulPaintP75
              interactionToNextPaintP75
              cumulativeLayoutShiftP75
            }
            dimensions { requestPath }
          }
        }
      }
    }
  `;

  const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${env.CF_API_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      query,
      variables: {
        acc: env.CF_ACCOUNT_ID,
        site: env.CF_SITE_TAG,
        since: sinceIso
      }
    })
  });

  const data = await res.json();
  if (!res.ok || data.errors?.length) {
    throw new Error(data.errors?.[0]?.message || `GraphQL HTTP ${res.status}`);
  }
  return data.data?.viewer?.accounts?.[0] || {};
}

async function fetchCtaSql(env, hours) {
  const sql = `
    SELECT
      blob1 AS event,
      blob2 AS lang,
      blob4 AS target,
      SUM(_sample_interval * double1) AS clicks
    FROM moje_rute_cta
    WHERE timestamp >= NOW() - INTERVAL '${hours}' HOUR
    GROUP BY event, lang, target
    ORDER BY clicks DESC
    LIMIT 50
    FORMAT JSON
  `;

  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.CF_API_TOKEN}`,
        "Content-Type": "text/plain"
      },
      body: sql
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    // Dataset might not exist yet before first event is written
    if (res.status === 400 || res.status === 404) {
      return { data: [], warning: txt.slice(0, 200) };
    }
    throw new Error(`AE SQL HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

async function handleMetrics(request, env, url) {
  const period = PERIOD_HOURS[url.searchParams.get("period")] ? url.searchParams.get("period") : "7d";
  const hours = PERIOD_HOURS[period];
  const sinceIso = new Date(Date.now() - hours * 3600 * 1000).toISOString();

  if (!env.CF_API_TOKEN) {
    return new Response(
      JSON.stringify({
        ok: false,
        needsApiToken: true,
        period,
        message: "CF_API_TOKEN secret nije postavljen na Workeru (potrebne ovlasti: Account Analytics: Read)."
      }),
      { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }
    );
  }

  const [rumResult, ctaResult] = await Promise.allSettled([
    fetchGraphQL(env, sinceIso),
    fetchCtaSql(env, hours)
  ]);

  return new Response(
    JSON.stringify({
      ok: true,
      period,
      since: sinceIso,
      rum: rumResult.status === "fulfilled" ? rumResult.value : { error: rumResult.reason?.message },
      cta: ctaResult.status === "fulfilled" ? ctaResult.value : { error: ctaResult.reason?.message }
    }),
    {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
    }
  );
}

function renderDashboardHtml(token) {
  const safeToken = JSON.stringify(token);
  return `<!DOCTYPE html>
<html lang="hr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Moje Rute — Cloudflare Analytics Dashboard</title>
  <style>
    :root {
      --bg: #10141a; --panel: #171d26; --card: #1d2530; --border: #2a3442;
      --text: #e6edf3; --muted: #8b98a9; --accent: #29a9f8; --brand: #007cc3;
      --ok: #22c55e; --warn: #f59e0b; --bad: #ef4444;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 20px 16px 48px; }
    header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; border-bottom: 1px solid var(--border); padding-bottom: 14px; }
    h1 { margin: 0; font-size: 20px; display: flex; align-items: center; gap: 10px; }
    .sub { color: var(--muted); font-size: 13px; margin-top: 2px; }
    .periods { display: flex; gap: 8px; }
    .btn { background: var(--card); color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 6px 12px; font-size: 13px; font-weight: 600; cursor: pointer; }
    .btn.active { background: var(--brand); border-color: var(--accent); color: #fff; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-bottom: 18px; }
    .card { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
    .kpi-lbl { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
    .kpi-val { font-size: 26px; font-weight: 700; margin-top: 4px; color: var(--text); }
    .kpi-sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; margin-bottom: 14px; }
    h2 { margin: 0 0 10px; font-size: 15px; color: var(--text); }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-weight: 600; font-size: 12px; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    .bar-wrap { display: flex; align-items: center; gap: 8px; }
    .bar-bg { flex: 1; height: 8px; background: var(--card); border-radius: 99px; overflow: hidden; }
    .bar-fill { height: 100%; background: linear-gradient(90deg, var(--brand), var(--accent)); border-radius: 99px; }
    .badge { display: inline-block; padding: 2px 7px; border-radius: 99px; font-size: 11px; font-weight: 600; background: var(--card); border: 1px solid var(--border); }
    .ok { color: var(--ok); } .warn { color: var(--warn); } .bad { color: var(--bad); }
    .alert { background: #261e12; border: 1px solid #854d0e; color: #fde68a; padding: 12px 14px; border-radius: 10px; margin-bottom: 16px; font-size: 13.5px; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Moje Rute · Cloudflare Analytics</h1>
        <div class="sub">moje-rute-app.github.io/moje-rute/ · Web Analytics + CTA Telemetry</div>
      </div>
      <div class="periods">
        <button class="btn" data-p="24h">24h</button>
        <button class="btn active" data-p="7d">7d</button>
        <button class="btn" data-p="30d">30d</button>
      </div>
    </header>
    <div id="alertBox" class="alert" style="display:none;"></div>
    <section class="kpis" id="kpis"></section>
    <section class="grid">
      <div class="card"><h2>CTA klikovi (Landing HR vs EN)</h2><div id="ctaBox">Učitavanje...</div></div>
      <div class="card"><h2>Core Web Vitals (p75)</h2><div id="cwvBox">Učitavanje...</div></div>
    </section>
    <section class="grid">
      <div class="card"><h2>Najposjećenije stranice &amp; Docs</h2><div id="pathsBox">Učitavanje...</div></div>
      <div class="card"><h2>Države &amp; Referreri</h2><div id="geoBox">Učitavanje...</div></div>
    </section>
  </div>
  <script>
    const TOKEN = ${safeToken};
    let currentPeriod = "7d";
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));

    function fmtMs(us) {
      if (us == null || us < 0) return "—";
      const ms = Math.round(us / 1000);
      return ms >= 1000 ? (ms / 1000).toFixed(2) + " s" : ms + " ms";
    }

    function lcpClass(us) {
      if (us == null || us < 0) return "";
      const ms = us / 1000;
      return ms <= 2500 ? "ok" : ms <= 4000 ? "warn" : "bad";
    }

    async function load(period) {
      currentPeriod = period;
      document.querySelectorAll(".btn[data-p]").forEach((b) => b.classList.toggle("active", b.dataset.p === period));
      const res = await fetch("/api/metrics?period=" + encodeURIComponent(period), {
        headers: { "Authorization": "Bearer " + TOKEN }
      });
      const data = await res.json();
      const alertBox = document.getElementById("alertBox");
      if (!data.ok && data.needsApiToken) {
        alertBox.style.display = "block";
        alertBox.textContent = data.message;
        return;
      }
      alertBox.style.display = "none";

      const paths = data.rum?.paths || [];
      const totalViews = paths.reduce((a, r) => a + (r.count || 0), 0);
      const totalVisits = paths.reduce((a, r) => a + (r.sum?.visits || 0), 0);
      const hrViews = paths.filter((r) => !r.dimensions.requestPath.includes("/en/")).reduce((a, r) => a + r.count, 0);
      const enViews = paths.filter((r) => r.dimensions.requestPath.includes("/en/")).reduce((a, r) => a + r.count, 0);
      const ctaRows = data.cta?.data || [];
      const totalCta = ctaRows.reduce((a, r) => a + Number(r.clicks || 0), 0);

      document.getElementById("kpis").innerHTML = [
        { lbl: "Pageviews (" + period + ")", val: totalViews, sub: "HR: " + hrViews + " · EN: " + enViews },
        { lbl: "Posjeti (Visits)", val: totalVisits, sub: "Cloudflare RUM" },
        { lbl: "CTA klikovi", val: totalCta, sub: "Landing gumbi (bez /app/)" },
        { lbl: "Uređaji", val: (data.rum?.devices || []).map((d) => d.dimensions.deviceType + ": " + d.count).slice(0, 2).join(" · ") || "—", sub: "Top tipovi uređaja" }
      ].map((k) => '<div class="card"><div class="kpi-lbl">' + esc(k.lbl) + '</div><div class="kpi-val">' + esc(k.val) + '</div><div class="kpi-sub">' + esc(k.sub) + '</div></div>').join("");

      const maxCta = Math.max(1, ...ctaRows.map((r) => Number(r.clicks || 0)));
      document.getElementById("ctaBox").innerHTML = ctaRows.length
        ? "<table><tr><th>Event</th><th>Jezik</th><th>Klikovi</th></tr>" + ctaRows.map((r) =>
            '<tr><td>' + esc(r.event) + (r.target ? ' <span class="badge">' + esc(r.target) + '</span>' : '') +
            '</td><td><span class="badge">' + esc(r.lang) + '</span></td><td class="num"><div class="bar-wrap"><div class="bar-bg"><div class="bar-fill" style="width:' +
            Math.round((Number(r.clicks) / maxCta) * 100) + '%"></div></div><span>' + esc(r.clicks) + '</span></div></td></tr>'
          ).join("") + "</table>"
        : '<div class="sub">Još nema zabilježenih CTA klikova u odabranom razdoblju.</div>';

      const vitals = data.rum?.vitals || [];
      document.getElementById("cwvBox").innerHTML = vitals.length
        ? "<table><tr><th>Putanja</th><th class='num'>LCP p75</th><th class='num'>CLS p75</th><th class='num'>Uzorci</th></tr>" + vitals.map((v) =>
            '<tr><td>' + esc(v.dimensions.requestPath) + '</td><td class="num ' + lcpClass(v.quantiles.largestContentfulPaintP75) + '">' +
            fmtMs(v.quantiles.largestContentfulPaintP75) + '</td><td class="num">' +
            (v.quantiles.cumulativeLayoutShiftP75 ?? "—") + '</td><td class="num">' + esc(v.count) + '</td></tr>'
          ).join("") + "</table>"
        : '<div class="sub">Nema CWV podataka za odabrano razdoblje.</div>';

      document.getElementById("pathsBox").innerHTML = paths.length
        ? "<table><tr><th>Putanja</th><th class='num'>Views</th><th class='num'>Visits</th></tr>" + paths.map((p) =>
            '<tr><td>' + esc(p.dimensions.requestPath) + '</td><td class="num">' + esc(p.count) + '</td><td class="num">' + esc(p.sum?.visits ?? 0) + '</td></tr>'
          ).join("") + "</table>"
        : '<div class="sub">Nema podataka.</div>';

      const countries = (data.rum?.countries || []).slice(0, 8);
      const refs = (data.rum?.referrers || []).filter((r) => r.dimensions.refererHost).slice(0, 8);
      document.getElementById("geoBox").innerHTML =
        "<table><tr><th>Država</th><th class='num'>Views</th></tr>" + countries.map((c) =>
          '<tr><td>' + esc(c.dimensions.countryName) + '</td><td class="num">' + esc(c.count) + '</td></tr>'
        ).join("") + "</table>" +
        (refs.length ? "<h2 style='margin-top:14px;'>Referreri</h2><table><tr><th>Domena</th><th class='num'>Views</th></tr>" + refs.map((r) =>
          '<tr><td>' + esc(r.dimensions.refererHost) + '</td><td class="num">' + esc(r.count) + '</td></tr>'
        ).join("") + "</table>" : "");
    }

    document.querySelectorAll(".btn[data-p]").forEach((b) => b.addEventListener("click", () => load(b.dataset.p)));
    load("7d");
  </script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS" && url.pathname === "/event") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(request.headers.get("Origin") || "", env.ALLOWED_ORIGIN)
      });
    }

    if (request.method === "POST" && url.pathname === "/event") {
      return handleEvent(request, env);
    }

    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    const token = extractToken(request, url);
    if (!(await timingSafeTokenMatch(token, env.DASHBOARD_TOKEN))) {
      return new Response("Unauthorized", { status: 401 });
    }

    if (request.method === "GET" && url.pathname === "/api/metrics") {
      return handleMetrics(request, env, url);
    }

    if (request.method === "GET" && url.pathname === "/") {
      return new Response(renderDashboardHtml(token), {
        headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
      });
    }

    return new Response("Not Found", { status: 404 });
  }
};
