// E2E: demo prikaz (?demo=1) i stvarni podaci korisnika se nikad ne miješaju.
// Ne ide u CI (treba Playwright i lokalne kopije CDN biblioteka).
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_demo_isolation.mjs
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

// Statični poslužitelj kao na GitHub Pages: bez tracks_data.js, s ugrađenim Client ID-jem.
const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-demo-"));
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

const googleCalls = [];
async function wire(context) {
  await context.route(/accounts\.google\.com|googleapis\.com/, (route) => {
    googleCalls.push(route.request().url());
    return route.fulfill({ status: 401, json: {} });
  });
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
  await context.route(/arcgisonline|openstreetmap|opentopomap|waymarkedtrails|google\.com\/vt|amazonaws|cloudflareinsights|open-meteo/, (r) => r.fulfill({ status: 204, body: "" }));
}

// Izmišljena "stvarna" ruta korisnika daleko od demo područja (Osijek), da curenje bude očito.
const HOME = { lat: 45.5511, lng: 18.6939 };
const mkUser = (i) => ({
  id: `user_${i}`, n: `Moja tajna ruta ${i}`, c: "bike_ride", ty: "cycling", d: `2026-12-1${i}`, t: "07:30",
  km: 12 + i, dur: 2400, local: true, p: "kcxtGaqkpBoAoAoAoAoAoAoAoA"
});
const rawIdb = (page) => page.evaluate(() => new Promise((resolve, reject) => {
  const rq = indexedDB.open("moje_rute_local_db", 1);
  rq.onupgradeneeded = () => rq.result.createObjectStore("routes", { keyPath: "id" });
  rq.onsuccess = () => {
    const tx = rq.result.transaction("routes", "readonly");
    const g = tx.objectStore("routes").getAll();
    g.onsuccess = () => { const ids = g.result.map((r) => r.id).sort(); rq.result.close(); resolve(ids); };
    g.onerror = () => reject(g.error);
  };
  rq.onerror = () => reject(rq.error);
}));
const shownIds = (page) => page.evaluate(() => [...TRACKS, ...PLANNED].map((t) => t.id));
const results = [];
const step = (name) => { results.push(name); console.log("ok -", name); };

const browser = await chromium.launch();
const context = await browser.newContext({
  serviceWorkers: "block", locale: "hr-HR",
  geolocation: { latitude: HOME.lat, longitude: HOME.lng }, permissions: ["geolocation"]
});
await wire(context);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

// 1. Korisnik u svom prostoru (?app=1) ima stvarne rute, privacy zonu i spremljen pogled na kvart.
await page.goto(`${ORIGIN}/index.html?app=1`);
await page.waitForFunction(() => typeof MojeRuteDB !== "undefined");
await page.evaluate(async (routes) => { await MojeRuteDB.putMany(routes); }, [mkUser(1), mkUser(2)]);
await page.evaluate((h) => {
  localStorage.setItem("moje_rute_privacy_zones", JSON.stringify([{ lat: h.lat, lng: h.lng, r: 300, name: "Doma" }]));
  localStorage.setItem("moje_rute_commute_places", JSON.stringify([{ lat: h.lat + 0.01, lng: h.lng, r: 200, name: "Posao" }]));
  localStorage.setItem("moje_rute_viewport_v1", JSON.stringify({ lat: h.lat, lng: h.lng, z: 16 }));
  localStorage.setItem("moje_rute_cloud_owner_v1", "1111111111");
}, HOME);
await page.reload();
await page.waitForFunction(() => TRACKS.length === 2);
assert.deepEqual((await shownIds(page)).sort(), ["user_1", "user_2"]);
step("?app=1 prikazuje samo korisnikove rute");

