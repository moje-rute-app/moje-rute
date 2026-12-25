// E2E: ako ijedan app*.js dio ne stigne, aplikacija se ne smije pokrenuti (djelomično pokrenuta bi
// sinkronizacijom mogla prepisati lokalne izmjene), nego mora ponuditi ponovno učitavanje.
//
// Pokretanje:
//   VENDOR_DIR=/put/do/node_modules node tests/e2e_parts.mjs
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

const html = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
const parts = [...html.matchAll(/<script src="(app(?:-[a-z0-9]+)?\.js)/g)].map((m) => m[1]);
assert.ok(parts.length >= 2, "očekivano više app*.js dijelova");

const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: "block", locale: "hr-HR" });
await context.route((u) => u.hostname !== "127.0.0.1", (route) => {
  const rest = route.request().url().replace("https://unpkg.com/", "").replace(/@[\d.]+\//, "/");
  const file = path.join(VENDOR, rest);
  if (!VENDOR || rest.startsWith("http") || !fs.existsSync(file)) return route.abort();
  return route.fulfill({ contentType: file.endsWith(".css") ? "text/css" : "text/javascript", body: fs.readFileSync(file), headers: { "Access-Control-Allow-Origin": "*" } });
});

async function open(missing, status) {
  const page = await context.newPage();
  if (missing) await page.route((u) => u.pathname === `/${missing}`, (r) => (status ? r.fulfill({ status, body: "" }) : r.abort()));
  await page.goto(`${ORIGIN}/?demo=1`);
  // Dok GoogleDriveSync nije inicijaliziran, prijava i sinkronizacija ne mogu krenuti.
  const started = await page.evaluate(() => { try { return typeof GoogleDriveSync !== "undefined"; } catch { return false; } });
  const warned = await page.locator("#appLoadFailed").isVisible();
  await page.close();
  return { started, warned };
}

assert.deepEqual(await open(null), { started: true, warned: false }, "potpuna aplikacija se pokreće bez upozorenja");
for (const part of parts) {
  for (const status of [0, 500]) {
    const r = await open(part, status);
    assert.equal(r.started, false, `bez ${part} (${status || "prekid"}) aplikacija se ne smije pokrenuti`);
    // Upozorenje je u app-core.js, pa ga nema samo kad nedostaje baš on.
    if (part !== "app-core.js") assert.equal(r.warned, true, `bez ${part} mora se vidjeti upozorenje`);
  }
}
await browser.close();
server.close();
console.log(`ok - ${parts.length} dijelova: nepotpuna aplikacija se ne pokreće`);
