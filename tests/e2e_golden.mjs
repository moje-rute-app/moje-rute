// E2E Golden test: snima i uspoređuje normalizirani HTML glavnih prikaza (?demo=1, HR i EN)
// te provjerava 3D Kocku, Flyover i Live Navigaciju bez JS grešaka.
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_golden.mjs
// Ažuriranje snimke (samo na čistom mainu):
//   UPDATE_GOLDEN=1 VENDOR_DIR=/put/do/node_modules node tests/e2e_golden.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(import.meta.dirname, "..");
const VENDOR = process.env.VENDOR_DIR || "";
const SNAPSHOT_PATH = path.join(ROOT, "tests", "e2e_golden_snapshot.json");
const UPDATE = process.env.UPDATE_GOLDEN === "1";

const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-golden-"));
fs.cpSync(path.join(ROOT, "www"), site, { recursive: true });
fs.writeFileSync(path.join(site, "cloud-config.js"), "/* golden test */\n");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  let p = path.join(site, decodeURIComponent(u.pathname));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, "index.html");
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
  await context.route(/arcgisonline|openstreetmap|opentopomap|waymarkedtrails|google\.com\/vt|amazonaws|open-meteo|cloudflareinsights/, (r) => r.fulfill({ status: 204, body: "" }));
}

function normHtml(raw) {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .replace(/> </g, "><")
    .trim();
}

const FIXED_NOW_MS = Date.parse("2026-12-25T10:00:00.000Z");

async function captureLang(browser, lang) {
  const context = await browser.newContext({
    locale: lang === "en" ? "en-US" : "hr-HR",
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
    geolocation: { latitude: 45.881, longitude: 15.961 },
    permissions: ["geolocation"]
  });
  await context.addInitScript(({ fixedMs, l }) => {
    const OrigDate = Date;
    class FrozenDate extends OrigDate {
      constructor(...args) {
        if (args.length === 0) super(fixedMs);
        else super(...args);
      }
      static now() { return fixedMs; }
    }
    window.Date = FrozenDate;
    try { localStorage.setItem("moje_rute_lang_v1", l); } catch (_) {}
  }, { fixedMs: FIXED_NOW_MS, l: lang });
  await wire(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());

  await page.goto(`${ORIGIN}/index.html?demo=1`);
  await page.waitForFunction(() => typeof TRACKS !== "undefined" && TRACKS.length > 0 && typeof renderStatsBody === "function");

  const snap = {};

  // 1. Statistika — sve podkartice
  await page.click("#statsBtn");
  const tabs = ["summary", "years", "calendar", "records", "trends", "training", "gear"];
  for (const tab of tabs) {
    await page.click(`#tabBar .tab-btn[data-tab="${tab}"]`);
    await page.waitForTimeout(80);
    snap[`stats_${tab}`] = normHtml(await page.locator("#statsBody").innerHTML());
  }

  // 2. Karta + Detalj rute + Usporedba prolazaka + Explorer + 3D Kocka + Flyover + Live Nav
  await page.click("#navMapBtn");
  await page.waitForTimeout(200);

  await page.evaluate(() => selectTrack(TRACKS[0], true));
  await page.waitForSelector("#detailCard.open");
  snap.detail = normHtml(await page.locator("#detailCard").innerHTML());

  await page.evaluate(() => {
    const matches = getMatchedRides(TRACKS[0]);
    openCompareModal(TRACKS[0], matches.length >= 2 ? matches : [TRACKS[0], TRACKS[1]]);
  });
  await page.waitForSelector("#compareModal.open");
  snap.compare = normHtml(await page.locator("#cmpBody").innerHTML());
  await page.click("#closeCompareBtn");

  await page.click("#explorerBtn");
  await page.waitForSelector("#explorerHud.open");
  snap.explorer = normHtml(await page.locator("#explorerHud").innerHTML());
  await page.click("#closeExplorerHudBtn");

  await page.click("#openCubeBtn");
  await page.waitForSelector("#modalCubeBg.open");
  // openCube3D hvata vlastite greške, pa pageerror nije dovoljan: traži se platno i prazna poruka greške.
  await page.waitForSelector("#cubeCanvasWrap canvas", { timeout: 20000 });
  assert.equal(await page.locator("#cubeErr").innerText(), "", `3D Kocka (${lang})`);
  await page.click("#closeCubeBtn");

  await page.click("#openFlyBtn");
  await page.waitForSelector("#modal3d.open");
  await page.waitForSelector("#map3d canvas", { timeout: 20000 });
  assert.equal(await page.locator("#m3dErr").innerText(), "", `Flyover (${lang})`);
  await page.click("#close3dBtn");

  await page.click("#liveNavBtn");
  await page.waitForSelector("#liveNavHud.open");
  await page.waitForTimeout(100);
  snap.liveNav = normHtml(await page.locator("#liveNavHud").innerHTML());
  await page.click("#liveStopBtn");

  assert.deepEqual(errors, [], `JS greške u jeziku ${lang}: ${errors.join("; ")}`);
  await context.close();
  return snap;
}

const browser = await chromium.launch();
const current = {
  hr: await captureLang(browser, "hr"),
  en: await captureLang(browser, "en")
};
await browser.close();
server.close();
fs.rmSync(site, { recursive: true, force: true });

assert.ok(UPDATE || fs.existsSync(SNAPSHOT_PATH), "Nedostaje e2e_golden_snapshot.json");
if (UPDATE) {
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(current, null, 2) + "\n", "utf8");
  console.log(`Golden snapshot zapisan u ${SNAPSHOT_PATH}`);
} else {
  const expected = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
  for (const lang of ["hr", "en"]) {
    for (const key of Object.keys(expected[lang])) {
      assert.equal(current[lang][key], expected[lang][key], `Golden odstupanje u [${lang}.${key}]`);
    }
  }
  console.log("ok - e2e_golden: svi prikazi (HR i EN) odgovaraju golden snimci, 0 JS grešaka");
}
