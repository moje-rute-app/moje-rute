const ALLOWED_EVENTS = new Set([
  "cta_open_app",
  "cta_demo",
  "cta_docs",
  "cta_privacy",
  "cta_github",
  "cta_support",
  "cta_lang_switch",
  "app_session_demo",
  "app_session_own",
  "app_import_file",
  "app_import_zip",
  "app_drive_connected",
  "app_3d_flyover",
  "app_3d_cube",
  "app_share_card",
  "app_stats_or_compare",
  "app_explorer",
  "app_route_open",
  "app_error_cat",
  "app_heartbeat",
  "app_active",
  "selfhosted_heartbeat"
]);

const ALLOWED_LANGS = new Set(["hr", "en"]);
const ALLOWED_DEVICES = new Set(["mobile", "desktop", "server"]);
// ID se prihvaća samo od self-hosted instanci čiji ga je administrator uključio, nikad iz preglednika.
const UID_RE = /^inst_[a-f0-9]{8,16}$/;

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
  const device = ALLOWED_DEVICES.has(body?.device) ? body.device : "";
  const rawUid = sanitizeStr(body?.uid, 24, "");
  const uid = event === "selfhosted_heartbeat" && UID_RE.test(rawUid) ? rawUid : "";

  if (env.AE) {
    env.AE.writeDataPoint({
      indexes: [event],
      blobs: [event, lang, path, target, device, uid],
      doubles: [1]
    });
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 202,
    headers: { ...headers, "Content-Type": "application/json" }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const isEventPath = url.pathname === "/event" || url.pathname === "/metrics/event";
    if (request.method === "OPTIONS" && isEventPath) {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(request.headers.get("Origin") || "", env.ALLOWED_ORIGIN)
      });
    }

    if (request.method === "POST" && isEventPath) {
      return handleEvent(request, env);
    }

    if (url.pathname === "/health" || url.pathname === "/metrics/health") {
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response("Not Found", { status: 404 });
  }
};
