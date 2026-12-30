// E2E: 3D biblioteke (MapLibre, Three.js) učitavaju se tek pri otvaranju 3D prikaza, uz SRI i CSP iz index.html.
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_3d_lazy.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const WWW = path.resolve(import.meta.dirname, "..", "www");
const VENDOR = process.env.VENDOR_DIR || "";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  let p = path.join(WWW, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (p.endsWith("/")) p += "index.html";
  if (!p.startsWith(WWW) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(p)] || "application/octet-stream" });
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ serviceWorkers: "block", locale: "hr-HR", viewport: { width: 1280, height: 800 } });
const vendor = [];
let blocked = false;
let delay = 0;
await context.route((u) => u.hostname !== "127.0.0.1", async (route) => {
  const url = route.request().url();
  if (!url.startsWith("https://unpkg.com/")) return route.abort();
  const file = path.join(VENDOR, url.replace("https://unpkg.com/", "").replace(/@[\d.]+\//, "/"));
  const lazy = /maplibre|three/.test(url);
  if (lazy) vendor.push(path.basename(file));
  if (lazy && blocked) return route.abort();
  if (lazy && delay) await new Promise((r) => setTimeout(r, delay));
  return route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file), headers: { "Access-Control-Allow-Origin": "*" } });
});
const page = await context.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${ORIGIN}/?demo=1`);
await page.waitForFunction(() => typeof TRACKS !== "undefined" && TRACKS.length > 0);
await page.waitForTimeout(500);
assert.deepEqual(vendor, [], "pri pokretanju se 3D biblioteke ne učitavaju");
await page.evaluate(() => { selectedTrack = TRACKS.find((t) => t.c !== "planned"); });
const click = (id) => page.evaluate((i) => document.getElementById(i).click(), id);
const isOpen = (id) => page.evaluate((i) => document.getElementById(i).classList.contains("open"), id);

// Bez mreže: poruka, a sljedeće otvaranje pokuša ponovno.
blocked = true;
await click("openCubeBtn");
await page.getByText("3D prikaz nije učitan").first().waitFor();
await click("closeCubeBtn");
await click("openFlyBtn");
await page.locator("#modal3d").getByText("3D prikaz nije učitan").waitFor();
await page.evaluate(() => document.querySelector("#modal3d .m3d-head button:last-of-type").click());
assert.equal(await isOpen("modal3d"), false);
blocked = false;
vendor.length = 0;

// Zatvaranje tijekom učitavanja: prozor ostaje zatvoren.
delay = 400;
await click("openCubeBtn");
await click("closeCubeBtn");
await page.waitForFunction(() => typeof THREE !== "undefined" && Boolean(THREE.OrbitControls));
await page.waitForTimeout(200);
assert.equal(await isOpen("modalCubeBg"), false, "zatvorena 3D kocka se ne smije sama otvoriti");
await click("openFlyBtn");
await page.waitForFunction(() => typeof maplibregl !== "undefined");
await page.locator("#map3d canvas").waitFor({ state: "attached" });
await click("openCubeBtn");
await page.locator("#cubeCanvasWrap canvas").waitFor({ state: "attached" });
assert.deepEqual([...vendor].sort(), ["OrbitControls.js", "maplibre-gl.css", "maplibre-gl.js", "three.min.js"], "svaka biblioteka se učita jednom");

// Na engleskom sve poruke učitavanja i promjene podloge moraju biti engleske.
await click("closeCubeBtn");
const texts = await page.evaluate(async () => {
  APP_LANG = "en";
  const load = document.getElementById("cubeLoad"), seen = [];
  const obs = new MutationObserver(() => seen.push(load.textContent));
  obs.observe(load, { childList: true, characterData: true, subtree: true });
  document.getElementById("openCubeBtn").click();
  const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); };
  await until(() => document.querySelector("#cubeCanvasWrap canvas") && load.style.display === "none");
  document.getElementById("cubeLayer").dispatchEvent(new Event("change"));
  await until(() => seen.length > 1);
  obs.disconnect();
  return [...seen, document.getElementById("cubeSub").textContent];
});
assert.ok(texts.includes("Loading AWS Terrarium DEM and terrain map..."), texts.join(" | "));
assert.ok(texts.includes("Changing the basemap..."), texts.join(" | "));
assert.doesNotMatch(texts.join(" "), /[čćžšđ]|Mijenjam|blok terena/i);
assert.deepEqual(errors, []);
await browser.close();
server.close();
console.log("ok - 3D biblioteke se učitavaju na zahtjev");