// 2. Demo prikaz: samo ugrađene demo rute, ništa korisnikovo.
googleCalls.length = 0;
await page.goto(`${ORIGIN}/index.html?demo=1`);
await page.waitForFunction(() => TRACKS.length > 0);
await page.waitForTimeout(800); // pričekaj async učitavanje IndexedDB-a
const demoIds = await shownIds(page);
assert.ok(demoIds.length >= 12, "demo mora imati ugrađene rute");
assert.ok(demoIds.every((id) => id.startsWith("demo_")), `demo prikaz sadrži ne-demo rute: ${demoIds.filter((id) => !id.startsWith("demo_"))}`);
const bodyText = await page.locator("body").innerText();
assert.doesNotMatch(bodyText, /Moja tajna ruta|IndexedDB \(/, "demo ne smije prikazati korisnikove rute ni broj lokalnih ruta");
assert.equal(await page.locator("#demoBanner").isVisible(), true, "bedž Demo podaci mora biti vidljiv");
step("?demo=1 prikazuje samo demo rute");

// 3. Demo ne vraća spremljeni pogled ni lokaciju uređaja (screenshot demoa ne otkriva kvart).
await page.waitForTimeout(1500);
const center = await page.evaluate(() => { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; });
assert.ok(Math.abs(center.lat - HOME.lat) > 0.2 || Math.abs(center.lng - HOME.lng) > 0.2, `demo karta centrirana na korisnikov kvart: ${JSON.stringify(center)}`);
assert.equal(await page.evaluate(() => typeof myLocMarker === "undefined" || !myLocMarker), true, "demo ne smije sam tražiti lokaciju uređaja");
step("?demo=1 ne vraća spremljeni pogled ni geolokaciju");

// 4. Demo ne otkriva privacy zone ni mjesta za posao.
assert.deepEqual(await page.evaluate(() => getEffectiveBrowserPrivacyZones()), [], "demo ne smije čitati korisnikove privacy zone");
assert.equal(await page.locator("#openPrivacyModalBtn").isVisible(), false, "Privacy zone & Posao skriveno u demou");
step("?demo=1 ne čita privacy zone ni mjesta za posao");

// 5. Demo ne dira Google Drive: nema prijave, onboardinga ni poziva prema Googleu.
assert.equal(await page.locator("#gdriveBox").isVisible(), false, "Google Drive okvir skriven u demou");
assert.equal(await page.locator("#cloudOnboarding[open]").count(), 0, "nema onboarding prijave u demou");
assert.deepEqual(googleCalls.filter((u) => /googleapis\.com\/(drive|upload)/.test(u)), [], "demo ne smije zvati Drive API");
step("?demo=1 ne čita ni ne piše Google Drive");

// 6. Pisanje iz demoa je blokirano: baza korisnika ostaje netaknuta.
const writeErr = await page.evaluate(async () => {
  try { await MojeRuteDB.putMany([{ id: "demo_leak", n: "x", c: "hike", p: "_p~iF~ps|U_ulLnnqC" }]); return ""; } catch (e) { return e.message; }
});
assert.ok(writeErr, "MojeRuteDB.putMany mora odbiti pisanje u demou");
const clearErr = await page.evaluate(async () => { try { await MojeRuteDB.clearAll(); return ""; } catch (e) { return e.message; } });
assert.ok(clearErr, "MojeRuteDB.clearAll mora odbiti brisanje u demou");
await page.click("#homeUploadBtn").catch(() => {});
assert.equal(await page.locator("#uploadModal.open").count(), 0, "upload se u demou ne otvara");
assert.deepEqual(await rawIdb(page), ["user_1", "user_2"], "demo je promijenio korisnikovu bazu");
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_viewport_v1")), JSON.stringify({ lat: HOME.lat, lng: HOME.lng, z: 16 }), "demo ne smije prepisati spremljeni pogled");
step("?demo=1 ne piše u korisnikovu bazu ni pogled");

// 7. Gumb iz demoa vodi u vlastiti prostor, a tamo nema demo ruta.
await page.goto(`${ORIGIN}/index.html?app=1`);
await page.waitForFunction(() => TRACKS.length === 2);
assert.deepEqual((await shownIds(page)).sort(), ["user_1", "user_2"]);
step("povratak na ?app=1: samo korisnikove rute, bez demo ruta");

// 8. Novi posjetitelj bez parametara: demo dok nema svojih ruta, nakon uvoza samo svoje, bez gumba Vrati.
const ctx2 = await browser.newContext({ serviceWorkers: "block", locale: "hr-HR" });
await wire(ctx2);
const p2 = await ctx2.newPage();
p2.on("pageerror", (e) => errors.push(e.message));
await p2.goto(`${ORIGIN}/index.html`);
await p2.waitForFunction(() => TRACKS.length > 0);
assert.ok((await shownIds(p2)).every((id) => id.startsWith("demo_")));
await p2.evaluate(async (r) => { await MojeRuteDB.putMany([r]); await refreshFromLocalDb(null); }, mkUser(3));
assert.deepEqual(await shownIds(p2), ["user_3"], "nakon prvog uvoza demo i vlastite rute se ne smiju miješati");
await p2.evaluate(() => localStorage.setItem("moje_rute_hide_demo", "0"));
await p2.reload();
await p2.waitForFunction(() => TRACKS.length > 0);
await p2.waitForTimeout(500);
assert.deepEqual(await shownIds(p2), ["user_3"], "stara postavka hide_demo=0 ne smije vratiti miješanje");
step("bez parametara: demo samo dok nema vlastitih ruta");

assert.deepEqual(errors, [], `JS greške: ${errors.join(" | ")}`);
await browser.close();
server.close();
console.log(`\n${results.length}/8 koraka prošlo`);
