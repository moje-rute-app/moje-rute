import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");

function getAppScriptParts(html) {
  const matches = [...html.matchAll(/<script\s+src="(app(?:-[a-z0-9]+)?\.js)(?:\?v=([a-f0-9]+))?"><\/script>/g)];
  return matches.map((m) => ({ file: m[1], ver: m[2] || "" }));
}

function extractInlineAppScript() {
  const html = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
  const parts = getAppScriptParts(html);
  const diskAppFiles = fs.readdirSync(path.join(ROOT, "www")).filter((f) => /^app(?:-[a-z0-9]+)?\.js$/.test(f));
  const listedSet = new Set(parts.map((p) => p.file));
  for (const f of diskAppFiles) {
    assert.ok(listedSet.has(f), `Datoteka www/${f} nije navedena u www/index.html`);
  }
  if (parts.length > 0) {
    const script = parts.map((p) => fs.readFileSync(path.join(ROOT, "www", p.file), "utf8")).join("");
    return { html, script, appParts: parts };
  }
  const scripts = [...html.matchAll(/<script(?:\s+src="([^"]*)")?[^>]*>([\s\S]*?)<\/script>/g)];
  const inline = scripts.filter((m) => !m[1] && m[2].trim().length > 200);
  assert.ok(inline.length >= 1, "Očekivan glavni <script> u www/index.html ili www/app.js");
  return { html, script: inline[0][2], appParts: [] };
}

function loadPureNavAndGeoHelpers() {
  const { script } = extractInlineAppScript();
  const extractFn = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };

  const decodeFn = extractFn("function decodePolyline(", "function fmtDur(");
  const havFn = extractFn("function havM(", "let endpointCache");
  const climbFn = extractFn("function detectClimbs(", "function drawElevationSvg(");
  const navCore = extractFn("function bearingDeg(", "function getTurnArrowSvg(");

  const ctx = {
    Math,
    Set,
    Map,
    Array,
    decodedCache: new Map(),
    getSegments(t) {
      return Array.isArray(t.p) ? t.p.map(ctx.decodePolyline) : [ctx.decodePolyline(t.p)];
    }
  };
  vm.createContext(ctx);
  vm.runInContext(`${decodeFn}\n${havFn}\n${climbFn}\n${navCore}`, ctx);
  return ctx;
}

test("JS sintaksa u index.html, sw.js i tracks_data.demo.js je valjana", () => {
  const { script } = extractInlineAppScript();
  assert.doesNotThrow(() => new vm.Script(script, { filename: "index.html" }));

  const swCode = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");
  assert.doesNotThrow(() => new vm.Script(swCode, { filename: "sw.js" }));
  assert.ok(swCode.includes('const DATA_CACHE = "moje-rute-data-v1"'), "sw.js mora definirati DATA_CACHE");
  assert.ok(swCode.includes('url.pathname.endsWith("/tracks_data.js")'), "sw.js mora keširati tracks_data.js");
  assert.ok(!swCode.includes('url.pathname.endsWith("tracks_data.js")) return'), "sw.js ne smije preskakati tracks_data.js");

  const demoCode = fs.readFileSync(path.join(ROOT, "www", "tracks_data.demo.js"), "utf8");
  assert.doesNotThrow(() => new vm.Script(demoCode, { filename: "tracks_data.demo.js" }));
  const demoJson = JSON.parse(demoCode.slice(demoCode.indexOf("{"), demoCode.lastIndexOf("}") + 1));
  for (const t of demoJson.tracks) {
    assert.ok(Number.isInteger(t.m) && t.m >= 1 && t.m <= 12 && t.m === parseInt(t.d.slice(5, 7), 10), `demo ${t.id}: m mora biti broj mjeseca (Godine & Mjeseci i Trendovi indeksiraju mRows[t.m - 1])`);
  }
});

test("GARMIN_MAP_DEMO_DATA ima ispravne demorute i weather policy (samo MTB i hike)", () => {
  const demoCode = fs.readFileSync(path.join(ROOT, "www", "tracks_data.demo.js"), "utf8");
  const ctx = { window: {} };
  vm.runInNewContext(demoCode, ctx);
  const demo = ctx.window.GARMIN_MAP_DEMO_DATA;
  assert.ok(demo && demo.demo === true);
  assert.equal(demo.tracks.length, 11);
  assert.equal(demo.planned.length, 2);
  assert.ok(demo.tracks.some((t) => t.c === "bike_road"), "Demo mora imati barem 1 cestovnu rutu");
  assert.ok(demo.tracks.some((t) => t.c === "bike_gravel"), "Demo mora imati barem 1 gravel rutu");

  for (const t of demo.tracks) {
    assert.ok(Array.isArray(t.sp) && t.sp.length === 80, `${t.id} treba imati sp profil za Flyover`);
    assert.ok(t.hr > 0 && t.maxhr > 0, `${t.id} treba imati hr i maxhr za Trening & Puls`);
    if (t.c === "walk" || t.c === "bike_commute") {
      assert.equal(t.wx, undefined, `${t.id} (${t.c}) ne smije imati wx`);
    } else {
      assert.ok(t.wx && typeof t.wx.t1 === "number", `${t.id} (${t.c}) treba imati wx`);
    }
  }
});

test("decodePolyline dekodira sve demo trase u valjane koordinate", () => {
  const ctx = loadPureNavAndGeoHelpers();
  const demoCode = fs.readFileSync(path.join(ROOT, "www", "tracks_data.demo.js"), "utf8");
  const wctx = { window: {} };
  vm.runInNewContext(demoCode, wctx);
  for (const t of [...wctx.window.GARMIN_MAP_DEMO_DATA.tracks, ...wctx.window.GARMIN_MAP_DEMO_DATA.planned]) {
    const pts = ctx.decodePolyline(t.p);
    assert.ok(pts.length >= 2, `${t.id} premalo točaka`);
    for (const [la, lo] of pts) {
      assert.ok(la >= -85 && la <= 85 && lo >= -180 && lo <= 180, `Neočekivana koordinata ${la},${lo}`);
    }
  }
});

test("detectClimbs pronalazi uspon na sintetičkom profilu, kategorizira težinu i ignorira ravnicu", () => {
  const ctx = loadPureNavAndGeoHelpers();
  const epAscent = Array.from({ length: 24 }, (_, i) => Math.round(200 + i * 25)); // +575 m na 6 km (~9.5% -> ~5460 -> Kat. 1)
  const climbs = ctx.detectClimbs(epAscent, 6.0);
  assert.ok(climbs.length >= 1, "Očekivan barem jedan uspon");
  assert.ok(climbs[0].gainM >= 500);
  assert.equal(climbs[0].cat, "Kat. 1");
  assert.equal(ctx.classifyClimb(900, 9.5).cat, "HC");
  assert.equal(ctx.classifyClimb(120, 4.5).cat, "Kat. 4");
  assert.equal(ctx.classifyOsmWaySurface({ highway: "residential" }), "paved");
  assert.equal(ctx.classifyOsmWaySurface({ highway: "track", tracktype: "grade2" }), "gravel");
  assert.equal(ctx.classifyOsmWaySurface({ highway: "track", tracktype: "grade5" }), "dirt");
  assert.equal(ctx.classifyOsmWaySurface({ highway: "path" }), "path");

  const epFlat = Array.from({ length: 24 }, () => 120);
  assert.equal(ctx.detectClimbs(epFlat, 6.0).length, 0);
});

test("extractRouteTurns prepoznaje skretanje 90° desno, polukružno 180° i ravnu trasu", () => {
  const ctx = loadPureNavAndGeoHelpers();
  const makeIdx = (pts) => {
    const cumDist = [0];
    for (let i = 1; i < pts.length; i++) {
      cumDist.push(cumDist[i - 1] + ctx.havM(pts[i - 1], pts[i]));
    }
    return {
      segs: [pts],
      pts,
      cumDist,
      breakAfter: new Set(),
      breakS: [],
      totalM: cumDist[cumDist.length - 1]
    };
  };

  // Ravno prema sjeveru ~500 m
  const straightPts = Array.from({ length: 11 }, (_, i) => [45.800 + i * 0.00045, 15.900]);
  const straightTurns = ctx.extractRouteTurns(makeIdx(straightPts));
  assert.equal(straightTurns.filter((t) => t.type !== "finish").length, 0);

  // L-trasa: sjever 300 m pa 90° desno (istok) 300 m
  const lPts = [];
  for (let i = 0; i <= 10; i++) lPts.push([45.800 + i * 0.00027, 15.900]);
  for (let i = 1; i <= 10; i++) lPts.push([45.8027, 15.900 + i * 0.00038]);
  const lTurns = ctx.extractRouteTurns(makeIdx(lPts));
  assert.ok(lTurns.some((t) => t.type === "right"), `Očekivano desno skretanje, dobiveno: ${JSON.stringify(lTurns)}`);
  assert.equal(lTurns[lTurns.length - 1].type, "finish");

  // 180° polukružno: sjever 200 m pa odmah natrag jug 200 m
  const uPts = [];
  for (let i = 0; i <= 10; i++) uPts.push([45.800 + i * 0.00018, 15.900]);
  for (let i = 1; i <= 10; i++) uPts.push([45.8018 - i * 0.00018, 15.90002]);
  const uTurns = ctx.extractRouteTurns(makeIdx(uPts));
  assert.ok(uTurns.some((t) => t.type.startsWith("uturn_")), `Očekivan U-turn, dobiveno: ${JSON.stringify(uTurns)}`);
});

test("UI koristi SVG ikone iz sprite-a, bez emojija (osim mape vremenskih ikona)", () => {
  const { html } = extractInlineAppScript();
  const symbols = new Set([...html.matchAll(/<symbol id="i-([a-z-]+)"/g)].map((m) => m[1]));
  const used = new Set([
    ...[...html.matchAll(/\bic\("([a-z-]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/href="#i-([a-z-]+)"/g)].map((m) => m[1]),
    ...[...html.matchAll(/:\s*"([a-z-]+)"/g)].map((m) => m[1]).filter((n) => symbols.has(n)),
  ]);
  for (const name of used) assert.ok(symbols.has(name), `Nedostaje <symbol id="i-${name}">`);
  const withoutWxMap = html.replace(/const WX_ICON = \{[^}]*\};/, "");
  const emoji = withoutWxMap.match(/\p{Extended_Pictographic}/gu) || [];
  const allowed = new Set(["✕", "✓", "✎", "↔", "⇄", "©"]);
  const bad = emoji.filter((e) => !allowed.has(e));
  assert.deepEqual(bad, [], `Emojiji u sučelju: ${[...new Set(bad)].join(" ")}`);
});

test("encodePolyline i finalizeParsedRoute rade round-trip za IndexedDB uvoz", () => {
  const { script } = extractInlineAppScript();
  const extractFn = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };
  const decodeFn = extractFn("function decodePolyline(", "function fmtDur(");
  const encFn = extractFn("function encodePolyline(", "function parseGpxText(");
  const privFn = extractFn("function getEffectiveBrowserPrivacyZones(", "function sanitizeImportedTrack(");
  const ctx = { Math, Date, Number, Array, Set, String };
  vm.createContext(ctx);
  vm.runInContext(`${decodeFn}\n${encFn}\n${privFn}`, ctx);

  const pts = [[45.8150, 15.9800], [45.8250, 15.9900], [45.8350, 16.0000]];
  const poly = ctx.encodePolyline(pts);
  const decoded = ctx.decodePolyline(poly);
  assert.equal(decoded.length, 3);
  assert.ok(Math.abs(decoded[1][0] - 45.8250) < 0.00002);

  const track = ctx.finalizeParsedRoute({
    name: "Sljeme test",
    pts,
    eles: [200, 450, 720],
    hrs: [130, 145, 155],
    times: [1733800000000, 1733801000000, 1733802000000],
    sportRaw: "mountain_biking",
    srcName: "GPX",
    targetMode: "completed"
  });
  assert.equal(track.c, "bike_mtb");
  assert.equal(track.local, true);
  assert.ok(track.km > 2.0 && track.ele === 520 && track.hr === 143);
});

test("trackMatchesQuery i trackMatchesDates podrzavaju dijakritike, datume i opremu", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("// SEARCH_HELPERS_START");
  const i1 = script.indexOf("// SEARCH_HELPERS_END", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nije pronađen SEARCH_HELPERS blok");
  const ctx = { String, parseInt, Array, Boolean };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  const cats = { bike_mtb: { label: "MTB / >10 km" }, hike: { label: "Planinarenje" } };
  const r1 = {
    n: "Žumberak — Kremenjak i kremšnite",
    d: "2026-11-08",
    t: "10:15",
    c: "bike_mtb",
    g: "XC Hardtail",
    desc: "Makadam preko Šestine",
    src: "Garmin"
  };

  assert.equal(ctx.trackMatchesQuery(r1, "zumberak kremsnite", cats), true);
  assert.equal(ctx.trackMatchesQuery(r1, "08.11.2026", cats), true);
  assert.equal(ctx.trackMatchesQuery(r1, "studeni 2026", cats), true);
  assert.equal(ctx.trackMatchesQuery(r1, "xc hardtail sestin", cats), true);
  assert.equal(ctx.trackMatchesQuery(r1, "velebit", cats), false);

  assert.equal(ctx.trackMatchesDates(r1, "2026-11-01", "2026-11-30"), true);
  assert.equal(ctx.trackMatchesDates(r1, "2026-11-09", ""), false);
  assert.equal(ctx.trackMatchesDates({ n: "Bez datuma" }, "2026-11-01", ""), false);
  assert.equal(ctx.trackMatchesDates({ n: "Bez datuma" }, "", ""), true);
});

test("buildSpatialGrid i querySpatialGrid vracaju rute u presjeku celija", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("// SPATIAL_HELPERS_START");
  const i1 = script.indexOf("// SPATIAL_HELPERS_END", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nije pronađen SPATIAL_HELPERS blok");
  const ctx = { Math, Map, Set, Array };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  const items = [
    { id: "zg", mb: [0.544, 0.354, 0.545, 0.355] },
    { id: "st", mb: [0.545, 0.365, 0.546, 0.366] },
    { id: "pu", mb: [0.538, 0.359, 0.539, 0.360] }
  ];
  const idx = ctx.buildSpatialGrid(items, (x) => x.mb);
  const hitZg = ctx.querySpatialGrid(idx, 0.5435, 0.3535, 0.5455, 0.3555);
  assert.deepEqual(hitZg.map((x) => x.id), ["zg"]);

  const hitEmpty = ctx.querySpatialGrid(idx, 0.1, 0.1, 0.102, 0.102);
  assert.equal(hitEmpty.length, 0);

  const hitLarge = ctx.querySpatialGrid(idx, 0.0, 0.0, 0.9, 0.9);
  assert.equal(hitLarge.length, 3);
});

test("sigurnost: SRI hashovi, CSP meta, revokeObjectURL i sanitizeImportedTrack", () => {
  const { html, script } = extractInlineAppScript();
  const cspMatch = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/);
  assert.ok(cspMatch, "Nedostaje CSP meta oznaka");
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(cspMatch[1]), "script-src ne smije sadrzavati unsafe-inline");
  assert.ok(!cspMatch[1].includes("cloudflareinsights"), "CSP aplikacije ne smije dopustati cloudflareinsights");
  const cdnTags = html.match(/(?:href|src)="https:\/\/unpkg\.com\/[^"]+"/g) || [];
  assert.equal(cdnTags.length, 2, "index.html učitava samo Leaflet (CSS i JS); 3D biblioteke idu na zahtjev");
  const integrityTags = html.match(/integrity="sha384-[A-Za-z0-9+/=]+"/g) || [];
  assert.equal(integrityTags.length, 2, "Leaflet CSS i JS moraju imati sha384 integrity");
  const lazy = [...script.matchAll(/\{ url: "(https:\/\/unpkg\.com\/[^"]+)", integrity: "sha384-[A-Za-z0-9+/=]{64}" \}/g)].map((m) => m[1]);
  assert.equal(lazy.length, 4, "MapLibre (CSS, JS), Three.js i OrbitControls moraju imati sha384 integrity");
  for (const url of lazy) assert.ok(cspMatch[1].includes(` ${url}`), `CSP mora dopustiti točnu adresu ${url}`);
  assert.ok(script.includes("URL.revokeObjectURL(blobUrl)"), "GPX izvoz mora pozvati revokeObjectURL");
  assert.ok(!script.includes("bindTooltip(p.name)"), "POI tooltip mora biti escapean");
  assert.ok(script.includes("renderer.forceContextLoss()"), "3D Kocka mora pozvati forceContextLoss");

  const i0 = script.indexOf("function normalizeCategory(");
  const i1 = script.indexOf("async function parseAnyRouteFile(", i0);
  const ctx = { String, Number, Boolean, Array, Date, Math };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);
  const clean = ctx.sanitizeImportedTrack({ p: "_p~iF~ps|U_ulLnnqC", n: "<img src=x onerror=alert(1)>", km: "bad", extraHack: 1 }, "completed");
  assert.equal(clean.extraHack, undefined);
  assert.equal(clean.km, 0);
  assert.equal(clean.local, true);

  const merged = ctx.mergeRouteVaultState(
    [{ id: "r1", p: "_p~iF~ps|U_ulLnnqC", n: "Lokalna novija", c: "bike_mtb", km: 12 }],
    [
      { id: "r1", p: "_p~iF~ps|U_ulLnnqC", n: "Starija cloud", c: "bike_mtb", km: 10 },
      { id: "p1", p: "_p~iF~ps|U_ulLnnqC", n: "Cloud plan", c: "planned", km: 15, extraLeak: 99 },
      { id: "bad", n: "Bez polilinije" }
    ]
  ).activeRoutes;
  assert.equal(merged.length, 2);
  assert.equal(merged.find((x) => x.id === "r1").n, "Lokalna novija");
  const p1 = merged.find((x) => x.id === "p1");
  assert.equal(p1.c, "planned");
  assert.equal(p1.extraLeak, undefined);
});

test("TRAINING_HELPERS: TRIMP, CTL/ATL/TSB i Z1-Z5 raspodjela pulsa", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("// TRAINING_HELPERS_START");
  const i1 = script.indexOf("// TRAINING_HELPERS_END", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nije pronađen TRAINING_HELPERS blok");
  const ctx = { Math, Map, Array, Number, String, Date, isFinite };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  assert.equal(ctx.hrZoneIndex(100, 190), 0); // Z1 (<60%)
  assert.equal(ctx.hrZoneIndex(125, 190), 1); // Z2 (60-70%)
  assert.equal(ctx.hrZoneIndex(145, 190), 2); // Z3 (70-80%)
  assert.equal(ctx.hrZoneIndex(165, 190), 3); // Z4 (80-90%)
  assert.equal(ctx.hrZoneIndex(180, 190), 4); // Z5 (>=90%)

  const dist = ctx.computeHrDistributionZones([[125, 300], [165, 120], [180, 60]], 190);
  assert.equal(dist.totalSec, 480);
  assert.deepEqual([...dist.zonesSec], [0, 300, 0, 120, 60]);

  const cats = { bike_mtb: { group: "bike" }, hike: { group: "foot" } };
  const tracks = [
    { d: "2026-12-01", c: "bike_mtb", km: 35, ele: 400, dur: 5400, hr: 152, maxhr: 178 },
    { d: "2026-12-05", c: "bike_mtb", km: 40, ele: 500, dur: 6000, hr: 158, maxhr: 184 },
    { d: "2026-12-10", c: "hike", km: 12, ele: 700, dur: 9000, hr: 140, maxhr: 170 },
    { d: "2026-12-11", c: "bike_mtb", km: 25, ele: 200, dur: 3600, hr: 0, maxhr: 0 }
  ];
  assert.ok(ctx.calcTrackTrimp(tracks[0], 188, 58, false, cats) > 80);
  assert.equal(ctx.calcTrackTrimp(tracks[3], 188, 58, false, cats), 0);
  assert.ok(ctx.calcTrackTrimp(tracks[3], 188, 58, true, cats) > 30);

  const curve = ctx.computeTrainingCurve(tracks, { hrMax: 188, hrRest: 58, includeNonHr: true, windowDays: 30, endIso: "2026-12-11", catsMap: cats });
  assert.equal(curve.days.length, 30);
  assert.ok(curve.curAtl > curve.curCtl);
  assert.ok(curve.curTsb < 0);
  assert.equal(curve.hrPct, 75);
});

test("MojeRuteDB: putMany([r1, r2]) pa getAll() vraca 2 zapisa", async () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("const MojeRuteDB = (() => {");
  const i1 = script.indexOf("function encodePolyline(", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nije pronađen MojeRuteDB blok");

  const stores = new Map();
  const makeReq = (fn) => {
    const req = { onsuccess: null, onerror: null, onupgradeneeded: null, result: null, error: null };
    queueMicrotask(() => {
      try {
        req.result = fn(req);
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      } catch (err) {
        req.error = err;
        if (req.onerror) req.onerror();
      }
    });
    return req;
  };
  const fakeIndexedDb = {
    open(name) {
      return makeReq(() => {
        if (!stores.has(name)) stores.set(name, new Map());
        const storeNames = new Set();
        return {
          objectStoreNames: { contains: (s) => storeNames.has(s) },
          createObjectStore: (s) => { storeNames.add(s); },
          transaction(storeName) {
            const data = stores.get(name);
            const tx = {
              oncomplete: null,
              onerror: null,
              error: null,
              objectStore() {
                return {
                  put: (item) => makeReq(() => { data.set(item.id, structuredClone(item)); return item.id; }),
                  getAll: () => makeReq(() => Array.from(data.values()).map((x) => structuredClone(x))),
                  delete: (id) => makeReq(() => { data.delete(id); }),
                  clear: () => makeReq(() => { data.clear(); })
                };
              }
            };
            setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 5);
            return tx;
          },
          close() {}
        };
      });
    }
  };

  const ctx = { indexedDB: fakeIndexedDb, Error, Array, Promise };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1) + "\nthis.__MojeRuteDB = MojeRuteDB;", ctx);
  const db = ctx.__MojeRuteDB;
  await db.putMany([{ id: "r1", n: "Prva" }, { id: "r2", n: "Druga" }]);
  const all = await db.getAll();
  assert.equal(all.length, 2);
  assert.deepEqual(all.map((x) => x.id).sort(), ["r1", "r2"]);
});

test("Google Drive vault merge: import, tombstone brisanje i blokada praznog pusha", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function normalizeCategory(");
  const i1 = script.indexOf("async function parseAnyRouteFile(", i0);
  const ctx = { String, Number, Boolean, Array, Date, Math, Map };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  assert.equal(typeof ctx.mergeRouteVaultState, "function", "Nedostaje mergeRouteVaultState");
  assert.equal(typeof ctx.canPushRouteVault, "function", "Nedostaje canPushRouteVault");

  const mk = (id, u = "2026-12-10T10:00:00Z") => ({ id, p: "_p~iF~ps|U_ulLnnqC", n: `Ruta ${id}`, c: "bike_mtb", km: 10, updated_at: u });
  const remote3 = [mk("a"), mk("b"), mk("c")];

  // (a) remote 3 rute, lokalno 0, uvoz 1 daje push s 4 rute
  const sA = ctx.mergeRouteVaultState([mk("d", "2026-12-12T10:00:00Z")], remote3, []);
  assert.equal(sA.activeRoutes.length, 4);
  assert.equal(sA.vaultItems.length, 4);
  assert.equal(ctx.canPushRouteVault(sA.vaultItems, remote3), true);

  // (b) remote 3, lokalno brise 1 -> push ima 3 zapisa (2 aktivne + 1 tombstone)
  const sB = ctx.mergeRouteVaultState(
    [mk("a"), mk("c")],
    remote3,
    [{ id: "b", deleted: true, updated_at: "2026-12-12T11:00:00Z" }]
  );
  assert.equal(sB.activeRoutes.length, 2);
  assert.equal(sB.tombstones.length, 1);
  assert.equal(sB.tombstones[0].id, "b");
  assert.equal(sB.tombstones[0].deleted, true);
  assert.equal(sB.vaultItems.length, 3);
  assert.equal(ctx.canPushRouteVault(sB.vaultItems, remote3), true);

  // (c) pushana lista nikad nije prazna niti manja ako remote nije prazan
  assert.equal(ctx.canPushRouteVault([], remote3), false);
  assert.equal(ctx.canPushRouteVault([mk("a")], remote3), false);

  // Očisti lokalno ne smije zvati syncCloudIfSignedIn
  const clearIdx = script.indexOf('document.getElementById("clearLocalBtn").onclick');
  const clearEnd = script.indexOf('document.getElementById("toggleDemoHideBtn").onclick', clearIdx);
  assert.ok(clearIdx !== -1 && clearEnd !== -1);
  assert.ok(!script.slice(clearIdx, clearEnd).includes("syncCloudIfSignedIn"), "Očisti lokalno ne smije dirati Drive");
});

test("API health: 401 prikazuje gumb za unos tokena bez prompta pri ucitavanju", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="homeApiTokenBtn"'), "Nedostaje gumb homeApiTokenBtn u index.html");
  assert.ok(script.includes("serverAuthRequired"), "Nedostaje pracenje serverAuthRequired statusa");
  assert.ok(script.includes("homeApiTokenBtn"), "Nedostaje rukovatelj za homeApiTokenBtn");
});

test("showSyncToast koristi textContent i ne dopusta HTML injekciju u porukama gresaka", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("let syncToastTimer = null;");
  const i1 = script.indexOf('document.getElementById("syncLatestBtn").onclick', i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nije pronadjen showSyncToast blok");

  let innerHtmlWrites = 0;
  const fakeEl = {
    className: "",
    _text: "",
    set textContent(v) { this._text = String(v); },
    get textContent() { return this._text; },
    set innerHTML(_v) { innerHtmlWrites += 1; },
    get innerHTML() { return ""; }
  };
  const ctx = {
    document: { getElementById: (id) => (id === "syncToast" ? fakeEl : null) },
    setTimeout: () => 1,
    clearTimeout: () => {},
    String
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  const payload = "<img src=x onerror=alert(1)>";
  ctx.showSyncToast(payload, "err", 0);
  assert.equal(innerHtmlWrites, 0, "showSyncToast ne smije pisati u innerHTML");
  assert.equal(fakeEl.textContent, payload);
  assert.equal(typeof ctx.showSyncToastHtml, "function", "Ocekivan odvojeni showSyncToastHtml za HTML poruke");
});

test("UI prepoznaje garmin: not_connected i prikazuje poruku umjesto 0 aktivnosti", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes('res.garmin === "not_connected"'), "Nedostaje provjera res.garmin === not_connected u UI");
});

test("UI podrzava asinkroni Garmin sync (202 + /api/sync-status)", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("/api/sync-status"), "Nedostaje polling na /api/sync-status");
  assert.ok(script.includes("resp.status === 202"), "Nedostaje obrada HTTP 202 u syncGarminBtn");
});

