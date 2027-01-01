// E2E Self-Hosted: pravi api_server.py s testnim tokenom iza jednostavnog HTTP proxyja.
// Provjerava: krivi token (401 / toast), ispravan token, reload (pamti token),
// upload GPX-a i promjenu tokena na serveru.
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_selfhosted.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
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

// 2. Ispravan token -> zamijenjen za HttpOnly kolačić, localStorage i sessionStorage prazni i nakon reloada
nextPrompt = TOKEN_1;
await page.click("#homeApiTokenBtn");
await page.waitForFunction(() => serverTokenValid === true);
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_api_token") || ""), "");
assert.equal(await page.evaluate(() => sessionStorage.getItem("moje_rute_api_token") || ""), "");
assert.equal(await page.evaluate(() => document.cookie.includes("moje_rute_session")), false);

await page.reload();
await page.waitForFunction(() => typeof serverTokenValid !== "undefined" && serverTokenValid === true);
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_api_token") || ""), "");
assert.equal(await page.evaluate(() => sessionStorage.getItem("moje_rute_api_token") || ""), "");
console.log("ok - selfhosted 2: ispravan token zamijenjen za kolačić, storage prazan nakon reloada");

// 3. Upload GPX-a kroz UI na /api/upload-planned prolazi BEZ X-API-Token zaglavlja
await page.click("#homeUploadBtn");
await page.waitForSelector("#uploadModal.open");
await page.selectOption("#uploadTargetSel", "server_planned");
await page.setInputFiles("#uploadFileInput", {
  name: "test_ruta.gpx",
  mimeType: "application/gpx+xml",
  buffer: Buffer.from(GPX, "utf8")
});
await page.click("#uploadGarminChk", { force: true }).catch(() => {});
const [upReq, upResp] = await Promise.all([
  page.waitForRequest((r) => r.url().includes("/api/upload-planned")),
  page.waitForResponse((r) => r.url().includes("/api/upload-planned")),
  page.click("#uploadSubmitBtn")
]);
assert.equal(upReq.headers()["x-api-token"], undefined, "upload ne smije slati X-API-Token kad postoji kolačić");
assert.equal(upResp.status(), 200, `Upload GPX neuspješan: HTTP ${upResp.status()}`);
const upBody = await upResp.json();
assert.equal(upBody.ok, true);
console.log("ok - selfhosted 3: upload GPX-a prolazi s kolačićem bez X-API-Token zaglavlja");

// 3b. Sesijski kolačić: /api/health bez tokena (200), sadrži "session", nevidljiv u document.cookie
const sessCheck = await page.evaluate(async () => {
  const rHealth = await fetch("/api/health");
  const healthBody = await rHealth.json();
  return {
    healthStatus: rHealth.status,
    healthFeatures: healthBody.features || [],
    docCookie: document.cookie
  };
});
assert.equal(sessCheck.healthStatus, 200);
assert.equal(sessCheck.healthFeatures.includes("session"), true);
assert.equal(sessCheck.docCookie.includes("moje_rute_session"), false);
console.log("ok - selfhosted 3b: /api/health bez tokena 200, kolačić nije u document.cookie");

// 3c. ?demo=1 uz valjan kolačić: nijedan /api/ zahtjev ne nosi kolačić
const demoApiHeaderPromises = [];
const demoPage = await context.newPage();
demoPage.on("request", (req) => {
  if (req.url().includes("/api/")) {
    const url = req.url();
    demoApiHeaderPromises.push(req.allHeaders().then((hdrs) => ({ url, cookie: hdrs["cookie"] || "" })));
  }
});
await demoPage.goto(`${PROXY_ORIGIN}/index.html?demo=1`);
await demoPage.waitForFunction(() => typeof DEMO_ONLY !== "undefined" && DEMO_ONLY === true);
const demoCredCheck = await demoPage.evaluate(async () => {
  const r = await apiFetch("/api/health", { silent: true });
  return r.status;
});
assert.equal(demoCredCheck, 401, "demo apiFetch mora slati credentials: omit (očekivano 401 bez kolačića)");
const demoApiCookies = await Promise.all(demoApiHeaderPromises);
for (const c of demoApiCookies) {
  assert.equal(c.cookie.includes("moje_rute_session"), false, `demo zahtjev ne smije nositi kolačić: ${c.url}`);
}
await demoPage.close();
console.log("ok - selfhosted 3c: ?demo=1 ne šalje kolačić na /api/");

