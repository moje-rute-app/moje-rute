// E2E: Google prijava za cloud korisnike, s lažnim GIS-om i lažnim Drive API-jem.
// Ne ide u CI (treba Playwright i lokalne kopije CDN biblioteka).
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_cloud_login.mjs
// VENDOR_DIR mora sadržavati leaflet@1.9.4, maplibre-gl@5.24.2 i three@0.147.0
// (npm i leaflet@1.9.4 maplibre-gl@5.24.2 three@0.147.0). Ako nije zadan,
// CDN zahtjevi idu na mrežu.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
// require() poštuje NODE_PATH, pa radi i s globalno instaliranim Playwrightom.
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(import.meta.dirname, "..");
const VENDOR = process.env.VENDOR_DIR || "";
const CID = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";

// --- statični poslužitelj: kopija www/ + generirani cloud-config.js (kao Pages build) ---
const site = fs.mkdtempSync(path.join(os.tmpdir(), "mr-cloud-"));
fs.cpSync(path.join(ROOT, "www"), site, { recursive: true });
fs.copyFileSync(path.join(ROOT, "www", "tracks_data.example.js"), path.join(site, "tracks_data.js"));
fs.writeFileSync(path.join(site, "cloud-config.js"), `window.MOJE_RUTE_CLOUD_CONFIG = ${JSON.stringify({ googleClientId: CID })};\n`);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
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

// --- lažni Google: računi A i B, svaki sa svojim appDataFolderom ---
const drive = { A: new Map(), B: new Map() };
const tokens = new Map(); // token -> račun
const revoked = [];
let seq = 0;
const mkRoute = (id, n) => ({ id, p: "_p~iF~ps|U_ulLnnqC", n, c: "bike_mtb", km: 10, updated_at: "2026-12-10T10:00:00Z" });
drive.A.set("fA1", { name: "moje_rute_vault_v1.json", body: JSON.stringify({ version: 2, tracks: [mkRoute("ra1", "Ruta računa A")] }) });

const GIS_MOCK = `
window.google = { accounts: { oauth2: {
  initTokenClient(cfg) {
    const c = { callback: cfg.callback, error_callback: cfg.error_callback,
      requestAccessToken(o) {
        window.__gisRequests = (window.__gisRequests || 0) + 1;
        const acc = window.__mockAccount;
        if (!acc) { setTimeout(() => c.error_callback && c.error_callback({ type: "popup_closed" })); return; }
        fetch("https://accounts.google.com/gsi/mock/token?acc=" + acc).then(r => r.json()).then(j => c.callback({ access_token: j.t, expires_in: 3600, scope: cfg.scope }));
      } };
    return c;
  },
  revoke(tok, done) { fetch("https://accounts.google.com/gsi/mock/revoke?t=" + encodeURIComponent(tok)).then(() => done && done({ successful: true })); }
} } };`;

function accountFor(req) {
  const h = req.headers()["authorization"] || "";
  return tokens.get(h.replace(/^Bearer /, "")) || null;
}