test("upload UI s garmin_error ne koristi zelenu boju i ne pokrece auto-close", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function presentServerUploadOutcome(");
  const i1 = script.indexOf("let uploadAutoCloseTimer = null;", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nedostaje presentServerUploadOutcome helper");

  const toastCalls = [];
  const statusEl = { style: { color: "" }, textContent: "" };
  const ctx = {
    showSyncToast: (msg, variant, dur) => toastCalls.push({ msg, variant, dur }),
    String,
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  const resWarn = { id: "plan_a", km: 3.4, garmin_synced: false, garmin_error: "Garmin je odbio rutu (HTTP 400)" };
  const outWarn = ctx.presentServerUploadOutcome(resWarn, true, statusEl);
  assert.equal(outWarn.shouldAutoClose, false);
  assert.notEqual(statusEl.style.color, "var(--m-dist)");
  assert.ok(toastCalls.length === 1 && toastCalls[0].dur >= 6000);

  const resOk = { id: "plan_b", km: 3.4, garmin_synced: true, garmin_course_id: "42" };
  const outOk = ctx.presentServerUploadOutcome(resOk, true, statusEl);
  assert.equal(outOk.shouldAutoClose, true);
  assert.equal(statusEl.style.color, "var(--m-dist)");
});

test("setUploadFiles ne popunjava uploadNameInput imenom datoteke kako bi backend koristio <name>", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function setUploadFiles(");
  const i1 = script.indexOf('document.getElementById("openUploadBtn").onclick', i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nedostaje setUploadFiles");
  assert.ok(!script.slice(i0, i1).includes('uploadNameInput").value ='), "setUploadFiles ne smije prepisivati uploadNameInput.value imenom datoteke");
});

test("pollSyncStatusUntilDone podnosi 503 HTML, radi backoff i zavrsava s done", async () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("async function pollSyncStatusUntilDone(");
  const i1 = script.indexOf('document.getElementById("syncGarminBtn").onclick', i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nedostaje pollSyncStatusUntilDone");

  const waits = [];
  const progressCalls = [];
  const ctx = { Math, Date, Promise, Error, Number, Set };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  let step = 0;
  const fakeFetch = async () => {
    step += 1;
    if (step <= 2) {
      return {
        ok: false,
        status: 503,
        async json() { throw new SyntaxError("Unexpected token '<'"); },
      };
    }
    if (step === 3) {
      return {
        ok: true,
        status: 200,
        async json() { return { ok: true, status: "running", progress: { done: 5, total: 10, stage: "Obrada ruta" } }; },
      };
    }
    return {
      ok: true,
      status: 200,
      async json() { return { ok: true, status: "done", summary: { total: 1348, planned_count: 13 } }; },
    };
  };
  const fakeWait = async (ms) => { waits.push(ms); };

  const out = await ctx.pollSyncStatusUntilDone(fakeFetch, fakeWait, (p) => progressCalls.push(p), 60000);
  assert.deepEqual(out, { total: 1348, planned_count: 13 });
  assert.equal(progressCalls.length, 1);
  assert.ok(waits.length >= 3 && waits[0] >= 3000 && waits[waits.length - 1] <= 10000);

  await assert.rejects(
    () => ctx.pollSyncStatusUntilDone(
      async () => ({ ok: true, status: 200, async json() { return { ok: true, status: "idle", summary: null }; } }),
      fakeWait,
      null,
      60000,
      "job-1"
    ),
    /Status sinkronizacije nije poznat/
  );
  await assert.rejects(
    () => ctx.pollSyncStatusUntilDone(
      async () => ({ ok: true, status: 200, async json() { return { ok: true, status: "done", job_id: "job-2", summary: { total: 1 } }; } }),
      fakeWait,
      null,
      60000,
      "job-1"
    ),
    /Status sinkronizacije nije poznat/
  );
});

test("Service worker: app.js i index.html su network-first, CACHE_NAME sadrzi sha256 app.js i javlja novu verziju", async () => {
  const crypto = await import("node:crypto");
  const { html, script, appParts } = extractInlineAppScript();
  const swCode = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");
  const appHash = crypto.createHash("sha256").update(script, "utf8").digest("hex").slice(0, 8);

  const accCode = fs.readFileSync(path.join(ROOT, "www", "cloud-account.js"), "utf8");
  const accHash = crypto.createHash("sha256").update(accCode, "utf8").digest("hex").slice(0, 8);

  const cacheMatch = swCode.match(/const CACHE_NAME = "([^"]+)"/);
  assert.ok(cacheMatch && cacheMatch[1].includes(appHash), `CACHE_NAME u sw.js (${cacheMatch && cacheMatch[1]}) mora sadrzavati hash spojenog app koda (${appHash})`);
  assert.ok(appParts.length >= 1, "index.html mora učitavati barem jedan app*.js dio");
  for (const p of appParts) {
    const partBytes = fs.readFileSync(path.join(ROOT, "www", p.file));
    const partHash = crypto.createHash("sha256").update(partBytes).digest("hex").slice(0, 8);
    assert.ok(html.includes(`${p.file}?v=${partHash}`), `index.html mora verzionirati ${p.file}?v=${partHash}`);
    assert.ok(
      swCode.includes(`"./${p.file}?v=${partHash}"`),
      `sw.js STATIC_ASSETS mora sadržavati ./${p.file}?v=${partHash}`
    );
  }
  assert.ok(html.includes(`cloud-account.js?v=${accHash}`), `index.html mora verzionirati cloud-account.js?v=${accHash}`);
  assert.ok(
    swCode.includes('url.pathname.endsWith("/app.js")') || swCode.includes("app(?:-[a-z0-9]+)?\\.js"),
    "sw.js mora rukovati app*.js dijelovima kao network-first"
  );
  assert.ok(swCode.includes("SW_UPDATED"), "sw.js mora slati SW_UPDATED pri aktivaciji novog SW-a");
  assert.ok(script.includes("Dostupna je nova verzija, osvježi"), "app.js mora prikazati toast za novu verziju");
});

test("isGenericRouteName i uploadNameInput placeholder postuju GPX pravila naziva", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function isGenericRouteName(");
  const i1 = script.indexOf("function parseGpxText(", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nedostaje isGenericRouteName helper");
  const ctx = { String };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  assert.equal(ctx.isGenericRouteName("Created with gpxfix.eu", "gpxfix.eu"), true);
  assert.equal(ctx.isGenericRouteName("Exported from Strava", ""), true);
  assert.equal(ctx.isGenericRouteName("GPX Track", ""), true);
  assert.equal(ctx.isGenericRouteName("GPX", ""), true);
  assert.equal(ctx.isGenericRouteName("GPX File", ""), true);
  assert.equal(ctx.isGenericRouteName("Track", ""), true);
  assert.equal(ctx.isGenericRouteName("Route", ""), true);
  assert.equal(ctx.isGenericRouteName("Untitled", ""), true);
  assert.equal(ctx.isGenericRouteName("GPX Kalnik", ""), false);
  assert.equal(ctx.isGenericRouteName("MojAlat", "MojAlat"), true);
  assert.equal(ctx.isGenericRouteName("Ucka MTB krug", "gpxfix.eu"), false);

  const s0 = script.indexOf("function setUploadFiles(");
  const s1 = script.indexOf('document.getElementById("openUploadBtn").onclick', s0);
  assert.ok(script.slice(s0, s1).includes(".placeholder ="), "setUploadFiles treba postaviti placeholder predloženog naziva");
});

test("formatSyncDoneToast prikazuje ukupan broj ruta i broj planiranih", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function formatSyncDoneToast(");
  const i1 = script.indexOf("async function pollSyncStatusUntilDone(", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nedostaje formatSyncDoneToast");
  const ctx = { Number };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);
  const msg = ctx.formatSyncDoneToast({ total: 1348, planned_count: 13 });
  assert.ok(msg.includes("Sinkronizirano:") && msg.includes("13") && (msg.includes("1.348") || msg.includes("1348")));
});










// ---------------------------------------------------------------------------
// Google prijava za cloud korisnike (www/cloud-account.js)
// ---------------------------------------------------------------------------

function loadCloudAccount(extra = {}) {
  const code = fs.readFileSync(path.join(ROOT, "www", "cloud-account.js"), "utf8");
  const ctx = { window: {}, JSON, Date, Math, String, Number, Array, Object, Promise, Error, RegExp, setTimeout, clearTimeout, ...extra };
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: "cloud-account.js" });
  assert.ok(ctx.window.MojeRuteCloud, "cloud-account.js mora izložiti window.MojeRuteCloud");
  return ctx.window.MojeRuteCloud;
}

const VALID_CID = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";

test("cloud config: ugrađeni Client ID se prihvaća samo u ispravnom formatu", () => {
  const C = loadCloudAccount();
  assert.equal(C.getEmbeddedClientId({ googleClientId: VALID_CID }), VALID_CID);
  assert.equal(C.getEmbeddedClientId({ googleClientId: `  ${VALID_CID} ` }), VALID_CID);
  assert.equal(C.getEmbeddedClientId(undefined), "");
  assert.equal(C.getEmbeddedClientId({}), "");
  assert.equal(C.getEmbeddedClientId({ googleClientId: "REPLACE_ME" }), "");
  assert.equal(C.getEmbeddedClientId({ googleClientId: "x.apps.googleusercontent.com\"><script>" }), "");
  assert.equal(C.getEmbeddedClientId({ googleClientId: "evil.example.com" }), "");
});

test("vezanje uz račun: tuđe lokalne rute se nikad ne spajaju bez potvrde", () => {
  const C = loadCloudAccount();
  const d = (o) => C.decideAccountBinding(o);
  // isti vlasnik -> normalna sinkronizacija
  assert.equal(d({ storedOwner: "A", currentOwner: "A", localCount: 5 }), "proceed");
  // nema lokalnih ruta -> slobodno vezati na novi račun
  assert.equal(d({ storedOwner: "A", currentOwner: "B", localCount: 0 }), "proceed");
  assert.equal(d({ storedOwner: "", currentOwner: "B", localCount: 0 }), "proceed");
  // lokalne rute drugog računa -> dijalog, nema spajanja
  assert.equal(d({ storedOwner: "A", currentOwner: "B", localCount: 3 }), "foreign");
  // rute nastale bez prijave -> samo uz izričit pristanak
  assert.equal(d({ storedOwner: "", currentOwner: "B", localCount: 2 }), "claim");
  // bez identiteta računa nema odluke
  assert.equal(d({ storedOwner: "A", currentOwner: "", localCount: 2 }), "error");
});

test("vlasnik ruta: sprema se samo neprozirni permissionId, bez imena i e-maila", () => {
  const store = new Map();
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const C = loadCloudAccount();
  const owner = C.createOwnerStore(ls);
  assert.equal(owner.get(), "");
  owner.set("09876543210987654321");
  assert.equal(owner.get(), "09876543210987654321");
  assert.ok(![...store.values()].some((v) => /@|Ana|ya29/.test(v)), "u storageu ne smije biti ime, e-mail ni token");
  owner.set("<script>"); // neispravan ID se ignorira
  assert.equal(owner.get(), "09876543210987654321");
  owner.clear();
  assert.equal(owner.get(), "");
});

test("Drive about: identitet računa se čita iz /drive/v3/about uz drive.appdata scope", async () => {
  const C = loadCloudAccount();
  const calls = [];
  const fetchOk = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: true, status: 200, json: async () => ({ user: { permissionId: "1122334455", displayName: "Ana Anić", emailAddress: "ana@example.com" } }) };
  };
  const who = await C.fetchDriveAccount("ya29.tok", fetchOk);
  assert.equal(who.permissionId, "1122334455");
  assert.equal(who.displayName, "Ana Anić");
  assert.equal(who.emailAddress, undefined, "e-mail ne tražimo ni ne vraćamo");
  assert.match(calls[0].url, /^https:\/\/www\.googleapis\.com\/drive\/v3\/about\?fields=user\(permissionId,displayName\)$/);
  assert.equal(calls[0].opts.headers.Authorization, "Bearer ya29.tok");

  const fetchBad = async () => ({ ok: true, status: 200, json: async () => ({ user: { permissionId: "../x" } }) });
  await assert.rejects(() => C.fetchDriveAccount("t", fetchBad));
  const fetch401 = async () => ({ ok: false, status: 401, json: async () => ({}) });
  await assert.rejects(() => C.fetchDriveAccount("t", fetch401), (e) => e.status === 401);
});

test("Drive vault je nepovjerljiv ulaz: veličina, shema i broj zapisa su ograničeni", () => {
  const C = loadCloudAccount();
  assert.deepEqual(C.parseVaultPayload('{"version":2,"tracks":[{"id":"a"}]}').length, 1);
  assert.throws(() => C.parseVaultPayload("x".repeat(C.MAX_VAULT_BYTES + 1)), /prevelik/);
  assert.throws(() => C.parseVaultPayload("not json"), /JSON/);
  assert.throws(() => C.parseVaultPayload('{"tracks":"nope"}'), /shem/);
  assert.throws(() => C.parseVaultPayload("[]"), /shem/);
  const many = JSON.stringify({ tracks: Array.from({ length: C.MAX_VAULT_ITEMS + 10 }, (_, i) => ({ id: "r" + i })) });
  assert.equal(C.parseVaultPayload(many).length, C.MAX_VAULT_ITEMS);
  assert.equal(C.parseVaultPayload('{"tracks":[1,null,"x",{"id":"ok"}]}').length, 1, "zapisi koji nisu objekti se odbacuju");
});

function makeFakeGis() {
  const log = { requests: [], revoked: [], clients: 0 };
  let nextResp = null;
  const gis = {
    accounts: {
      oauth2: {
        initTokenClient(cfg) {
          log.clients++;
          const client = {
            callback: cfg.callback,
            error_callback: cfg.error_callback,
            requestAccessToken(o) {
              log.requests.push({ prompt: o && o.prompt, scope: cfg.scope, client_id: cfg.client_id });
              const r = typeof nextResp === "function" ? nextResp(o) : nextResp;
              queueMicrotask(() => {
                if (r && r.type === "popup_closed") client.error_callback && client.error_callback(r);
                else client.callback(r);
              });
            }
          };
          return client;
        },
        revoke(tok, done) { log.revoked.push(tok); if (done) done({ successful: true }); }
      }
    }
  };
  return { gis, log, respond(r) { nextResp = r; } };
}

test("token sesija: token je samo u memoriji, tiho obnavljanje i bez petlje popupa", async () => {
  const lsWrites = [];
  const fakeLs = { setItem: (k, v) => lsWrites.push([k, v]), getItem: () => null, removeItem() {} };
  const C = loadCloudAccount({ localStorage: fakeLs, sessionStorage: fakeLs, queueMicrotask });
  const { gis, log, respond } = makeFakeGis();
  let now = 1_000_000;
  const s = C.createTokenSession({ gis, clientId: VALID_CID, now: () => now });

  respond({ access_token: "ya29.first", expires_in: 3600 });
  assert.equal(await s.ensureToken({ interactive: true }), "ya29.first");
  assert.equal(log.requests[0].scope, "https://www.googleapis.com/auth/drive.appdata", "samo drive.appdata scope");
  assert.equal(log.requests[0].prompt, "", "prvi interaktivni zahtjev ne forsira consent ekran");
  assert.equal(log.clients, 1);

  // dok vrijedi, nema novog zahtjeva
  assert.equal(await s.ensureToken({ interactive: false }), "ya29.first");
  assert.equal(log.requests.length, 1);

  // istekao -> tihi zahtjev s prompt ""
  now += 3600 * 1000;
  respond({ access_token: "ya29.second", expires_in: 3600 });
  assert.equal(await s.ensureToken({ interactive: false }), "ya29.second");
  assert.equal(log.requests[1].prompt, "");

  // tiha obnova ne uspije -> stanje needsReauth, drugi tihi poziv ne otvara popup
  now += 3600 * 1000;
  respond({ error: "interaction_required" });
  await assert.rejects(() => s.ensureToken({ interactive: false }), (e) => e.code === "reauth_required");
  assert.equal(s.needsReauth(), true);
  const before = log.requests.length;
  await assert.rejects(() => s.ensureToken({ interactive: false }), (e) => e.code === "reauth_required");
  assert.equal(log.requests.length, before, "bez ponovljenih popupa nakon neuspjele tihe obnove");

  // korisnik zatvori popup
  respond({ type: "popup_closed" });
  await assert.rejects(() => s.ensureToken({ interactive: true }), (e) => e.code === "popup_closed");

  // token nikad nije završio u web storageu
  assert.equal(lsWrites.length, 0);
});

test("odjava zove revoke, briše token iz memorije i ne ostavlja trag", async () => {
  const C = loadCloudAccount({ queueMicrotask });
  const { gis, log, respond } = makeFakeGis();
  const s = C.createTokenSession({ gis, clientId: VALID_CID, now: () => 0 });
  respond({ access_token: "ya29.live", expires_in: 3600 });
  await s.ensureToken({ interactive: true });
  assert.equal(s.hasToken(), true);
  await s.revoke();
  assert.deepEqual(log.revoked, ["ya29.live"]);
  assert.equal(s.hasToken(), false);
  assert.equal(s.peekToken(), null);
  await s.revoke(); // dvostruka odjava je bezopasna
  assert.equal(log.revoked.length, 1);
});

test("app.js koristi MojeRuteCloud: vezanje računa, revoke i brisanje svih Drive podataka", () => {
  const { html, script } = extractInlineAppScript();
  const i0 = script.indexOf("const GoogleDriveSync = (() => {");
  const i1 = script.indexOf("async function syncCloudIfSignedIn(", i0);
  assert.ok(i0 !== -1 && i1 !== -1);
  const gd = script.slice(i0, i1);
  assert.ok(gd.includes("const Cloud = window.MojeRuteCloud;"));
  assert.ok(gd.includes("Cloud.decideAccountBinding("), "sync mora provjeriti vlasnika prije spajanja");
  assert.ok(gd.includes("Cloud.fetchDriveAccount("), "sync mora dohvatiti identitet računa");
  assert.ok(gd.includes("Cloud.parseVaultPayload("), "Drive vault mora proći validaciju");
  assert.ok(gd.includes("Cloud.createTokenSession("), "token samo kroz memorijsku sesiju");
  assert.ok(!/\blet token\b/.test(gd), "app.js ne drži vlastitu kopiju tokena");
  assert.ok(gd.includes("deleteAllDriveData"), "mora postojati brisanje svih podataka s Drivea");
  assert.ok(!/localStorage\.setItem\([^)]*token/i.test(gd), "token se ne smije spremati u localStorage");
  assert.ok(!/sessionStorage\.setItem\([^)]*token/i.test(gd.replace(/moje_rute_api_token/g, "")), "Google token se ne smije spremati u sessionStorage");
  // pull ne smije zvati mergeRouteVaultState prije provjere vlasnika
  const pIdx = gd.indexOf("async function pullAndMerge(");
  const pBody = gd.slice(pIdx, gd.indexOf("\n      }\n", pIdx));
  assert.ok(pBody.indexOf("ensureBoundAccount") !== -1 && pBody.indexOf("ensureBoundAccount") < pBody.indexOf("mergeRouteVaultState"), "provjera vlasnika mora biti prije spajanja");

  // index.html učitava cloud-config.js i cloud-account.js prije app.js
  const iCfg = html.indexOf('<script src="cloud-config.js"></script>');
  const iAcc = html.search(/<script src="cloud-account\.js(\?v=[a-f0-9]+)?"><\/script>/);
  const iApp = html.search(/<script src="app\.js(\?v=[a-f0-9]+)?"><\/script>/);
  assert.ok(iCfg !== -1 && iAcc !== -1 && iCfg < iAcc && iAcc < iApp);
  assert.ok(html.includes('id="cloudOnboarding"'), "nedostaje onboarding za prvo pokretanje");
  assert.ok(!/id="cloudOnboarding"[\s\S]{0,4000}(OAuth|Client ID|appDataFolder)/.test(html.slice(html.indexOf('id="cloudOnboarding"'), html.indexOf('id="cloudOnboarding"') + 4000)), "onboarding bez žargona");
  assert.ok(fs.existsSync(path.join(ROOT, "www", "cloud-config.example.js")), "u repou mora biti cloud-config.example.js");
  assert.ok(!fs.existsSync(path.join(ROOT, "www", "cloud-config.js")), "stvarni cloud-config.js se ne commita");
});

test("CSP aplikacije: Google izvori su uski, bez unsafe-inline skripti i bez Cloudflarea", () => {
  const { html } = extractInlineAppScript();
  const csp = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/)[1];
  const dir = (name) => (csp.split(";").map((s) => s.trim()).find((s) => s.startsWith(name + " ")) || "");
  assert.ok(dir("script-src").includes("https://accounts.google.com/gsi/client"));
  assert.ok(!dir("script-src").includes("'unsafe-inline'"));
  assert.ok(!dir("script-src").includes("'unsafe-eval'"));
  assert.ok(dir("frame-src").includes("https://accounts.google.com"), "GIS popup/iframe treba frame-src");
  assert.ok(!/https:\/\/\*\.google\.com/.test(dir("connect-src")), "connect-src bez wildcarda *.google.com");
  assert.ok(dir("connect-src").includes("https://www.googleapis.com"));
  assert.ok(!csp.includes("cloudflareinsights"));
  assert.ok(!html.includes("cloudflareinsights"));
});

test("pages.yml: cloud-config.js se generira iz repo varijable, bez secreta i bez beacona u aplikaciji", () => {
  const wfPath = path.join(ROOT, ".github", "workflows", "pages.yml");
  if (!fs.existsSync(wfPath)) return;
  const wf = fs.readFileSync(wfPath, "utf8");
  assert.ok(wf.includes("vars.GOOGLE_CLIENT_ID"), "Client ID dolazi iz repo varijable");
  assert.ok(wf.includes("CLOUDFLARE_ACCOUNT_ID: ${{ vars.CLOUDFLARE_ACCOUNT_ID }}"), "ID računa dolazi samo iz repo varijable");
  assert.ok(!/secrets\.GOOGLE_CLIENT_SECRET|client_secret/i.test(wf), "client secret ne postoji");
  assert.ok(wf.includes("cloud-config.js"));
  assert.ok(/GOOGLE_CLIENT_ID[^\n]*\n[\s\S]*apps\\\.googleusercontent\\\.com/.test(wf), "format Client ID-a se validira u buildu");
  assert.ok(wf.includes("_pages/app/cloud-config.js"), "cloud-config.js ide samo uz aplikaciju");
  assert.ok(wf.includes("_pages/demo/index.html"), "Stari /demo/ mora ostati kao redirect na /app/");
  assert.ok(wf.includes("_pages/demo/sw.js") && wf.includes("self.registration.unregister()"), "Stari /demo/ service worker se mora sam odjaviti");
});

test("feat/autor: aplikacija, licenca, landing i docs sadrze diskretan potpis autora", () => {
  const html = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
  assert.ok(html.includes('<p class="home-about">'), "Nedostaje .home-about u www/index.html");
  assert.ok(html.includes('href="https://github.com/moje-rute-app/moje-rute"'), "Nedostaje link na repo u .home-about");
  assert.ok(html.includes('href="https://www.linkedin.com/in/igor-m-233625a/"'), "Nedostaje LinkedIn link u .home-about");
  assert.ok(html.includes("Igor Mihevc"), "Nedostaje ime autora");

  const lic = fs.readFileSync(path.join(ROOT, "LICENSE"), "utf8");
  assert.ok(lic.includes("Copyright (c) 2026 Igor Mihevc and Moje Rute contributors"), "LICENSE mora imati azurirani copyright");

  const readme = fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
  assert.ok(readme.includes("https://github.com/igormihevc"), "README.md mora imati GitHub link autora");

  const sitePath = path.join(ROOT, "site", "index.html");
  if (fs.existsSync(sitePath)) {
    const siteHtml = fs.readFileSync(sitePath, "utf8");
    const ghLinks = siteHtml.match(/https:\/\/github\.com\/[^\s"'<>)]+/g) || [];
    assert.ok(
      ghLinks.every((u) => u.startsWith("https://github.com/moje-rute-app/moje-rute") || u === "https://github.com/igormihevc"),
      "Landing ne smije sadrzavati zastarjeli GitHub profil"
    );
    assert.ok(siteHtml.includes('href="https://github.com/igormihevc"'), "Landing footer mora imati GitHub link autora");
    assert.ok(siteHtml.includes('href="https://www.linkedin.com/in/igor-m-233625a/"'), "Landing footer mora imati LinkedIn link autora");
  }
  const mkPath = path.join(ROOT, "mkdocs.yml");
  if (fs.existsSync(mkPath)) {
    const mk = fs.readFileSync(mkPath, "utf8");
    assert.ok(mk.includes('copyright: "Moje Rute · MIT · Igor Mihevc"'), "mkdocs.yml mora imati copyright");
  }
});

test("demo izolacija: demo i vlastite rute se nikad ne miješaju, ?demo=1 ne čita i ne piše korisnikove podatke", async () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="toggleDemoHideBtn"') && html.includes("Otvori aplikaciju"), "Gumb u demou vodi na aplikaciju");
  assert.ok(!html.includes("Ukloni demo ture") && !script.includes("undoHideDemoBtn"), "Nema više ručnog miješanja demo i vlastitih ruta");
  assert.ok(!script.includes("HIDE_DEMO"), "HIDE_DEMO (miješanje) mora nestati");
  assert.ok(script.includes("const DEMO_ONLY = WANT_DEMO;"), "Nedostaje DEMO_ONLY");
  assert.ok(script.includes("if (!DEMO_ONLY) locateDevice(true);"), "Demo ne smije sam centrirati kartu na uređaj");
  assert.ok(script.includes("if (DEMO_ONLY || restoringViewport || liveNav.active) return;"), "Demo ne smije pisati spremljeni pogled");
  assert.ok(script.includes("if (!DEMO_ONLY) try {\n      const rawVp"), "Demo ne smije čitati spremljeni pogled");
  assert.ok(script.includes("if (!session || DEMO_ONLY) return;"), "Demo ne smije sinkronizirati Google Drive");
  assert.ok(script.includes('box.style.display = (!HAS_LIVE && !DEMO_ONLY) ? "flex" : "none";'), "Google Drive okvir skriven u demou");

  // applyMergedTracks: demo baza samo dok nema vlastitih ruta; u ?demo=1 nikad vlastite.
  const iAm = script.indexOf("function applyMergedTracks()");
  const iAmEnd = script.indexOf("function decodePolyline(", iAm);
  const demoTrack = { id: "demo_1", n: "Demo 1", c: "hike", d: "2026-01-01", t: "10:00", p: "_p~iF~ps|U_ulLnnqC" };
  const myTrack = { id: "idb_1", n: "Moja ruta", c: "hike", d: "2026-12-12", t: "09:00", p: "_p~iF~ps|U_ulLnnqC", local: true };
  const mkCtx = (o) => {
    const ctx = {
      HAS_LIVE: false, IS_DEMO_MODE: true, DEMO_ONLY: false,
      BASE_DATA: { summary: {}, gear: [], tracks: [demoTrack], planned: [] },
      LOCAL_ROUTES: [], TRACKS: [], PLANNED: [], GEAR: [], SEA_TILES: [], DATA: {},
      COMPLETED_CAT_KEYS: ["bike_road", "bike_gravel", "bike_mtb", "bike_ride", "hike", "walk"],
      Set, normalizeCategory: (c) => ({ c, cm: 0 }), rebuildTrackIndex: () => {}, syncDemoBanner: () => {},
      ...o,
    };
    vm.createContext(ctx);
    vm.runInContext(script.slice(iAm, iAmEnd), ctx);
    ctx.applyMergedTracks();
    return Array.from(ctx.TRACKS, (t) => t.id);
  };
  assert.deepEqual(mkCtx({}), ["demo_1"], "bez vlastitih ruta: demo");
  assert.deepEqual(mkCtx({ LOCAL_ROUTES: [myTrack] }), ["idb_1"], "s vlastitim rutama: samo vlastite");
  assert.deepEqual(mkCtx({ DEMO_ONLY: true }), ["demo_1"], "?demo=1: samo demo");
  assert.deepEqual(mkCtx({ IS_DEMO_MODE: false, BASE_DATA: { tracks: [{ ...demoTrack, id: "live_1" }], planned: [] }, LOCAL_ROUTES: [myTrack] }).sort(), ["idb_1", "live_1"], "self-hosted: live + lokalne kao prije");

  // MojeRuteDB u ?demo=1 ne otvara IndexedDB uopće.
  const iDb = script.indexOf("const MojeRuteDB = (() => {");
  const iDbEnd = script.indexOf("function encodePolyline(", iDb);
  let opened = 0;
  const dbCtx = { DEMO_ONLY: true, Promise, Error, Array, indexedDB: { open() { opened++; throw new Error("ne smije se otvoriti"); } } };
  vm.createContext(dbCtx);
  vm.runInContext(`${script.slice(iDb, iDbEnd)}\nthis.DB = MojeRuteDB;`, dbCtx);
  assert.deepEqual(Array.from(await dbCtx.DB.getAll()), []);
  await assert.rejects(dbCtx.DB.putMany([myTrack]));
  await assert.rejects(dbCtx.DB.remove("idb_1"));
  await assert.rejects(dbCtx.DB.clearAll());
  assert.equal(opened, 0, "demo ne smije otvoriti korisnikovu IndexedDB bazu");
});

test("nova klasifikacija biciklizma: normalizeCategory, vault migracija, commute mjesta i filter", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(script.includes("function normalizeCategory("), "Nedostaje normalizeCategory u app.js");
  assert.ok(script.includes("function computeCommuteFlag("), "Nedostaje computeCommuteFlag u app.js");
  assert.ok(html.includes("Bez vožnji na posao"), "Filter treba nositi naziv 'Bez vožnji na posao'");

  const iNorm = script.indexOf("function normalizeCategory(");
  const iParse = script.indexOf("function sanitizeImportedTrack(", iNorm);
  const iMergeEnd = script.indexOf("async function parseAnyRouteFile(", iParse);
  assert.ok(iNorm !== -1 && iParse !== -1 && iMergeEnd !== -1);

  const ctx = {
    Math,
    Date,
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(iNorm, iMergeEnd), ctx);

  assert.deepEqual({ ...ctx.normalizeCategory("bike_commute", "cycling") }, { c: "bike_ride", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_commute", "road_biking") }, { c: "bike_road", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_commute", "cycling", 1) }, { c: "bike_ride", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_commute", "cycling", 1, "manual") }, { c: "bike_ride", cm: 1, cm_src: "manual" });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_mtb", "cycling") }, { c: "bike_ride", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_mtb", "road_biking") }, { c: "bike_road", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_mtb", "gravel_cycling") }, { c: "bike_gravel", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_mtb", "cyclocross") }, { c: "bike_gravel", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_mtb", "mountain_biking") }, { c: "bike_mtb", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_mtb", "") }, { c: "bike_mtb", cm: 0 });
  assert.deepEqual({ ...ctx.normalizeCategory("bike_road", "cycling") }, { c: "bike_road", cm: 0 });

  const legacyRemote = [
    { id: "v1", p: "_p~iF~ps|U_ulLnnqC", n: "Stari commute", c: "bike_commute", ty: "cycling", km: 6, updated_at: "2026-12-01T10:00:00Z" },
    { id: "v2", p: "_p~iF~ps|U_ulLnnqC", n: "Stari road", c: "bike_mtb", ty: "road_biking", km: 55, updated_at: "2026-12-01T10:00:00Z" },
    { id: "v3", p: "_p~iF~ps|U_ulLnnqC", n: "Stari gravel", c: "bike_mtb", ty: "gravel_cycling", km: 40, updated_at: "2026-12-01T10:00:00Z" },
    { id: "v4", p: "_p~iF~ps|U_ulLnnqC", n: "Migriran d7c357a", c: "bike_ride", ty: "cycling", cm: 1, km: 5, updated_at: "2026-12-01T10:00:00Z" },
    { id: "v5", p: "_p~iF~ps|U_ulLnnqC", n: "Rucni commute", c: "bike_ride", ty: "cycling", cm: 1, cm_src: "manual", km: 5, updated_at: "2026-12-01T10:00:00Z" },
  ];
  const merged = ctx.mergeRouteVaultState([], legacyRemote, []);
  assert.equal(merged.activeRoutes.length, 5);
  const byId = Object.fromEntries(merged.activeRoutes.map((r) => [r.id, r]));
  assert.equal(byId.v1.c, "bike_ride");
  assert.equal(byId.v1.cm, undefined);
  assert.equal(byId.v2.c, "bike_road");
  assert.equal(byId.v3.c, "bike_gravel");
  assert.equal(byId.v4.cm, undefined);
  assert.equal(byId.v5.cm, 1);
  assert.equal(byId.v5.cm_src, "manual");

  const places = [
    { name: "Kuća", lat: 45.8, lon: 15.9, radius_m: 300 },
    { name: "Posao", lat: 45.82, lon: 15.95, radius_m: 300 },
  ];
  assert.equal(ctx.computeCommuteFlag([[45.8005, 15.9005], [45.8205, 15.9505]], [], null), 0);
  assert.equal(ctx.computeCommuteFlag([[45.8005, 15.9005], [45.8205, 15.9505]], places, null), 1);
  assert.equal(ctx.computeCommuteFlag([[45.8005, 15.9005], [45.8205, 15.9505]], places, 0), 0);

  // K1 u pregledniku: commute_places su automatski i privacy zone
  const effZones = ctx.getEffectiveBrowserPrivacyZones([], places);
  assert.equal(effZones.length, 2);
  const trimmed = ctx.trimPointsWithPrivacyZones(
    [[45.8001, 15.9001], [45.8100, 15.9250], [45.8120, 15.9300], [45.8201, 15.9501]],
    effZones
  );
  assert.deepEqual(trimmed.map(p => [...p]), [[45.8100, 15.9250], [45.8120, 15.9300]]);
});

