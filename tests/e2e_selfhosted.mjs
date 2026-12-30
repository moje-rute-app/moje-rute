// E2E Self-Hosted: pravi api_server.py s testnim tokenom iza jednostavnog HTTP proxyja.
// Provjerava: krivi token (401 / toast), ispravan token, reload (pamti token),
// upload GPX-a i promjenu tokena na serveru.
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_selfhosted.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(import.meta.dirname, "..");
const VENDOR = process.env.VENDOR_DIR || "";
const PY = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
    s.on("error", reject);
  });
}

const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "mr-selfhosted-"));
const wwwDir = path.join(baseDir, "www");
fs.cpSync(path.join(ROOT, "www"), wwwDir, { recursive: true });
fs.copyFileSync(path.join(ROOT, "sync_garmin_map.py"), path.join(baseDir, "sync_garmin_map.py"));
fs.writeFileSync(path.join(wwwDir, "cloud-config.js"), "/* self-hosted */\n");
fs.writeFileSync(path.join(wwwDir, "tracks_data.js"), "window.GARMIN_MAP_DATA = { tracks: [], planned: [] };\n");

const TOKEN_1 = "test-token-1-za-e2e-selfhosted-0123456789abcdef";
const TOKEN_2 = "test-token-2-za-e2e-selfhosted-fedcba9876543210";

let apiPort = await getFreePort();
const proxyPort = await getFreePort();
const PROXY_ORIGIN = `http://127.0.0.1:${proxyPort}`;

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json"
};

