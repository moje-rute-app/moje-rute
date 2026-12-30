// E2E Offline:
// 1. Prvi posjet online -> gašenje servera -> reload: aplikacija se mora dignuti iz SW cachea.
// 2. Nadogradnja stare verzije u novu uz jednu datoteku koja vrati 500:
//    stara verzija mora ostati upotrebljiva offline (aktivira se tek kad SW provjerava r.ok u C1;
//    dotad se na mainu provjerava osnovni offline rad).
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_offline.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(import.meta.dirname, "..");
const VENDOR = process.env.VENDOR_DIR || "";

const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-offline-"));
fs.cpSync(path.join(ROOT, "www"), site, { recursive: true });
fs.writeFileSync(path.join(site, "cloud-config.js"), "/* offline test */\n");
fs.copyFileSync(path.join(site, "tracks_data.example.js"), path.join(site, "tracks_data.js")); // kao pages.yml

const swSrc = fs.readFileSync(path.join(site, "sw.js"), "utf8");
let failFile = "";
let hang = false;
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json"
};

function startServer(port = 0) {
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    if (hang) return; // Veza je uspostavljena, ali odgovor nikad ne stigne.
    if (failFile && u.pathname === failFile) {
      res.writeHead(500);
      res.end("Injected 500");
      return;
    }
    let p = path.join(site, decodeURIComponent(u.pathname));
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
    if (!p.startsWith(site) || !fs.existsSync(p)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise((resolve) => srv.listen(port, "127.0.0.1", () => resolve(srv)));
}

let server = await startServer(0);
const PORT = server.address().port;
const ORIGIN = `http://127.0.0.1:${PORT}`;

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

const browser = await chromium.launch();
const context = await browser.newContext({ locale: "hr-HR", viewport: { width: 1280, height: 800 } });
await wire(context);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

// 1. Prvi posjet online -> čekaj aktivni Service Worker -> ugasi server -> reload
await page.goto(`${ORIGIN}/index.html?demo=1`);
await page.waitForFunction(() => typeof TRACKS !== "undefined" && TRACKS.length > 0);
await page.evaluate(async () => {
  await navigator.serviceWorker.ready;
  const start = Date.now();
  while (!navigator.serviceWorker.controller && Date.now() - start < 5000) {
    await new Promise((r) => setTimeout(r, 100));
  }
});
assert.ok(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), "SW mora preuzeti kontrolu stranice");
// Gašenje servera i reload u offline modu
await new Promise((r) => server.close(r));
await context.setOffline(true);
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForFunction(() => typeof TRACKS !== "undefined" && TRACKS.length > 0);
assert.equal(await page.locator("#homeMapCountBadge").innerText(), "11 ruta na karti");
// Do C1 cloud-config.js nije u STATIC_ASSETS, pa offline umjesto njega stigne index.html. Dopuštena je samo ta jedna greška.
const known = swSrc.includes("cloud-config.js\",") ? 0 : 1;
const bad = errors.filter((e) => e !== "Unexpected token '<'");
assert.ok(bad.length === 0 && errors.length - bad.length <= known, `JS greške u offline modu: ${errors.join("; ")}`);
errors.length = 0;
console.log("ok - offline 1: prvi posjet -> gašenje servera -> reload radi");

// 2. Nadogradnja s jednom datotekom koja vraća 500 (provjera otpornosti SW cachea)
// Napomena: stroga provjera u sw.js (odbijanje installa kad r.ok === false) uvodi se u koraku C1;
// ovdje provjeravamo ponašanje kad sw.js više ne guta greške (detektiramo po Promise.allSettled).
if (!swSrc.includes("Promise.allSettled")) {
  await context.setOffline(false);
  server = await startServer(PORT);
  const nextSw = swSrc.replace(/const CACHE_NAME = "([^"]+)";/, 'const CACHE_NAME = "$1-vnext";');
  fs.writeFileSync(path.join(site, "sw.js"), nextSw);
  failFile = "/app.js";

  // Čekaj ishod instalacije novog SW-a (activated ili redundant), ne fiksno vrijeme.
  const swState = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const next = new Promise((resolve) => reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w.addEventListener("statechange", () => { if (w.state === "activated" || w.state === "redundant") resolve(w.state); });
    }, { once: true }));
    await reg.update();
    return Promise.race([next, new Promise((r) => setTimeout(() => r("timeout"), 10000))]);
  });
  assert.notEqual(swState, "timeout", "novi SW se nije ni pokušao instalirati");
  failFile = "";
  fs.writeFileSync(path.join(site, "sw.js"), swSrc);
  await new Promise((r) => server.close(r));
  await context.setOffline(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof TRACKS !== "undefined" && TRACKS.length > 0);
  assert.equal(await page.locator("#homeMapCountBadge").innerText(), "11 ruta na karti");
  assert.deepEqual(errors, []);
  console.log("ok - offline 2: nadogradnja s 500 ne ruši postojeći offline cache");

  // 3. Nova stranica stigne, a njezin app.js ne: offline se mora vratiti stara, potpuna verzija.
  await context.setOffline(false);
  server = await startServer(PORT);
  const oldHtml = fs.readFileSync(path.join(site, "index.html"), "utf8");
  const nextHtml = oldHtml.replace(/(app(?:-[a-z0-9]+)?\.js)\?v=[a-f0-9]+/g, "$1?v=ffffffff");
  assert.notEqual(nextHtml, oldHtml);
  fs.writeFileSync(path.join(site, "index.html"), nextHtml);
  failFile = "/app.js";
  await page.goto(`${ORIGIN}/`);
  failFile = "";
  await new Promise((r) => server.close(r));
  await context.setOffline(true);
  errors.length = 0;
  await page.goto(`${ORIGIN}/`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof APP_VERSION !== "undefined", null, { timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log("ok - offline 3: nova stranica bez app.js ne ostaje u offline cacheu");

  // 4. Loš signal: mreža ne padne nego visi. Aplikacija se mora otvoriti iz cachea.
  fs.writeFileSync(path.join(site, "index.html"), oldHtml);
  await context.setOffline(false);
  server = await startServer(PORT);
  hang = true;
  errors.length = 0;
  const t0 = Date.now();
  await page.goto(`${ORIGIN}/index.html?demo=1`, { waitUntil: "domcontentloaded", timeout: 15000 });
  await page.waitForFunction(() => typeof TRACKS !== "undefined" && TRACKS.length > 0, null, { timeout: 5000 });
  assert.equal(await page.locator("#homeMapCountBadge").innerText(), "11 ruta na karti");
  assert.deepEqual(errors, []);
  const ms = Date.now() - t0;
  assert.ok(ms < 8000, `start na mreži koja visi traje ${ms} ms`);
  console.log(`ok - offline 4: mreža koja visi ne sprječava pokretanje (${ms} ms)`);

  // 5. Sadržaj koji ne odgovara oznaci ?v= (usred deploya) poslužuje se, ali se ne sprema.
  hang = false;
  const stored = await page.evaluate(async () => {
    await (await fetch("./app-core.js?v=ffffffff")).text();
    await new Promise((r) => setTimeout(r, 300));
    return Boolean(await caches.match("./app-core.js?v=ffffffff"));
  });
  assert.equal(stored, false);
  console.log("ok - offline 5: datoteka krive verzije ne ostaje u cacheu");
  server.closeAllConnections();
  server.close();
} else {
  console.log("ok - offline 2: preskočeno do koraka C1 (sw.js još koristi Promise.allSettled)");
}

await browser.close();
fs.rmSync(site, { recursive: true, force: true });
