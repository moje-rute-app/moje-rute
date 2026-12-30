// E2E: Planer ruta (www/app-planner.js) s lažnim routerom, bez pravih zahtjeva prema Valhalli i BRouteru.
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_planner.mjs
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
const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-planner-"));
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

function encode6(pts) {
  let out = "", pLat = 0, pLng = 0;
  const num = (n) => {
    let v = n < 0 ? ~(n << 1) : n << 1, s = "";
    while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
    return s + String.fromCharCode(v + 63);
  };
  for (const [a, b] of pts) {
    const la = Math.round(a * 1e6), ln = Math.round(b * 1e6);
    out += num(la - pLat) + num(ln - pLng);
    pLat = la; pLng = ln;
  }
  return out;
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" };
async function open(query, { mobile = false } = {}) {
  const context = await browser.newContext({
    locale: "hr-HR", serviceWorkers: "block", isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
  });
  await wire(context);
  const router = { delay: 0, down: false, costings: [] };
  await context.route(/valhalla1\.openstreetmap\.de|brouter\.de/, async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (router.down) return route.fulfill({ status: 503, headers: CORS });
    const body = JSON.parse(req.postData() || "{}");
    if (req.url().endsWith("/height")) return route.fulfill({ headers: CORS, json: { height: Array.from({ length: 11 }, (_, i) => 100 + i * 10) } });
    const opts = body.costing_options?.bicycle?.bicycle_type || body.costing;
    if (router.delay) await new Promise((r) => setTimeout(r, router.delay));
    router.costings.push(opts);
    const [a, b] = body.locations;
    const pts = Array.from({ length: 11 }, (_, i) => [a.lat + (b.lat - a.lat) * i / 10, a.lon + (b.lon - a.lon) * i / 10]);
    return route.fulfill({ headers: CORS, json: { trip: { legs: [{ shape: encode6(pts) }] } } }).catch(() => {});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${ORIGIN}/${query}`);
  await page.waitForFunction(() => typeof MojeRutePlanner === "object" && typeof appView === "string");
  await page.evaluate(() => { const d = document.getElementById("cloudOnboarding"); if (d && d.open) d.close(); setAppView("map"); });
  return { page, errors, router };
}
const startPlanner = (page) => page.evaluate(() => document.getElementById("openPlannerBtn").click());
const setView = (page, lat, lng, z) => page.evaluate(([a, b, c]) => map.setView([a, b], c, { animate: false }), [lat, lng, z]);
// Pravi klik mišem na zadanu točku karte.
async function clickMap(page, lat, lng, button = "left") {
  const p = await page.evaluate(([a, b]) => {
    const r = map.getContainer().getBoundingClientRect(), c = map.latLngToContainerPoint([a, b]);
    return [r.x + c.x, r.y + c.y];
  }, [lat, lng]);
  await page.mouse.click(p[0], p[1], { button });
}
const segs = (page) => page.evaluate(() => {
  const out = [];
  map.eachLayer((l) => { if (l instanceof L.Polyline && ["#e879f9", "#f59e0b"].includes(l.options.color)) out.push(l.options.color === "#f59e0b" ? "ravna" : "ruta"); });
  return out.sort().join(",");
});
const points = (page) => page.locator(".planner-wp").count();
const stats = (page) => page.textContent("#plannerStats");
async function until(fn, want, msg) {
  let got;
  for (let i = 0; i < 40; i++) {
    got = await fn();
    if (got === want) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(got, want, msg);
}

// 1. Crtanje, umetanje točke, promjena profila, brisanje točke i spremanje
{
  const { page, errors, router } = await open("?app=1");
  await setView(page, 45.8, 15.9, 13);
  await startPlanner(page);
  await clickMap(page, 45.8, 15.9);
  await clickMap(page, 45.8, 15.93);
  await until(() => segs(page), "ruta");
  await clickMap(page, 45.8, 15.915);
  await until(() => segs(page), "ruta,ruta", "klik na liniju umeće točku");
  assert.equal(await points(page), 3);
  router.costings.length = 0;
  await page.selectOption("#plannerProfileSel", "road");
  await until(() => router.costings.join(","), "Road,Road", "promjena profila mora ponovno rutirati sve dionice");
  await until(() => page.isDisabled("#plannerSaveBtn"), false);
  assert.match(await stats(page), /km/);
  await clickMap(page, 45.8, 15.915, "right");
  await until(() => segs(page), "ruta", "brisanje točke mora spojiti susjedne dionice");
  await until(() => page.isDisabled("#plannerSaveBtn"), false);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#plannerGpxBtn")]);
  assert.equal(dl.suggestedFilename(), "Planirana_ruta.gpx");
  await page.fill("#plannerNameInp", "Test <b>&");
  await page.click("#plannerSaveBtn");
  await until(() => page.evaluate(() => LOCAL_ROUTES.map((r) => `${r.n}|${r.c}`).join()), "Test <b>&|planned");
  await until(() => points(page), 0, "nakon spremanja planer se zatvara");
  assert.deepEqual(errors, []);
  console.log("ok - planer 1: crtanje, umetanje, promjena profila, brisanje točke, GPX i spremanje");
  await page.context().close();
}

// 2. Klik preko postojeće rute dodaje točku i ne otvara karticu te rute
{
  const { page } = await open("?demo=1");
  const [lat, lng] = await page.evaluate(() => {
    const c = getFlatCoords(filteredTracks[0]), m = c[Math.floor(c.length / 2)];
    map.setView(m, 14, { animate: false });
    return m;
  });
  await startPlanner(page);
  await clickMap(page, lat, lng);
  await until(() => points(page), 1);
  assert.equal(await page.evaluate(() => selectedTrack), null, "postojeća ruta se ne smije otvoriti tijekom crtanja");
  await page.click("#plannerCloseBtn");
  await page.waitForTimeout(300);
  await clickMap(page, lat, lng);
  await until(() => page.evaluate(() => !!selectedTrack), true, "nakon zatvaranja planera klik opet otvara rutu");
  console.log("ok - planer 2: crtanje preko postojećih ruta");
  await page.context().close();
}

// 3. Poništi dok router još računa: kasni odgovor ne smije vratiti dionicu
{
  const { page, router } = await open("?app=1");
  await setView(page, 45.8, 15.9, 13);
  await startPlanner(page);
  router.delay = 400;
  await clickMap(page, 45.8, 15.9);
  await clickMap(page, 45.8, 15.93);
  await page.click("#plannerUndoBtn");
  await page.waitForTimeout(900);
  assert.equal(await segs(page), "", "poništena dionica se ne smije vratiti");
  assert.equal(await page.isDisabled("#plannerSaveBtn"), true);
  console.log("ok - planer 3: kasni odgovor routera nakon Poništi");
  await page.context().close();
}

// 4. Ravne dionice ostaju ravne; pad routera daje ravnu liniju
{
  const { page, router } = await open("?app=1");
  await setView(page, 45.8, 15.93, 13);
  await startPlanner(page);
  await clickMap(page, 45.8, 15.9);
  await clickMap(page, 45.8, 15.92);
  await page.click("#plannerStraightBtn");
  await clickMap(page, 45.8, 15.94);
  await page.click("#plannerStraightBtn");
  await clickMap(page, 45.8, 15.96);
  await until(() => segs(page), "ravna,ruta,ruta");
  await page.selectOption("#plannerProfileSel", "hike");
  await until(() => router.costings.filter((c) => c === "pedestrian").length, 2);
  await until(() => segs(page), "ravna,ruta,ruta", "promjena profila ne dira ravnu dionicu");
  await clickMap(page, 45.8, 15.96, "right");
  await until(() => segs(page), "ravna,ruta", "brisanje zadnje točke ne dira ostale dionice");
  router.down = true;
  await clickMap(page, 45.79, 15.95);
  await until(() => segs(page), "ravna,ravna,ruta", "bez routera ide ravna linija");
  console.log("ok - planer 4: ravne dionice i nedostupan router");
  await page.context().close();
}

// 5. Mala karta u Pregledu ne dodaje točke
{
  const { page } = await open("?app=1");
  await setView(page, 45.8, 15.9, 13);
  await startPlanner(page);
  await clickMap(page, 45.8, 15.9);
  await until(() => points(page), 1);
  await page.evaluate(() => { setAppView("home"); map.fire("click", { latlng: L.latLng(45.8, 15.91), containerPoint: L.point(5, 5) }); });
  assert.equal(await points(page), 1);
  console.log("ok - planer 5: Pregled ne prima točke");
  await page.context().close();
}

// 6. Mobitel: planer zatvara bočnu traku, a alati ne prekrivaju gumb Karte
{
  const { page } = await open("?app=1", { mobile: true });
  await page.click("#toggleSidebarBtn");
  await page.waitForTimeout(400);
  await page.click("#openPlannerBtn");
  await page.waitForTimeout(400);
  const r = await page.evaluate(() => {
    const b = document.getElementById("basemapToggleBtn").getBoundingClientRect(), h = document.getElementById("plannerHud").getBoundingClientRect();
    const hit = (x, y) => document.elementFromPoint(x, y);
    return {
      sidebar: document.getElementById("sidebar").classList.contains("collapsed"),
      karte: !!hit(b.x + b.width / 2, b.y + b.height / 2)?.closest("#basemapToggleBtn"),
      hud: h.left >= 0 && h.right <= innerWidth && !!hit(h.x + 20, h.bottom - 12)?.closest("#plannerHud"),
    };
  });
  assert.deepEqual(r, { sidebar: true, karte: true, hud: true });
  console.log("ok - planer 6: raspored na mobitelu");
  await page.context().close();
}

// 7. Traka filtera na karti: ne preklapa se s Kartama, zumom ni planerom i mijenja prikaz
for (const width of [360, 390, 768, 820, 1440]) {
  const { page } = await open("?demo=1", { mobile: width <= 768 });
  await page.setViewportSize({ width, height: 844 });
  await page.evaluate(() => { setAppView("map"); if (!document.getElementById("sidebar").classList.contains("collapsed")) document.getElementById("toggleSidebarBtn").click(); });
  await page.evaluate(() => document.getElementById("openPlannerBtn").click());
  await page.waitForTimeout(400);
  const overlaps = await page.evaluate(() => {
    const box = (q) => document.querySelector(q).getBoundingClientRect();
    const other = ["#basemapToggleBtn", ".leaflet-control-zoom", "#plannerHud"].map((q) => [q, box(q)]);
    return ["#mapBarCompletedBtn", "#mapBarPlannedBtn", "#mapBarOverlayPlannedBtn"].flatMap((q) => {
      const a = box(q);
      return other.filter(([, b]) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom).map(([o]) => `${q} ${o}`);
    });
  });
  assert.deepEqual(overlaps, [], `preklapanje na ${width}px`);
  await page.click("#mapBarPlannedBtn");
  assert.equal(await page.evaluate(() => viewMode), "planned");
  await page.click("#mapBarCompletedBtn");
  assert.equal(await page.evaluate(() => viewMode), "completed");
  await page.context().close();
}
console.log("ok - planer 7: traka filtera na karti bez preklapanja");

// 8. Privacy zone: spremanje traži potvrdu, ravna dionica se reže samo unutar zone, a ruta cijela u zoni se ne sprema
{
  const { page, errors } = await open("?app=1");
  await setView(page, 45.8, 15.92, 13);
  await page.evaluate(() => localStorage.setItem("moje_rute_privacy_zones", JSON.stringify([{ lat: 45.8, lon: 15.9, radius_m: 500 }])));
  const saved = () => page.evaluate(() => LOCAL_ROUTES.length);
  const asked = [];
  let answer = false;
  page.on("dialog", (d) => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });
  await startPlanner(page);
  await page.click("#plannerStraightBtn");
  await clickMap(page, 45.8, 15.9);
  await clickMap(page, 45.8, 15.903);
  await page.click("#plannerSaveBtn");
  await page.waitForTimeout(300);
  assert.equal(await saved(), 0, "ruta bez trase se ne sprema");
  assert.equal(await points(page), 2, "nacrtana ruta ostaje na karti");
  assert.equal(asked.length, 0);
  await page.click("#plannerUndoBtn");
  await clickMap(page, 45.8, 15.94);
  await page.click("#plannerSaveBtn");
  await until(() => asked.length, 1, "rezanje traži potvrdu");
  assert.equal(await saved(), 0, "odustajanje ne sprema");
  assert.equal(await page.isDisabled("#plannerSaveBtn"), false);
  answer = true;
  await page.click("#plannerSaveBtn");
  await until(saved, 1);
  const r = await page.evaluate(() => {
    const c = decodePolyline(LOCAL_ROUTES[0].p);
    return { start: map.distance(c[0], [45.8, 15.9]), end: map.distance(c[c.length - 1], [45.8, 15.94]) };
  });
  assert.ok(r.start > 500 && r.start < 560, `trasa počinje na rubu zone (${r.start} m)`);
  assert.ok(r.end < 20, `kraj izvan zone ostaje (${r.end} m)`);
  assert.deepEqual(errors, []);
  console.log("ok - planer 8: privacy zone pri spremanju");
  await page.context().close();
}

await browser.close();
server.close();
fs.rmSync(site, { recursive: true, force: true });