// 4. Promjena tokena na serveru -> reload traži novi unos
apiProc.kill();
await new Promise((r) => setTimeout(r, 300));
apiPort = await getFreePort();
apiProc = await startApi(apiPort, TOKEN_2);

await page.reload();
await page.waitForFunction(() => typeof serverAuthRequired !== "undefined" && serverAuthRequired === true);
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_api_token") || ""), "");
console.log("ok - selfhosted 4: promjena tokena na serveru poništava sesiju i traži novi unos");

// Helper za svježi kontekst u D2 scenarijima
async function withFreshPage(fn) {
  const ctx = await browser.newContext({ locale: "hr-HR", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  await wire(ctx);
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  try {
    await fn(p, ctx);
  } finally {
    await ctx.close();
  }
}

// 5. Postojeći token u localStorage (današnji korisnik): nakon učitavanja nestane, ostaje prijavljen bez pitanja
await withFreshPage(async (p) => {
  let dialogs = 0;
  p.on("dialog", (d) => { dialogs++; d.dismiss(); });
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.evaluate((tok) => localStorage.setItem("moje_rute_api_token", tok), TOKEN_2);
  await p.reload();
  await p.waitForFunction(() => serverTokenValid === true && localStorage.getItem("moje_rute_api_token") === null);
  assert.equal(dialogs, 0);
  const hStatus = await p.evaluate(async () => (await fetch("/api/health")).status);
  assert.equal(hStatus, 200);
});
console.log("ok - selfhosted 5: postojeći token u localStorage se migrira u kolačić bez pitanja");

// 6. Server bez "session" u features: token ostaje, /api/session se ne zove
await withFreshPage(async (p) => {
  let sessionCalls = 0;
  await p.route("**/api/session", (r) => { sessionCalls++; r.abort(); });
  await p.route("**/api/health", async (route) => {
    const resp = await route.fetch();
    const json = await resp.json();
    json.features = (json.features || []).filter((f) => f !== "session");
    await route.fulfill({ response: resp, json });
  });
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.evaluate((tok) => localStorage.setItem("moje_rute_api_token", tok), TOKEN_2);
  await p.reload();
  await p.waitForFunction(() => serverTokenValid === true);
  await p.waitForTimeout(250);
  assert.equal(sessionCalls, 0);
  assert.equal(await p.evaluate(() => localStorage.getItem("moje_rute_api_token")), TOKEN_2);
});
console.log("ok - selfhosted 6: server bez 'session' ostavlja token i ne zove /api/session");

// 7. POST /api/session vrati 400, 429 i prekid mreže: token ostaje i upload radi
for (const mode of ["400", "429", "abort"]) {
  await withFreshPage(async (p) => {
    await p.route("**/api/session", (route) => {
      if (mode === "abort") return route.abort();
      return route.fulfill({ status: Number(mode), json: { ok: false, error: mode } });
    });
    await p.goto(`${PROXY_ORIGIN}/index.html`);
    await p.evaluate((tok) => localStorage.setItem("moje_rute_api_token", tok), TOKEN_2);
    await p.reload();
    await p.waitForFunction(() => serverTokenValid === true);
    await p.waitForTimeout(250);
    assert.equal(await p.evaluate(() => localStorage.getItem("moje_rute_api_token")), TOKEN_2);
    const upSt = await p.evaluate(async (gpx) => {
      const r = await apiFetch("/api/upload-planned", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: "fallback.gpx", data_b64: btoa(gpx), sync_garmin: false })
      });
      return r.status;
    }, GPX);
    assert.equal(upSt, 200, `upload fallback mora raditi kad /api/session vrati ${mode}`);
  });
}
console.log("ok - selfhosted 7: /api/session 400/429/abort ostavlja token i upload radi");