test("A1: lokalno uređivanje sprema u IndexedDB bez /api/update-activity, demo ruta blokira Uredi", async () => {
  const stores = new Map();
  const makeReq = (fn) => {
    const req = { onsuccess: null, onerror: null, result: undefined, error: null };
    queueMicrotask(() => {
      try { req.result = fn(); if (req.onsuccess) req.onsuccess(); }
      catch (e) { req.error = e; if (req.onerror) req.onerror(); }
    });
    return req;
  };
  const fakeIndexedDb = {
    open(name) {
      return makeReq(() => {
        if (!stores.has(name)) stores.set(name, new Map());
        const storeNames = new Set();
        return {
          objectStoreNames: { contains: (s) => storeNames.has(s) },
          createObjectStore: (s) => { storeNames.add(s); },
          transaction() {
            const data = stores.get(name);
            const tx = {
              oncomplete: null, onerror: null, error: null,
              objectStore: () => ({
                put: (item) => makeReq(() => { data.set(item.id, structuredClone(item)); return item.id; }),
                getAll: () => makeReq(() => Array.from(data.values()).map((x) => structuredClone(x))),
              }),
            };
            setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 5);
            return tx;
          },
          close() {},
        };
      });
    },
  };
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("function buildEditedLocalTrack("), "Nedostaje buildEditedLocalTrack u app.js");
  assert.ok(script.includes("function isDemoTrack("), "Nedostaje isDemoTrack u app.js");
  assert.ok(script.includes("Demo rute se ne mogu uređivati"), "Nedostaje poruka za demo rute");

  const dbStart = script.indexOf("const MojeRuteDB = (() => {");
  const dbEnd = script.indexOf("})();", dbStart) + 5;
  const mapStart = script.indexOf("function mapSportToCat(");
  const mapEnd = script.indexOf("function finalizeParsedRoute(", mapStart);
  const normStart = script.indexOf("function normalizeCategory(");
  const normEnd = script.indexOf("function getEffectiveBrowserPrivacyZones(", normStart);
  const editStart = script.indexOf("function isDemoTrack(");
  const editEnd = script.indexOf('document.getElementById("editTrackBtn").onclick', editStart);

  const ctx = { indexedDB: fakeIndexedDb, Promise, Error, Date, String, Number, Boolean, Math, Array, HAS_LIVE: false, IS_DEMO_MODE: true };
  vm.createContext(ctx);
  vm.runInContext(
    `${script.slice(dbStart, dbEnd)}\n${script.slice(mapStart, mapEnd)}\n${script.slice(normStart, normEnd)}\n${script.slice(editStart, editEnd)}\nthis.__MojeRuteDB = MojeRuteDB;`,
    ctx
  );

  assert.equal(ctx.isDemoTrack({ id: "demo_hike_1", local: false }), true);
  assert.equal(ctx.isDemoTrack({ id: "idb_x", local: true }), false);

  const orig = {
    id: "idb_x",
    n: "03_02_22",
    c: "hike",
    ty: "hiking",
    km: 4.5,
    spd: 4.2,
    p: "_p~iF~ps|U_ulLnnqC",
    updated_at: "2026-12-01T10:00:00.000Z",
    local: true,
  };
  await ctx.__MojeRuteDB.putMany([orig]);
  const updated = ctx.buildEditedLocalTrack(orig, { name: "Izlet na Belige", activityType: "walking", cm: 1 });
  assert.equal(updated.n, "Izlet na Belige");
  assert.equal(updated.ty, "walking");
  assert.equal(updated.c, "walk");
  assert.equal(updated.cm, 1);
  assert.equal(updated.cm_src, "manual");
  assert.ok(updated.updated_at > orig.updated_at);
  await ctx.__MojeRuteDB.putMany([updated]);
  const stored = await ctx.__MojeRuteDB.getAll();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].n, "Izlet na Belige");
  assert.equal(stored[0].c, "walk");

  const editHandlerStart = script.indexOf("editSaveBtn.onclick = async () => {");
  const editHandlerEnd = script.indexOf("const resp = await apiFetch(\"/api/update-activity\"", editHandlerStart);
  assert.ok(script.slice(editHandlerStart, editHandlerEnd).includes("if (isLocalTarget)"), "Lokalna grana mora biti prije /api/update-activity");
});

test("A2: readJsonSafe za HTML 404/405 i 502 daje čitljivu poruku bez Unexpected token", async () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("async function readJsonSafe("), "Nedostaje readJsonSafe u app.js");
  const i0 = script.indexOf("async function readJsonSafe(");
  const i1 = script.indexOf("function presentServerUploadOutcome(", i0);
  const ctx = { Error, JSON, String };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  await assert.rejects(
    () => ctx.readJsonSafe({ status: 405, headers: { get: () => "text/html; charset=utf-8" }, text: async () => "<html>405</html>" }),
    /vlastiti poslužitelj \(self-hosted\)/
  );
  await assert.rejects(
    () => ctx.readJsonSafe({ status: 404, headers: { get: () => "text/html" }, text: async () => "<html>404</html>" }),
    /vlastiti poslužitelj \(self-hosted\)/
  );
  await assert.rejects(
    () => ctx.readJsonSafe({ status: 502, headers: { get: () => "text/html" }, text: async () => "<html>502</html>" }),
    /Poslužitelj je vratio neočekivan odgovor \(HTTP 502\)/
  );
  const okObj = await ctx.readJsonSafe({ status: 200, headers: { get: () => "application/json" }, text: async () => '{"ok":true}' });
  assert.deepEqual(okObj, { ok: true });
});

test("A3: visina 0 uz ele>50 ne stvara lažni uspon, a sve ele=0 daje prazan profil", () => {
  const { script } = extractInlineAppScript();
  const extractFn = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };
  const decodeFn = extractFn("function decodePolyline(", "function fmtDur(");
  const encFn = extractFn("function encodePolyline(", "function parseGpxText(");
  const privFn = extractFn("function getEffectiveBrowserPrivacyZones(", "function sanitizeImportedTrack(");
  const ctx = { Math, Date, Number, Array, Set, String };
  vm.createContext(ctx);
  vm.runInContext(`${decodeFn}\n${encFn}\n${privFn}`, ctx);

  const pts = Array.from({ length: 10 }, (_, i) => [45.5 + i * 0.001, 17.5 + i * 0.001]);
  const elesWithZeros = [400, 410, 0, 425, 440, 0, 455, 465, 475, 480];
  const times = pts.map((_, i) => 1733800000000 + i * 60000);
  const t1 = ctx.finalizeParsedRoute({ name: "Pusina", pts, eles: elesWithZeros, hrs: [], times, sportRaw: "hiking", srcName: "test.gpx", targetMode: "completed" });
  assert.ok(t1.ele < 100, `Očekivan uspon < 100 m, dobiveno ${t1.ele}`);
  assert.ok(t1.mine >= 400, `Očekivan mine >= 400 m, dobiveno ${t1.mine}`);

  const t2 = ctx.finalizeParsedRoute({ name: "Ravan", pts, eles: new Array(10).fill(0), hrs: [], times, sportRaw: "hiking", srcName: "zero.gpx", targetMode: "completed" });
  assert.equal(t2.ele, 0);
  assert.equal(t2.ep, undefined);
  assert.equal(t2.mine, undefined);
  assert.ok(script.includes("Datoteka nema podatke o visini"), "Nedostaje poruka za praznu visinu");
});

test("A4: bez poslužitelja openUploadModal('server_planned') bira idb_planned i skriva Sync Connect", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function syncUploadTargetUi(");
  const i1 = script.indexOf("function setUploadFiles(", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "Nedostaje syncUploadTargetUi / openUploadModal");

  const serverOpt = { value: "server_planned", disabled: false, textContent: "Poslužitelj (/api/upload-planned) — Planirana + Garmin Connect" };
  const targetSel = {
    value: "idb_completed",
    options: [
      { value: "idb_completed", disabled: false, textContent: "Lokalno" },
      { value: "idb_planned", disabled: false, textContent: "Lokalno planirano" },
      serverOpt,
    ],
    addEventListener() {},
  };
  const garminRow = { style: { display: "flex" } };
  const statusEl = { textContent: "x" };
  const modalEl = { classList: { add() {} } };
  const syncGarminBtn = { style: { display: "" } };
  const syncLatestBtn = { style: { display: "" } };
  const fakeDoc = {
    getElementById(id) {
      if (id === "syncGarminBtn") return syncGarminBtn;
      if (id === "syncLatestBtn") return syncLatestBtn;
      return null;
    },
  };
  const ctx = {
    serverApiAvailable: false,
    DEMO_ONLY: false,
    uploadTargetSel: targetSel,
    uploadGarminRow: garminRow,
    uploadStatus: statusEl,
    uploadModal: modalEl,
    document: fakeDoc,
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  ctx.openUploadModal("server_planned");
  assert.equal(targetSel.value, "idb_planned");
  assert.equal(serverOpt.disabled, true);
  assert.equal(serverOpt.hidden, true, "bez poslužitelja opcija s Garmin Connectom se ne prikazuje");
  assert.equal(garminRow.style.display, "none");
  assert.ok(script.includes('getElementById("syncGarminBtn")'), "renderHomeSourceCard mora sakriti syncGarminBtn");
});

test("B1: ?app=1 gasi demo mode i pamti moje_rute_mode, a ?demo=1 zadržava demo", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("WANT_APP"), "Nedostaje WANT_APP u app.js");
  assert.ok(script.includes("moje_rute_mode"), "Nedostaje moje_rute_mode u app.js");

  const i0 = script.indexOf("const LIVE_DATA = window.GARMIN_MAP_DATA;");
  const i1 = script.indexOf("function syncDemoBanner()", i0);
  assert.ok(i0 !== -1 && i1 !== -1);
  const block = script.slice(i0, i1);

  const runMode = (search, initialMode = null) => {
    const ls = new Map();
    if (initialMode) ls.set("moje_rute_mode", initialMode);
    const ctx = {
      window: {
        GARMIN_MAP_DATA: null,
        GARMIN_MAP_DEMO_DATA: { summary: {}, gear: [], tracks: [{ id: "demo_1" }], planned: [] },
      },
      location: { search },
      URLSearchParams,
      localStorage: {
        getItem: (k) => (ls.has(k) ? ls.get(k) : null),
        setItem: (k, v) => ls.set(k, String(v)),
      },
    };
    vm.createContext(ctx);
    vm.runInContext(`${block}\nthis.__res = { IS_DEMO_MODE, WANT_APP, WANT_DEMO, baseLen: (BASE_DATA.tracks || []).length, mode: localStorage.getItem("moje_rute_mode") };`, ctx);
    return ctx.__res;
  };

  const rApp = runMode("?app=1");
  assert.equal(rApp.IS_DEMO_MODE, false);
  assert.equal(rApp.baseLen, 0);
  assert.equal(rApp.mode, "app");

  const rRemembered = runMode("", "app");
  assert.equal(rRemembered.IS_DEMO_MODE, false);
  assert.equal(rRemembered.baseLen, 0);

  const rDemo = runMode("?demo=1", "app");
  assert.equal(rDemo.IS_DEMO_MODE, true);
  assert.equal(rDemo.baseLen, 1);
  assert.equal(rDemo.mode, "app");

  const rBoth = runMode("?app=1&demo=1");
  assert.equal(rBoth.IS_DEMO_MODE, true);
});

test("B1/B2: prazno stanje bez NaN/Infinity, manifest start_url ./?app=1 i landing linkovi", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("Još nemaš ruta"), "Nedostaje prazno stanje u Pregledu");
  assert.ok(script.includes("Google Drive povezan (lokalni prikaz)"), "Nedostaje one-click reauth traka");

  const man = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "manifest.webmanifest"), "utf8"));
  assert.equal(man.start_url, "./?app=1");
  assert.equal(man.id, "./");

  const sitePath = path.join(ROOT, "site", "index.html");
  if (fs.existsSync(sitePath)) {
    const siteHtml = fs.readFileSync(sitePath, "utf8");
    assert.ok(siteHtml.includes('href="./app/?app=1"'), "Landing mora imati ./app/?app=1");
    assert.ok(siteHtml.includes('href="./app/?demo=1"'), "Landing mora zadržati ./app/?demo=1");
  }
});

test("backlog: deklinacija ruta, min/max timestamp trajanje, pace bez 0 km/h, Kat samo za bike, ?app=1 bez gumba i SW cache guard", () => {
  const { script } = extractInlineAppScript();
  const swCode = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");

  assert.ok(script.includes("function fmtRuteWord("), "Nedostaje helper fmtRuteWord");
  const fnMatch = script.match(/function fmtRuteWord\(n\)\s*\{[\s\S]*?\n\s*\}/);
  assert.ok(fnMatch, "Ne mogu izdvojiti fmtRuteWord");
  const ctx = { APP_LANG: "hr" };
  vm.createContext(ctx);
  vm.runInContext(`${fnMatch[0]}\nthis.fmt = fmtRuteWord;`, ctx);
  assert.equal(ctx.fmt(1), "ruta");
  assert.equal(ctx.fmt(2), "rute");
  assert.equal(ctx.fmt(3), "rute");
  assert.equal(ctx.fmt(4), "rute");
  assert.equal(ctx.fmt(5), "ruta");
  assert.equal(ctx.fmt(11), "ruta");
  assert.equal(ctx.fmt(12), "ruta");
  assert.equal(ctx.fmt(21), "ruta");
  assert.equal(ctx.fmt(22), "rute");
  assert.equal(ctx.fmt(25), "ruta");

  assert.ok(/if \(DEMO_ONLY\) \{\s*demoToggleBtn\.style\.display = "block";/.test(script), "Gumb Otvori aplikaciju smije biti vidljiv samo u ?demo=1");
  assert.ok(script.includes("moje_rute_sw_cache"), "SW obavijest mora pamtiti zadnji viđeni CACHE_NAME");
  assert.ok(swCode.includes("removedOldAppCache"), "sw.js smije slati SW_UPDATED samo kad je obrisan stari cache");
  assert.ok(!script.includes("Tempo (${t.spd} km/h)"), "Detalji ne smiju prikazivati Tempo (0 km/h) bez trajanja");
  assert.ok(script.includes("showClimbCat"), "Kat. 1-4 oznake smiju se prikazivati samo za biciklističke rute");
  assert.ok(script.includes("isBikeEditType"), "Checkbox Vožnja na posao smije se prikazivati samo za biciklističke rute");
  assert.ok(script.includes("computeTracksDateRange"), "statsSub mora računati min/max datum iz TRACKS");
});

test("PWA instalacija: beforeinstallprompt prikazuje gumb Instaliraj, klik poziva prompt() i skriva gumb", async () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="installBtn"'), "Nedostaje #installBtn u www/index.html");
  const start = script.indexOf("let deferredPrompt = null;");
  const end = script.indexOf('if ("serviceWorker" in navigator)', start);
  assert.ok(start !== -1 && end > start, "Ne mogu izdvojiti PWA install blok iz app.js");

  const listeners = {};
  const installBtn = { style: { display: "none" }, onclick: null };
  const ctx = {
    document: { getElementById: (id) => (id === "installBtn" ? installBtn : null) },
    window: { addEventListener: (ev, fn) => { listeners[ev] = fn; } },
    Promise
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(start, end), ctx);

  let prevented = false, prompted = false;
  listeners.beforeinstallprompt({
    preventDefault: () => { prevented = true; },
    prompt: () => { prompted = true; },
    userChoice: Promise.resolve({ outcome: "accepted" })
  });
  assert.equal(prevented, true);
  assert.equal(installBtn.style.display, "inline-flex");

  await installBtn.onclick();
  assert.equal(prompted, true);
  assert.equal(installBtn.style.display, "none");

  installBtn.style.display = "inline-flex";
  listeners.appinstalled();
  assert.equal(installBtn.style.display, "none");
});

test("fix/backlog-2: GPX tip aktivnosti, privacy zone za cijelu rutu i retroaktivno rezanje, nginx ^~ /api/", () => {
  const { html, script } = extractInlineAppScript();

  const dStart = script.indexOf("function detectUploadTypeFromXml(");
  const dEnd = script.indexOf("let uploadTypeUserChanged =", dStart);
  assert.ok(dStart !== -1 && dEnd > dStart, "Ne mogu izdvojiti detectUploadTypeFromXml");
  const ctx = { APP_LANG: "hr" };
  vm.createContext(ctx);
  vm.runInContext(`${script.slice(dStart, dEnd)}\nthis.detect = detectUploadTypeFromXml;`, ctx);
  const mkDoc = (typeTxt, hasTime = true) => ({
    querySelector: (sel) => {
      if (sel.includes("type") || sel.includes("keywords")) return typeTxt ? { textContent: typeTxt } : null;
      if (sel.includes("time")) return hasTime ? { textContent: "2026-10-01T10:00:00Z" } : null;
      return null;
    }
  });
  assert.equal(ctx.detect(mkDoc("cycling"), ".gpx"), "mountain_biking");
  assert.equal(ctx.detect(mkDoc("road_biking"), ".gpx"), "road_biking");
  assert.equal(ctx.detect(mkDoc("gravel"), ".gpx"), "gravel_cycling");
  assert.equal(ctx.detect(mkDoc("hiking"), ".gpx"), "hiking");
  assert.equal(ctx.detect(mkDoc("walking"), ".gpx"), "walking");
  assert.equal(ctx.detect(mkDoc("", true), ".gpx"), null);
  assert.equal(ctx.detect(mkDoc("", false), ".gpx"), "hiking");

  const trimStart = script.indexOf("function trimPointsWithPrivacyZones(");
  const trimEnd = script.indexOf("function computeCommuteFlag(", trimStart);
  assert.ok(trimStart !== -1 && trimEnd > trimStart, "Ne mogu izdvojiti trimPointsWithPrivacyZones");
  const pCtx = { Math, Array, Number };
  vm.createContext(pCtx);
  vm.runInContext(`${script.slice(trimStart, trimEnd)}\nthis.trim = trimPointsWithPrivacyZones;`, pCtx);
  const inside = [[45.8000, 15.9000], [45.8005, 15.9005], [45.8010, 15.9010]];
  const res = pCtx.trim(inside, [{ lat: 45.8005, lon: 15.9005, radius_m: 500 }]);
  assert.equal(res.length, 0, "Ako je cijela ruta unutar privacy zone, mora vratiti prazan niz");

  assert.ok(script.includes("function applyPrivacyZonesToLocalRoutes("), "Nedostaje applyPrivacyZonesToLocalRoutes");
  assert.ok(html.includes('id="applyPrivacyLocalBtn"'), "Nedostaje gumb applyPrivacyLocalBtn");
  assert.ok(html.includes('id="uploadDateRow"'), "Nedostaje opcionalno polje datuma za GPX bez vremena");

  for (const conf of ["nginx_rute.conf", "nginx_docker.conf"]) {
    const txt = fs.readFileSync(path.join(ROOT, "deploy", conf), "utf8");
    assert.ok(txt.includes("location ^~ /api/"), `${conf} mora koristiti location ^~ /api/`);
  }
});