async function wire(context) {
  await context.route("https://accounts.google.com/gsi/mock/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith("/token")) {
      const t = `ya29.mock-${u.searchParams.get("acc")}-${++seq}`;
      tokens.set(t, u.searchParams.get("acc"));
      return route.fulfill({ json: { t } });
    }
    if (u.pathname.endsWith("/revoke")) { revoked.push(u.searchParams.get("t")); tokens.delete(u.searchParams.get("t")); return route.fulfill({ json: {} }); }
    return route.fulfill({ status: 404 });
  });
  await context.route("https://accounts.google.com/gsi/client", (r) => r.fulfill({ contentType: "text/javascript", body: GIS_MOCK }));
  await context.route("https://www.googleapis.com/**", async (route) => {
    const req = route.request();
    const acc = accountFor(req);
    if (!acc) return route.fulfill({ status: 401, json: { error: "unauthorized" } });
    const store = drive[acc];
    const u = new URL(req.url());
    const m = req.method();
    if (u.pathname === "/drive/v3/about") {
      return route.fulfill({ json: { user: { permissionId: acc === "A" ? "1111111111" : "2222222222", displayName: `Korisnik ${acc}` } } });
    }
    if (u.pathname === "/drive/v3/files" && m === "GET") {
      assert.equal(u.searchParams.get("spaces"), "appDataFolder");
      const q = u.searchParams.get("q") || "";
      const eq = q.match(/name='([^']+)'/);
      const has = q.match(/name contains '([^']+)'/);
      const files = [...store.entries()]
        .filter(([, f]) => (!eq || f.name === eq[1]) && (!has || f.name.includes(has[1])))
        .map(([id, f]) => ({ id, name: f.name, size: String(f.body.length) }));
      return route.fulfill({ json: { files } });
    }
    const fm = u.pathname.match(/^\/(?:upload\/)?drive\/v3\/files(?:\/([^/]+))?$/);
    if (fm && m === "GET" && u.searchParams.get("alt") === "media") {
      const f = store.get(fm[1]);
      return f ? route.fulfill({ contentType: "application/json", body: f.body }) : route.fulfill({ status: 404 });
    }
    if (fm && (m === "POST" || m === "PATCH")) {
      const raw = req.postData() || "";
      const parts = raw.split(/--mr_drive_[a-z0-9]+/).filter((x) => x.includes("{"));
      const body = parts[1].slice(parts[1].indexOf("\r\n\r\n") + 4).trim();
      const id = fm[1] || `f${acc}${++seq}`;
      store.set(id, { name: "moje_rute_vault_v1.json", body });
      return route.fulfill({ json: { id } });
    }
    if (fm && m === "DELETE") { store.delete(fm[1]); return route.fulfill({ status: 204, body: "" }); }
    return route.fulfill({ status: 400 });
  });
  if (VENDOR) {
    const map = {
      "leaflet@1.9.4/": "leaflet/", "maplibre-gl@5.24.2/": "maplibre-gl/", "three@0.147.0/": "three/"
    };
    await context.route("https://unpkg.com/**", (route) => {
      const rest = route.request().url().replace("https://unpkg.com/", "");
      const key = Object.keys(map).find((k) => rest.startsWith(k));
      if (!key) return route.fulfill({ status: 404 });
      const file = path.join(VENDOR, map[key], rest.slice(key.length));
      const type = file.endsWith(".css") ? "text/css" : "text/javascript";
      return route.fulfill({ contentType: type, body: fs.readFileSync(file), headers: { "Access-Control-Allow-Origin": "*" } });
    });
  }
  // Bez stvarnog prometa prema tile serverima u testu.
  await context.route(/arcgisonline|openstreetmap|opentopomap|waymarkedtrails|google\.com\/vt|amazonaws/, (r) => r.fulfill({ status: 204, body: "" }));
}

const vaultIds = (acc) => [...drive[acc].values()].filter((f) => f.name === "moje_rute_vault_v1.json").flatMap((f) => JSON.parse(f.body).tracks.map((t) => t.id));
const results = [];
const step = (name) => results.push(name);

const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block", locale: "hr-HR" });
await wire(context);
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (process.env.DEBUG) console.log("[console]", m.type(), m.text()); if (m.type() === "error" && /Content Security Policy/.test(m.text())) errors.push(m.text()); });

const localIds = () => page.evaluate(async () => (await MojeRuteDB.getAll()).map((r) => r.id).sort());
const dialog = (id) => page.locator(`#${id}[open]`);
const pressDialog = async (label) => { await page.locator("#cloudDialog[open] button", { hasText: label }).click(); };

await page.goto(`${ORIGIN}/index.html`);

// 1. Onboarding: dvije jasne opcije, bez žargona
await dialog("cloudOnboarding").waitFor();
const obText = await page.locator("#cloudOnboarding").innerText();
assert.match(obText, /Prijavi se s Googleom/);
assert.match(obText, /Nastavi bez prijave/);
assert.doesNotMatch(obText, /OAuth|Client ID|appDataFolder/);
step("onboarding bez žargona");

// 2. Prijava računom A s onboardinga: rute s Drivea A stižu lokalno, vlasnik = A
await page.evaluate(() => { window.__mockAccount = "A"; });
await page.click("#cloudOnboardSignInBtn");
await page.waitForFunction(() => document.getElementById("gdriveStatus").textContent.startsWith("Sinkronizirano"));
assert.deepEqual(await localIds(), ["ra1"]);
assert.equal(await page.locator("#gdriveAccount").innerText(), "Korisnik A");
assert.equal(await page.evaluate(() => localStorage.getItem("moje_rute_cloud_owner_v1")), "1111111111");
assert.equal(await page.locator("#gdriveCfgToggle").isVisible(), false, "ručni Client ID skriven kad postoji ugrađeni");
step("prijava A i povlačenje ruta");