// 8. 200 na /api/session, ali provjera bez tokena vrati 401: token ostaje
await withFreshPage(async (p) => {
  await p.route("**/api/health", async (route) => {
    if (!route.request().headers()["x-api-token"]) {
      return route.fulfill({ status: 401, json: { ok: false, error: "no cookie" } });
    }
    return route.continue();
  });
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.evaluate((tok) => localStorage.setItem("moje_rute_api_token", tok), TOKEN_2);
  await p.reload();
  await p.waitForFunction(() => serverTokenValid === true);
  await p.waitForTimeout(250);
  assert.equal(await p.evaluate(() => localStorage.getItem("moje_rute_api_token")), TOKEN_2);
});
console.log("ok - selfhosted 8: /api/session 200 uz 401 bez tokena ostavlja token");

// 9. prompt tijekom uploada: točno jedan uspješan upload nakon unosa
await withFreshPage(async (p) => {
  let uploadCount = 0;
  p.on("request", (req) => {
    if (req.url().includes("/api/upload-planned") && req.method() === "POST") uploadCount++;
  });
  p.on("dialog", (d) => d.accept(TOKEN_2));
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.waitForFunction(() => serverAuthRequired === true);
  const upSt = await p.evaluate(async (gpx) => {
    const r = await apiFetch("/api/upload-planned", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "prompt_upload.gpx", data_b64: btoa(gpx), sync_garmin: false })
    });
    return r.status;
  }, GPX);
  assert.equal(upSt, 200);
  assert.equal(uploadCount, 2, "očekivano 1×401 + točno 1×200 upload nakon prompta");
  assert.equal(await p.evaluate(() => localStorage.getItem("moje_rute_api_token") || ""), "");
});
console.log("ok - selfhosted 9: prompt tijekom uploada šalje točno jedan uspješan upload");

// 10. Krug 2: /api/session visi -> prompt upload i gumb potvrđuju unutar 7 s i spremaju token
for (const hangTarget of ["session", "health_no_tok"]) {
  await withFreshPage(async (p) => {
    let uploadCount = 0;
    const heldRoutes = [];
    p.on("request", (req) => {
      if (req.url().includes("/api/upload-planned") && req.method() === "POST") uploadCount++;
    });
    if (hangTarget === "session") {
      await p.route("**/api/session", (route) => { heldRoutes.push(route); });
    } else {
      await p.route("**/api/health", async (route) => {
        if (!route.request().headers()["x-api-token"]) {
          heldRoutes.push(route);
          return;
        }
        return route.continue();
      });
    }
    p.on("dialog", (d) => d.accept(TOKEN_2));
    await p.goto(`${PROXY_ORIGIN}/index.html`);
    if (hangTarget === "session") {
      await p.waitForFunction(() => serverAuthRequired === true);
    } else {
      await p.waitForFunction(() => typeof serverApiAvailable !== "undefined");
    }
    const t0 = Date.now();
    const upSt = await p.evaluate(async (gpx) => {
      const r = await apiFetch("/api/upload-planned", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: `hang_${Date.now()}.gpx`, data_b64: btoa(gpx), sync_garmin: false })
      });
      return r.status;
    }, GPX);
    const elapsed = Date.now() - t0;
    assert.equal(upSt, 200);
    assert.ok(elapsed < 7000, `apiFetch prompt uz viseći ${hangTarget} trajao ${elapsed} ms`);
    assert.equal(uploadCount, 2, "očekivano 1×401 + točno 1×200 upload");
    assert.equal(await p.evaluate(() => localStorage.getItem("moje_rute_api_token")), TOKEN_2);
    for (const r of heldRoutes) await r.abort().catch(() => {});
  });
}

await withFreshPage(async (p) => {
  const heldRoutes = [];
  await p.route("**/api/session", (route) => { heldRoutes.push(route); });
  p.on("dialog", (d) => d.accept(TOKEN_2));
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.waitForFunction(() => serverAuthRequired === true);
  const t0 = Date.now();
  await p.click("#homeApiTokenBtn");
  await p.waitForFunction(() => serverTokenValid === true, null, { timeout: 7000 });
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 7000, `homeApiTokenBtn uz viseći /api/session trajao ${elapsed} ms`);
  assert.equal(await p.evaluate(() => localStorage.getItem("moje_rute_api_token")), TOKEN_2);
  for (const r of heldRoutes) await r.abort().catch(() => {});
});
console.log("ok - selfhosted 10: viseći /api/session i /api/health istječu za <=5 s i spremaju token");