test("fix/privacy-drive-ui: sanitizeImportedTrack i Drive merge cuvaju p === '', segmentirani p i privacy modal", () => {
  const { html, script } = extractInlineAppScript();

  const normStart = script.indexOf("function normalizeCategory(");
  const sanStart = script.indexOf("function sanitizeImportedTrack(");
  const sanEnd = script.indexOf("function mergeRouteVaultState(", sanStart);
  const mergeEnd = script.indexOf("function canPushRouteVault(", sanEnd);
  assert.ok(normStart !== -1 && sanStart !== -1 && sanEnd !== -1 && mergeEnd !== -1, "Ne mogu izdvojiti sanitize/merge blok");

  const ctx = {
    HAS_LIVE: false,
    IS_DEMO_MODE: false,
    Math, Array, Number, String, Boolean, Date, Map, Set, JSON,
    encodeURIComponent,
    normalizeCategory: null,
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${script.slice(normStart, script.indexOf("function getEffectiveBrowserPrivacyZones(", normStart))}\n${script.slice(sanStart, mergeEnd)}\nthis.san = sanitizeImportedTrack; this.merge = mergeRouteVaultState;`,
    ctx
  );

  const emptyRoute = ctx.san({
    id: "idb_in_zone",
    n: "Kratka u zoni",
    c: "hike",
    ty: "hiking",
    km: 0.46,
    dur: 320,
    ele: 12,
    p: "",
    d: "2026-12-12",
    updated_at: "2026-12-12T18:00:00.000Z"
  });
  assert.ok(emptyRoute, "sanitizeImportedTrack ne smije odbaciti rutu s p === ''");
  assert.equal(emptyRoute.p, "");
  assert.equal(emptyRoute.km, 0.46);

  const merged = ctx.merge(
    [emptyRoute],
    [{
      id: "idb_in_zone",
      n: "Kratka u zoni",
      c: "hike",
      ty: "hiking",
      km: 0.46,
      p: "_p~iF~ps|U_ulLnnqC",
      d: "2026-12-12",
      updated_at: "2026-12-12T17:00:00.000Z"
    }],
    []
  );
  assert.equal(merged.activeRoutes.length, 1);
  assert.equal(merged.activeRoutes[0].p, "", "Novija lokalna verzija s p === '' mora pobijediti stariju Drive verziju");

  const applyStart = script.indexOf("function trimPolylineWithZones(");
  const applyEnd = script.indexOf("function computeCommuteFlag(", applyStart);
  assert.ok(applyStart !== -1 && applyEnd > applyStart);
  assert.ok(script.slice(applyStart, applyEnd).includes("Array.isArray(poly)"), "trimPolylineWithZones mora podrzavati niz segmenata");
  assert.ok(script.includes("trimPolylineWithZones(san.p, zones)"), "JSON uvoz mora primjenjivati privacy zone");

  assert.ok(html.includes('id="privacyModal"'), "Nedostaje #privacyModal u www/index.html");
  assert.ok(html.includes('id="openPrivacyModalBtn"'), "Nedostaje #openPrivacyModalBtn u www/index.html");
  assert.ok(script.includes("function renderPrivacyModal("), "Nedostaje renderPrivacyModal u app.js");
});

test("feat/primjeri-zip: staticni primjeri.zip, gumbi za ucitavanje i KML naziv bez ekstenzije", () => {
  const { html, script } = extractInlineAppScript();
  const zipPath = path.join(ROOT, "www", "primjeri.zip");
  assert.ok(fs.existsSync(zipPath), "Nedostaje www/primjeri.zip");
  const stat = fs.statSync(zipPath);
  assert.ok(stat.size > 1000 && stat.size < 100000, "www/primjeri.zip mora biti kompaktan");

  assert.ok(html.includes('id="uploadSamplesStrip"'), "Nedostaje #uploadSamplesStrip u upload modalu");
  assert.ok(html.includes('href="./primjeri.zip"'), "Nedostaje link za preuzimanje primjeri.zip");
  assert.ok(script.includes("async function loadSampleZipPack("), "Nedostaje loadSampleZipPack u app.js");
  assert.ok(script.includes('id="loadSamplesHomeBtn"'), "Nedostaje #loadSamplesHomeBtn u praznom stanju");
  assert.ok(script.includes('.replace(/\\.(kml|kmz)$/i, "")'), "parseKmlText mora uklanjati .kml/.kmz ekstenziju");
  assert.ok(script.includes("detectUploadTypeFromXml(doc, extM[0])"), "ZIP petlja mora koristiti detectUploadTypeFromXml po datoteci");
  assert.ok(script.includes("stats.skipped = (stats.skipped || 0) + 1"), "ZIP petlja mora brojati preskočene datoteke");
  assert.ok(script.includes('doc.querySelector("metadata > time")'), "parseGpxText mora čitati fallback metadata > time");
  assert.ok(script.includes('fetch("./primjeri.zip", { cache: "no-cache" })'), "loadSampleZipPack mora koristiti cache: no-cache");
  const swCode = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");
  assert.ok(swCode.includes('url.pathname.endsWith("/primjeri.zip")'), "sw.js mora imati network-first za primjeri.zip");
});

test("feat/i18n-units-help: jedinice, automatski/ručni jezik i Help modal", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="unitsToggleBtn"'), "Nedostaje #unitsToggleBtn u www/index.html");
  assert.ok(html.includes('id="langToggleBtn"'), "Nedostaje #langToggleBtn u www/index.html");
  assert.ok(html.includes('id="helpBtn"'), "Nedostaje #helpBtn u www/index.html");
  assert.ok(html.includes('id="helpModal"'), "Nedostaje #helpModal u www/index.html");

  const extractBlock = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };

  const langBlock = extractBlock("function detectInitialLang(", "let APP_LANG");
  const ruteWordMatch = script.match(/function fmtRuteWord\(n\)\s*\{[\s\S]*?\n\s*\}/);
  assert.ok(ruteWordMatch, "Ne mogu izdvojiti fmtRuteWord");
  const unitBlock = extractBlock("function isImperial(", "function fmtDur(");
  const paceMatch = script.match(/function fmtPace\(km, sec\)\s*\{[\s\S]*?\n\s*\}/);
  assert.ok(paceMatch, "Ne mogu izdvojiti fmtPace");

  const ctx = { UNIT_MODE: "metric", APP_LANG: "hr", Math, Number, String };
  vm.createContext(ctx);
  vm.runInContext(
    `${langBlock}\n${ruteWordMatch[0]}\n${unitBlock}\n${paceMatch[0]}\n` +
      `this.detectInitialLang = detectInitialLang;\n` +
      `this.fmtRuteWord = fmtRuteWord;\n` +
      `this.fmtDist = fmtDist;\n` +
      `this.fmtEle = fmtEle;\n` +
      `this.fmtSpd = fmtSpd;\n` +
      `this.fmtTemp = fmtTemp;\n` +
      `this.fmtPace = fmtPace;`,
    ctx
  );

  assert.equal(ctx.detectInitialLang("en-US", null, null), "en");
  assert.equal(ctx.detectInitialLang("hr-HR", null, null), "hr");
  assert.equal(ctx.detectInitialLang("en-US", "hr", null), "hr");
  assert.equal(ctx.detectInitialLang("hr-HR", "hr", "en"), "en");

  ctx.UNIT_MODE = "imperial";
  assert.equal(ctx.fmtDist(10), "6.21 mi");
  assert.equal(ctx.fmtEle(100, true), "+328 ft");
  assert.equal(ctx.fmtSpd(20), "12.4 mph");
  assert.equal(ctx.fmtTemp(20), "68 °F");
  assert.ok(ctx.fmtPace(1, 300).endsWith("/mi"));

  ctx.APP_LANG = "en";
  assert.equal(ctx.fmtRuteWord(1), "route");
  assert.equal(ctx.fmtRuteWord(3), "routes");

  assert.ok(script.includes("function renderHelpModal("), "Nedostaje renderHelpModal u www/app.js");

  const sitePath = path.join(ROOT, "site", "index.html");
  if (fs.existsSync(sitePath)) {
    const siteHtml = fs.readFileSync(sitePath, "utf8");
    assert.ok(siteHtml.includes('id="siteLangBtn"'), "Nedostaje #siteLangBtn u site/index.html");
  }

  assert.ok(!/\bURL_PARAMS\b/.test(script), "Nedefinirana varijabla URL_PARAMS ne smije postojati u www/app.js");
  assert.ok(script.includes("applyAppLanguage(APP_LANG, false, false)"), "Inicijalni poziv applyAppLanguage ne smije spremati u localStorage");

  const initSlice = extractBlock("const _urlParams = new URLSearchParams", "function tr(");
  const runInit = (search, navLang, savedLang = null) => {
    const store = new Map();
    if (savedLang) store.set("moje_rute_lang", savedLang);
    const ic = {
      window: {},
      LIVE_DATA: null,
      HAS_LIVE: false,
      HAD_LIVE: false,
      location: { search },
      URLSearchParams,
      navigator: { language: navLang, languages: [navLang] },
      localStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v))
      }
    };
    vm.createContext(ic);
    vm.runInContext(`${initSlice}\nthis.APP_LANG = APP_LANG;`, ic);
    return { lang: ic.APP_LANG, saved: store.get("moje_rute_lang") || null };
  };

  assert.deepEqual(runInit("", "en-US"), { lang: "en", saved: null });
  assert.deepEqual(runInit("?app=1&lang=en", "hr-HR"), { lang: "en", saved: "en" });
  assert.deepEqual(runInit("", "hr-HR", "en"), { lang: "en", saved: "en" });
});

test("fix/i18n-2: guard za prijevode u index.html, fmtNum bez hardkodiranog hr-HR i site/index.html EN", () => {
  const { html, script } = extractInlineAppScript();

  assert.ok(!/toLocaleString\("hr-HR"\)/.test(script), "www/app.js ne smije imati hardkodirani toLocaleString('hr-HR'); koristi fmtNum()");
  assert.ok(script.includes("function fmtNum("), "Nedostaje fmtNum helper u www/app.js");
  assert.ok(script.includes("function fmtShortDistM("), "Nedostaje fmtShortDistM helper u www/app.js");
  assert.ok(script.includes("function fmtSourceLabel("), "Nedostaje fmtSourceLabel helper u www/app.js");

  const bodyOnly = html.slice(html.indexOf("<body>"), html.indexOf("</body>"));
  const bodyNoTags = bodyOnly
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<svg[\s\S]*?<\/svg>/g, "");
  const unannotatedTitles = [...bodyNoTags.matchAll(/<[^>]+title="([^"]*[čćžšđČĆŽŠĐ][^"]*)"[^>]*>/g)]
    .filter((m) => !m[0].includes("data-en-title="))
    .map((m) => m[1]);
  assert.deepEqual(unannotatedTitles, [], `Nepokrivene HR title oznake bez data-en-title: ${unannotatedTitles.join(", ")}`);

  const sitePath = path.join(ROOT, "site", "index.html");
  if (fs.existsSync(sitePath)) {
    const siteHtml = fs.readFileSync(sitePath, "utf8");
    assert.ok(siteHtml.includes('<link rel="canonical" href="https://mojerute.app/" />'), "site/index.html mora imati statični canonical");
    assert.ok(siteHtml.includes('hreflang="en" href="https://mojerute.app/en/"'), "site/index.html mora imati hreflang za /en/");
    const siteEnPath = path.join(ROOT, "site", "en", "index.html");
    assert.ok(fs.existsSync(siteEnPath), "Nedostaje statični site/en/index.html");
    const siteEnHtml = fs.readFileSync(siteEnPath, "utf8");
    assert.ok(siteEnHtml.includes('<html lang="en">'), "site/en/index.html mora imati lang='en'");
    assert.ok(siteEnHtml.includes("Three ways to use it"), "site/en/index.html mora imati EN prijevod za #nacini-rada");
    assert.ok(siteEnHtml.includes("Key app features"), "site/en/index.html mora imati EN prijevod za #mogucnosti");
    assert.match(siteEnHtml, /My Routes v\d+\.\d+\.\d+/, "site/en/index.html mora imati EN prijevod za footer");
  }

  assert.ok(script.includes("function updateSidebarModeCounts("), "Nedostaje updateSidebarModeCounts u www/app.js");
  assert.ok(script.includes('tr("na karti", "on map")'), "Oznake na karti moraju koristiti tr()");
  assert.ok(script.includes('tr("Dostupna je nova verzija, osvježi", "A new version is available, refresh")'), "SW toast mora koristiti tr()");
  assert.ok(!script.includes('uploadStatus.textContent = `Greška:'), "uploadStatus greška mora koristiti tr()");
  assert.ok(script.includes('more ${needNext === 1 ? "day" : "days"}'), "Eddington mora razlikovati 1 day vs days");
  assert.ok(script.includes('WebGL 3D view is not supported in this browser:'), "WebGL poruka mora biti prevedena na EN");
});

test("feat/strava-garmin-bulk-import: gzip, ugnijezdeni ZIP, Strava activities.csv i deduplikacija", async () => {
  const zlib = await import("node:zlib");
  const { script } = extractInlineAppScript();
  const extractBlock = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };

  assert.ok(script.includes("function parseStravaActivitiesCsv("), "Nedostaje parseStravaActivitiesCsv u www/app.js");
  assert.ok(script.includes("function gunzipBuffer("), "Nedostaje gunzipBuffer u www/app.js");
  assert.ok(script.includes("function buildRouteImportDedupKey("), "Nedostaje buildRouteImportDedupKey u www/app.js");
  assert.ok(script.includes("function filterDuplicateImportedRoutes("), "Nedostaje filterDuplicateImportedRoutes u www/app.js");

  const parserSlice = extractBlock("async function readStreamBounded(", "function normalizeCategory(");
  const helpersSlice = extractBlock("function finalizeParsedRoute(", "function parseFitBuffer(");
  const routesSlice = extractBlock("function mergeRouteVaultState(", "async function parseAnyRouteFile(");
  const parseSlice = extractBlock("async function parseAnyRouteFile(", "function applyMergedTracks(");

  // Minimal XML DOMParser mock for GPX in Node vm
  const mockDomParser = class {
    parseFromString(txt) {
      const tagText = (tag) => {
        const m = txt.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
        return m ? { textContent: m[1].trim() } : null;
      };
      const trkpts = [...txt.matchAll(/<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>([\s\S]*?)<\/trkpt>/gi)].map((m) => ({
        getAttribute: (k) => (k === "lat" ? m[1] : k === "lon" ? m[2] : null),
        getElementsByTagNameNS: () => [],
        querySelector: (sel) => {
          if (sel === "ele") { const e = m[3].match(/<ele>([^<]+)<\/ele>/i); return e ? { textContent: e[1] } : null; }
          if (sel === "time") { const t = m[3].match(/<time>([^<]+)<\/time>/i); return t ? { textContent: t[1] } : null; }
          return null;
        }
      }));
      return {
        documentElement: { getAttribute: () => "" },
        querySelector: (sel) => {
          if (sel.includes("trkpt")) return trkpts[0] || null;
          if (sel === "trk > name, rte > name") return tagText("name");
          if (sel === "trk > type, rte > type, type, metadata > keywords") return tagText("type");
          return null;
        },
        querySelectorAll: (sel) => (sel.includes("trkpt") ? trkpts : [])
      };
    }
  };

  const ctx = {
    Math, Number, String, Array, Object, Date, Map, Set, RegExp, Error, JSON, Promise,
    Uint8Array, Int32Array, DataView, ArrayBuffer, Blob, TextDecoder, TextEncoder,
    DecompressionStream,
    DOMParser: mockDomParser,
    detectUploadTypeFromXml: () => null,
    tr: (hr) => hr,
    APP_LANG: "hr",
    getEffectiveBrowserPrivacyZones: () => [],
    getEffectiveBrowserCommutePlaces: () => [],
    computeCommuteFlag: () => 0,
    trimPointsWithPrivacyZones: (pts) => pts,
    encodePolyline: () => "abc",
    decodePolyline: () => [[45.8, 15.9], [45.81, 15.91]],
    haversineKm: () => 1.5,
    mapSportToCat: (raw, km, spd, mode) => {
      if (mode === "planned") return { c: "planned", ty: "planned" };
      const r = String(raw || "").toLowerCase();
      if (r.includes("gravel")) return { c: "bike_gravel", ty: "gravel_cycling" };
      if (r.includes("road")) return { c: "bike_road", ty: "road_biking" };
      if (r.includes("mountain") || r.includes("mtb")) return { c: "bike_mtb", ty: "mountain_biking" };
      if (r.includes("hik")) return { c: "hike", ty: "hiking" };
      if (r.includes("walk")) return { c: "walk", ty: "walking" };
      return { c: "bike_ride", ty: "cycling" };
    },
    isGenericRouteName: () => false
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${parserSlice}\n${helpersSlice}\n${routesSlice}\n${parseSlice}\n` +
      `this.parseStravaActivitiesCsv = parseStravaActivitiesCsv;\n` +
      `this.parseAnyRouteFile = parseAnyRouteFile;\n` +
      `this.filterDuplicateImportedRoutes = filterDuplicateImportedRoutes;`,
    ctx
  );

  // Build minimal uncompressed (STORE) ZIP helper in Node
  const buildZip = (files) => {
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, "utf8");
      const dataBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0, 8); // STORE
      lfh.writeUInt32LE(dataBuf.length, 18);
      lfh.writeUInt32LE(dataBuf.length, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      chunks.push(lfh, nameBuf, dataBuf);

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0, 10);
      cd.writeUInt32LE(dataBuf.length, 20);
      cd.writeUInt32LE(dataBuf.length, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      central.push(cd, nameBuf);
      offset += 30 + nameBuf.length + dataBuf.length;
    }
    const cdBuf = Buffer.concat(central);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    const outBuf = Buffer.concat([...chunks, cdBuf, eocd]);
    return outBuf.buffer.slice(outBuf.byteOffset, outBuf.byteOffset + outBuf.byteLength);
  };

  const gpxSample = `<?xml version="1.0"?><gpx><trk><name>Raw ID Name</name><trkseg>` +
    `<trkpt lat="45.8000" lon="15.9000"><ele>120</ele><time>2026-05-01T08:00:00Z</time></trkpt>` +
    `<trkpt lat="45.8100" lon="15.9100"><ele>130</ele><time>2026-05-01T08:05:00Z</time></trkpt>` +
    `</trkseg></trk></gpx>`;
  const gpxGz = zlib.gzipSync(Buffer.from(gpxSample, "utf8"));
  const stravaCsv = `Activity ID,Activity Date,Activity Name,Activity Type,Activity Description,Elapsed Time,Distance,Commute,Activity Gear,Filename\n` +
    `12345,"May 1, 2026, 8:00:00 AM","Sljeme, vrh",Gravel Ride,"",300,1.5,true,"Gravel Bike",activities/12345.gpx.gz\n`;

  const stravaZipBuf = buildZip([
    { name: "activities.csv", data: stravaCsv },
    { name: "activities/12345.gpx.gz", data: gpxGz }
  ]);
  const stravaRoutes = await ctx.parseAnyRouteFile("export_strava.zip", stravaZipBuf, "", "", "completed", { stats: { skipped: 0 } });
  assert.equal(stravaRoutes.length, 1);
  assert.equal(stravaRoutes[0].n, "Sljeme, vrh");
  assert.equal(stravaRoutes[0].c, "bike_gravel");
  assert.equal(stravaRoutes[0].cm, 1);
  assert.equal(stravaRoutes[0].cm_src, "manual");
  assert.equal(stravaRoutes[0].g, "Gravel Bike");

  // Nested Garmin ZIP
  const innerZip = Buffer.from(buildZip([{ name: "garmin_inner.gpx", data: gpxSample }]));
  const outerGarminZip = buildZip([{ name: "DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip", data: innerZip }]);
  const garminRoutes = await ctx.parseAnyRouteFile("garmin_export.zip", outerGarminZip, "", "mountain_biking", "completed", { stats: { skipped: 0 } });
  assert.equal(garminRoutes.length, 1);
  assert.equal(garminRoutes[0].n, "Raw ID Name");

  // Deduplication
  const dedupRes = ctx.filterDuplicateImportedRoutes([stravaRoutes[0], { ...stravaRoutes[0], id: "idb_new_2" }], [stravaRoutes[0]]);
  assert.equal(dedupRes.unique.length, 0);
  assert.equal(dedupRes.duplicates, 2);
});

test("fix(import): P1-P5 (velike nebitne stavke, >25MB nested ZIP, FIT sport/sub_sport, email prefiks, budzet, syncToast)", async () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes("#syncToast button { pointer-events: auto; }"), "Nedostaje pointer-events: auto za #syncToast button");
  assert.ok(script.includes("const baseGear = useDemoBase ? (BASE_DATA.gear || []) : [];"), "Demo oprema se ne smije koristiti kad demo nije aktivan");
  assert.ok(script.includes("GEAR = baseGear.length ? baseGear : buildLocalGearFromTracks(TRACKS);"), "Lokalni GEAR gradi se iz TRACKS kad nema serverske opreme");
  assert.ok(script.includes("uploadType=resumable"), "pushRoutes treba podrzati uploadType=resumable za velike vaultove");

  const extractBlock = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };

  const parserSlice = extractBlock("async function readStreamBounded(", "function normalizeCategory(");
  const helpersSlice = extractBlock("function finalizeParsedRoute(", "async function readStreamBounded(");
  const routesSlice = extractBlock("function mergeRouteVaultState(", "async function parseAnyRouteFile(");
  const parseSlice = extractBlock("async function parseAnyRouteFile(", "function applyMergedTracks(");

  const mockDomParser = class {
    parseFromString(txt) {
      const tagText = (tag) => {
        const m = txt.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
        return m ? { textContent: m[1].trim() } : null;
      };
      const trkpts = [...txt.matchAll(/<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>([\s\S]*?)<\/trkpt>/gi)].map((m) => ({
        getAttribute: (k) => (k === "lat" ? m[1] : k === "lon" ? m[2] : null),
        getElementsByTagNameNS: () => [],
        querySelector: (sel) => {
          if (sel === "ele") { const e = m[3].match(/<ele>([^<]+)<\/ele>/i); return e ? { textContent: e[1] } : null; }
          if (sel === "time") { const t = m[3].match(/<time>([^<]+)<\/time>/i); return t ? { textContent: t[1] } : null; }
          return null;
        }
      }));
      return {
        documentElement: { getAttribute: () => "" },
        querySelector: (sel) => {
          if (sel.includes("trkpt")) return trkpts[0] || null;
          if (sel === "trk > name, rte > name") return tagText("name");
          if (sel === "trk > type, rte > type, type, metadata > keywords") return tagText("type");
          return null;
        },
        querySelectorAll: (sel) => (sel.includes("trkpt") ? trkpts : [])
      };
    }
  };

  const ctx = {
    Math, Number, String, Array, Object, Date, Map, Set, RegExp, Error, JSON, Promise,
    Uint8Array, Int32Array, DataView, ArrayBuffer, Blob, TextDecoder, TextEncoder,
    DecompressionStream,
    DOMParser: mockDomParser,
    detectUploadTypeFromXml: () => null,
    tr: (hr) => hr,
    APP_LANG: "hr",
    getEffectiveBrowserPrivacyZones: () => [],
    getEffectiveBrowserCommutePlaces: () => [],
    computeCommuteFlag: () => 0,
    trimPointsWithPrivacyZones: (pts) => pts,
    encodePolyline: () => "abc",
    decodePolyline: () => [[45.8, 15.9], [45.81, 15.91]],
    haversineKm: () => 1.5,
    mapSportToCat: (raw, km, spd, mode) => {
      if (mode === "planned") return { c: "planned", ty: "planned" };
      const r = String(raw || "").toLowerCase();
      if (r.includes("gravel")) return { c: "bike_gravel", ty: "gravel_cycling" };
      if (r.includes("road")) return { c: "bike_road", ty: "road_biking" };
      if (r.includes("mountain") || r.includes("mtb")) return { c: "bike_mtb", ty: "mountain_biking" };
      if (r.includes("hik")) return { c: "hike", ty: "hiking" };
      if (r.includes("walk")) return { c: "walk", ty: "walking" };
      return { c: "bike_ride", ty: "cycling" };
    },
    isGenericRouteName: () => false
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${helpersSlice}\n${parserSlice}\n${routesSlice}\n${parseSlice}\n` +
      `this.parseAnyRouteFile = parseAnyRouteFile;\n` +
      `this.parseFitBuffer = parseFitBuffer;`,
    ctx
  );

  const buildZip = (files) => {
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, "utf8");
      const dataBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
      const fakeUncomp = f.fakeUncompSize ?? dataBuf.length;
      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0, 8);
      lfh.writeUInt32LE(dataBuf.length, 18);
      lfh.writeUInt32LE(fakeUncomp, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      chunks.push(lfh, nameBuf, dataBuf);

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0, 10);
      cd.writeUInt32LE(dataBuf.length, 20);
      cd.writeUInt32LE(fakeUncomp, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      central.push(cd, nameBuf);
      offset += 30 + nameBuf.length + dataBuf.length;
    }
    const cdBuf = Buffer.concat(central);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    const outBuf = Buffer.concat([...chunks, cdBuf, eocd]);
    return outBuf.buffer.slice(outBuf.byteOffset, outBuf.byteOffset + outBuf.byteLength);
  };

  // Helper to build minimal valid FIT buffer with session(18) sport/sub_sport and 2 record(20) points
  const buildFit = (sport, subSport = 0) => {
    const recs = [];
    // Def local 0 -> global 18 (session): f5=sport(1B), f6=sub_sport(1B)
    recs.push(Buffer.from([0x40, 0x00, 0x00, 18, 0, 2, 5, 1, 0, 6, 1, 0]));
    recs.push(Buffer.from([0x00, sport & 0xff, subSport & 0xff]));
    // Def local 1 -> global 20 (record): f0=lat(4B s32), f1=lon(4B s32), f253=ts(4B u32)
    recs.push(Buffer.from([0x41, 0x00, 0x00, 20, 0, 3, 0, 4, 5, 1, 4, 5, 253, 4, 6]));
    const mkPt = (lat, lon, tsSec) => {
      const b = Buffer.alloc(13);
      b.writeUInt8(0x01, 0);
      b.writeInt32LE(Math.round(lat / (180 / 2147483648)), 1);
      b.writeInt32LE(Math.round(lon / (180 / 2147483648)), 5);
      b.writeUInt32LE(tsSec, 9);
      return b;
    };
    recs.push(mkPt(45.8, 15.9, 1146470400));
    recs.push(mkPt(45.81, 15.91, 1146470700));
    const data = Buffer.concat(recs);
    const hdr = Buffer.alloc(14);
    hdr.writeUInt8(14, 0);
    hdr.writeUInt8(0x20, 1);
    hdr.writeUInt16LE(2100, 2);
    hdr.writeUInt32LE(data.length, 4);
    hdr.write(".FIT", 8, "ascii");
    return Buffer.concat([hdr, data]);
  };

  const gpxNoName = (idx) => `<?xml version="1.0"?><gpx><trk><trkseg>` +
    `<trkpt lat="45.8000" lon="15.9000"><ele>120</ele><time>2026-05-0${idx}T08:00:00Z</time></trkpt>` +
    `<trkpt lat="45.8100" lon="15.9100"><ele>130</ele><time>2026-05-0${idx}T08:05:00Z</time></trkpt>` +
    `</trkseg></trk></gpx>`;

  // 1) Irrelevant 30 MB file (fakeUncompSize = 30MB) + 3 GPX files -> 3 routes imported
  const bigSkipZip = buildZip([
    { name: "DI_CONNECT/video.mp4", data: "skip", fakeUncompSize: 30 * 1024 * 1024 },
    { name: "r1.gpx", data: gpxNoName(1) },
    { name: "r2.gpx", data: gpxNoName(2) },
    { name: "r3.gpx", data: gpxNoName(3) }
  ]);
  const rBig = await ctx.parseAnyRouteFile("big_skip.zip", bigSkipZip, "", "mountain_biking", "completed", { stats: { skipped: 0, unsupported: 0 } });
  assert.equal(rBig.length, 3);

  // 2) Nested UploadedFiles_0-_Part1.zip > 25 MB (fakeUncompSize = 28MB, STORED) -> imported
  const innerPart = Buffer.from(buildZip([{ name: "user.name@example.com_1234.fit", data: buildFit(17, 0) }]));
  const outer28 = buildZip([{ name: "DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_0-_Part1.zip", data: innerPart, fakeUncompSize: 28 * 1024 * 1024 }]);
  const rNested = await ctx.parseAnyRouteFile("garmin_28.zip", outer28, "", "mountain_biking", "completed", { stats: { skipped: 0, unsupported: 0 } });
  assert.equal(rNested.length, 1);
  assert.equal(rNested[0].c, "hike");
  assert.ok(!rNested[0].n.includes("@"), `Naziv rute ne smije sadržavati @: ${rNested[0].n}`);
  assert.equal(rNested[0].n, `Garmin aktivnost ${rNested[0].d}`);

  // 3) FIT sports: 17->hike, 2/7->bike_road, 1(running)->unsupported
  const fitStats = { skipped: 0, unsupported: 0 };
  const fitZip = buildZip([
    { name: "a_hike.fit", data: buildFit(17, 0) },
    { name: "b_road.fit", data: buildFit(2, 7) },
    { name: "c_run.fit", data: buildFit(1, 0) }
  ]);
  const rFit = await ctx.parseAnyRouteFile("fits.zip", fitZip, "", "mountain_biking", "completed", { forceSportOverride: false, stats: fitStats });
  assert.equal(rFit.length, 2);
  assert.equal(rFit[0].c, "hike");
  assert.equal(rFit[1].c, "bike_road");
  assert.equal(fitStats.unsupported, 1);

  // 4) Strava CSV Run -> skipped as unsupported
  const stravaRunStats = { skipped: 0, unsupported: 0 };
  const stravaRunZip = buildZip([
    { name: "activities.csv", data: `Activity ID,Activity Name,Activity Type,Commute,Activity Gear,Filename\n1,Jutarnje trcanje,Run,false,,activities/1.gpx\n2,Voznja,Ride,false,,activities/2.gpx\n` },
    { name: "activities/1.gpx", data: gpxNoName(1) },
    { name: "activities/2.gpx", data: gpxNoName(2) }
  ]);
  const rStravaRun = await ctx.parseAnyRouteFile("strava_run.zip", stravaRunZip, "", "mountain_biking", "completed", { forceSportOverride: false, stats: stravaRunStats });
  assert.equal(rStravaRun.length, 1);
  assert.equal(rStravaRun[0].n, "Voznja");
  assert.equal(stravaRunStats.unsupported, 1);

  // 5) Budget limit: throws clear error and preserves partial results
  const partialResults = [];
  const budgetZip = buildZip([
    { name: "r1.gpx", data: gpxNoName(1) },
    { name: "r2.gpx", data: gpxNoName(2) },
    { name: "r3.gpx", data: gpxNoName(3) }
  ]);
  await assert.rejects(
    () => ctx.parseAnyRouteFile("budget.zip", budgetZip, "", "mountain_biking", "completed", {
      stats: { skipped: 0, unsupported: 0 },
      budget: { inflated: 0, entries: 0, maxInflated: 350, maxEntries: 50000 },
      partialResults
    }),
    /sigurnosni limit/i
  );
  assert.ok(partialResults.length >= 1 && partialResults.length < 3, `Očekivane parcijalne rute, dobiveno: ${partialResults.length}`);
});

test("fix(import+i18n): FIT monitoring/no-GPS, tap-sync naziv i Annual goal bez tocke na EN", async () => {
  const { script } = extractInlineAppScript();
  assert.ok(!script.includes('tr("Godišnji cilj", "Annual goal")} (${curYear}.)'), "EN Annual goal ne smije imati točku iza godine");
  assert.ok(script.includes('APP_LANG === "en" ? curYear : `${curYear}.`'), "Annual goal mora formatirati godinu bez točke na EN");

  const extractBlock = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };
  const helpersSlice = extractBlock("function finalizeParsedRoute(", "async function readStreamBounded(");
  const parserSlice = extractBlock("async function readStreamBounded(", "function normalizeCategory(");
  const routesSlice = extractBlock("function mergeRouteVaultState(", "async function parseAnyRouteFile(");
  const parseSlice = extractBlock("async function parseAnyRouteFile(", "function applyMergedTracks(");

  const ctx = {
    Math, Number, String, Array, Object, Date, Map, Set, RegExp, Error, JSON, Promise,
    Uint8Array, Int32Array, DataView, ArrayBuffer, Blob, TextDecoder, TextEncoder,
    DecompressionStream,
    detectUploadTypeFromXml: () => null,
    tr: (hr) => hr,
    APP_LANG: "hr",
    getEffectiveBrowserPrivacyZones: () => [],
    getEffectiveBrowserCommutePlaces: () => [],
    computeCommuteFlag: () => 0,
    trimPointsWithPrivacyZones: (pts) => pts,
    encodePolyline: () => "abc",
    decodePolyline: () => [[45.8, 15.9], [45.81, 15.91]],
    haversineKm: () => 1.5,
    mapSportToCat: (raw) => String(raw || "").includes("hik") ? { c: "hike", ty: "hiking" } : { c: "bike_ride", ty: "cycling" },
    isGenericRouteName: () => false
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${helpersSlice}\n${parserSlice}\n${routesSlice}\n${parseSlice}\nthis.parseAnyRouteFile = parseAnyRouteFile;`,
    ctx
  );

  const buildZip = (files) => {
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, "utf8");
      const dataBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0, 8);
      lfh.writeUInt32LE(dataBuf.length, 18);
      lfh.writeUInt32LE(dataBuf.length, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      chunks.push(lfh, nameBuf, dataBuf);
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0, 10);
      cd.writeUInt32LE(dataBuf.length, 20);
      cd.writeUInt32LE(dataBuf.length, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      central.push(cd, nameBuf);
      offset += 30 + nameBuf.length + dataBuf.length;
    }
    const cdBuf = Buffer.concat(central);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    const outBuf = Buffer.concat([...chunks, cdBuf, eocd]);
    return outBuf.buffer.slice(outBuf.byteOffset, outBuf.byteOffset + outBuf.byteLength);
  };

  const buildFit = (fileType, sport, withPts = true) => {
    const recs = [];
    // global 0 (file_id): f0=type(1B enum)
    recs.push(Buffer.from([0x40, 0x00, 0x00, 0, 0, 1, 0, 1, 0]));
    recs.push(Buffer.from([0x00, fileType & 0xff]));
    // global 18 (session): f5=sport(1B)
    recs.push(Buffer.from([0x41, 0x00, 0x00, 18, 0, 1, 5, 1, 0]));
    recs.push(Buffer.from([0x01, sport & 0xff]));
    if (withPts) {
      recs.push(Buffer.from([0x42, 0x00, 0x00, 20, 0, 3, 0, 4, 5, 1, 4, 5, 253, 4, 6]));
      const mkPt = (lat, lon, tsSec) => {
        const b = Buffer.alloc(13);
        b.writeUInt8(0x02, 0);
        b.writeInt32LE(Math.round(lat / (180 / 2147483648)), 1);
        b.writeInt32LE(Math.round(lon / (180 / 2147483648)), 5);
        b.writeUInt32LE(tsSec, 9);
        return b;
      };
      recs.push(mkPt(45.8, 15.9, 1146470400));
      recs.push(mkPt(45.81, 15.91, 1146470700));
    }
    const data = Buffer.concat(recs);
    const hdr = Buffer.alloc(14);
    hdr.writeUInt8(14, 0);
    hdr.writeUInt8(0x20, 1);
    hdr.writeUInt16LE(2100, 2);
    hdr.writeUInt32LE(data.length, 4);
    hdr.write(".FIT", 8, "ascii");
    return Buffer.concat([hdr, data]);
  };

  const stats = { skipped: 0, unsupported: 0, noGps: 0 };
  const zip = buildZip([
    { name: "monitoring_1.fit", data: buildFit(32, 2, false) },
    { name: "indoor_no_gps.fit", data: buildFit(4, 2, false) },
    { name: "1234567890_tap-sync-abc123.fit", data: buildFit(4, 17, true) }
  ]);
  const res = await ctx.parseAnyRouteFile("garmin_mixed.zip", zip, "", "mountain_biking", "completed", { forceSportOverride: false, stats });
  assert.equal(res.length, 1);
  assert.equal(stats.skipped, 0);
  assert.equal(stats.noGps, 1);
  assert.equal(res[0].n, `Garmin aktivnost ${res[0].d}`);
});
// ---------------------------------------------------------------------------
// Dokumentacija HR/EN 1:1 (pravilo: svaka HR stranica ima EN par iste strukture)
// ---------------------------------------------------------------------------
function docsSkeleton(md) {
  // Uklanja code blokove pa broji strukturu: naslovi po razinama, stavke liste, retke tablica, admonitione, blokove koda.
  const codeBlocks = (md.match(/^\s*```/gm) || []).length / 2;
  const body = md.replace(/^\s*```[\s\S]*?^\s*```/gm, "");
  const lines = body.split("\n");
  return {
    headings: lines.filter((l) => /^#{1,6}\s/.test(l)).map((l) => l.match(/^#+/)[0].length),
    bullets: lines.filter((l) => /^\s*[*-]\s+\S/.test(l)).length,
    ordered: lines.filter((l) => /^\s*\d+\.\s+\S/.test(l)).length,
    tableRows: lines.filter((l) => /^\s*\|/.test(l)).length,
    admonitions: lines.filter((l) => /^!!!\s/.test(l)).length,
    codeBlocks,
  };
}