// 2b. Garmin most: inbox s vlastitog poslužitelja spaja se u vault i briše
drive.A.set("fInbox1", { name: "moje_rute_inbox_20261213T040100Z_00.json", body: JSON.stringify({ version: 2, kind: "garmin_inbox", tracks: [
  { id: "g900", p: "_p~iF~ps|U_ulLnnqC", n: "Jutarnja vožnja", d: "2026-12-12", t: "07:30", c: "cycling", km: 21, dur: 3600, src: "Garmin Connect" },
  { id: "ra1", p: "_p~iF~ps|U_ulLnnqC", n: "Pokušaj prepisivanja", c: "bike_mtb", km: 99 },
  { id: "gxss", p: "_p~iF~ps|U_ulLnnqC", n: "<img src=x onerror=alert(1)>", d: "2026-12-11", t: "18:00", c: "cycling", km: 5, dur: 900 },
  { id: "gplan", p: "_p~iF~ps|U_ulLnnqC", n: "Plan", c: "planned" }
] }) });
drive.A.set("fJunk", { name: "moje_rute_inbox_evil.json", body: "{nije json" });
await page.click("#gdriveSyncNowBtn");
await page.waitForFunction(() => /Garmin/.test(document.getElementById("syncToast")?.textContent || ""));
assert.deepEqual(await localIds(), ["g900", "gplan", "gxss", "ra1"]);
assert.deepEqual(vaultIds("A").sort(), ["g900", "gplan", "gxss", "ra1"]);
assert.equal(drive.A.has("fInbox1"), false, "obrađeni inbox se briše");
assert.equal(drive.A.has("fJunk"), true, "neispravan inbox ostaje, ne ruši sync");
const ra1 = await page.evaluate(async () => (await MojeRuteDB.getAll()).find((r) => r.id === "ra1"));
assert.equal(ra1.km, 10, "inbox ne smije prepisati postojeću rutu");
assert.equal(await page.evaluate(() => document.querySelectorAll("img[src=x]").length), 0);
drive.A.delete("fJunk");
step("Garmin inbox: spajanje, dedup, brisanje");

// 2c. Jednokratni prijenos Commuting oznaka (moje_rute_patch_*): samo cm/cm_src, patch se briše
drive.A.set("fPatch1", { name: "moje_rute_patch_commute_20261218T080000Z.json", body: JSON.stringify({ version: 1, kind: "commute_patch", commute: [
  { id: "g900", d: "2026-12-12", t: "07:30", km: 21, dur: 3600, cm: 1 },
  { id: "nema", d: "2020-01-01", t: "07:00", km: 5, dur: 600, cm: 1 }
] }) });
await page.evaluate(() => { const t = document.getElementById("syncToast"); if (t) t.textContent = ""; });
await page.click("#gdriveSyncNowBtn");
await page.waitForFunction(() => /Commuting oznake/.test(document.getElementById("syncToast")?.textContent || ""));
assert.match(await page.locator("#syncToast").innerText(), /1 preneseno, 0 već označeno, 0 ručno odznačeno u cloudu \(ostaje\), 1 bez para/);
const vaultA = () => JSON.parse([...drive.A.values()].find((f) => f.name === "moje_rute_vault_v1.json").body).tracks;
const g900v = vaultA().find((r) => r.id === "g900");
assert.equal(g900v.cm, 1);
assert.equal(g900v.cm_src, "manual");
assert.equal(g900v.n, "Jutarnja vožnja", "naziv se ne mijenja");
assert.equal(drive.A.has("fPatch1"), false, "obrađeni prijenos se briše nakon pusha");
const g900l = await page.evaluate(async () => (await MojeRuteDB.getAll()).find((r) => r.id === "g900"));
assert.equal(g900l.cm, 1);
step("Commuting prijenos s poslužitelja");

// 3. Odjava: revoke + ponuda brisanja; zadržavamo rute
await page.click("#gdriveSignOutBtn");
await dialog("cloudDialog").waitFor();
assert.match(await page.locator("#cloudDialogTitle").innerText(), /Odjavljen/);
assert.ok(revoked.some((t) => t.includes("-A-")), "odjava mora opozvati token A");
await pressDialog("Zadrži ih");
assert.deepEqual(await localIds(), ["g900", "gplan", "gxss", "ra1"]);
step("odjava opoziva token");

// 4. Prijava računom B, rute A su na uređaju -> dijalog, Odustani -> ništa ne ide na Drive B
await page.evaluate(() => { window.__mockAccount = "B"; });
await page.click("#gdriveSignInBtn");
await dialog("cloudDialog").waitFor();
assert.match(await page.locator("#cloudDialogTitle").innerText(), /drugog Google računa/);
await pressDialog("Odustani");
await page.waitForFunction(() => !document.querySelector("#cloudDialog[open]"));
await page.waitForTimeout(300);
assert.deepEqual(vaultIds("B"), [], "rute A ne smiju završiti na Driveu B");
assert.deepEqual(await localIds(), ["g900", "gplan", "gxss", "ra1"]);
assert.ok(revoked.some((t) => t.includes("-B-")), "odustajanje opoziva token B");
step("račun B: odustajanje ne spaja rute");