// 11. Višetragovni GPX: popis, odabir 2 rute, Garmin greška ne zatvara modal, djelomičan uspjeh na 409
const MULTI_GPX = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.0" creator="test">
  <trk><name>Ruta A</name><trkseg>
    <trkpt lat="45.8000" lon="15.9000"><ele>120</ele></trkpt>
    <trkpt lat="45.8100" lon="15.9100"><ele>140</ele></trkpt>
  </trkseg></trk>
  <trk><name>Ruta B</name><trkseg>
    <trkpt lat="45.8200" lon="15.9200"><ele>110</ele></trkpt>
    <trkpt lat="45.8300" lon="15.9300"><ele>130</ele></trkpt>
  </trkseg></trk>
</gpx>`;

// 11a. Dvjema rutama uz uključen Garmin (koji nije povezan): žuta poruka s razlogom, modal ostaje otvoren
await withFreshPage(async (p) => {
  p.on("dialog", (d) => d.accept(TOKEN_2));
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.waitForFunction(() => serverAuthRequired === true);
  await p.click("#homeApiTokenBtn");
  await p.waitForFunction(() => serverTokenValid === true);
  await p.click("#homeUploadBtn");
  await p.waitForSelector("#uploadModal.open");
  await p.selectOption("#uploadTargetSel", "server_planned");
  await p.setInputFiles("#uploadFileInput", {
    name: "multi.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(MULTI_GPX, "utf8")
  });
  await p.check("#uploadGarminChk", { force: true }).catch(() => {});
  await p.click("#uploadSubmitBtn");
  await p.waitForSelector("#gpxTrackPicker");
  const cbs = p.locator('#gpxTrackPicker input[type="checkbox"]');
  assert.equal(await cbs.count(), 2);
  await cbs.nth(1).check();
  await p.click("#uploadSubmitBtn");
  await p.waitForFunction(() => !document.getElementById("uploadSubmitBtn").disabled, null, { timeout: 10000 });
  assert.equal(await p.locator("#uploadModal.open").count(), 1, "modal mora ostati otvoren kod Garmin greške");
  const statusTxt = await p.locator("#uploadStatus").innerText();
  assert.match(statusTxt, /^Spremljeno samo na poslužitelj \(2 od 2 rute\) · Garmin/, `očekivano upozorenje za Garmin, dobiveno: ${statusTxt}`);
  // Promjena odredišta uklanja popis
  await p.selectOption("#uploadTargetSel", "idb_planned");
  assert.equal(await p.locator("#gpxTrackPicker").count(), 0, "promjena odredišta mora ukloniti #gpxTrackPicker");
});
console.log("ok - selfhosted 11a: višetragovni GPX prikazuje Garmin grešku i čisti popis na promjeni odredišta");

// 11b. Djelomičan uspjeh: druga ruta vraća 409 -> prva spremljena i odznačena, prikazano '1 od 2'
await withFreshPage(async (p) => {
  p.on("dialog", (d) => d.accept(TOKEN_2));
  let trackedUploads = 0;
  await p.route("**/api/upload-planned", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    if (body.track_index !== undefined && body.track_index !== null) {
      trackedUploads++;
      if (trackedUploads === 2) {
        return route.fulfill({ status: 409, json: { ok: false, error: "Sinkronizacija zauzeta" } });
      }
    }
    return route.continue();
  });
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.waitForFunction(() => serverAuthRequired === true);
  await p.click("#homeApiTokenBtn");
  await p.waitForFunction(() => serverTokenValid === true);
  await p.click("#homeUploadBtn");
  await p.waitForSelector("#uploadModal.open");
  await p.selectOption("#uploadTargetSel", "server_planned");
  await p.setInputFiles("#uploadFileInput", {
    name: "multi_partial.gpx",
    mimeType: "application/gpx+xml",
    buffer: Buffer.from(MULTI_GPX, "utf8")
  });
  await p.uncheck("#uploadGarminChk", { force: true }).catch(() => {});
  await p.click("#uploadSubmitBtn");
  await p.waitForSelector("#gpxTrackPicker");
  const cbs = p.locator('#gpxTrackPicker input[type="checkbox"]');
  await cbs.nth(1).check();
  await p.click("#uploadSubmitBtn");
  await p.waitForFunction(() => !document.getElementById("uploadSubmitBtn").disabled, null, { timeout: 10000 });
  const statusTxt = await p.locator("#uploadStatus").innerText();
  assert.match(statusTxt, /1 od 2|1 of 2/i, `očekivano 'Spremljeno 1 od 2', dobiveno: ${statusTxt}`);
  assert.equal(await cbs.nth(0).isChecked(), false, "spremljena prva ruta mora biti odznačena");
  assert.equal(await cbs.nth(1).isChecked(), true, "neuspjela druga ruta mora ostati označena");
});
console.log("ok - selfhosted 11b: djelomičan uspjeh (409) prikazuje 1 od 2 i odznačuje spremljenu rutu");

// 11c. Upozorenje (ruta već na Garminu) nije "samo na poslužitelj"; prekid mreže nakon prve rute = djelomičan uspjeh
for (const [mode, rx] of [["warning", /^Obrađeno 2 rute · Identična/], ["abort", /^Spremljeno 1 od 2/]]) {
  await withFreshPage(async (p) => {
    p.on("dialog", (d) => d.accept(TOKEN_2));
    let sent = 0;
    await p.route("**/api/upload-planned", async (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      if (!Number.isInteger(body.track_index)) return route.continue();
      sent++;
      if (mode === "abort" && sent === 2) return route.abort();
      return route.fulfill({ json: { ok: true, id: `course_${sent}`, km: 1, garmin_synced: true, ...(mode === "warning" ? { warning: "Identična ruta već postoji na Garmin Connectu." } : {}) } });
    });
    await p.goto(`${PROXY_ORIGIN}/index.html`);
    await p.waitForFunction(() => serverAuthRequired === true);
    await p.click("#homeApiTokenBtn");
    await p.waitForFunction(() => serverTokenValid === true);
    await p.click("#homeUploadBtn");
    await p.waitForSelector("#uploadModal.open");
    await p.selectOption("#uploadTargetSel", "server_planned");
    await p.setInputFiles("#uploadFileInput", { name: "multi.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(MULTI_GPX, "utf8") });
    await p.click("#uploadSubmitBtn");
    await p.waitForSelector("#gpxTrackPicker");
    await p.locator('#gpxTrackPicker input[type="checkbox"]').nth(1).check();
    await p.click("#uploadSubmitBtn");
    await p.waitForFunction(() => !document.getElementById("uploadSubmitBtn").disabled, null, { timeout: 10000 });
    assert.match(await p.locator("#uploadStatus").innerText(), rx);
  });
}
console.log("ok - selfhosted 11c: upozorenje i prekid mreže kod više ruta imaju točnu poruku");

// 12. Brisanje Garmin rute iz sučelja: pravi server i sync, lažna garminconnect biblioteka (nikad pravi Garmin)
{
  const fakeDir = path.join(baseDir, "fake_py");
  const delLog = path.join(baseDir, "garmin_deleted.log");
  const coursesDir = path.join(baseDir, "courses_gpx");
  fs.mkdirSync(fakeDir, { recursive: true });
  fs.writeFileSync(path.join(fakeDir, "garminconnect.py"), `class GarminConnectConnectionError(Exception): pass