const DOCS_EN_SLUGS = fs.existsSync(path.join(ROOT, "tools", "docs_en_slugs.json"))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "docs_en_slugs.json"), "utf8"))
  : {};

test("docs: svaka HR stranica ima EN par s istom strukturom (naslovi, liste, tablice, kod)", () => {
  const hrDir = path.join(ROOT, "docs");
  const enDir = path.join(ROOT, "docs", "en");
  if (!fs.existsSync(enDir)) return;
  const hrPages = fs.readdirSync(hrDir).filter((f) => f.endsWith(".md")).sort();
  const enPages = fs.readdirSync(enDir).filter((f) => f.endsWith(".md")).sort();
  const toEn = (f) => (DOCS_EN_SLUGS[f.replace(/\.md$/, "")] || f.replace(/\.md$/, "")) + ".md";
  assert.deepEqual(enPages, hrPages.map(toEn).sort(), "docs/en/ mora imati EN par (prema tools/docs_en_slugs.json) za svaku docs/ stranicu");
  for (const f of hrPages) {
    const hr = docsSkeleton(fs.readFileSync(path.join(hrDir, f), "utf8"));
    const en = docsSkeleton(fs.readFileSync(path.join(enDir, toEn(f)), "utf8"));
    assert.deepEqual(en, hr, `docs/en/${f} nije 1:1 s docs/${f}`);
  }
});

test("docs: mkdocs nav HR i EN imaju iste stranice istim redoslijedom i isti CSS", () => {
  const navFiles = (yml) => {
    const nav = yml.slice(yml.indexOf("\nnav:"));
    return [...nav.matchAll(/^\s+-\s+[^:]+:\s+(\S+\.md)\s*$/gm)].map((m) => m[1]);
  };
  const hrYmlPath = path.join(ROOT, "mkdocs.yml");
  if (!fs.existsSync(hrYmlPath)) return;
  const hrYml = fs.readFileSync(hrYmlPath, "utf8");
  const enYml = fs.readFileSync(path.join(ROOT, "mkdocs.en.yml"), "utf8");
  const hrNav = navFiles(hrYml);
  assert.ok(hrNav.length >= 7, "mkdocs.yml nav mora navesti sve stranice");
  assert.deepEqual(navFiles(enYml), hrNav.map((f) => (DOCS_EN_SLUGS[f.replace(/\.md$/, "")] || f.replace(/\.md$/, "")) + ".md"), "mkdocs.en.yml nav mora odgovarati mkdocs.yml (EN slugovi prema tools/docs_en_slugs.json)");
  assert.ok(/extra_css:\s*\n\s*-\s*stylesheets\/extra\.css/.test(enYml), "mkdocs.en.yml mora uključiti stylesheets/extra.css");
  assert.equal(
    fs.readFileSync(path.join(ROOT, "docs", "en", "stylesheets", "extra.css"), "utf8"),
    fs.readFileSync(path.join(ROOT, "docs", "stylesheets", "extra.css"), "utf8"),
    "docs/en/stylesheets/extra.css mora biti ista kao docs/stylesheets/extra.css",
  );
});

test("docs: gumb Otvori aplikaciju u zaglavlju vodi u aplikaciju, nav ima samo docs (HR i EN)", () => {
  for (const [f, home] of [["mkdocs.yml", "Početna: index.md"], ["mkdocs.en.yml", "Home: index.md"]]) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue; // privatni repo nema docs/
    const yml = fs.readFileSync(p, "utf8");
    assert.ok(/^\s+logo:\s+assets\/favicon\.svg\s*$/m.test(yml), `${f}: logo mora biti ikona aplikacije`);
    assert.ok(!yml.includes("homepage:"), `${f}: logo vodi na početnu dokumentacije, ne izvan docsa`);
    const nav = yml.slice(yml.indexOf("\nnav:"));
    assert.ok(nav.startsWith(`\nnav:\n  - ${home}\n`), `${f}: prva stavka izbornika mora biti ${home}`);
  }
  const altPath = path.join(ROOT, "overrides", "partials", "alternate.html");
  if (fs.existsSync(altPath)) {
    const altHtml = fs.readFileSync(altPath, "utf8");
    assert.ok(altHtml.includes('class="mr-docs-app-btn"'), "Zaglavlje dokumentacije mora imati gumb .mr-docs-app-btn");
    assert.ok(altHtml.includes("https://mojerute.app/app/?app=1"), "Gumb mora voditi na /app/?app=1");
    assert.ok(altHtml.includes("mr-lang-btn") && altHtml.includes("mr-lang-code"), "Izbornik jezika mora imati vidljivu HR/EN oznaku");
    for (const [hrSlug, enSlug] of Object.entries(DOCS_EN_SLUGS)) {
      assert.ok(altHtml.includes(`"${hrSlug}/": "${enSlug}/"`), `alternate.html mora mapirati ${hrSlug}/ -> ${enSlug}/`);
      assert.ok(altHtml.includes(`"${enSlug}/": "${hrSlug}/"`), `alternate.html mora mapirati ${enSlug}/ -> ${hrSlug}/`);
    }
  }
});

test("landing: poveznice na dokumentaciju otvaraju se u novoj kartici", () => {
  for (const f of ["site/index.html", "site/en/index.html"]) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    const links = fs.readFileSync(p, "utf8").match(/<a [^>]*href="(?:\.\/|\.\.\/)docs\/[^"]*"[^>]*>/g) || [];
    assert.ok(links.length >= 3, `${f}: očekujem poveznice na docs`);
    for (const a of links) assert.ok(a.includes('target="_blank"') && a.includes('rel="noopener"'), `${f}: ${a}`);
  }
});

test("Help modal: HR i EN imaju iste stavke istim redoslijedom", () => {
  const { script } = extractInlineAppScript();
  const fn = script.slice(script.indexOf("function renderHelpModal()"));
  const block = fn.slice(fn.indexOf("const items = APP_LANG"), fn.indexOf("body.innerHTML"));
  const [enPart, hrPart] = block.split("] : [");
  const nums = (s) => [...s.matchAll(/\[\s*"(\d+)\.\s/g)].map((m) => m[1]);
  assert.ok(nums(enPart).length >= 5, "Help modal mora imati barem 5 EN stavki");
  assert.deepEqual(nums(hrPart), nums(enPart), "Help modal HR i EN moraju imati iste stavke");
});

test("fix/backlog-uvoz: cleanGarminFileRouteName, stats.oversized i fmtCount deklinacija", async () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("function cleanGarminFileRouteName("), "cleanGarminEmailRouteName mora biti preimenovana u cleanGarminFileRouteName");
  assert.ok(!script.includes("cleanGarminEmailRouteName"), "Staro ime cleanGarminEmailRouteName ne smije ostati");
  assert.ok(script.includes("function fmtCount("), "Nedostaje fmtCount helper");

  const extractBlock = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 !== -1 && i1 !== -1, `Nije pronađen blok: ${startMarker} .. ${endMarker}`);
    return script.slice(i0, i1);
  };
  const fmtBlock = extractBlock("function fmtRuteWord(", "function computeTracksDateRange(");
  const helpersSlice = extractBlock("function finalizeParsedRoute(", "async function readStreamBounded(");
  const parserSlice = extractBlock("async function readStreamBounded(", "function normalizeCategory(");
  const routesSlice = extractBlock("function mergeRouteVaultState(", "async function parseAnyRouteFile(");
  const parseSlice = extractBlock("async function parseAnyRouteFile(", "function applyMergedTracks(");

  const mockDomParser = class {
    parseFromString(txt) {
      const tagText = (tag) => {
        const m = txt.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
        return m ? { textContent: m[1].trim() } : null;
      };
      const trkpts = [...txt.matchAll(/<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"[^>]*>([\s\S]*?)<\/trkpt>/gi)].map((m) => ({
        getAttribute: (k) => (k === "lat" ? m[1] : k === "lon" ? m[2] : null),
        getElementsByTagNameNS: () => [],
        querySelector: (sel) => {
          if (sel === "ele") { const e = m[3].match(/<ele>([^<]+)<\/ele>/i); return e ? { textContent: e[1] } : null; }
          if (sel === "time") { const t = m[3].match(/<time>([^<]+)<\/time>/i); return t ? { textContent: t[1] } : null; }
          return null;
        }
      }));
      return {
        documentElement: { getAttribute: () => "" },
        querySelector: (sel) => {
          if (sel.includes("trkpt")) return trkpts[0] || null;
          if (sel === "trk > name, rte > name") return tagText("name");
          return null;
        },
        querySelectorAll: (sel) => (sel.includes("trkpt") ? trkpts : [])
      };
    }
  };

  const ctx = {
    Math, Number, String, Array, Object, Date, Map, Set, RegExp, Error, JSON, Promise,
    Uint8Array, Int32Array, DataView, ArrayBuffer, Blob, TextDecoder, TextEncoder,
    DecompressionStream,
    DOMParser: mockDomParser,
    detectUploadTypeFromXml: () => null,
    tr: (hr, en) => (ctx.APP_LANG === "en" ? en : hr),
    APP_LANG: "hr",
    getEffectiveBrowserPrivacyZones: () => [],
    getEffectiveBrowserCommutePlaces: () => [],
    computeCommuteFlag: () => 0,
    trimPointsWithPrivacyZones: (pts) => pts,
    encodePolyline: () => "abc",
    decodePolyline: () => [[45.8, 15.9], [45.81, 15.91]],
    haversineKm: () => 1.5,
    mapSportToCat: () => ({ c: "bike_ride", ty: "cycling" }),
    isGenericRouteName: () => false
  };
  vm.createContext(ctx);
  vm.runInContext(
    `${fmtBlock}\n${helpersSlice}\n${parserSlice}\n${routesSlice}\n${parseSlice}\n` +
      `this.fmtCount = fmtCount;\n` +
      `this.parseAnyRouteFile = parseAnyRouteFile;\n` +
      `this.cleanGarminFileRouteName = cleanGarminFileRouteName;`,
    ctx
  );

  // fmtCount HR (1, 2, 5, 11, 21, 22) and EN (1, 2)
  const hrForms = ["duplikat preskočen", "duplikata preskočena", "duplikata preskočeno"];
  const enForms = ["duplicate skipped", "duplicates skipped"];
  ctx.APP_LANG = "hr";
  assert.equal(ctx.fmtCount(1, hrForms, enForms), "duplikat preskočen");
  assert.equal(ctx.fmtCount(2, hrForms, enForms), "duplikata preskočena");
  assert.equal(ctx.fmtCount(5, hrForms, enForms), "duplikata preskočeno");
  assert.equal(ctx.fmtCount(11, hrForms, enForms), "duplikata preskočeno");
  assert.equal(ctx.fmtCount(21, hrForms, enForms), "duplikat preskočen");
  assert.equal(ctx.fmtCount(22, hrForms, enForms), "duplikata preskočena");
  ctx.APP_LANG = "en";
  assert.equal(ctx.fmtCount(1, hrForms, enForms), "duplicate skipped");
  assert.equal(ctx.fmtCount(2, hrForms, enForms), "duplicates skipped");
  ctx.APP_LANG = "hr";

  const buildZip = (files) => {
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const nameBuf = Buffer.from(f.name, "utf8");
      const dataBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data, "utf8");
      const fakeUncomp = f.fakeUncompSize ?? dataBuf.length;
      const lfh = Buffer.alloc(30);
      lfh.writeUInt32LE(0x04034b50, 0);
      lfh.writeUInt16LE(20, 4);
      lfh.writeUInt16LE(0, 8);
      lfh.writeUInt32LE(dataBuf.length, 18);
      lfh.writeUInt32LE(fakeUncomp, 22);
      lfh.writeUInt16LE(nameBuf.length, 26);
      chunks.push(lfh, nameBuf, dataBuf);
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(20, 4);
      cd.writeUInt16LE(20, 6);
      cd.writeUInt16LE(0, 10);
      cd.writeUInt32LE(dataBuf.length, 20);
      cd.writeUInt32LE(fakeUncomp, 24);
      cd.writeUInt16LE(nameBuf.length, 28);
      cd.writeUInt32LE(offset, 42);
      central.push(cd, nameBuf);
      offset += 30 + nameBuf.length + dataBuf.length;
    }
    const cdBuf = Buffer.concat(central);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(cdBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    const outBuf = Buffer.concat([...chunks, cdBuf, eocd]);
    return outBuf.buffer.slice(outBuf.byteOffset, outBuf.byteOffset + outBuf.byteLength);
  };

  // FIT timestamp for 2026-03-04T10:00:00Z -> (Date.parse("2026-03-04T10:00:00Z") - 631065600000) / 1000
  const ts20260304 = Math.floor((Date.parse("2026-03-04T10:00:00Z") - 631065600000) / 1000);
  const buildFit = () => {
    const recs = [];
    recs.push(Buffer.from([0x40, 0x00, 0x00, 0, 0, 1, 0, 1, 0]));
    recs.push(Buffer.from([0x00, 4]));
    recs.push(Buffer.from([0x41, 0x00, 0x00, 18, 0, 1, 5, 1, 0]));
    recs.push(Buffer.from([0x01, 2]));
    recs.push(Buffer.from([0x42, 0x00, 0x00, 20, 0, 3, 0, 4, 5, 1, 4, 5, 253, 4, 6]));
    const mkPt = (lat, lon, tsSec) => {
      const b = Buffer.alloc(13);
      b.writeUInt8(0x02, 0);
      b.writeInt32LE(Math.round(lat / (180 / 2147483648)), 1);
      b.writeInt32LE(Math.round(lon / (180 / 2147483648)), 5);
      b.writeUInt32LE(tsSec, 9);
      return b;
    };
    recs.push(mkPt(45.8, 15.9, ts20260304));
    recs.push(mkPt(45.81, 15.91, ts20260304 + 300));
    const data = Buffer.concat(recs);
    const hdr = Buffer.alloc(14);
    hdr.writeUInt8(14, 0);
    hdr.writeUInt8(0x20, 1);
    hdr.writeUInt16LE(2100, 2);
    hdr.writeUInt32LE(data.length, 4);
    hdr.write(".FIT", 8, "ascii");
    return Buffer.concat([hdr, data]);
  };

  const gpxNamed = (name) => `<?xml version="1.0"?><gpx><trk><name>${name}</name><trkseg>` +
    `<trkpt lat="45.8000" lon="15.9000"><ele>120</ele><time>2026-03-04T08:00:00Z</time></trkpt>` +
    `<trkpt lat="45.8100" lon="15.9100"><ele>130</ele><time>2026-03-04T08:05:00Z</time></trkpt>` +
    `</trkseg></trk></gpx>`;

  const fitBuf = buildFit();
  const stats = { skipped: 0, oversized: 0, unsupported: 0, noGps: 0 };
  const zip = buildZip([
    { name: "6940383219_fitfiletools.fit", data: fitBuf },
    { name: "6097706619_20160729_131345.fit", data: fitBuf },
    { name: "user.name@example.com_123.fit", data: fitBuf },
    { name: "123_tap-sync-1-ab.fit", data: fitBuf },
    { name: "Jutarnja_voznja.fit", data: fitBuf },
    { name: "6940383219_fitfiletools.gpx", data: gpxNamed("Mountain Bike Ride") },
    { name: "99999999_custom.gpx", data: gpxNamed("Slatina and surroundings") },
    { name: "oversized.gpx", data: "x", fakeUncompSize: 30 * 1024 * 1024 }
  ]);
  const res = await ctx.parseAnyRouteFile("backlog_uvoz.zip", zip, "", "mountain_biking", "completed", { forceSportOverride: false, stats });
  assert.equal(res.length, 7);
  assert.equal(res[0].n, "Garmin aktivnost 2026-03-04");
  assert.equal(res[1].n, "Garmin aktivnost 2026-03-04");
  assert.equal(res[2].n, "Garmin aktivnost 2026-03-04");
  assert.equal(res[3].n, "Garmin aktivnost 2026-03-04");
  assert.equal(res[4].n, "Jutarnja_voznja");
  assert.equal(res[5].n, "Mountain Bike Ride");
  assert.equal(res[6].n, "Slatina and surroundings");
  assert.equal(stats.oversized, 1);
  assert.equal(stats.skipped, 0);
});

test("fix/d1-wipe-privacy: clearLocalPrivacySettings brise privacy i commute kljuceve, wipeLocalRoutes ih zove", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("function clearLocalPrivacySettings("), "Nedostaje clearLocalPrivacySettings u www/app.js");

  const fnStart = script.indexOf("function clearLocalPrivacySettings(");
  const fnEnd = script.indexOf("function getEffectiveBrowserPrivacyZones(");
  assert.ok(fnStart !== -1 && fnEnd !== -1, "Nije pronađen blok clearLocalPrivacySettings");
  const fnCode = script.slice(fnStart, fnEnd);

  const store = new Map([
    ["moje_rute_privacy_zones", "[{\"lat\":45.8,\"lon\":15.9}]"],
    ["moje_rute_commute_places", "[{\"lat\":45.81,\"lon\":15.91}]"],
    ["moje_rute_theme", "dark"]
  ]);
  const fakeStorage = {
    removeItem: (k) => store.delete(k),
    getItem: (k) => (store.has(k) ? store.get(k) : null)
  };
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(`${fnCode}\nthis.clearLocalPrivacySettings = clearLocalPrivacySettings;`, ctx);
  ctx.clearLocalPrivacySettings(fakeStorage);

  assert.equal(store.has("moje_rute_privacy_zones"), false);
  assert.equal(store.has("moje_rute_commute_places"), false);
  assert.equal(store.get("moje_rute_theme"), "dark");

  const wipeIdx = script.indexOf("async function wipeLocalRoutes()");
  const wipeSlice = script.slice(wipeIdx, wipeIdx + 350);
  assert.ok(wipeSlice.includes("clearLocalPrivacySettings()"), "wipeLocalRoutes mora pozvati clearLocalPrivacySettings()");
  assert.ok(wipeSlice.includes("renderPrivacyModal()"), "wipeLocalRoutes mora osvježiti liste u privacy modalu");

  const foreignIdx = script.indexOf('if (decision === "foreign")');
  const foreignEnd = script.indexOf('if (decision === "claim")', foreignIdx);
  const foreignSlice = script.slice(foreignIdx, foreignEnd);
  const posWipe = foreignSlice.indexOf("await wipeLocalRoutes()");
  const posOwner = foreignSlice.indexOf("owner.set(pid)");
  assert.ok(posWipe !== -1 && posOwner !== -1 && posWipe < posOwner, "U foreign toku wipeLocalRoutes mora ići prije owner.set(pid)");
});

// ---------------------------------------------------------------------------
// Podrška (Revolut): jedna službena adresa, samo obični linkovi, bez trećih skripti
// ---------------------------------------------------------------------------
test("podrška: svi revolut.me linkovi su isti, valjani i otvaraju se s noopener noreferrer", () => {
  const appFiles = fs.readdirSync(path.join(ROOT, "www")).filter((f) => /^app(?:-[a-z0-9]+)?\.js$/.test(f)).map((f) => `www/${f}`);
  const files = [
    "site/index.html", "site/en/index.html", "www/index.html", ...appFiles, "README.md",
    "docs/index.md", "docs/en/index.md",
  ];
  const urls = new Set();
  for (const f of files) {
    if (!fs.existsSync(path.join(ROOT, f))) continue; // privatni repo nema docs/
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    const found = src.match(/https?:\/\/revolut\.me\/[^\s"')<>]*/g) || [];
    if (found.length === 0 && f.startsWith("www/app")) continue;
    assert.ok(found.length > 0, `${f} mora imati link za podršku`);
    found.forEach((u) => urls.add(u));
    if (f.endsWith(".html") || f.endsWith(".js")) {
      const anchors = src.match(/<a [^>]*revolut\.me[^>]*>/g) || [];
      for (const a of anchors) {
        assert.match(a, /target="_blank"/, `${f}: ${a}`);
        assert.match(a, /rel="noopener noreferrer"/, `${f}: ${a}`);
      }
    }
    if (f.startsWith("docs/")) {
      // mkdocs (attr_list): link u dokumentaciji također u novoj kartici i bez referrera
      const mdLinks = src.match(/\]\(https:\/\/revolut\.me\/[^)]*\)(\{[^}]*\})?/g) || [];
      for (const l of mdLinks) assert.match(l, /\{target="_blank" rel="noopener noreferrer"\}$/, `${f}: ${l}`);
    }
  }
  assert.ok((extractInlineAppScript().script.match(/https?:\/\/revolut\.me\/[^\s"')<>]*/g) || []).length > 0, "spojeni app*.js mora imati link za podršku");
  assert.equal(urls.size, 1, `Smije postojati samo jedna adresa za podršku: ${[...urls].join(", ")}`);
  const [url] = urls;
  assert.match(url, /^https:\/\/revolut\.me\/[a-z0-9]{3,32}$/, `Neispravan ili placeholder revtag: ${url}`);
});

test("podrška: nema Revolut/payment skripti, iframeova ni drugih servisa za donacije", () => {
  const appFiles = fs.readdirSync(path.join(ROOT, "www")).filter((f) => /^app(?:-[a-z0-9]+)?\.js$/.test(f)).map((f) => `www/${f}`);
  for (const f of ["site/index.html", "site/en/index.html", "www/index.html", ...appFiles]) {
    if (!fs.existsSync(path.join(ROOT, f))) continue; // privatni repo nema site/
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.doesNotMatch(src, /<(script|iframe|img)[^>]*revolut/i, `${f} ne smije učitavati ništa s Revoluta`);
    assert.doesNotMatch(src, /paypal\.me|buymeacoffee|ko-fi\.com/i, `${f}: nedozvoljen servis za donacije`);
  }
  const csp = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8").match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.doesNotMatch(csp, /revolut/i, "CSP ne smije dopuštati Revolut");
});

// ---------------------------------------------------------------------------
// Garmin most: inbox s vlastitog poslužitelja (moje_rute_inbox_*.json)
// ---------------------------------------------------------------------------

test("Garmin inbox: naziv i shema su strogi, planirane rute se prihvaćaju, a tombstoneovi ignoriraju", () => {
  const C = loadCloudAccount();
  assert.equal(C.isInboxName("moje_rute_inbox_20261213T040100Z_00.json"), true);
  assert.equal(C.isInboxName("moje_rute_vault_v1.json"), false);
  assert.equal(C.isInboxName("moje_rute_inbox_../x.json"), false);
  assert.equal(C.isInboxName("moje_rute_inbox_a.json.exe"), false);
  assert.throws(() => C.parseInboxPayload("{"), /JSON/);
  assert.throws(() => C.parseInboxPayload(JSON.stringify({ tracks: {} })), /shemi/);
  assert.throws(() => C.parseInboxPayload("x".repeat(5 * 1024 * 1024 + 1)), /prevelik/);
  const items = C.parseInboxPayload(JSON.stringify({ tracks: [
    { id: "1", c: "cycling" }, { id: "2", c: "planned" }, { id: "3", deleted: true }, null, [1]
  ] }));
  assert.deepEqual(Array.from(items, (x) => x.id), ["1", "2"]);
});

test("Garmin inbox: ista aktivnost iz FIT bulk uvoza i Garmin API-ja se prepoznaje", () => {
  const C = loadCloudAccount();
  const fit = { id: "fit_abc", d: "2026-12-12", t: "07:31", km: 20.4, dur: 3590, c: "cycling" };
  // isti početak, malo drukčija udaljenost i trajanje
  assert.equal(C.isSameActivity({ id: "1", d: "2026-12-12", t: "07:30", km: 20.5, dur: 3600, c: "cycling" }, fit), true);
  // FIT u UTC-u, server u lokalnom vremenu (+1 h)
  assert.equal(C.isSameActivity({ id: "1", d: "2026-12-12", t: "08:31", km: 20.5, dur: 3600 }, fit), true);
  // druga vožnja istog dana
  assert.equal(C.isSameActivity({ id: "2", d: "2026-12-12", t: "17:05", km: 20.4, dur: 3590 }, fit), false);
  assert.equal(C.isSameActivity({ id: "3", d: "2026-12-12", t: "07:31", km: 35, dur: 3590 }, fit), false);
  assert.equal(C.isSameActivity({ id: "4", d: "2026-12-12", t: "07:31", km: 20.4, dur: 7200 }, fit), false);
  assert.equal(C.isSameActivity({ id: "5", d: "2026-12-12", t: "07:31", km: 20.4, c: "planned" }, fit), false);
  assert.equal(C.isSameActivity({ id: "p1", n: "Krk", km: 55.0, c: "planned", p: "abc" }, { id: "p2", n: "Krk", km: 55.1, c: "planned", p: "abc" }), true);
  assert.equal(C.isSameActivity({ id: "p1", n: "Krk", km: 55.0, c: "planned", p: "abc" }, { id: "p3", n: "Papuk", km: 55.0, c: "planned", p: "xyz" }), false);
});

test("Garmin inbox: splitInboxItems propušta samo nove aktivnosti i planirane rute te poštuje obrisane", () => {
  const C = loadCloudAccount();
  const existing = [
    { id: "fit_1", d: "2026-12-10", t: "07:30", km: 10, dur: 1800, c: "cycling" },
    { id: "pl_old", n: "Krk Epic", km: 52.0, c: "planned", p: "poly_krk" },
    { id: "999", deleted: true, updated_at: "2026-12-11T10:00:00Z" }
  ];
  const inbox = [
    { id: "111", d: "2026-12-10", t: "08:30", km: 10.1, dur: 1810, c: "cycling" }, // ista kao fit_1 (TZ)
    { id: "999", d: "2026-12-11", t: "07:00", km: 5, dur: 900, c: "cycling" },     // korisnik ju je obrisao
    { id: "222", d: "2026-12-12", t: "07:00", km: 30, dur: 4000, c: "cycling" },
    { id: "222", d: "2026-12-12", t: "07:00", km: 30, dur: 4000, c: "cycling" },   // dvaput u inboxu
    { id: "pl_srv_dup", n: "Krk Epic", km: 52.1, c: "planned", p: "poly_krk" },     // ista planirana kao pl_old
    { id: "pl_new", n: "Papuk", km: 40.0, c: "planned", p: "poly_papuk" }
  ];
  const r = C.splitInboxItems(inbox, existing);
  assert.deepEqual(Array.from(r.fresh, (x) => x.id), ["222", "pl_new"]);
  assert.equal(r.duplicates, 4);
});

test("app.js: Garmin inbox se spaja kao nepovjerljiv ulaz i briše tek nakon spremanja vaulta", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("async function pullGarminInbox(");
  const i1 = script.indexOf("async function pushRoutes(", i0);
  assert.ok(i0 !== -1 && i1 !== -1);
  const block = script.slice(i0, i1);
  assert.ok(block.includes("Cloud.isInboxName(f.name)"), "samo datoteke s točnim nazivom inboxa");
  assert.ok(block.includes("Cloud.parseInboxPayload("), "inbox prolazi kroz parser sheme");
  assert.ok(block.includes("sanitizeImportedTrack("), "inbox prolazi kroz istu sanitizaciju kao JSON uvoz");
  assert.ok(block.includes("trimPolylineWithZones("), "privacy zone preglednika vrijede i za inbox");
  assert.ok(block.includes("Cloud.splitInboxItems("), "dedup prema vaultu, lokalnim rutama i tombstoneovima");
  assert.ok(/if \(inbox\.fileIds\.length && \(pushed \|\| inboxSplit\.fresh\.length === 0\)\)/.test(block), "inbox se briše tek nakon uspješnog pusha");
  assert.ok(!/pushRoutes\([^)]*inbox/.test(block), "inbox nikad ne zamjenjuje vault");
});

test("site: mobilni izbornik ima hamburger gumb i ne mijenja desktop", () => {
  const sitePath = path.join(ROOT, "site", "index.html");
  if (!fs.existsSync(sitePath)) return;
  const siteHtml = fs.readFileSync(sitePath, "utf8");
  assert.ok(siteHtml.includes('id="navMenuBtn"'), "Landing mora imati #navMenuBtn");
  assert.ok(siteHtml.includes('aria-controls="navLinks"'), "#navMenuBtn mora kontrolirati #navLinks");
  assert.ok(siteHtml.includes('aria-expanded="false"'), "#navMenuBtn mora imati početni aria-expanded=false");
  assert.ok(siteHtml.includes("@media (max-width: 1240px)"), "Landing mora imati mobilni breakpoint 1240px za izbornik");
});

test("fix/mobile-stats-overview: tabovi statistike se lome u redove, lijevi izbornik pregleda kao Filtri", () => {
  const html = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
  const { script } = extractInlineAppScript();
  assert.match(html, /\.stats-tabs-bar\s*\{\s*flex-wrap:\s*wrap;\s*overflow-x:\s*visible;/, "Mobilni tabovi statistike moraju se lomiti u redove");
  assert.ok(html.includes('id="homeMenuBtn"') && html.includes('id="mHomeDrawer"'), "Aplikacija mora imati mobilni lijevi gumb i drawer izbornik");
  assert.ok(html.includes(".sidebar.home-drawer") && html.includes("#homeOverviewCard { order: 2; }"), "Lijevi drawer koristi stil Filtara, a Moja statistika je odmah ispod karte");
  assert.ok(html.includes(".feed-metrics { grid-template-columns: repeat(3, 1fr);"), "Kartice aktivnosti na mobitelu zadržavaju 3 stupca");
  assert.ok(html.includes("body.view-map .app-navbar #unitsToggleBtn, body.view-map .app-navbar #langToggleBtn, body.view-map .app-navbar #themeToggleBtn, body.view-map .app-navbar #helpBtn, body.view-map .app-navbar #installBtn { display: none; }"), "U prikazu Karta na mobitelu skrivaju se sekundarni gumbi");
  assert.ok(script.includes("syncHomeDrawerPlacement") && script.includes("mHomeDrawerBody"), "app.js premješta Bazu ruta, Sažetak i Ciljeve u lijevi drawer na mobitelu");
});

test("mobilna navigacija: 3 taba, traka filtera na karti i brze postavke u izborniku", () => {
  const html = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
  const { script } = extractInlineAppScript();
  assert.ok(!html.includes('id="navPlannedBtn"') && !html.includes('id="mNavPlanned"'), "Planirano više nije zaseban tab u glavnoj/mobilnoj navigaciji");
  assert.ok(html.includes("grid-template-columns: repeat(3, 1fr);"), "Mobilna donja navigacija ima 3 stupca");
  assert.ok(html.includes('id="mapFilterBar"') && html.includes('id="mapBarCompletedBtn"') && html.includes('id="mapBarPlannedBtn"'), "Karta ima vidljivu traku brzih filtera");
  assert.ok(html.includes('id="mDrawerQuickRow"'), "Mobilni izbornik ima red brzih postavki");
  assert.ok(script.includes("mDrawerQuickRow") && script.includes("mapBarPlannedBtn"), "app.js spaja brze postavke u draweru i traku filtera na karti");
});

test("site: SEO, pristupačnost (redoslijed naslova, jedinstveni linkovi) i FAQPage JSON-LD", () => {
  for (const rel of ["site/index.html", "site/en/index.html"]) {
    const p = path.join(ROOT, rel);
    if (!fs.existsSync(p)) continue;
    const html = fs.readFileSync(p, "utf8");
    assert.ok(html.includes('"@type": "FAQPage"'), `${rel} mora imati FAQPage JSON-LD`);
    assert.ok(html.includes('id="faq"'), `${rel} mora imati vidljivu #faq sekciju`);
    assert.ok(!html.includes("navigator.language"), `${rel} ne smije automatski mijenjati jezik po navigator.language`);
    const headings = [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
    for (let i = 1; i < headings.length; i++) {
      assert.ok(headings[i] <= headings[i - 1] + 1, `${rel} preskače razinu naslova: h${headings[i - 1]} -> h${headings[i]}`);
    }
    const imgs = html.match(/<img\b[^>]*>/g) || [];
    for (const img of imgs) {
      assert.match(img, /width="\d+"/, `${rel}: slika bez width: ${img}`);
      assert.match(img, /height="\d+"/, `${rel}: slika bez height: ${img}`);
    }
  }
  const robotsPath = path.join(ROOT, "site", "robots.txt");
  if (fs.existsSync(path.join(ROOT, "site", "index.html"))) {
    assert.ok(fs.existsSync(robotsPath), "Nedostaje site/robots.txt");
    const robots = fs.readFileSync(robotsPath, "utf8");
    assert.ok(robots.includes("Sitemap: https://mojerute.app/sitemap.xml"), "robots.txt mora sadržavati Sitemap URL");
  }
});

test("Garmin UI bez poslužitelja: server_planned skriven i sync gumbi početno skriveni", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(script.includes("serverOpt.hidden = !serverApiAvailable;"), "server_planned opcija mora biti skrivena kad nema poslužitelja");
  assert.match(html, /id="homeSyncBtn"[^>]*style="[^"]*display:\s*none/, "#homeSyncBtn mora biti početno skriven u HTML-u");
  assert.match(html, /id="syncGarminBtn"[^>]*style="[^"]*display:\s*none/, "#syncGarminBtn mora biti početno skriven u HTML-u");
});

test("ogledne rute: izolirane od Google Drivea i JSON izvoza, brišu se zasebno", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="clearSamplesBtn"'), "Nedostaje gumb #clearSamplesBtn");
  assert.ok(html.includes('id="loadDemoSamplesBtn"'), "Nedostaje gumb #loadDemoSamplesBtn");
  assert.ok(script.includes("function isSampleRoute("), "Nedostaje isSampleRoute");
  assert.ok(script.includes("const ownLocalRoutes = LOCAL_ROUTES.filter(r => !isSampleRoute(r));"), "pullAndMerge mora isključiti ogledne rute");
  assert.ok(script.includes("const ownLocalCount = LOCAL_ROUTES.filter(r => !isSampleRoute(r)).length;"), "ensureBoundAccount mora isključiti ogledne rute");
  assert.ok(script.includes("const ownOnly = LOCAL_ROUTES.filter(r => !isSampleRoute(r));"), "exportLocalBtn mora isključiti ogledne rute");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "www", "manifest.webmanifest"), "utf8"));
  assert.ok(manifest.icons.some((i) => i.src === "icon-maskable-512.png" && i.purpose === "maskable"), "manifest mora koristiti maskable PNG za purpose=maskable");
  const iFn = script.indexOf("function isSampleRoute(");
  const iFnEnd = script.indexOf("async function loadSampleZipPack(", iFn);
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(script.slice(iFn, iFnEnd), ctx);
  assert.equal(ctx.isSampleRoute({ id: "sample-1" }), true);
  assert.equal(ctx.isSampleRoute({ id: "abc", sample: true }), true);
  assert.equal(ctx.isSampleRoute({ id: "user_1" }), false);
});