// 5. Prijava B ponovno, "Obriši ih s uređaja i nastavi"
await page.click("#gdriveSignInBtn");
await dialog("cloudDialog").waitFor();
await pressDialog("Obriši ih s uređaja i nastavi");
await page.waitForFunction(() => document.getElementById("gdriveStatus").textContent.startsWith("Sinkronizirano"));
assert.deepEqual(await localIds(), []);
assert.deepEqual(vaultIds("B"), []);
assert.deepEqual(vaultIds("A").sort(), ["g900", "gplan", "gxss", "ra1"], "Drive A netaknut");
step("račun B: brisanje s uređaja pa nastavak");

// 6. B dobije rutu pa briše sve s Drivea
drive.B.set("fB9", { name: "moje_rute_vault_v1.json", body: JSON.stringify({ version: 2, tracks: [mkRoute("rb1", "Ruta B")] }) });
drive.B.set("fB10", { name: "stari_zapis.json", body: JSON.stringify({ tracks: [] }) });
await page.click("#gdriveSyncNowBtn");
await page.waitForFunction(async () => (await MojeRuteDB.getAll()).some((r) => r.id === "rb1"));
await page.click("#gdriveDeleteVaultBtn");
await dialog("cloudDialog").waitFor();
await pressDialog("Obriši sve rute s Drivea");
await page.waitForFunction(() => /obrisane s Google/.test(document.body.innerText));
assert.equal(drive.B.size, 0, "sve datoteke aplikacije na Driveu B obrisane");
step("brisanje svih podataka s Drivea");

// 7. Token nikad u storageu
const leaked = await page.evaluate(async () => {
  const dump = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + JSON.stringify(await MojeRuteDB.getAll()) + location.href + document.cookie;
  return /ya29/.test(dump);
});
assert.equal(leaked, false, "token ne smije biti u storageu, URL-u ni cookieju");
step("token samo u memoriji");

// 8. Novi preglednik, rute bez prijave pa prijava -> traži izričit pristanak
const ctx2 = await browser.newContext({ serviceWorkers: "block", locale: "hr-HR" });
await wire(ctx2);
const p2 = await ctx2.newPage();
p2.on("pageerror", (e) => errors.push(e.message));
await p2.goto(`${ORIGIN}/index.html`);
await p2.locator("#cloudOnboarding[open]").waitFor();
await p2.click("#cloudOnboardLocalBtn");
await p2.evaluate(async () => { await MojeRuteDB.putMany([{ id: "loc1", p: "_p~iF~ps|U_ulLnnqC", n: "Lokalna", c: "hike", km: 5, local: true, updated_at: "2026-12-11T10:00:00Z" }]); await refreshFromLocalDb(null); window.__mockAccount = "A"; });
await p2.click("#gdriveSignInBtn");
await p2.locator("#cloudDialog[open]").waitFor();
assert.match(await p2.locator("#cloudDialogTitle").innerText(), /Spremiti postojeće rute/);
await p2.locator("#cloudDialog[open] button", { hasText: "Spremi postojeće rute na ovaj račun" }).click();
await p2.waitForFunction(() => document.getElementById("gdriveStatus").textContent.startsWith("Sinkronizirano"));
assert.deepEqual(vaultIds("A").sort(), ["g900", "gplan", "gxss", "loc1", "ra1"]);
step("rute bez prijave idu na račun tek uz pristanak");

// 9. Self-hosted: bez cloud-config.js nema onboardinga ni ugrađene prijave
fs.rmSync(path.join(site, "cloud-config.js"));
const ctx3 = await browser.newContext({ serviceWorkers: "block", locale: "hr-HR" });
await wire(ctx3);
const p3 = await ctx3.newPage();
p3.on("pageerror", (e) => errors.push(e.message));
await p3.goto(`${ORIGIN}/index.html`);
await p3.waitForTimeout(800);
assert.equal(await p3.locator("#cloudOnboarding[open]").count(), 0);
assert.equal(await p3.locator("#gdriveCfgToggle").isVisible(), true, "bez ugrađenog ID-a ostaje ručni unos");
step("bez cloud-config.js stari ručni tijek");

assert.deepEqual(errors, [], "bez JS i CSP grešaka");
await browser.close();
server.close();
fs.rmSync(site, { recursive: true, force: true });
for (const r of results) console.log(`ok - ${r}`);
console.log(`E2E cloud prijava: ${results.length} koraka prošlo`);