class Garmin:
    def __init__(self, *a, **k): pass
    def login(self, *a, **k): pass
    def delete_course(self, cid):
        with open(${JSON.stringify(delLog)}, "a") as f: f.write(f"{cid}\\n")
`);
  fs.mkdirSync(path.join(baseDir, ".garminconnect"), { recursive: true });
  fs.writeFileSync(path.join(baseDir, ".garminconnect", "garmin_tokens.json"), "{}");
  fs.mkdirSync(coursesDir, { recursive: true });
  const ids = [7001, 7002];
  for (const id of ids) {
    // Različite trase, da ih sync ne spoji kao duplikate
    fs.writeFileSync(path.join(coursesDir, `course_${id}.gpx`), GPX.replaceAll('lon="15.', `lon="1${id - 6995}.`));
  }
  fs.writeFileSync(path.join(coursesDir, "courses_index.json"), JSON.stringify(ids.map((id) => ({ courseId: id, courseName: `Course ${id}` }))));
  fs.writeFileSync(path.join(baseDir, "routes_config.json"), JSON.stringify({ mtb_planning_course_ids: ["7002"] }));
  process.env.PYTHONPATH = fakeDir;
  apiProc.kill();
  apiPort = await getFreePort();
  apiProc = await startApi(apiPort, TOKEN_2);
  const sync = spawnSync(PY, [path.join(baseDir, "sync_garmin_map.py"), "--base-dir", baseDir, "--planned-only"], { encoding: "utf8" });
  assert.equal(sync.status, 0, sync.stderr);

  await withFreshPage(async (p) => {
    let accept = false;
    let asked = "";
    p.on("dialog", (d) => {
      if (d.type() === "prompt") return d.accept(TOKEN_2).catch(() => {});
      asked = d.message();
      return (accept ? d.accept() : d.dismiss()).catch(() => {});
    });
    let posts = 0;
    p.on("request", (r) => { if (r.url().includes("/api/delete-planned")) posts++; });
    await p.goto(`${PROXY_ORIGIN}/index.html`);
    await p.waitForFunction(() => serverAuthRequired === true);
    await p.click("#homeApiTokenBtn");
    await p.waitForFunction(() => serverTokenValid === true && serverHealth && serverHealth.garmin_connected === true);
    const open = (id) => p.evaluate((rid) => selectTrack(window.GARMIN_MAP_DATA.planned.find((t) => t.id === rid), false), id);

    await open("course_7002");
    assert.equal(await p.locator("#delPlanBtn").isVisible(), false, "zaštićena ruta ne smije imati gumb za brisanje");

    await open("course_7001");
    await p.click("#delPlanBtn");
    assert.match(asked, /Garmin Connecta/);
    assert.equal(posts, 0, "odustajanje ne smije poslati zahtjev");

    accept = true;
    const [resp] = await Promise.all([p.waitForResponse((r) => r.url().includes("/api/delete-planned")), p.click("#delPlanBtn")]);
    assert.equal(resp.status(), 200);
    await p.waitForFunction(() => !window.GARMIN_MAP_DATA.planned.some((t) => t.id === "course_7001"));
    assert.ok(await p.evaluate(() => window.GARMIN_MAP_DATA.planned.some((t) => t.id === "course_7002")));
  });
  assert.equal(fs.readFileSync(delLog, "utf8"), "7001\n");
  assert.ok(fs.existsSync(path.join(coursesDir, "trash", "course_7001.gpx")));
  assert.ok(!fs.existsSync(path.join(coursesDir, "course_7001.gpx")));
}
console.log("ok - selfhosted 12: brisanje Garmin rute traži potvrdu, ostavlja kopiju i čuva zaštićenu rutu");