test("lokalna oprema (GEAR), EN curenja i Strava savjet u prozoru Učitaj", () => {
  const { html, script } = extractInlineAppScript();
  const iGear = script.indexOf("function buildLocalGearFromTracks(");
  const iGearEnd = script.indexOf("function decodePolyline(", iGear);
  assert.ok(iGear !== -1 && iGearEnd !== -1, "Nedostaje buildLocalGearFromTracks");
  const ctx = { Map, Array, String, Number, Math };
  vm.createContext(ctx);
  vm.runInContext(script.slice(iGear, iGearEnd), ctx);
  const gear = Array.from(ctx.buildLocalGearFromTracks([
    { g: "Gravel Bike", km: 35.4, d: "2026-10-01", t: "08:00", c: "bike_gravel" },
    { g: "Gravel Bike", km: 14.6, d: "2026-10-05", t: "09:15", c: "bike_gravel" },
    { g: "Trail Shoes", km: 8.2, d: "2026-11-02", t: "10:00", c: "hike" }
  ]));
  assert.equal(gear.length, 2);
  assert.equal(gear[0].name, "Gravel Bike");
  assert.equal(gear[0].km, 50);
  assert.equal(gear[0].cnt, 2);
  assert.equal(gear[0].type, "Bike");
  assert.equal(gear[1].type, "Shoes");

  assert.ok(script.includes('"Demo / Planirano": "Demo / Planned"'), "Nedostaje EN prijevod za Demo / Planirano");
  assert.ok(script.includes('"Prohladno": "Cool"'), "Nedostaje EN prijevod za vremenski opis");
  assert.ok(script.includes("Map updated ("), "Nedostaje EN prijevod za Karta ažurirana");
  assert.ok(script.includes("Enter annual distance goal (km):"), "Nedostaje EN prijevod za godišnji cilj");
  assert.ok(html.includes("Request download"), "Strava savjet u Učitaj mora koristiti novi naziv");
});

test("Google Drive UI nakon refresha: povezani račun prikazuje 'Sinkroniziraj s Driveom' umjesto 'Prijavi se'", () => {
  const { script } = extractInlineAppScript();
  const iStart = script.indexOf("function renderUi() {");
  const iEnd = script.indexOf("return {", iStart);
  assert.ok(iStart !== -1 && iEnd !== -1, "Nedostaje renderUi u app.js");
  const gSvg = { style: { display: "" } };
  const els = {
    gdriveBox: { style: {} },
    gdriveStatus: { textContent: "" },
    gdriveAccount: { textContent: "", style: {} },
    gdriveSignInBtn: { style: {}, className: "gdrive-btn", querySelector: (sel) => (sel === "svg" ? gSvg : null) },
    gdriveSignInLabel: { textContent: "" },
    gdriveActionsRow: { style: {} },
    gdriveCfgToggle: { style: {} },
  };
  let boundOwner = "owner_123";
  const ctx = {
    HAS_LIVE: false, DEMO_ONLY: false,
    document: { getElementById: (id) => els[id] || null },
    getClientId: () => "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com",
    embeddedClientId: () => "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com",
    isSignedIn: () => false,
    session: null, account: null, syncing: false, lastSyncAt: 0,
    gisReady: () => true, loadGsi: async () => {},
    owner: { get: () => boundOwner },
    tr: (hr) => hr,
    agoText: () => "upravo",
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(iStart, iEnd), ctx);

  ctx.renderUi();
  assert.equal(els.gdriveStatus.textContent, "Google Drive povezan (lokalni prikaz)");
  assert.equal(els.gdriveSignInLabel.textContent, "Sinkroniziraj s Driveom");
  assert.equal(els.gdriveSignInBtn.className, "mini-btn");
  assert.equal(gSvg.style.display, "none");

  boundOwner = "";
  ctx.renderUi();
  assert.equal(els.gdriveStatus.textContent, "Samo na ovom uređaju");
  assert.equal(els.gdriveSignInLabel.textContent, "Prijavi se s Googleom");
  assert.equal(els.gdriveSignInBtn.className, "gdrive-btn");
  assert.equal(gSvg.style.display, "");
});

test("Uredi rutu: prebacivanje Odrađena <-> Planirana i pametni prijedlog idb_planned za GPX bez vremena", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('<option value="planned" data-en="Planned route">Planirana ruta</option>'), "editTypeSel mora imati opciju planned");
  assert.ok(script.includes('uploadTargetSel.value = "idb_planned";'), "setUploadFiles mora predložiti idb_planned kad GPX/KML nema timestampove");

  const iStart = script.indexOf("function buildEditedLocalTrack(");
  const iEnd = script.indexOf("const isBikeEditType =", iStart);
  assert.ok(iStart !== -1 && iEnd !== -1);
  const ctx = {
    mapSportToCat: (ty) => ({ c: ty === "mountain_biking" ? "bike_mtb" : "bike_ride", ty: ty || "cycling" }),
    normalizeCategory: (c, ty, cm) => ({ c, ty, cm: cm ? 1 : 0 }),
  };
  vm.createContext(ctx);
  vm.runInContext(script.slice(iStart, iEnd), ctx);

  const toPlan = ctx.buildEditedLocalTrack({ id: "idb_1", n: "Test", c: "bike_mtb", ty: "mountain_biking", km: 20, cm: 1 }, { name: "Test plan", activityType: "planned", cm: 0 });
  assert.equal(toPlan.c, "planned");
  assert.equal(toPlan.ty, "planned");
  assert.equal(toPlan.cm, 0);

  const toDone = ctx.buildEditedLocalTrack(toPlan, { name: "Test odrađena", activityType: "mountain_biking", cm: 0 });
  assert.equal(toDone.c, "bike_mtb");
  assert.equal(toDone.ty, "mountain_biking");
});

test("3D Kocka: podržava pomicanje (Pan) uz ograničenje granica kocke", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="cubePanBtn"') && html.includes('data-en="Pan"'), "3D Kocka mora imati gumb #cubePanBtn");
  assert.ok(script.includes("controls.screenSpacePanning = false;"), "OrbitControls mora koristiti horizontalno pomicanje po karti");
  assert.ok(script.includes("applyCubePanMode()"), "app.js mora imati applyCubePanMode za prebacivanje lijevog klika/prsta");
  assert.ok(script.includes("Math.max(-limX, Math.min(limX, tg.x))"), "controls.target mora biti ograničen na granice kocke");
  assert.ok(script.includes("camera.position.x += cx"), "kamera se mora pomaknuti zajedno s ograničenim ciljem");
  assert.ok(script.includes("THREE.ACESFilmicToneMapping") && script.includes("applyCubeLighting(activeTex)"), "3D Kocka mora koristiti ACESFilmicToneMapping i prilagođeno osvjetljenje za topografske podloge");
  assert.ok(script.includes("THREE.NoToneMapping") && script.includes("toneMapped: false"), "satelit mora ostati bez tone mappinga, a ruta jarka na svakoj podlozi");
});

test("Garmin inbox: planirana ruta iz mosta ostaje planirana (ne postaje današnja odrađena vožnja)", () => {
  const { script } = extractInlineAppScript();
  const i = script.indexOf("async function pullGarminInbox(");
  assert.ok(i > 0, "pullGarminInbox mora postojati");
  const body = script.slice(i, script.indexOf("async function deleteGarminInbox(", i));
  assert.ok(body.includes('raw.c === "planned" ? "planned" : "completed"'), "pullGarminInbox mora sanitizirati planirane u planned modu");
  const grab = (name) => {
    const a = script.indexOf(`function ${name}(`);
    let d = 0;
    for (let k = script.indexOf("{", a); ; k++) {
      if (script[k] === "{") d++;
      else if (script[k] === "}" && --d === 0) return script.slice(a, k + 1);
    }
  };
  const sanitize = new Function(`${grab("normalizeCategory")}\n${grab("sanitizeImportedTrack")}\nreturn sanitizeImportedTrack;`)();
  const raw = { id: "course_1", n: "Krk Epic", c: "planned", km: 52, p: "abc", src: "Garmin Connect Courses" };
  const san = sanitize({ ...raw }, raw.c === "planned" ? "planned" : "completed");
  assert.equal(san.c, "planned");
  assert.equal(san.dur, 0);
});

test("Demo rute: imaju dvojezične n_en nazive i HR/EN prebacivanje ih ažurira", () => {
  const demoCode = fs.readFileSync(path.join(ROOT, "www", "tracks_data.demo.js"), "utf8");
  const wctx = { window: {} };
  vm.runInNewContext(demoCode, wctx);
  const all = [...wctx.window.GARMIN_MAP_DEMO_DATA.tracks, ...wctx.window.GARMIN_MAP_DEMO_DATA.planned];
  assert.ok(all.every((t) => typeof t.n_en === "string" && t.n_en.length > 0), "Sve demo rute moraju imati n_en");
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("localizeTrackName"), "app.js mora lokalizirati nazive demo ruta");
});

test("Demo: ID-jevi demo ruta su jedinstveni (odabir planirane otvara pravu rutu)", () => {
  const src = fs.readFileSync(new URL("../www/tracks_data.demo.js", import.meta.url), "utf8");
  const ids = [...src.matchAll(/"id":"(demo_[a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 13, `očekivano barem 13 demo ruta, nađeno ${ids.length}`);
  assert.equal(new Set(ids).size, ids.length, `duplicirani demo ID: ${ids.filter((x, i) => ids.indexOf(x) !== i).join(", ")}`);
});

test("docs: stari EN URL-ovi preusmjeravaju na nove slugove, a mapa je ista u main.html i sitemapu", () => {
  if (!fs.existsSync(path.join(ROOT, "overrides", "main.html"))) return; // privatni repo nema docs/
  const tpl = fs.readFileSync(path.join(ROOT, "overrides", "main.html"), "utf8");
  for (const [hr, en] of Object.entries(DOCS_EN_SLUGS)) {
    assert.ok(fs.existsSync(path.join(ROOT, "docs", "en", `${en}.md`)), `docs/en/${en}.md mora postojati`);
    const stub = path.join(ROOT, "docs", "en", hr, "index.html");
    assert.ok(fs.existsSync(stub), `docs/en/${hr}/index.html mora preusmjeravati (stari, već indeksirani URL)`);
    const html = fs.readFileSync(stub, "utf8");
    assert.ok(html.includes(`url=../${en}/`) && html.includes(`href="https://mojerute.app/docs/en/${en}/"`), `preusmjerenje ${hr} -> ${en} nije ispravno (canonical mora biti na mojerute.app)`);
    assert.ok(!html.includes("noindex") && !html.includes("github.io"), `preusmjerenje ${hr}: bez noindexa i bez stare github.io adrese`);
    assert.ok(tpl.includes(`"${hr}/": "${en}/"`) && tpl.includes(`"${en}/": "${hr}/"`), `overrides/main.html hreflang mapa mora imati ${hr} <-> ${en}`);
  }
  assert.ok(fs.readFileSync(path.join(ROOT, "tools", "gen_sitemap.py"), "utf8").includes("docs_en_slugs.json"), "gen_sitemap.py mora koristiti istu mapu slugova");
});

test("SEO: stara github.io adresa trajno preusmjerava na mojerute.app (bez noindexa, svi URL-ovi iz sitemapa)", () => {
  const issueCfg = path.join(ROOT, ".github", "ISSUE_TEMPLATE", "config.yml");
  if (fs.existsSync(issueCfg)) assert.ok(!fs.readFileSync(issueCfg, "utf8").includes("github.io"), "ISSUE_TEMPLATE link mora biti na mojerute.app");
  const wfPath = path.join(ROOT, ".github", "workflows", "pages.yml");
  if (!fs.existsSync(wfPath)) return; // privatni repo nema pages.yml
  const wf = fs.readFileSync(wfPath, "utf8");
  const gh = wf.slice(wf.indexOf("Pripremi redirect za stari GitHub Pages"));
  const tpl = gh.slice(gh.indexOf('tpl = """'), gh.indexOf('"""', gh.indexOf('tpl = """') + 9));
  assert.ok(tpl.includes('rel="canonical" href="{url}"') && tpl.includes('http-equiv="refresh" content="0; url={url}"'), "stub mora imati canonical i meta refresh 0");
  assert.ok(!tpl.includes("noindex"), "stub na github.io ne smije imati noindex (Google tada ne prenosi signale na mojerute.app)");
  assert.ok(gh.includes("_pages/sitemap.xml") && gh.includes("docs_en_slugs.json"), "stubovi se generiraju za sve URL-ove iz sitemapa i stare EN slugove");
  assert.ok(wf.includes("_pages/_redirects"), "Cloudflare Pages _redirects (301) za stare EN slugove");
});

test("Pregled karta: gumb Bez vožnji na posao (#homeMapMtbHikeBtn) isključuje rute s cm=1", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(script.includes("let excludeCommuteMap = false;"), "app.js mora imati stanje excludeCommuteMap");
  assert.ok(script.includes("if (excludeCommuteMap && t.cm) return false;"), "applyFilters mora skrivati t.cm kad je excludeCommuteMap uključen");
  const idx = script.indexOf('document.getElementById("homeMapMtbHikeBtn").onclick');
  assert.ok(idx > 0, "homeMapMtbHikeBtn handler mora postojati");
  const body = script.slice(idx, idx + 260);
  assert.ok(body.includes("excludeCommuteMap = true;"), "klik na Bez vožnji na posao mora uključiti excludeCommuteMap");
  assert.ok(html.includes(".mini-btn.active"), "index.html mora stilizirati .mini-btn.active kako bi se vidjelo koji je gumb aktivan");
  assert.ok(script.includes("Commuting") && html.includes('data-feed="commute"'), "oznake i filter moraju koristiti Commuting u obje jezične verzije");
  assert.ok(script.includes('let homeFeedFilter = "all";') && script.includes('setHomeFeedPill("long")'), "Nedavne aktivnosti moraju startati na Sve i sinkronizirati se s gumbima iznad karte");
  assert.ok(script.includes('data-act="commute"') && script.includes("toggleCommuteOnTrack("), "kartice biciklističkih ruta u listi moraju imati brzi toggle Commuting");
  assert.ok(script.includes("homeMapCommuteBtn") && script.includes("onlyCommuteMap") && script.includes("#a855f7"), "Commuting filter i ljubičasta boja #a855f7 moraju biti ugrađeni");
  assert.ok(script.includes('const compCnt = state.activeRoutes.filter(r => r && r.c !== "planned").length;'), "Drive sync popup mora odvojeno prikazati odrađene i planirane rute");
});

test("Commuting: mini-karta kartice koristi track.cm, brza oznaka ne mijenja vrstu, bočna traka poništava filtar", () => {
  const { script } = extractInlineAppScript();
  const fStart = script.indexOf("async function renderFeedCardMap(canvas, track)");
  assert.ok(fStart > 0, "renderFeedCardMap mora postojati");
  const fBody = script.slice(fStart, script.indexOf("\n    }\n", fStart));
  assert.ok(fBody.includes('track.cm ? "#a855f7"'), "mini-karta mora bojati po track.cm");
  assert.ok(!/\bt\.cm\b/.test(fBody), "renderFeedCardMap nema varijablu t (ReferenceError ruši crtanje rute)");
  const tStart = script.indexOf("async function toggleCommuteOnTrack(");
  const tBody = script.slice(tStart, script.indexOf("\n    }\n", tStart));
  assert.ok(!tBody.includes("buildEditedLocalTrack("), "brza oznaka ne smije prerazvrstati rutu preko buildEditedLocalTrack");
  assert.ok(!tBody.includes("activity_type"), "brza oznaka ne smije slati activity_type poslužitelju (mijenja c)");
  assert.ok(tBody.includes('cm: nextCm, cm_src: "manual"'), "brza oznaka mijenja samo cm i cm_src");
  const pStart = script.indexOf('document.querySelectorAll("[data-preset]").forEach');
  const pBody = script.slice(pStart, pStart + 600);
  assert.ok(pBody.includes("excludeCommuteMap = false;") && pBody.includes("onlyCommuteMap = false;"), "izbor skupine u bočnoj traci mora poništiti commute filtar");
});

test("Pregled pilule (#homeFeedPills): klik na bilo koju kategoriju sinkronizira i kartu iznad", () => {
  const { script } = extractInlineAppScript();
  const hStart = script.indexOf('document.getElementById("homeFeedPills").querySelectorAll("[data-feed]").forEach(b =>');
  assert.ok(hStart > 0, "homeFeedPills handler mora postojati");
  const hBody = script.slice(hStart, hStart + 260);
  assert.ok(hBody.includes("syncHomeFiltersToMap(false);"), "svaka pilula u #homeFeedPills mora ažurirati i kartu preko syncHomeFiltersToMap(false)");
});

test("Share Card (#shareCardBtn / #shareCardModal): lokalni PNG, privacy zone i sve 4 podloge bez API ključa", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes('id="shareCardBtn"') && html.includes('data-en="Share">Podijeli</span>'), "kartica rute mora imati gumb Podijeli / Share");
  assert.ok(html.includes('id="shareCardModal"') && html.includes('id="shareCardCanvas"'), "modal #shareCardModal i canvas moraju postojati");
  const scStart = script.indexOf("async function renderShareCardCanvas(track)");
  assert.ok(scStart > 0, "renderShareCardCanvas mora postojati u app.js");
  const scBody = script.slice(scStart, scStart + 15000);
  assert.ok(scBody.includes("trimPointsWithPrivacyZones"), "Share Card mora poštovati privacy zone korisnika");
  assert.ok(scBody.includes('ctx.filter = "invert(92%) hue-rotate(180deg)'), "tamna podloga mora koristiti lokalni canvas filter bez API ključa");
  assert.ok(scBody.includes("detectClimbs"), "visinski profil mora podržavati ClimbPro Cat. oznake");
});

test("Share Card: CSP img-src pokriva sve podloge, uspon bez dvostrukog +, Cat. oznake se crtaju", () => {
  const { html, script } = extractInlineAppScript();
  const csp = (html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/) || [])[1] || "";
  const imgSrc = ((csp.match(/img-src ([^;]+)/) || [])[1] || "").split(/\s+/).filter(x => x.startsWith("https://"));
  const allowed = (host) => imgSrc.some(src => {
    const h = new URL(src.replace("*.", "wildcard.")).hostname;
    if (src.includes("://*.")) { const base = h.replace(/^wildcard\./, ""); return host.endsWith("." + base); }
    return host === h;
  });
  const tStart = script.indexOf("const TILE_URLS = {");
  const tBlock = script.slice(tStart, script.indexOf("};", tStart));
  const hosts = [...tBlock.matchAll(/https:\/\/([a-z0-9.-]+)\//g)].map(m => m[1]);
  assert.ok(hosts.length >= 4, "TILE_URLS mora imati 4 podloge");
  for (const h of hosts) assert.ok(allowed(h), `CSP img-src mora dopustiti ${h} (inače je podloga prazna)`);
  const scStart = script.indexOf("async function renderShareCardCanvas(track)");
  const scBody = script.slice(scStart, scStart + 15000);
  assert.ok(!scBody.includes("`+${fmtEle("), "fmtEle(…, true) već dodaje +, ne smije biti ++");
  assert.ok(!scBody.includes("cl.cat.num") && !scBody.includes("cl.endIdx"), "detectClimbs vraća cat kao tekst i idx1");
  const sStart = script.indexOf("function syncHomeFiltersToMap(");
  const sBody = script.slice(sStart, sStart + 1600);
  const elseIdx = sBody.indexOf("activeCats.add(homeFeedFilter);");
  assert.ok(elseIdx > 0 && sBody.slice(elseIdx, elseIdx + 300).includes("onlyCommuteMap = false;"), "pilula kategorije mora poništiti Commuting filtar karte");
  assert.ok(html.includes('id="cubeShareBtn"') && html.includes('data-sc-bm="cube"'), "3D Kocka i Share modal moraju imati gumb za dijeljenje 3D kadra");
  assert.ok(script.includes("preserveDrawingBuffer: true") && script.includes("captureCubeShareSnapshot"), "WebGLRenderer mora podržavati snimanje 3D kadra za Share karticu");
  assert.ok(!script.includes("t.wx && !t.cm"), "vrijeme na kartici i detaljima rute mora se vidjeti i kad je ruta Commuting");
});

test("3D Share: snimka nosi ID rute iz 3D Kocke, Kocka reže privacy zone, kadar se ne reže (contain)", () => {
  const { script } = extractInlineAppScript();
  assert.ok(!/\bactiveTrack\?\./.test(script), "activeTrack ne postoji (ReferenceError ruši Podijeli u 3D Kocki)");
  assert.ok(script.includes("trackId: cubeTrackId"), "snimka 3D kadra mora nositi ID rute otvorene u 3D Kocki");
  const oStart = script.indexOf("async function openCube3D()");
  const oBody = script.slice(oStart, oStart + 2500);
  assert.ok(oBody.includes("trimPointsWithPrivacyZones") && oBody.includes("isDemoTrack(selectedTrack)"), "3D Kocka mora rezati početak/kraj u privacy zoni prije crtanja (kadar ide u Share PNG)");
  assert.ok(script.includes("getOpaqueBounds") && script.includes("Math.min((mapBox.w * 0.92) / cb.sw, (mapBox.h * 0.92) / cb.sh)"), "3D kadar u kartici mora biti contain uz rezanje prozirnog ruba i maksimalni zoom");
  assert.ok(script.includes("boxW * 0.88") && script.includes("Math.min(1.95,"), "2D Share PNG mora koristiti kontinuirani zoom do 88% okvira");
  assert.ok(script.includes('data-act="share"') && script.includes('mode === "share"'), "kartice u Nedavnim aktivnostima moraju imati gumb Podijeli uz map/cube/fly");
  assert.ok(script.includes("paddingBottomRight: [detW, 55]") && script.includes("requestAnimationFrame(() => { if (selectedTrack === t && appView === \"map\") doFitTrack(); })"), "selectTrack mora centrirati rutu nakon invalidateSize i uzeti u obzir širinu panela detalja");
});

test("Usporedba prolazaka: klik na redak/točku otvara oblačić, gumb ↗ otvara kartu, opcija oba smjera", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("function getMatchedRides(t, includeReverse = false)"), "getMatchedRides mora podržavati opciju obrnutog smjera");
  assert.ok(script.includes('data-cmppick=') && script.includes('id="cmpPop"'), "Usporedba prolazaka mora imati klikabilne točke/retke i oblačić #cmpPop");
  assert.ok(script.includes('data-cmpjump=') && script.includes('Otvori na karti'), "otvaranje rute na karti ide preko posebnog gumba u oblačiću/tablici");
  assert.ok(script.includes('cmpDirSameBtn') && script.includes('cmpDirBothBtn'), "zaglavlje modala mora nuditi prebacivanje Isti smjer / Oba smjera");
  assert.ok(script.includes('pop.classList.add("hidden")'), "klik izvan oblačića ili Escape mora sakriti oblačić");
});