const proxy = http.createServer((req, res) => {
  const u = new URL(req.url, PROXY_ORIGIN);
  if (u.pathname.startsWith("/api/")) {
    const fwd = http.request(
      {
        hostname: "127.0.0.1",
        port: apiPort,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: `127.0.0.1:${proxyPort}` }
      },
      (apiRes) => {
        res.writeHead(apiRes.statusCode || 502, apiRes.headers);
        apiRes.pipe(res);
      }
    );
    fwd.on("error", (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(fwd);
    return;
  }
  let p = path.join(wwwDir, decodeURIComponent(u.pathname));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
  if (!p.startsWith(wwwDir) || !fs.existsSync(p)) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => proxy.listen(proxyPort, "127.0.0.1", r));

async function startApi(port, token) {
  const proc = spawn(PY, [path.join(ROOT, "api_server.py"), "--host", "127.0.0.1", "--port", String(port)], {
    env: {
      ...process.env,
      MOJE_RUTE_BASE_DIR: baseDir,
      MOJE_RUTE_API_TOKEN: token,
      MOJE_RUTE_ALLOWED_HOSTS: `127.0.0.1:${proxyPort},127.0.0.1:${port},localhost`,
      MOJE_RUTE_SESSION_COOKIE_INSECURE: "1",
      MOJE_RUTE_PYTHON: PY
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let logs = "";
  proc.stdout.on("data", (d) => { logs += d; });
  proc.stderr.on("data", (d) => { logs += d; });

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (r.status === 401 || r.status === 200) return proc;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 100));
  }
  proc.kill();
  throw new Error(`api_server.py se nije digao na portu ${port}:\n${logs}`);
}

let apiProc = await startApi(apiPort, TOKEN_1);

async function wire(context) {
  await context.route(/accounts\.google\.com|googleapis\.com/, (route) => route.fulfill({ status: 401, json: {} }));
  if (VENDOR) {
    const map = { "leaflet@1.9.4/": "leaflet/", "maplibre-gl@5.24.2/": "maplibre-gl/", "three@0.147.0/": "three/" };
    await context.route("https://unpkg.com/**", (route) => {
      const rest = route.request().url().replace("https://unpkg.com/", "");
      const key = Object.keys(map).find((k) => rest.startsWith(k));
      if (!key) return route.fulfill({ status: 404 });
      const file = path.join(VENDOR, map[key], rest.slice(key.length));
      const type = file.endsWith(".css") ? "text/css" : "text/javascript";
      return route.fulfill({ contentType: type, body: fs.readFileSync(file), headers: { "Access-Control-Allow-Origin": "*" } });
    });
  }
  await context.route(/arcgisonline|openstreetmap|opentopomap|waymarkedtrails|google\.com\/vt|amazonaws|open-meteo|cloudflareinsights/, (r) => r.fulfill({ status: 204, body: "" }));
}

const GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test"><trk><name>Test GPX ruta</name><trkseg>
<trkpt lat="45.8000" lon="15.9000"><ele>120</ele><time>2026-12-20T08:00:00Z</time></trkpt>
<trkpt lat="45.8050" lon="15.9050"><ele>140</ele><time>2026-12-20T08:05:00Z</time></trkpt>
<trkpt lat="45.8100" lon="15.9100"><ele>150</ele><time>2026-12-20T08:10:00Z</time></trkpt>
</trkseg></trk></gpx>`;

const browser = await chromium.launch();
const context = await browser.newContext({ locale: "hr-HR", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
await wire(context);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

let nextPrompt = "";
page.on("dialog", (d) => d.accept(nextPrompt));

await page.goto(`${PROXY_ORIGIN}/index.html`);
await page.waitForFunction(() => typeof serverApiAvailable !== "undefined" && serverApiAvailable === true);

// 1. Krivi token -> odbijen, ne sprema se u localStorage
nextPrompt = "krivi-token";
await page.click("#homeApiTokenBtn");
await page.waitForTimeout(300);
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_api_token") || ""), "");
console.log("ok - selfhosted 1: krivi token odbijen");

// 2. Ispravan token -> potvrđen i zapamćen nakon reloada
nextPrompt = TOKEN_1;
await page.click("#homeApiTokenBtn");
await page.waitForFunction(() => serverTokenValid === true);
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_api_token")), TOKEN_1);

await page.reload();
await page.waitForFunction(() => typeof serverTokenValid !== "undefined" && serverTokenValid === true);
console.log("ok - selfhosted 2: ispravan token zapamćen nakon reloada");

// 3. Upload GPX-a kroz UI na /api/upload-planned s pohranjenim tokenom
await page.click("#homeUploadBtn");
await page.waitForSelector("#uploadModal.open");
await page.selectOption("#uploadTargetSel", "server_planned");
await page.setInputFiles("#uploadFileInput", {
  name: "test_ruta.gpx",
  mimeType: "application/gpx+xml",
  buffer: Buffer.from(GPX, "utf8")
});
await page.click("#uploadGarminChk", { force: true }).catch(() => {});
const [upResp] = await Promise.all([
  page.waitForResponse((r) => r.url().includes("/api/upload-planned")),
  page.click("#uploadSubmitBtn")
]);
assert.equal(upResp.status(), 200, `Upload GPX neuspješan: HTTP ${upResp.status()}`);
const upBody = await upResp.json();
assert.equal(upBody.ok, true);
console.log("ok - selfhosted 3: upload GPX-a s tokenom prošao");

// 3b. Sesijski kolačić (D1): zamijeni token za HttpOnly kolačić, pozovi /api/health bez tokena
const sessCheck = await page.evaluate(async (tok) => {
  const rSess = await fetch("/api/session", {
    method: "POST",
    headers: { "X-API-Token": tok }
  });
  const sessBody = await rSess.json();
  const rHealth = await fetch("/api/health");
  const healthBody = await rHealth.json();
  return {
    sessStatus: rSess.status,
    sessOk: sessBody.ok,
    healthStatus: rHealth.status,
    healthFeatures: healthBody.features || [],
    docCookie: document.cookie
  };
}, TOKEN_1);
assert.equal(sessCheck.sessStatus, 200);
assert.equal(sessCheck.sessOk, true);
assert.equal(sessCheck.healthStatus, 200);
assert.equal(sessCheck.healthFeatures.includes("session"), true);
assert.equal(sessCheck.docCookie.includes("moje_rute_session"), false);
console.log("ok - selfhosted 3b: sesijski kolačić radi, nije vidljiv u document.cookie");

// 4. Promjena tokena na serveru -> reload briše stari token i traži novi
apiProc.kill();
await new Promise((r) => setTimeout(r, 300));
apiPort = await getFreePort();
apiProc = await startApi(apiPort, TOKEN_2);

await page.reload();
await page.waitForFunction(() => typeof serverAuthRequired !== "undefined" && serverAuthRequired === true);
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_api_token") || ""), "");
console.log("ok - selfhosted 4: promjena tokena na serveru briše stari token");

assert.deepEqual(errors, [], `JS greške u self-hosted testu: ${errors.join("; ")}`);

await browser.close();
apiProc.kill();
proxy.close();
fs.rmSync(baseDir, { recursive: true, force: true });