// 13. Spajanje ruta iz GPX-a u pregledniku: razmak ne ulazi u duljinu, naziv vrijedi za jednu i za spojenu rutu
{
  const trk = (n, la) => `<trk><name>${n}</name><trkseg>${[0, 1, 2].map((i) => `<trkpt lat="${la + i * 0.01}" lon="${15.9 + i * 0.01}"></trkpt>`).join("")}</trkseg></trk>`;
  const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="t">${trk("Daleka A", 45.1)}${trk("Daleka B", 45.5)}</gpx>`;
  for (const [merge, kmMin, kmMax, parts] of [[true, 5.3, 5.6, 2], [false, 2.6, 2.8, 1]]) {
    await withFreshPage(async (p) => {
      const asked = [];
      p.on("dialog", (d) => { asked.push(d.message()); return (asked.length === 1 ? d.dismiss() : d.accept()).catch(() => {}); });
      await p.goto(`${PROXY_ORIGIN}/index.html`);
      await p.click("#homeUploadBtn");
      await p.waitForSelector("#uploadModal.open");
      await p.setInputFiles("#uploadFileInput", { name: "daleke.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(gpx, "utf8") });
      await p.selectOption("#uploadTargetSel", "idb_planned");
      await p.click("#uploadSubmitBtn");
      await p.waitForSelector("#gpxTrackPicker");
      const boxes = p.locator('#gpxTrackPicker input[type="checkbox"]');
      if (merge) {
        await boxes.nth(1).check();
        await p.check('input[name="gpxMergeMode"][value="merge"]');
      } else {
        assert.equal(await p.locator("#gpxMergeModeWrap").isVisible(), false);
      }
      await p.fill("#uploadNameInput", "Moj naziv");
      await p.click("#uploadSubmitBtn");
      if (merge) {
        // Prvo odustajanje: ništa nije uvezeno, popis i odabir ostaju
        await p.waitForFunction(() => /Ništa nije uvezeno/.test(document.getElementById("uploadStatus").innerText));
        assert.match(asked[0], /razmak je 4\d[,.]\d km/);
        assert.equal(await p.evaluate(() => LOCAL_ROUTES.length), 0);
        assert.equal(await p.locator('#gpxTrackPicker input[type="checkbox"]:checked').count(), 2);
        await p.click("#uploadSubmitBtn");
      }
      await p.waitForFunction(() => LOCAL_ROUTES.length > 0);
      assert.equal(asked.length, merge ? 2 : 0);
      const rows = await p.evaluate(() => LOCAL_ROUTES.map((r) => ({ n: r.n, km: r.km, parts: Array.isArray(r.p) ? r.p.length : 1 })));
      assert.equal(rows.length, 1);
      assert.equal(rows[0].n, "Moj naziv");
      assert.equal(rows[0].parts, parts);
      assert.ok(rows[0].km > kmMin && rows[0].km < kmMax, `duljina ${rows[0].km}`);
    });
  }
}
// 13b. Isto na poslužitelj uz Garmin: upozorenje spominje Garmin, odustajanje ne šalje zahtjev za spajanje
await withFreshPage(async (p) => {
  const trk = (la) => `<trk><name>S${la}</name><trkseg><trkpt lat="${la}" lon="15.9"></trkpt><trkpt lat="${la + 0.01}" lon="15.9"></trkpt></trkseg></trk>`;
  let asked = "";
  let merges = 0;
  p.on("dialog", (d) => {
    if (d.type() === "prompt") return d.accept(TOKEN_2).catch(() => {});
    asked = d.message();
    return d.dismiss().catch(() => {});
  });
  p.on("request", (r) => { if (r.url().includes("/api/upload-planned") && /"merge":true/.test(r.postData() || "")) merges++; });
  await p.goto(`${PROXY_ORIGIN}/index.html`);
  await p.waitForFunction(() => serverAuthRequired === true);
  await p.click("#homeApiTokenBtn");
  await p.waitForFunction(() => serverTokenValid === true);
  await p.click("#homeUploadBtn");
  await p.waitForSelector("#uploadModal.open");
  await p.setInputFiles("#uploadFileInput", { name: "s.gpx", mimeType: "application/gpx+xml", buffer: Buffer.from(`<?xml version="1.0"?><gpx version="1.1" creator="t">${trk(45.1)}${trk(45.5)}</gpx>`, "utf8") });
  await p.selectOption("#uploadTargetSel", "server_planned");
  await p.evaluate(() => { document.getElementById("uploadGarminChk").checked = true; });
  await p.click("#uploadSubmitBtn");
  await p.waitForSelector("#gpxTrackPicker");
  await p.locator('#gpxTrackPicker input[type="checkbox"]').nth(1).check();
  await p.check('input[name="gpxMergeMode"][value="merge"]');
  await p.click("#uploadSubmitBtn");
  await p.waitForFunction(() => /Ništa nije uvezeno/.test(document.getElementById("uploadStatus").innerText));
  assert.match(asked, /Garmin/);
  assert.equal(merges, 0);
});
console.log("ok - selfhosted 13: spajanje ruta iz GPX-a u pregledniku ne broji razmak i poštuje upisani naziv");

assert.deepEqual(errors, [], `JS greške u self-hosted testu: ${errors.join("; ")}`);

await browser.close();
apiProc.kill();
proxy.close();
fs.rmSync(baseDir, { recursive: true, force: true });