test("Self-hosted API token: pamti se u localStorage samo izvan statičnog/demo moda", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("function getStoredApiToken()") && script.includes("function setStoredApiToken(tok)"), "helperi za trajni API token moraju postojati");
  assert.ok(script.includes("if (!isSelfHostedRuntime()) return") && script.includes('localStorage.setItem("moje_rute_api_token"'), "token se pamti u localStorage isključivo na self-hosted instanci");
  assert.ok(!script.includes('sessionStorage.setItem("moje_rute_api_token"'), "token se više ne sprema samo u sessionStorage");
});

test("Self-hosted API token: getStoredApiToken radi izvan init callbacka (bez ReferenceError)", () => {
  const { script } = extractInlineAppScript();
  const grab = (name) => {
    const i = script.indexOf(`function ${name}(`);
    assert.ok(i >= 0, `${name} mora postojati`);
    let depth = 0, j = script.indexOf("{", i);
    for (let k = j; k < script.length; k++) {
      if (script[k] === "{") depth++;
      else if (script[k] === "}" && --depth === 0) return script.slice(i, k + 1);
    }
    throw new Error(`${name} nije zatvoren`);
  };
  const src = ["isStaticHostedRuntime", "isSelfHostedRuntime", "getStoredApiToken", "setStoredApiToken"].map(grab).join("\n");
  const mkStore = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  const run = (hostname, ss = {}) => {
    const localStorage = mkStore(), sessionStorage = mkStore(ss);
    const api = new Function("location", "DEMO_ONLY", "GoogleDriveSync", "localStorage", "sessionStorage",
      `${src}\nreturn { getStoredApiToken, setStoredApiToken };`)(
      { hostname, protocol: "http:" }, false, { hasEmbeddedClientId: () => false }, localStorage, sessionStorage);
    return { api, localStorage, sessionStorage };
  };
  const self = run("192.168.0.50", { moje_rute_api_token: "stari" });
  assert.equal(self.api.getStoredApiToken(), "stari", "self-hosted: stari sessionStorage token se seli");
  assert.equal(self.localStorage.getItem("moje_rute_api_token"), "stari");
  assert.equal(self.sessionStorage.getItem("moje_rute_api_token"), null);
  const pages = run("moje-rute-app.github.io");
  pages.api.setStoredApiToken("x");
  assert.equal(pages.localStorage.getItem("moje_rute_api_token"), null, "github.io: token se ne sprema");
  assert.equal(pages.api.getStoredApiToken(), "");
  const custom = run("mojerute.app");
  custom.api.setStoredApiToken("x");
  assert.equal(custom.localStorage.getItem("moje_rute_api_token"), null, "mojerute.app: token se ne sprema");
  assert.equal(custom.api.getStoredApiToken(), "");
});

test("Statistika: hijerarhijski filtri (Biciklizam sve -> MTB/Gravel/Cesta/Opći) i odvojeno Planinarenje/Hodanje", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("function matchesActGroup(t, grp, noCommute = false)") && script.includes("isBikeFilterVal("), "matchesActGroup mora podržavati podtipove biciklizma, planinarenje, hodanje i Bez commutinga");
  assert.ok(script.includes('value="bike"') && script.includes('id="sumNoCommuteChk"') && script.includes("sum-grp-row"), "Sažetak mora imati Biciklizam (sve), Bez commutinga i hijerarhijsku tablicu");
  assert.ok(script.includes('data-yfilter="hike"') && script.includes('data-yfilter="walk"') && script.includes("bar-seg-hike") && script.includes("bar-seg-walk"), "Godine moraju odvojiti Planinarenje i Hodanje");
  assert.ok(script.includes('data-recbike="bike_mtb"') && script.includes("Najdulja šetnja (hodanje)"), "Rekordi moraju odvojiti biciklističke podtipove, planinarenje i hodanje");
});

test("Commuting prijenos s poslužitelja: samo cm/cm_src, cloud ručne oznake ostaju, uparivanje po ID-u ili aktivnosti", () => {
  const C = loadCloudAccount();
  assert.equal(C.isPatchName("moje_rute_patch_commute_20261218T080000Z.json"), true);
  assert.equal(C.isPatchName("moje_rute_inbox_x.json"), false);
  assert.equal(C.isInboxName("moje_rute_patch_commute_x.json"), false, "stare verzije appa ne smiju vidjeti patch kao inbox");
  assert.throws(() => C.parseCommutePatchPayload(JSON.stringify({ kind: "garmin_inbox", tracks: [] })));
  const patches = C.parseCommutePatchPayload(JSON.stringify({ kind: "commute_patch", commute: [
    { id: "g1", d: "2025-03-03", t: "07:30", km: 8.1, dur: 1500, cm: 1, n: "<b>x</b>", p: "trasa" },
    { id: "gX", d: "2025-03-04", t: "07:31", km: 8.0, dur: 1490, cm: 1 },
    { id: "g3", d: "2025-03-05", t: "07:30", km: 8.0, dur: 1500, cm: 1 },
    { id: "g4", d: "2025-03-06", t: "07:30", km: 8.0, dur: 1500, cm: 1 },
    { id: "g5", d: "2025-03-09", t: "07:30", km: 8.0, dur: 1500, cm: 1 },
    { id: "g6", d: "2025-03-10", t: "07:30", km: 8.0, dur: 1500, cm: 1 },
  ] }));
  assert.deepEqual(Object.keys(patches[0]).sort(), ["cm", "d", "dur", "id", "km", "t"], "naziv i trasa se ne prenose");
  const base = { n: "Voznja", c: "bike_mtb", ty: "cycling", km: 8.0, dur: 1500, p: "abc", updated_at: "2025-01-01T00:00:00Z" };
  const routes = [
    { ...base, id: "g1", d: "2025-03-03", t: "07:30" },                              // isti ID
    { ...base, id: "fit_2", d: "2025-03-04", t: "08:31" },                           // drugi ID, ista aktivnost (+1 h zona)
    { ...base, id: "g3", d: "2025-03-05", t: "07:30", cm: 0, cm_src: "manual" },     // u cloudu ručno odznačeno
    { ...base, id: "g4", d: "2025-03-06", t: "07:30", c: "planned" },               // planirana se ne dira
    { ...base, id: "a", d: "2025-03-09", t: "07:30" }, { ...base, id: "b", d: "2025-03-09", t: "07:31" }, // dvosmisleno
  ];
  const r = C.applyCommutePatches(routes, patches, "2026-12-18T08:00:00Z");
  assert.equal(r.changed, 2);
  assert.equal(r.keptManual, 1);
  assert.equal(r.ambiguous, 1);
  assert.equal(r.missing, 2);
  const g1 = r.routes.find(x => x.id === "g1"), f2 = r.routes.find(x => x.id === "fit_2");
  for (const x of [g1, f2]) {
    assert.equal(x.cm, 1); assert.equal(x.cm_src, "manual"); assert.equal(x.updated_at, "2026-12-18T08:00:00Z");
    assert.equal(x.n, "Voznja"); assert.equal(x.c, "bike_mtb"); assert.equal(x.ty, "cycling"); assert.equal(x.p, "abc");
  }
  assert.equal(r.routes.find(x => x.id === "g3").cm, 0, "ručna odznaka u cloudu ostaje");
  assert.equal(routes[0].cm, undefined, "ulazni niz se ne mijenja");
  const again = C.applyCommutePatches(r.routes, patches, "2026-12-19T08:00:00Z");
  assert.equal(again.changed, 0, "ponovno pokretanje ne mijenja ništa");
});

test("Commuting prijenos: FIT i Garmin API iste vožnje uparuju se bez trajanja, jutro i popodne se ne miješaju", () => {
  const C = loadCloudAccount();
  const base = { n: "Voznja", c: "bike_ride", ty: "cycling", p: "abc", src: "Lokalno (FIT)", updated_at: "2025-01-01T00:00:00Z" };
  const routes = [
    { ...base, id: "fit_a", d: "2026-07-21", t: "15:42", km: 5.95, dur: 2328 },              // trajanje 44 % (FIT ukupno vrijeme)
    { ...base, id: "fit_b", d: "2024-05-08", t: "16:38", km: 6.06, dur: 1667 },              // početak 3 min kasnije
    { ...base, id: "fit_c", d: "2018-10-23", t: "16:21", km: 6.38, dur: 2213 },              // km 3,3 %
    { ...base, id: "fit_d", d: "2018-10-15", t: "16:37", km: 5.90, dur: 1199 },              // km 19,5 %: druga vožnja
    { ...base, id: "fit_m", d: "2026-07-22", t: "08:30", km: 5.50, dur: 1300 },              // jutro
    { ...base, id: "fit_e", d: "2026-07-22", t: "16:31", km: 5.55, dur: 1700 },              // popodne, razmak 8 h
    { ...base, id: "fit_x", d: "2019-09-16", t: "08:17", km: 5.24, dur: 1054 },              // dan ranije: druga vožnja
    { ...base, id: "fit_y", d: "2026-07-24", t: "08:30", km: 5.5, dur: 1300, cm: 1, cm_src: "manual" }, // već označeno
  ];
  const patches = [
    { id: "g1", d: "2026-07-21", t: "15:42", km: 5.84, dur: 1291, cm: 1 },
    { id: "g2", d: "2024-05-08", t: "16:35", km: 5.95, dur: 1687, cm: 1 },
    { id: "g3", d: "2018-10-23", t: "16:21", km: 6.17, dur: 1928, cm: 1 },
    { id: "g4", d: "2018-10-15", t: "16:36", km: 4.75, dur: 1068, cm: 1 },
    { id: "g5", d: "2026-07-22", t: "16:31", km: 5.50, dur: 1250, cm: 1 },
    { id: "g6", d: "2019-09-17", t: "08:19", km: 5.20, dur: 1000, cm: 1 },
    { id: "g7", d: "2026-07-24", t: "08:31", km: 5.5, dur: 900, cm: 1 },
  ];
  const r = C.applyCommutePatches(routes, patches, "2026-12-18T09:00:00Z");
  const cm = (id) => r.routes.find((x) => x.id === id).cm;
  assert.equal(cm("fit_a"), 1); assert.equal(cm("fit_b"), 1); assert.equal(cm("fit_c"), 1); assert.equal(cm("fit_e"), 1);
  assert.equal(cm("fit_d"), undefined, "km 19 % nije ista vožnja");
  assert.equal(cm("fit_m"), undefined, "popodnevna oznaka ne smije pasti na jutarnju vožnju");
  assert.equal(cm("fit_x"), undefined, "vožnja dan ranije u isto vrijeme nije ista");
  assert.deepEqual([r.changed, r.already, r.keptManual, r.missing, r.ambiguous], [4, 1, 0, 2, 0]);
  assert.equal(C.isSameActivity(patches[0], routes[0]), false, "dedup inboxa ostaje strog");
});

test("Commuting prijenos: app ga čita s posebnim prefiksom i pusha vault samo kad nešto promijeni", () => {
  const { script } = extractInlineAppScript();
  assert.ok(script.includes("async function pullCommutePatches()") && script.includes("Cloud.PATCH_PREFIX"), "app mora čitati moje_rute_patch_* datoteke");
  assert.ok(script.includes("Cloud.applyCommutePatches(state.activeRoutes"), "oznake se primjenjuju na već spojeno stanje");
  assert.ok(script.includes("(cmRes && cmRes.changed > 0)"), "promjena oznaka mora pokrenuti push vaulta");
  assert.ok(script.includes("cmPatch.fileIds.length && (pushed || !cmRes || cmRes.changed === 0)"), "patch datoteka se briše tek nakon pusha");
});

test("3D prikazi: gumbi i natpisi prate jezik i nakon klika", () => {
  const { script } = extractInlineAppScript();
  const src = script.match(/function tr\(hr, en\)[^\n]*/)[0] + "\n" + script.match(/function setReliefLabel\(btn, val\) \{[\s\S]*?\n    \}/)[0];
  const ctx = vm.createContext({ APP_LANG: "en" });
  vm.runInContext(src, ctx);
  const btn = { dataset: { en: "Relief 1.4×", hrText: "Reljef 1.4×" }, textContent: "" };
  ctx.setReliefLabel(btn, 2);
  assert.equal(btn.textContent, "Relief 2.0×");
  assert.deepEqual(btn.dataset, { en: "Relief 2.0×", hrText: "Reljef 2.0×" }, "promjena jezika ne smije vratiti 1.4×");
  ctx.APP_LANG = "hr";
  ctx.setReliefLabel(btn, 1);
  assert.equal(btn.textContent, "Reljef 1.0×");
  assert.ok(script.includes('${tr("Pauza", "Pause")}'), "Play/Pause mora ići kroz tr()");
  assert.ok(!/textContent = "Reljef /.test(script), "bez hardkodiranog hrvatskog natpisa");
});

test("First-party metrike: šalju se samo na mojerute.app, poštuju opt-out i bez duplikata", () => {
  const { script } = extractInlineAppScript();
  const grab = (name) => {
    const i = script.indexOf(`function ${name}(`);
    let d = 0, k = script.indexOf("{", i);
    for (; k < script.length; k++) {
      if (script[k] === "{") d++;
      else if (script[k] === "}" && --d === 0) return script.slice(i, k + 1);
    }
    throw new Error(name);
  };
  const src = `const SENT_APP_METRICS = new Set();\n${grab("isAppMetricsOptedOut")}\n${grab("sendAppMetric")}`;
  const run = (hostname, optout = null) => {
    const sent = [];
    const localStorage = { getItem: (k) => (k === "moje_rute_metrics_optout" ? optout : null) };
    const ctx = vm.createContext({
      APP_LANG: "hr",
      location: { hostname },
      localStorage,
      Blob: function (parts) { this.parts = parts; },
      navigator: { sendBeacon: (url, blob) => { sent.push({ url, body: JSON.parse(blob.parts[0]) }); return true; } }
    });
    vm.runInContext(src, ctx);
    return { ctx, sent };
  };
  const local = run("192.168.0.50");
  assert.equal(local.ctx.sendAppMetric("app_session_own"), false, "self-hosted ne smije slati metrike");
  assert.equal(local.sent.length, 0);
  const opted = run("mojerute.app", "1");
  assert.equal(opted.ctx.sendAppMetric("app_session_own"), false, "opt-out mora blokirati slanje");
  assert.equal(opted.sent.length, 0);
  const prod = run("mojerute.app");
  assert.equal(prod.ctx.sendAppMetric("app_3d_flyover"), true);
  assert.equal(prod.ctx.sendAppMetric("app_3d_flyover"), false, "duplikat u istoj sesiji se ne šalje");
  assert.equal(prod.sent.length, 1);
  assert.equal(prod.sent[0].url, "/metrics/event");
  assert.equal(prod.sent[0].body.event, "app_3d_flyover");
});

test("Status semafor: Garmin Live badge (ok/warn) i Drive lastSyncAt u localStorage", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes(".src-pill.ok") && html.includes(".src-pill.warn"), "CSS mora imati ok/warn stil za semafor");
  assert.ok(script.includes("serverHealth.garmin_connected"), "renderHomeSourceCard mora čitati garmin_connected");
  assert.ok(script.includes('LAST_SYNC_KEY = "moje_rute_cloud_last_sync_v1"'), "Drive sync mora pamtiti zadnji sync u localStorage");
  assert.ok(script.includes("localStorage.removeItem(LAST_SYNC_KEY)"), "Odjava mora brisati LAST_SYNC_KEY");
});

test("Smjer kretanja na odabranoj ruti: computeRouteDirectionArrows i zoomend/highlightPane", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function computeRouteDirectionArrows(");
  const i1 = script.indexOf("function renderDirectionArrows(", i0);
  assert.ok(i0 !== -1 && i1 !== -1, "computeRouteDirectionArrows mora postojati u app.js");
  const ctx = { Math, Array };
  vm.createContext(ctx);
  vm.runInContext(script.slice(i0, i1), ctx);

  // Kratki segment (< 90 px) se preskače
  assert.equal(ctx.computeRouteDirectionArrows([[{ x: 0, y: 0 }, { x: 60, y: 0 }]]).length, 0);

  // Segment od 300 px dobiva strelice na ~90 px razmaku, nijedna bliže od 20 px od Start/Cilj
  const tris = ctx.computeRouteDirectionArrows([[{ x: 0, y: 0 }, { x: 300, y: 0 }]]);
  assert.ok(tris.length >= 2 && tris.length <= 4, `Očekivano 2-4 strelice, dobiveno ${tris.length}`);
  for (const [tip, left, right] of tris) {
    assert.ok(tip.x > left.x && tip.x > right.x, "Vrh strelice mora pokazivati udesno (+x)");
    const cx = (tip.x + left.x + right.x) / 3;
    assert.ok(cx >= 20 && cx <= 280, "Strelica ne smije biti bliže od 20 px od Start/Cilj");
  }

  // Obrnuti smjer okreće pikselski kut za 180°
  const revTris = ctx.computeRouteDirectionArrows([[{ x: 300, y: 0 }, { x: 0, y: 0 }]]);
  assert.ok(revTris.length >= 2);
  assert.ok(revTris[0][0].x < revTris[0][1].x, "Obrnuta ruta mora imati vrh ulijevo (-x)");

  // Prekid GPS-a: preskače kratki segment i ne crta preko rupe
  const gapTris = ctx.computeRouteDirectionArrows([
    [{ x: 0, y: 0 }, { x: 50, y: 0 }],
    [{ x: 200, y: 0 }, { x: 400, y: 0 }]
  ]);
  assert.ok(gapTris.length >= 1);
  for (const [tip] of gapTris) {
    assert.ok(tip.x >= 200, "Strelice smiju biti samo na drugom segmentu");
  }

  // Gornja granica <= 40 strelica po prozoru na jako dugoj ruti
  const manyTris = ctx.computeRouteDirectionArrows([[{ x: 0, y: 0 }, { x: 20000, y: 0 }]]);
  assert.equal(manyTris.length, 40, `Granica <= 40 strelica, dobiveno ${manyTris.length}`);

  // Prozor karte (viewBounds): na dugom segmentu crta samo strelice u prozoru na ~90 px razmaku
  const winTris = ctx.computeRouteDirectionArrows(
    [[{ x: 0, y: 0 }, { x: 20000, y: 0 }]],
    { viewBounds: { minX: 5000, minY: -200, maxX: 6000, maxY: 200 } }
  );
  assert.ok(winTris.length >= 10 && winTris.length <= 12, `Očekivano 10-12 strelica u 1000 px prozoru, dobiveno ${winTris.length}`);
  const winCenters = winTris.map(([tip, left, right]) => (tip.x + left.x + right.x) / 3);
  for (let i = 0; i < winCenters.length; i++) {
    assert.ok(winCenters[i] >= 5000 && winCenters[i] <= 6000, "Strelica mora biti unutar viewBounds");
    if (i > 0) {
      assert.ok(Math.abs((winCenters[i] - winCenters[i - 1]) - 90) < 1e-6, "Razmak mora ostati 90 px");
    }
  }

  // Faza razmaka vezana uz početak rute: pomak prozora ne pomiče postojeće strelice
  const shiftedTris = ctx.computeRouteDirectionArrows(
    [[{ x: 0, y: 0 }, { x: 20000, y: 0 }]],
    { viewBounds: { minX: 5025, minY: -200, maxX: 6025, maxY: 200 } }
  );
  const shiftedCenters = shiftedTris.map(([tip, left, right]) => (tip.x + left.x + right.x) / 3);
  const overlap = winCenters.filter(cx => cx >= 5025 && cx <= 6000);
  assert.ok(overlap.length >= 9);
  for (const cx of overlap) {
    assert.ok(shiftedCenters.some(sc => Math.abs(sc - cx) < 1e-6), "Postojeće strelice ne smiju plesati pri pomaku prozora");
  }

  // Segment potpuno izvan viewBounds vraća 0 strelica
  assert.equal(
    ctx.computeRouteDirectionArrows([[{ x: 0, y: 0 }, { x: 1000, y: 0 }]], { viewBounds: { minX: 2000, minY: -100, maxX: 3000, maxY: 100 } }).length,
    0
  );

  // Provjera da app.js koristi zoom < 12 guard, zoomend moveend, pad(0.2) i highlightPane (hiRenderer)
  assert.ok(script.includes("zoom < 12"), "Ispod zooma 12 strelice se ne smiju crtati");
  assert.ok(script.includes('map.on("zoomend moveend", scheduleDirectionArrows)'), "zoomend i moveend moraju osvježavati strelice");
  assert.ok(script.includes("map.getBounds().pad(0.2)"), "Prozor karte mora koristiti ~20 % marginu");
  assert.ok(script.includes("renderDirectionArrows(segs)"), "renderTrackMarkersAndBtns mora crtati strelice");
});

test("Učitaj: lokalni uvoz GPX-a i ZIP-a prolazi do prikaza, Drive synca i poruke o uspjehu", async () => {
  const { script } = extractInlineAppScript();
  const start = script.indexOf('document.getElementById("uploadSubmitBtn").onclick = async () => {');
  const end = script.indexOf("let syncToastTimer", start);
  assert.ok(start !== -1 && end !== -1, "Nije pronađen handler gumba Učitaj");
  const runUpload = async (fileName) => {
    const els = {};
    const el = (id) => (els[id] ??= { value: "", checked: false, style: {}, textContent: "" });
    const calls = [];
    // Bez globala "files": svaka nedefinirana varijabla u handleru mora srušiti test.
    const ctx = vm.createContext({
      document: { getElementById: el },
      uploadFiles: [{ name: fileName, size: 10, arrayBuffer: async () => new ArrayBuffer(10) }],
      uploadTargetSel: { value: "idb_completed" },
      uploadStatus: el("uploadStatus"),
      uploadInput: el("uploadInput"),
      uploadModal: { classList: { remove() {} } },
      uploadTypeUserChanged: false,
      uploadAutoCloseTimer: null,
      setTimeout: () => 0,
      clearTimeout() {},
      LOCAL_ROUTES: [],
      tr: (hr) => hr,
      fmtRuteWord: () => "ruta",
      fmtDist: (km) => `${km} km`,
      fmtCount: () => "",
      parseAnyRouteFile: async () => [{ id: "r1", km: 5 }],
      filterDuplicateImportedRoutes: (added) => ({ unique: added, duplicates: 0 }),
      clearDriveTombstonesFor() {},
      clearGpxTrackPicker() {},
      MojeRuteDB: { putMany: async (rows) => { calls.push(`db:${rows.length}`); } },
      sendAppMetric: (event) => { calls.push(event); },
      refreshFromLocalDb: async (id) => { calls.push(`refresh:${id}`); },
      maybeAutoHideDemoRoutes() {},
      syncCloudIfSignedIn: async () => { calls.push("sync"); }
    });
    vm.runInContext(script.slice(start, end), ctx);
    await els.uploadSubmitBtn.onclick();
    return { calls, status: els.uploadStatus.textContent };
  };
  const gpx = await runUpload("ruta.gpx");
  assert.match(gpx.status, /^Spremljeno u IndexedDB: 1 ruta/);
  assert.deepEqual(gpx.calls, ["db:1", "app_import_file", "refresh:r1", "sync"]);
  const zip = await runUpload("Export.ZIP");
  assert.match(zip.status, /^Spremljeno u IndexedDB: 1 ruta/);
  assert.deepEqual(zip.calls, ["db:1", "app_import_zip", "refresh:r1", "sync"]);
});

test("demoFitTracks: demo karta se uklapa na europske rute, korisničke rute ne dira", () => {
  const { script } = extractInlineAppScript();
  const start = script.indexOf("function demoFitTracks(");
  const src = script.slice(start, script.indexOf("// SEARCH_HELPERS_START", start));
  const ctx = vm.createContext({ isDemoTrack: (t) => !!t.demo, getBBox: (t) => t.bbox });
  vm.runInContext(src, ctx);
  const hr = { demo: true, bbox: [44, 15, 45, 16] };
  const si = { demo: true, bbox: [46, 14, 46.5, 15] };
  const far = { demo: true, bbox: [-14, -73, -13, -72] };
  const own = { bbox: [-14, -73, -13, -72] };
  assert.deepEqual([...ctx.demoFitTracks([hr, si, far])], [hr, si]);
  assert.deepEqual([...ctx.demoFitTracks([hr, own])], [hr, own], "vlastite rute se nikad ne izostavljaju");
  assert.deepEqual([...ctx.demoFitTracks([far, far])], [far, far], "bez europskih ruta ostaju sve");
});

test("Visinski profil: maxProfileGrade radi i kad je razmak točaka manji od 20 m", () => {
  const ctx = loadPureNavAndGeoHelpers();
  // 0,7 km, 48 točaka (korak ~15 m), jednolik uspon 10 %
  const dense = Array.from({ length: 48 }, (_, i) => (i * 700 * 0.1) / 47);
  assert.ok(Math.abs(ctx.maxProfileGrade(dense, 0.7) - 10) < 0.01);
  // Rjeđi profil: nagib između susjednih točaka (100 m), a iznad 35 % je šum
  assert.ok(Math.abs(ctx.maxProfileGrade([0, 5, 25, 25], 0.3) - 20) < 0.01);
  assert.equal(ctx.maxProfileGrade([0, 90, 90], 0.2), 0);
});

test("Google pločice prate jezik aplikacije, a offline vrijede i ranije spremljene", async () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function googleTileUrl(");
  const ctx = vm.createContext({ APP_LANG: "hr" });
  vm.runInContext(script.slice(i0, script.indexOf("// Gumb ima data-en", i0)), ctx);
  assert.equal(ctx.googleTileUrl("m"), "https://mt{s}.google.com/vt/lyrs=m&hl=hr&x={x}&y={y}&z={z}");
  ctx.APP_LANG = "en";
  assert.equal(ctx.googleTileUrl("y", { s: 1, x: 5, y: 6, z: 7 }), "https://mt1.google.com/vt/lyrs=y&hl=en&x=5&y=6&z=7");
  assert.doesNotMatch(script, /vt\/lyrs=[myp]&x=/, "podloga s natpisima mora ići kroz googleTileUrl");

  const sw = fs.readFileSync(path.join(ROOT, "www", "sw.js"), "utf8");
  const j0 = sw.indexOf("async function matchTileInAnyLang(");
  const swCtx = vm.createContext({});
  vm.runInContext(sw.slice(j0, sw.indexOf("\n}", j0) + 2), swCtx);
  const cacheWith = (...urls) => ({ match: async (u) => (urls.includes(u) ? u : undefined) });
  const req = new URL("https://mt1.google.com/vt/lyrs=m&hl=hr&x=5&y=6&z=7");
  const old = "https://mt1.google.com/vt/lyrs=m&x=5&y=6&z=7";
  const en = "https://mt1.google.com/vt/lyrs=m&hl=en&x=5&y=6&z=7";
  assert.equal(await swCtx.matchTileInAnyLang(cacheWith(old), req), old);
  assert.equal(await swCtx.matchTileInAnyLang(cacheWith(en), req), en);
  assert.equal(await swCtx.matchTileInAnyLang(cacheWith(), req), undefined);
});

test("VERSION je jedini izvor verzije u site/, www/ i CHANGELOG*", () => {
  const ver = fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim();
  assert.match(ver, /^\d+\.\d+\.\d+$/, "VERSION mora biti u formatu X.Y.Z");
  const siteHr = fs.readFileSync(path.join(ROOT, "site/index.html"), "utf8");
  const siteEn = fs.readFileSync(path.join(ROOT, "site/en/index.html"), "utf8");
  const appHtml = fs.readFileSync(path.join(ROOT, "www/index.html"), "utf8");
  const chEn = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
  const chHr = fs.readFileSync(path.join(ROOT, "CHANGELOG.hr.md"), "utf8");
  assert.ok(siteHr.includes(`"softwareVersion": "${ver}"`) && siteHr.includes(`Moje Rute v${ver}`), "site/index.html mora pratiti VERSION");
  assert.ok(siteEn.includes(`"softwareVersion": "${ver}"`) && siteEn.includes(`My Routes v${ver}`), "site/en/index.html mora pratiti VERSION");
  assert.match(appHtml, new RegExp(`releases/tag/v${ver.replace(/\./g, "\\.")}"[^>]*>v${ver.replace(/\./g, "\\.")}</a>`), "www/index.html mora pratiti VERSION");
  const { script: appJs } = extractInlineAppScript();
  assert.ok(appJs.includes(`const APP_VERSION = "v${ver}";`), "app*.js mora pratiti VERSION");
  assert.ok(chEn.includes(`## [v${ver}]`), "CHANGELOG.md mora imati sekciju za VERSION");
  assert.ok(chHr.includes(`## [v${ver}]`), "CHANGELOG.hr.md mora imati sekciju za VERSION");
});

