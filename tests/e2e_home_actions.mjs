// E2E: greške koje su prekidale radnje u Pregledu (nedefinirane varijable) i prikaz demo karte.
// Ne ide u CI (treba Playwright i lokalne kopije CDN biblioteka).
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_home_actions.mjs
// VENDOR_DIR mora sadržavati leaflet@1.9.4, maplibre-gl@5.24.2 i three@0.147.0.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(import.meta.dirname, "..");
const VENDOR = process.env.VENDOR_DIR || "";
const CID = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";

// Statični poslužitelj kao GitHub Pages: bez tracks_data.js i bez /api/, s ugrađenim Client ID-jem.
const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-home-"));
fs.cpSync(path.join(ROOT, "www"), site, { recursive: true });
fs.writeFileSync(path.join(site, "cloud-config.js"), `window.MOJE_RUTE_CLOUD_CONFIG = ${JSON.stringify({ googleClientId: CID })};\n`);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".zip": "application/zip" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  let p = path.join(site, decodeURIComponent(u.pathname));
  if (p.endsWith("/")) p += "index.html";
  if (!p.startsWith(site) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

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
  await context.route(/arcgisonline|openstreetmap|opentopomap|waymarkedtrails|google\.com\/vt|amazonaws/, (r) => r.fulfill({ status: 204, body: "" }));
}

const browser = await chromium.launch();
async function open(query) {
  const context = await browser.newContext({ locale: "hr-HR", viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  await wire(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${ORIGIN}/${query}`);
  return { page, errors };
}
const badge = (page) => page.locator("#homeMapCountBadge").innerText();
const view = (page) => page.evaluate(() => { const b = map.getBounds(); return { z: map.getZoom(), s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() }; });

// 1. Demo: karta odmah pokazuje sve demo rute, "Prilagodi prikaz" radi, povratak iz Planirano vraća odrađene
{
  const { page, errors } = await open("?demo=1");
  await page.waitForTimeout(500);
  const covered = await page.evaluate(() => { const b = map.getBounds(); return demoFitTracks(filteredTracks).every((t) => { const x = getBBox(t); return b.contains([[x[0], x[1]], [x[2], x[3]]]); }); });
  assert.ok(covered, `početni prikaz mora obuhvatiti demo rute: ${JSON.stringify(await view(page))}`);
  await page.click("#navMapBtn");
  await page.evaluate(() => map.setView([45.8, 16], 14, { animate: false }));
  await page.click("#fitBtn");
  await page.waitForFunction(() => map.getZoom() < 12);
  await page.click("#mapBarPlannedBtn");
  await page.click("#navHomeBtn");
  assert.equal(await badge(page), "11 ruta na karti");
  assert.deepEqual(errors, []);
  console.log("ok - demo: početni prikaz, Prilagodi prikaz i povratak iz Planirano");
}

// 2. Vlastite rute: "Uzmi centar karte" u Pregledu i brisanje rute bez prekida
{
  const { page, errors } = await open("?app=1");
  await page.click("#cloudOnboardLocalBtn");
  await page.evaluate(() => MojeRuteDB.putMany([{ id: "x1", p: "_p~iF~ps|U_ulLnnqC", n: "Test", d: "2026-12-10", y: 2026, m: 12, c: "hike", km: 10, dur: 3600, local: true }]));
  await page.reload();
  await page.locator('[data-act="del"]').first().waitFor();
  await page.click("#openPrivacyModalBtn");
  await page.click("#privUseMapCenterBtn");
  assert.match(await page.inputValue("#privLatInp"), /^-?\d+\.\d{5}$/);
  assert.match(await page.inputValue("#privLonInp"), /^-?\d+\.\d{5}$/);
  await page.click("#closePrivacyModalBtn");
  await page.locator('[data-act="del"]').first().click();
  await page.waitForFunction(async () => (await MojeRuteDB.getAll()).length === 0);
  await page.waitForTimeout(300);
  assert.deepEqual(errors, []);
  console.log("ok - vlastite rute: Uzmi centar karte i brisanje rute");
}

await browser.close();
server.close();
fs.rmSync(site, { recursive: true, force: true });
