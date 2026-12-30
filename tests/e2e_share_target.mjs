// E2E: dijeljenje datoteka u instaliranu aplikaciju (Web Share Target) i
// skrivanje Garmin Connect opcija kad nema vlastitog poslužitelja (cloud).
// Ne ide u CI (treba Playwright i lokalne kopije CDN biblioteka).
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_share_target.mjs
// VENDOR_DIR mora sadržavati leaflet@1.9.4, maplibre-gl@5.24.2 i three@0.147.0.
//
// Android šalje dijeljene datoteke kao multipart POST na share_target.action iz
// manifesta. Test to oponaša običnom HTML formom sa stranice unutar scopea, pa
// zahtjev prolazi kroz pravi service worker kao na uređaju.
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
const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-share-"));
fs.cpSync(path.join(ROOT, "www"), site, { recursive: true });
fs.writeFileSync(path.join(site, "cloud-config.js"), `window.MOJE_RUTE_CLOUD_CONFIG = ${JSON.stringify({ googleClientId: CID })};\n`);
// Pomoćna stranica u scopeu SW-a koja šalje isto što i Android share sheet.
fs.writeFileSync(path.join(site, "share-test.html"), `<!doctype html><meta charset="utf-8">
<form id="f" action="./?share-target=1" method="post" enctype="multipart/form-data">
  <input type="file" name="files" multiple><input name="title"><input name="text"><input name="url">
</form>`);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".zip": "application/zip" };
const posts = [];
const server = http.createServer((req, res) => {
  if (req.method !== "GET") { posts.push(req.url); res.writeHead(405); res.end(); return; }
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
  await context.route(/arcgisonline|openstreetmap|opentopomap|waymarkedtrails|google\.com\/vt|amazonaws/, (r) => r.fulfill({ status: 204, body: "" }));
}

const results = [];
const step = (name) => { results.push(name); console.log(`ok - ${name}`); };

const browser = await chromium.launch();
const context = await browser.newContext({ locale: "hr-HR" });
await wire(context);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

const gpx = fs.readFileSync(path.join(ROOT, "www", "primjeri.zip"));
const garminRoute = { id: "12345678901", p: "_p~iF~ps|U_ulLnnqC", n: "Garmin vožnja", d: "2026-12-10", t: "08:00", c: "bike_mtb", km: 10, dur: 3600, src: "Garmin Connect", local: false };

// 0. Cloud korisnik bez prijave, s Garmin aktivnošću (npr. iz bulk ZIP-a ili Garmin mosta)
await page.goto(`${ORIGIN}/?app=1`);
await page.locator("#cloudOnboarding[open]").waitFor();
await page.click("#cloudOnboardLocalBtn");
await page.evaluate(async (r) => { await MojeRuteDB.putMany([r]); }, garminRoute);
await page.evaluate(async () => { await navigator.serviceWorker.ready; });
await page.goto(`${ORIGIN}/?app=1`);
await page.waitForFunction(() => document.querySelector('.feed-map-canvas[data-tid="12345678901"]'));

// 1. Cloud: nema Garmin Connect sync opcija
for (const id of ["syncLatestBtn", "homeSyncBtn", "syncGarminBtn"]) {
  assert.equal(await page.locator(`#${id}`).isVisible(), false, `${id} mora biti skriven bez poslužitelja`);
}
await page.locator('.feed-map-canvas[data-tid="12345678901"]').first().click();
await page.locator("#editTrackBtn").click();
await page.locator("#editTrackModal.open").waitFor();
assert.equal(await page.locator("#editGarminWrap").isVisible(), false, "Uredi rutu ne smije nuditi sync na Garmin Connect bez poslužitelja");
await page.click("#closeEditTrackBtn");
await page.evaluate(() => document.getElementById("homeUploadBtn").click());
await page.locator("#uploadModal.open").waitFor();
const serverOpt = await page.evaluate(() => { const o = [...document.getElementById("uploadTargetSel").options].find((x) => x.value === "server_planned"); return { hidden: o.hidden, disabled: o.disabled }; });
assert.deepEqual(serverOpt, { hidden: true, disabled: true }, "opcija Poslužitelj + Garmin Connect skrivena");
assert.equal(await page.locator("#uploadGarminRow").isVisible(), false);
await page.click("#closeUploadBtn");
step("cloud: Garmin Connect sync opcije skrivene (traka, Pregled, Uredi rutu, Učitaj)");

// 2. Manifest: share_target pokazuje na URL koji SW obrađuje
const man = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "manifest.webmanifest"), "utf8"));
assert.equal(man.share_target.method, "POST");
assert.equal(man.share_target.enctype, "multipart/form-data");
assert.equal(man.share_target.action, "./?share-target=1");
assert.ok(man.share_target.params.files[0].accept.includes(".gpx"));
await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller);
step("manifest share_target i aktivan service worker");

async function share(fields, files) {
  await page.goto(`${ORIGIN}/share-test.html`);
  if (files) await page.setInputFiles('input[name="files"]', files);
  for (const [k, v] of Object.entries(fields)) await page.fill(`input[name="${k}"]`, v);
  await Promise.all([page.waitForURL(/\?app=1/), page.evaluate(() => document.getElementById("f").submit())]);
  await page.locator("#uploadModal.open").waitFor();
}

// 3. Dijeljenje datoteke: otvara Učitaj s datotekom, ne šalje ništa na mrežu, briše privremeni cache
await share({}, [{ name: "01-sljeme-mtb.zip", mimeType: "application/zip", buffer: gpx }]);
assert.match(await page.locator("#uploadFileName").innerText(), /01-sljeme-mtb\.zip/);
assert.match(await page.locator("#uploadStatus").innerText(), /podijeljene iz druge aplikacije/);
assert.doesNotMatch(page.url(), /share=/, "share parametar se uklanja iz adrese");
assert.equal(await page.evaluate(() => caches.has("moje-rute-share-v1")), false, "dijeljene datoteke ne ostaju u cacheu");
assert.deepEqual(posts, [], "POST ne smije doći do poslužitelja");
await page.click("#uploadSubmitBtn");
await page.waitForFunction(async () => (await MojeRuteDB.getAll()).length >= 4, null, { timeout: 30000 });
await page.waitForFunction(() => /^Spremljeno u IndexedDB/.test(document.getElementById("uploadStatus").textContent), null, { timeout: 10000 });
step("dijeljena datoteka ide u Učitaj i uvozi se tek na klik");

// 4. Strava/Garmin mobilna app dijeli samo poveznicu: objašnjenje, bez dohvaćanja poveznice
const fetched = [];
page.on("request", (r) => { if (/strava\.com/.test(r.url())) fetched.push(r.url()); });
await share({ text: "Pogledaj moju vožnju", url: "https://www.strava.com/activities/123" }, null);
assert.match(await page.locator("#uploadStatus").innerText(), /samo poveznica/);
assert.deepEqual(fetched, [], "poveznica se ne smije dohvaćati");
step("dijeljena poveznica: jasna poruka, bez dohvaćanja");

// 5. EN prijevod poruke
await page.evaluate(() => localStorage.setItem("moje_rute_lang", "en"));
await share({ url: "https://connect.garmin.com/modern/activity/1" }, null);
assert.match(await page.locator("#uploadStatus").innerText(), /Only a link was received/);
step("dijeljena poveznica: EN poruka");

assert.deepEqual(errors, [], `JS greške: ${errors.join(" | ")}`);
await browser.close();
server.close();
console.log(`E2E share target: ${results.length} koraka prošlo`);