test("Telemetrija: device klasa, novi događaji u Workeru i iskren PRIVACY opis", () => {
  const { script } = extractInlineAppScript();
  const worker = fs.readFileSync(path.join(ROOT, "tools/cf-analytics-worker/worker.js"), "utf8");
  const privHr = fs.readFileSync(path.join(ROOT, "PRIVACY.hr.md"), "utf8");
  const privEn = fs.readFileSync(path.join(ROOT, "PRIVACY.md"), "utf8");

  assert.ok(script.includes('window.innerWidth < 640 ? "mobile" : "desktop"') || script.includes('(typeof window !== "undefined" && window.innerWidth < 640) ? "mobile" : "desktop"'), "sendAppMetric mora slati grubu klasu device");
  for (const ev of ["app_explorer", "app_route_open", "app_error_cat"]) {
    assert.ok(script.includes(`"${ev}"`), `app.js mora slati ${ev}`);
    assert.ok(worker.includes(`"${ev}"`), `worker.js mora dopustiti ${ev}`);
    assert.ok(privHr.includes(ev) && privEn.includes(ev), `PRIVACY docs moraju dokumentirati ${ev}`);
  }
  assert.ok(worker.includes("ALLOWED_DEVICES"), "worker.js mora validirati device allowlistom");
  assert.ok(!privHr.includes("U aplikaciji nema analitike ni telemetrije."), "PRIVACY.hr.md ne smije imati kontradiktornu tvrdnju");
  assert.ok(!privEn.includes("There is no analytics or telemetry inside the app."), "PRIVACY.md ne smije imati kontradiktornu tvrdnju");
});

test("Telemetrija bez ID-a: aktivni po danu/tjednu/mjesecu, opt-out i Worker odbacuje uid preglednika", async () => {
  const { script } = extractInlineAppScript();
  const block = script.slice(script.indexOf("function isAppMetricsOptedOut("), script.indexOf("function sendAppMetric("));
  const sendStart = script.indexOf("function sendAppMetric(");
  const send = script.slice(sendStart, script.indexOf("\n    }\n", sendStart) + 7);

  const run = (hostname, store, now) => {
    const sent = [];
    const ctx = vm.createContext({
      APP_LANG: "hr",
      location: { hostname },
      localStorage: {
        getItem: (k) => (k in store ? store[k] : null),
        setItem: (k, v) => { store[k] = String(v); },
        removeItem: (k) => { delete store[k]; }
      },
      Date: class extends Date { constructor(...a) { super(...(a.length ? a : [now])); } },
      Blob: function (parts) { this.parts = parts; },
      navigator: { sendBeacon: (_url, blob) => { sent.push(JSON.parse(blob.parts[0])); return true; } }
    });
    vm.runInContext(`const SENT_APP_METRICS = new Set();\n${block}\n${send}`, ctx);
    return { state: ctx.reportActivePeriods(), sent, targets: sent.map((e) => e.target) };
  };

  const store = { moje_rute_cohort: '{"id":"abcdefabcdef"}', moje_rute_seen: "1" };
  const first = run("mojerute.app", store, "2026-12-25T10:00:00Z"); // petak
  assert.equal(first.state, "new");
  assert.deepEqual(first.targets, ["day", "week", "month"]);
  assert.deepEqual(store, { moje_rute_last_visit: "2026-12-25" }, "stari ID se briše, ostaje samo datum");
  for (const e of first.sent) {
    assert.deepEqual(Object.keys(e).sort(), ["device", "event", "lang", "path", "target"], "payload ne smije imati ID ni datum");
  }
  const again = run("mojerute.app", store, "2026-12-25T20:00:00Z");
  assert.equal(again.state, "returning");
  assert.deepEqual(again.targets, []);
  assert.deepEqual(run("mojerute.app", store, "2026-12-27T10:00:00Z").targets, ["day"], "nedjelja je isti tjedan");
  assert.deepEqual(run("mojerute.app", store, "2026-12-28T10:00:00Z").targets, ["day", "week"], "ponedjeljak je novi tjedan");
  assert.deepEqual(run("mojerute.app", store, "2027-01-01T10:00:00Z").targets, ["day", "month"], "novi mjesec i godina unutar istog tjedna");

  const selfHosted = {};
  assert.equal(run("192.168.0.50", selfHosted, "2026-12-25T10:00:00Z").sent.length, 0);
  assert.deepEqual(selfHosted, {}, "self-hosted ne smije ništa zapisati");
  assert.equal(run("mojerute.app", { moje_rute_metrics_optout: "1" }, "2026-12-25T10:00:00Z").sent.length, 0);
  assert.ok(!script.includes("getRandomValues(arr)"), "app.js ne smije stvarati telemetrijski ID");
  assert.ok(script.includes('localStorage.removeItem("moje_rute_last_visit")'), "opt-out mora brisati datum");

  const workerSrc = fs.readFileSync(path.join(ROOT, "tools/cf-analytics-worker/worker.js"), "utf8");
  const worker = (await import(`data:text/javascript;base64,${Buffer.from(workerSrc).toString("base64")}`)).default;
  const post = async (body) => {
    const points = [];
    const env = { ALLOWED_ORIGIN: "https://mojerute.app", AE: { writeDataPoint: (p) => points.push(p) } };
    const res = await worker.fetch(new Request("https://mojerute.app/metrics/event", { method: "POST", body: JSON.stringify(body) }), env);
    return { status: res.status, blobs: points[0] && points[0].blobs };
  };
  const active = await post({ event: "app_active", lang: "hr", path: "/app/", target: "day", device: "mobile" });
  assert.equal(active.status, 202);
  assert.deepEqual(active.blobs, ["app_active", "hr", "/app/", "day", "mobile", ""]);
  assert.equal((await post({ event: "app_heartbeat", uid: "abcdefabcdef" })).blobs[5], "", "ID iz preglednika se odbacuje");
  assert.equal((await post({ event: "app_heartbeat", uid: "inst_abcdefabcdef" })).blobs[5], "");
  assert.equal((await post({ event: "selfhosted_heartbeat", uid: "inst_abcdefabcdef" })).blobs[5], "inst_abcdefabcdef");

  for (const f of ["PRIVACY.hr.md", "PRIVACY.md"]) {
    const txt = fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const word of ["app_active", "app_heartbeat", "selfhosted_heartbeat", "moje_rute_last_visit"]) assert.ok(txt.includes(word), `${f} mora opisati ${word}`);
    assert.ok(!txt.includes("moje_rute_cohort"), `${f} ne smije spominjati ukinuti ID`);
  }
});

test("Izbornik podloge karte: plutajući pill gumb na karti umjesto selecta u headeru", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(!html.includes('id="basemapSel"'), "gornji izbornik više ne smije sadržavati #basemapSel");
  assert.ok(html.includes('id="basemapControl"') && html.includes('id="basemapToggleBtn"') && html.includes('id="basemapMenu"'), "plutajući izbornik podloga mora postojati na karti");
  for (const key of ["gmap", "ghyb", "gter", "cyclosm", "dark", "topo", "otm", "sat"]) {
    assert.ok(html.includes(`data-bm="${key}"`), `nedostaje opcija podloge ${key}`);
  }
  assert.ok(script.includes("function getSelectedBasemap()"), "app-core.js mora definirati getSelectedBasemap()");
  assert.ok(!script.includes('getElementById("basemapSel")'), "stari #basemapSel više se ne smije referencirati");
});

test("Route Planner: Valhalla + BRouter URL, spajanje segmenata, GPX i CSP", () => {
  const { html, script } = extractInlineAppScript();
  assert.ok(html.includes("https://valhalla1.openstreetmap.de") && html.includes("https://brouter.de"), "CSP connect-src mora dopustiti Valhalla i BRouter");
  assert.ok(html.includes('id="openPlannerBtn"') && html.includes('id="plannerHud"'), "UI planera mora postojati");
  assert.ok(script.includes("MojeRutePlanner") && script.includes("insertWaypointAt"), "app-planner.js mora definirati MojeRutePlanner i insertWaypointAt");
  const ctx = vm.createContext({
    window: {},
    document: { addEventListener: () => {}, getElementById: () => null },
    L: null,
  });
  ctx.window.addEventListener = () => {};
  const plannerSrc = fs.readFileSync(path.join(ROOT, "www", "app-planner.js"), "utf8");
  vm.runInContext(plannerSrc, ctx);
  const P = ctx.window.MojeRutePlanner;
  const url = P.buildBrouterUrl({ lat: 45.8, lng: 15.9 }, { lat: 45.81, lng: 15.91 }, "gravel");
  assert.ok(url.startsWith("https://brouter.de/brouter?") && url.includes("profile=trekking") && url.includes("format=geojson"));
  const merged = P.mergePlannerSegments([
    { pts: [[45.8, 15.9], [45.805, 15.905]], eles: [120, 140] },
    { pts: [[45.805, 15.905], [45.81, 15.91]], eles: [140, 165] },
  ]);
  assert.equal(merged.pts.length, 3, "spajanje segmenata ne smije duplicirati spojnu točku");
  const st = P.computePlannerStats(merged.pts, merged.eles);
  assert.ok(st.km > 1 && st.eleGain === 45, `očekivan uspon 45m, dobiveno ${st.eleGain}`);
  const gpx = P.buildPlannerGpx("Test ruta", merged.pts, merged.eles);
  assert.ok(gpx.includes("<name>Test ruta</name>") && gpx.includes("<ele>165.0</ele>"));
});

test("D2 establishSession: ne šalje ništa na mojerute.app, github.io ni http://192.168.0.50", async () => {
  const { script } = extractInlineAppScript();
  const grab = (name) => {
    const i = script.indexOf(`function ${name}(`);
    assert.ok(i >= 0, `nedostaje ${name}`);
    let d = 0, s = script.indexOf("{", i);
    for (let j = s; j < script.length; j++) {
      if (script[j] === "{") d++;
      else if (script[j] === "}" && --d === 0) return script.slice(i, j + 1);
    }
    throw new Error(`nezatvorena funkcija ${name}`);
  };
  const code = `
    let _sessionExchangePromise = null;
    let _sessionExchangeFailed = false;
    ${grab("isStaticHostedRuntime")}
    ${grab("isSelfHostedRuntime")}
    ${grab("canUseSessionCookie")}
    ${grab("establishSession")}
    establishSession;
  `;
  for (const loc of [
    { hostname: "mojerute.app", protocol: "https:" },
    { hostname: "example.github.io", protocol: "https:" },
    { hostname: "192.168.0.50", protocol: "http:" },
  ]) {
    let called = 0;
    const ctx = vm.createContext({
      location: loc,
      DEMO_ONLY: false,
      GoogleDriveSync: { hasEmbeddedClientId: () => false },
      localStorage: { getItem: () => null, removeItem: () => {} },
      sessionStorage: { getItem: () => null, removeItem: () => {} },
      fetch: async () => { called++; throw new Error("fetch ne smije biti pozvan"); },
    });
    const fn = vm.runInContext(code, ctx);
    const ok = await fn("a".repeat(40));
    assert.equal(ok, false, `očekivano false za ${loc.protocol}//${loc.hostname}`);
    assert.equal(called, 0, `fetch ne smije biti pozvan za ${loc.protocol}//${loc.hostname}`);
  }
});

test("Poruke u sučelju idu kroz tr(): nema hrvatskog teksta dodijeljenog izravno", () => {
  const dir = path.join(ROOT, "www");
  const direct = /(?:\.(?:textContent|title|placeholder)\s*=|showSyncToast(?:Html)?\(|\b(?:alert|confirm)\(|new Error\()\s*(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/g;
  const hr = /[čćžšđ]|\b(ruta|rute|podlogu|greška|nije|nema|bez|spremljen|dodano)\b/i;
  const hits = [];
  for (const f of fs.readdirSync(dir).filter((n) => /^(app.*|cloud-account)\.js$/.test(n))) {
    fs.readFileSync(path.join(dir, f), "utf8").split("\n").forEach((line, i) => {
      if (line.includes("APP_LOAD_FAILED")) return; // samo za konzolu, korisnik vidi prevedenu poruku
      for (const m of line.matchAll(direct)) if (hr.test(m[2].replace(/\btr\(.*$/, ""))) hits.push(`${f}:${i + 1}: ${m[2]}`);
    });
  }
  assert.deepEqual(hits, []);
});

test("Nazivi koraka sinkronizacije s poslužitelja imaju engleski prijevod", () => {
  const src = fs.readFileSync(path.join(ROOT, "www", "app-upload.js"), "utf8");
  const py = ["api_server.py", "sync_garmin_map.py"].map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
  const stages = new Set([...py.matchAll(/"stage": "([^"]+)"|\[stage\] ([^"]+)"/g)].map((m) => m[1] || m[2]).filter((s) => !s.startsWith("(")));
  assert.ok(stages.size >= 4);
  for (const s of stages) assert.ok(src.includes(`"${s}": "`), `Nema prijevoda za korak: ${s}`);
});

test("parseGpxText / parseAnyRouteFile: višetragovni GPX bez vremena u pregledniku", async () => {
  const { script } = extractInlineAppScript();
  const extractBlock = (startMarker, endMarker) => {
    const i0 = script.indexOf(startMarker);
    const i1 = script.indexOf(endMarker, i0);
    assert.ok(i0 >= 0 && i1 > i0, `Nedostaje blok ${startMarker}..${endMarker}`);
    return script.slice(i0, i1);
  };

  const finalizeSlice = extractBlock("function finalizeParsedRoute(", "function parseTcxText(");
  const dedupSlice = extractBlock("function buildRouteImportDedupKey(", "function cleanGarminFileRouteName(");
  const parseAnySlice = extractBlock("async function parseAnyRouteFile(", "function applyMergedTracks(");

  const parsePoints = (xml, tag) => {
    const re = new RegExp(`<${tag}\\s+lat="([^"]+)"\\s+lon="([^"]+)"[^>]*>([\\s\\S]*?)<\\/${tag}>`, "gi");
    return [...xml.matchAll(re)].map((m) => ({
      getAttribute: (k) => (k === "lat" ? m[1] : k === "lon" ? m[2] : null),
      getElementsByTagNameNS: () => [],
      querySelector: (sel) => {
        if (sel === "ele") { const e = m[3].match(/<ele>([^<]+)<\/ele>/i); return e ? { textContent: e[1] } : null; }
        if (sel === "time") { const t = m[3].match(/<time>([^<]+)<\/time>/i); return t ? { textContent: t[1] } : null; }
        return null;
      }
    }));
  };
  const directChildTag = (xml, tag) => {
    // Ukloni ugniježđene segmente/točke da dohvatimo samo <name>/<type> iz samog <trk>/<rte>
    const shallow = xml.replace(/<(trkseg|trkpt|rtept|wpt)\b[\s\S]*?<\/\1>/gi, "");
    const m = shallow.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i"));
    return m ? m[1].trim() : "";
  };
  const makeGroupEl = (inner, ptTag) => {
    const pts = parsePoints(inner, ptTag);
    const name = directChildTag(inner, "name");
    const type = directChildTag(inner, "type");
    const children = [];
    if (name) children.push({ localName: "name", tagName: "name", textContent: name });
    if (type) children.push({ localName: "type", tagName: "type", textContent: type });
    return {
      children,
      querySelector: (sel) => {
        if (sel === "name") return name ? { textContent: name } : null;
        if (sel === "type") return type ? { textContent: type } : null;
        return null;
      },
      querySelectorAll: (sel) => (sel === ptTag ? pts : [])
    };
  };

  class MockXmlParser {
    parseFromString(txt) {
      const trks = [...txt.matchAll(/<trk\b[^>]*>([\s\S]*?)<\/trk>/gi)].map((m) => makeGroupEl(m[1], "trkpt"));
      const rtes = [...txt.matchAll(/<rte\b[^>]*>([\s\S]*?)<\/rte>/gi)].map((m) => makeGroupEl(m[1], "rtept"));
      const trkpts = parsePoints(txt, "trkpt");
      const rtepts = parsePoints(txt, "rtept");
      const wpts = parsePoints(txt, "wpt");
      return {
        documentElement: { getAttribute: () => "" },
        querySelector: (sel) => {
          if (sel === "metadata > time") return null;
          if (sel === "metadata > name") {
            const mm = txt.match(/<metadata\b[^>]*>[\s\S]*?<name>([^<]+)<\/name>[\s\S]*?<\/metadata>/i);
            return mm ? { textContent: mm[1].trim() } : null;
          }
          if (sel === "trk > name, rte > name") {
            const first = trks[0] || rtes[0];
            return first ? first.querySelector("name") : null;
          }
          if (sel === "trk > type") return trks[0] ? trks[0].querySelector("type") : null;
          return null;
        },
        querySelectorAll: (sel) => {
          if (sel === "trk") return trks;
          if (sel === "rte") return rtes;
          if (sel === "trkpt") return trkpts;
          if (sel === "rtept") return rtepts;
          if (sel === "wpt") return wpts;
          return [];
        }
      };
    }
  }

  const ctx = vm.createContext({
    Math, Number, String, Array, Object, Date, Map, Set, RegExp, Error, JSON, Promise,
    TextDecoder, Uint8Array, ArrayBuffer,
    DOMParser: MockXmlParser,
    tr: (hr) => hr,
    APP_LANG: "hr",
    mapSportToCat: (_raw, _km, _spd, mode) => mode === "planned" ? { c: "planned", ty: "mountain_biking" } : { c: "bike_mtb", ty: "mountain_biking" },
    computeCommuteFlag: () => 0,
    trimPointsWithPrivacyZones: (pts) => pts,
    encodePolyline: () => "poly",
    getEffectiveBrowserPrivacyZones: () => [],
    trimPolylineWithZones: (p) => p,
    cleanGarminFileRouteName: (n) => n,
    sanitizeImportedTrack: (x) => x,
    detectUploadTypeFromXml: () => null,
    parseTcxText: () => [],
    parseKmlText: () => [],
    parseFitBuffer: () => [],
    gunzipBuffer: async (b) => b,
    iterateZipEntries: async () => 0
  });
  vm.runInContext(
    `${finalizeSlice}\n${dedupSlice}\n${parseAnySlice}\n` +
      `this.parseGpxText = parseGpxText;\n` +
      `this.parseAnyRouteFile = parseAnyRouteFile;\n` +
      `this.filterDuplicateImportedRoutes = filterDuplicateImportedRoutes;`,
    ctx
  );

  // 1) Dva <trk> bez vremena -> 2 zasebne rute s točnim nazivima, duljinama i različitim ID-evima
  const gpxTwoTrksNoTime = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><name>Ruta A</name><trkseg>
    <trkpt lat="45.8000" lon="15.9000"></trkpt>
    <trkpt lat="45.8100" lon="15.9000"></trkpt>
  </trkseg></trk>
  <trk><name>Ruta B</name><trkseg>
    <trkpt lat="45.9000" lon="15.9000"></trkpt>
    <trkpt lat="45.9100" lon="15.9000"></trkpt>
  </trkseg></trk>
</gpx>`;
  const bufTwo = new TextEncoder().encode(gpxTwoTrksNoTime).buffer;
  const rTwo = await ctx.parseAnyRouteFile("dvije.gpx", bufTwo, "", "", "planned");
  assert.equal(rTwo.length, 2, "Dva <trk> bez vremena moraju vratiti 2 rute");
  assert.equal(rTwo[0].n, "Ruta A");
  assert.equal(rTwo[1].n, "Ruta B");
  assert.ok(Math.abs(rTwo[0].km - 1.11) < 0.05, `Očekivano ~1.11 km za Rutu A, dobiveno ${rTwo[0].km}`);
  assert.ok(Math.abs(rTwo[1].km - 1.11) < 0.05, `Očekivano ~1.11 km za Rutu B, dobiveno ${rTwo[1].km}`);
  assert.notEqual(rTwo[0].id, rTwo[1].id, "Svaka ruta mora imati svoj jedinstveni ID");

  // 2) Ponovni uvoz iste datoteke -> 0 novih ruta
  const dedup = ctx.filterDuplicateImportedRoutes(
    await ctx.parseAnyRouteFile("dvije.gpx", bufTwo, "", "", "planned"),
    rTwo
  );
  assert.equal(dedup.unique.length, 0, "Ponovni uvoz ne smije dodati duplikate");
  assert.equal(dedup.duplicates, 2);

  // 3) Dva <trk> bez <name> i s upisanim customName -> koristi naziv datoteke + redni broj
  const gpxUnnamed = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><trkseg>
    <trkpt lat="45.8000" lon="15.9000"></trkpt>
    <trkpt lat="45.8100" lon="15.9000"></trkpt>
  </trkseg></trk>
  <trk><trkseg>
    <trkpt lat="45.8200" lon="15.9000"></trkpt>
    <trkpt lat="45.8350" lon="15.9000"></trkpt>
  </trkseg></trk>
</gpx>`;
  const rUnnamed = await ctx.parseAnyRouteFile("tura.gpx", new TextEncoder().encode(gpxUnnamed).buffer, "Korisnički naziv", "", "planned");
  assert.equal(rUnnamed.length, 2);
  assert.equal(rUnnamed[0].n, "tura 1");
  assert.equal(rUnnamed[1].n, "tura 2");

  // 4) Dva <trk> s vremenom -> ostaje 1 spojena ruta
  const gpxWithTime = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><name>Vožnja</name><trkseg>
    <trkpt lat="45.8000" lon="15.9000"><time>2026-06-01T08:00:00Z</time></trkpt>
    <trkpt lat="45.8100" lon="15.9000"><time>2026-06-01T08:05:00Z</time></trkpt>
  </trkseg></trk>
  <trk><name>Vožnja 2</name><trkseg>
    <trkpt lat="45.8200" lon="15.9000"><time>2026-06-01T08:10:00Z</time></trkpt>
    <trkpt lat="45.8300" lon="15.9000"><time>2026-06-01T08:15:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`;
  const rTimed = ctx.parseGpxText(gpxWithTime, "voznja", "", "completed");
  assert.equal(rTimed.length, 1, "Dva <trk> s vremenskim oznakama moraju ostati 1 ruta");
  assert.equal(rTimed[0].pts, 4);

  // 5) Jedan <trk> s dva <trkseg> -> ostaje 1 ruta
  const gpxTwoSegs = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><name>Dva segmenta</name>
    <trkseg>
      <trkpt lat="45.8000" lon="15.9000"></trkpt>
      <trkpt lat="45.8100" lon="15.9000"></trkpt>
    </trkseg>
    <trkseg>
      <trkpt lat="45.8150" lon="15.9000"></trkpt>
      <trkpt lat="45.8200" lon="15.9000"></trkpt>
    </trkseg>
  </trk>
</gpx>`;
  const rSegs = ctx.parseGpxText(gpxTwoSegs, "seg", "", "planned");
  assert.equal(rSegs.length, 1, "Jedan <trk> s dva <trkseg> mora ostati 1 ruta");
  assert.equal(rSegs[0].pts, 4);

  // 6) Dva <rte> bez trkpt i bez vremena -> 2 rute
  const gpxTwoRtes = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <rte><name>Plan 1</name>
    <rtept lat="45.8000" lon="15.9000"></rtept>
    <rtept lat="45.8100" lon="15.9000"></rtept>
  </rte>
  <rte><name>Plan 2</name>
    <rtept lat="45.8500" lon="15.9000"></rtept>
    <rtept lat="45.8600" lon="15.9000"></rtept>
  </rte>
</gpx>`;
  const rRtes = ctx.parseGpxText(gpxTwoRtes, "plan", "", "planned");
  assert.equal(rRtes.length, 2, "Dva <rte> bez trkpt i bez vremena moraju vratiti 2 rute");
  assert.equal(rRtes[0].n, "Plan 1");
  assert.equal(rRtes[1].n, "Plan 2");

  // 7) GPX s i trkpt i rtept -> vrijedi samo trkpt
  const gpxMixed = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><name>Trag</name><trkseg>
    <trkpt lat="45.8000" lon="15.9000"></trkpt>
    <trkpt lat="45.8100" lon="15.9000"></trkpt>
  </trkseg></trk>
  <rte><name>R1</name>
    <rtept lat="45.8200" lon="15.9000"></rtept>
    <rtept lat="45.8300" lon="15.9000"></rtept>
  </rte>
  <rte><name>R2</name>
    <rtept lat="45.8400" lon="15.9000"></rtept>
    <rtept lat="45.8500" lon="15.9000"></rtept>
  </rte>
</gpx>`;
  const rMixed = ctx.parseGpxText(gpxMixed, "mixed", "", "planned");
  assert.equal(rMixed.length, 1, "Ako postoje trkpt i rtept, vrijedi samo trkpt");
  assert.equal(rMixed[0].n, "Trag");
  assert.equal(rMixed[0].pts, 2);
});

test("Duplikati pri uvozu: planirana ruta prepoznaje se po trasi, ne po trenutku uvoza", () => {
  const { script } = extractInlineAppScript();
  const i0 = script.indexOf("function buildRouteImportDedupKey(");
  const i1 = script.indexOf("function cleanGarminFileRouteName(", i0);
  assert.ok(i0 >= 0 && i1 > i0);
  const ctx = vm.createContext({});
  vm.runInContext(`${script.slice(i0, i1)}\nthis.f = filterDuplicateImportedRoutes;`, ctx);
  const plan = { c: "planned", n: "A", d: "2026-06-01", t: "10:00", dur: 0, km: 1.36, pts: 3, p: "abc" };

  const later = ctx.f([{ ...plan, d: "2026-06-02", t: "18:30" }], [plan]);
  assert.equal(later.duplicates, 1, "ista trasa uvezena kasnije je duplikat");
  const other = ctx.f([plan, { ...plan, n: "B", p: "xyz" }], []);
  assert.equal(other.unique.length, 2, "različite trase jednake duljine nisu duplikat");
  const segs = ctx.f([{ ...plan, p: ["a", "b"], t: "11:00" }], [{ ...plan, p: ["a", "b"] }]);
  assert.equal(segs.duplicates, 1);

  // Odrađene vožnje i dalje razlikuje datum i vrijeme: ista trasa dva dana zaredom su dvije vožnje.
  const ride = { ...plan, c: "bike_mtb", dur: 600 };
  assert.equal(ctx.f([{ ...ride, d: "2026-06-02" }], [ride]).unique.length, 1);
});

test("delPlanBtn: Garmin Connect ruta zahtijeva self-hosted + garmin_connected i poštuje zaštićene rute", () => {
  const routesSrc = fs.readFileSync(path.join(ROOT, "www", "app-routes.js"), "utf8");
  const uploadSrc = fs.readFileSync(path.join(ROOT, "www", "app-upload.js"), "utf8");
  assert.ok(routesSrc.includes('t.id.startsWith("course_")'), "Nedostaje provjera course_ za delPlanBtn");
  assert.ok(routesSrc.includes("serverHealth.garmin_connected === true"), "Brisanje Garmin rute mora provjeriti garmin_connected");
  assert.ok(routesSrc.includes('t.src !== "Garmin Explore / MTB Planning"'), "Zaštićene mtb_planning rute ne smiju prikazati gumb za brisanje");
  assert.ok(uploadSrc.includes("delete_garmin: true"), "Upload handler mora poslati izričiti delete_garmin: true");
  assert.ok(uploadSrc.includes("res.garmin_deleted"), "Handler mora razlikovati slučaj kad je Garmin već obrisao rutu");
});

test("gpxTrackPicker: odabir više ruta nudi spajanje ili zasebni uvoz (server i preglednik)", () => {
  const importSrc = fs.readFileSync(path.join(ROOT, "www", "app-import.js"), "utf8");
  const uploadSrc = fs.readFileSync(path.join(ROOT, "www", "app-upload.js"), "utf8");
  assert.ok(importSrc.includes("function inspectGpxMultiTracks("), "Nedostaje inspectGpxMultiTracks u www/app-import.js");
  assert.ok(importSrc.includes("gpxSelection && gpxSelection.merge === true"), "parseGpxText mora podržati spajanje odabranih ruta");
  assert.ok(uploadSrc.includes("function getGpxPickerSelection("), "Nedostaje getGpxPickerSelection u www/app-upload.js");
  assert.ok(uploadSrc.includes("gpxMergeMode"), "Picker mora imati radio odabir separate/merge");
  assert.ok(uploadSrc.includes("reqPayload.track_indices = pickedIndices"), "Server upload mora slati track_indices kod spajanja");
  assert.ok(uploadSrc.includes("reqPayload.merge = true"), "Server upload mora slati merge: true kod spajanja");
  assert.ok(uploadSrc.includes("inspectGpxMultiTracks(xmlTxt, stem)"), "Preglednički uvoz mora prikazati picker za višetragovni GPX");
});
