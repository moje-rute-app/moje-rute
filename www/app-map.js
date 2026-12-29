    // SVG ikone iz sprite-a (<symbol id="i-…">); zamjena za emojije u sučelju.
    function ic(name, cls = "") { return `<svg class="ico${cls ? " " + cls : ""}" aria-hidden="true"><use href="#i-${name}"/></svg>`; }
    // Vremenska ikona: sync sprema emoji (wx.ic), ovdje ga mapiramo na SVG da stari podaci rade bez re-synca.
    const WX_ICON = { "☀": "sun", "🌤": "cloud-sun", "⛅": "cloud-sun", "☁": "cloud", "🌫": "fog", "🌦": "rain", "🌧": "rain", "❄": "snow", "🌨": "snow", "⛈": "storm", "🌡": "thermo" };
    function wxIc(e) { const k = String(e || "").replace(/\uFE0F/g, ""); return ic(WX_ICON[k] || "thermo"); }
    const WX_TEXT_EN = {
      "Vedro": "Clear",
      "Pretežno vedro": "Mainly clear",
      "Djelomice oblačno": "Partly cloudy",
      "Oblačno": "Overcast",
      "Magla": "Fog",
      "Rosulja": "Drizzle",
      "Slaba kiša": "Light rain",
      "Kiša": "Rain",
      "Pljuskovi": "Showers",
      "Snijeg": "Snow",
      "Grmljavina": "Thunderstorm",
      "Prohladno": "Cool",
      "Svježe": "Chilly",
      "Hladno": "Cold",
      "Ugodno": "Mild",
      "Toplo": "Warm",
      "Vruće": "Hot"
    };
    function fmtWxText(s) {
      const str = String(s || "");
      return APP_LANG === "en" ? (WX_TEXT_EN[str] || str) : str;
    }
    const MTB_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17" r="3.2"/><circle cx="18.5" cy="17" r="3.2"/><path d="M5.5 17L9.5 10h5l4 7"/><path d="M9.5 10l-1-3h3"/><path d="M14.5 10l1.5-3.5h2.5"/><path d="M9.5 10l3.2 7H5.5"/></svg>`;
    const HIKE_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="1.8"/><path d="M11 21l2-6-2.5-2.5 1-5 3 3.5h3M10.5 7.5 7.5 9l-1 4M13 15l2.5 6M17.5 10v11"/></svg>`;
    function activityCursorSvg(t) {
      return (t && CATS[t.c]?.group === "foot") ? HIKE_ICON_SVG : MTB_ICON_SVG;
    }

    // Map & Keyless Basemaps (works with Referrer-Policy: no-referrer)
    let defaultCenter = [45.815, 15.98];
    if (TRACKS.length && TRACKS[0].p) {
      const firstPoly = Array.isArray(TRACKS[0].p) ? TRACKS[0].p[0] : TRACKS[0].p;
      const firstPts = decodePolyline(firstPoly);
      if (firstPts.length) defaultCenter = firstPts[0];
    }
    const VIEWPORT_KEY = "moje_rute_viewport_v1";
    let savedViewport = null;
    let restoringViewport = false;
    let viewportRestoreTimer = null;
    if (!DEMO_ONLY) try {
      const rawVp = JSON.parse(localStorage.getItem(VIEWPORT_KEY) || "null");
      if (rawVp && Number.isFinite(rawVp.lat) && Number.isFinite(rawVp.lng) && Number.isFinite(rawVp.z) &&
          Math.abs(rawVp.lat) <= 85 && Math.abs(rawVp.lng) <= 180 && rawVp.z >= 2 && rawVp.z <= 20) {
        savedViewport = { lat: rawVp.lat, lng: rawVp.lng, z: rawVp.z };
      }
    } catch (_) {}
    function persistCurrentViewport() {
      if (DEMO_ONLY || restoringViewport || liveNav.active) return;
      if (typeof appView !== "undefined" && appView === "stats") return;
      const c = map.getCenter();
      const z = map.getZoom();
      if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng) || !Number.isFinite(z)) return;
      savedViewport = { lat: c.lat, lng: c.lng, z };
      try { localStorage.setItem(VIEWPORT_KEY, JSON.stringify(savedViewport)); } catch (_) {}
    }

    const initCenter = savedViewport ? [savedViewport.lat, savedViewport.lng] : defaultCenter;
    const initZoom = savedViewport ? savedViewport.z : 14;
    const map = L.map("map", {
      zoomControl: false,
      preferCanvas: true,
      scrollWheelZoom: false,
      inertiaDeceleration: 2400
    }).setView(initCenter, initZoom);
    const hadSavedViewport = !!savedViewport;
    if (!savedViewport) {
      savedViewport = { lat: initCenter[0], lng: initCenter[1], z: initZoom };
    }
    // Deterministički wheel zoom: uklanja Leafletov Math.ceil bug i repne duple skokove (strogo ±1 po gesti)
    (() => {
      const WHEEL_THRESHOLD_PX = 40;
      const WHEEL_COOLDOWN_MS = 230;
      const WHEEL_DECAY_MS = 180;
      let wheelAcc = 0;
      let wheelLockUntil = 0;
      let wheelLastTs = 0;
      map.getContainer().addEventListener("wheel", (e) => {
        if (e.target && e.target.closest && e.target.closest(".leaflet-popup-content")) return;
        e.preventDefault();
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 33;
        else if (e.deltaMode === 2) dy *= 300;
        if (!dy) return;
        const now = performance.now();
        if (now < wheelLockUntil) {
          wheelAcc = 0;
          return;
        }
        if (now - wheelLastTs > WHEEL_DECAY_MS || (wheelAcc !== 0 && (wheelAcc > 0) !== (dy > 0))) {
          wheelAcc = 0;
        }
        wheelLastTs = now;
        wheelAcc += dy;
        if (Math.abs(wheelAcc) < WHEEL_THRESHOLD_PX) return;
        const step = wheelAcc > 0 ? -1 : 1;
        wheelAcc = 0;
        wheelLockUntil = now + WHEEL_COOLDOWN_MS;
        const curZ = map.getZoom();
        const minZ = map.getMinZoom() ?? 0;
        const maxZ = map.getMaxZoom() ?? 20;
        const nextZ = Math.max(minZ, Math.min(maxZ, curZ + step));
        if (nextZ !== curZ) {
          map.setZoomAround(map.mouseEventToLatLng(e), nextZ);
        }
      }, { passive: false });
    })();
    map.createPane("highlightPane");
    map.getPane("highlightPane").style.zIndex = 450;
    map.getPane("highlightPane").style.pointerEvents = "none";
    const hiRenderer = L.svg({ pane: "highlightPane" });
    map.createPane("liveNavPane");
    map.getPane("liveNavPane").style.zIndex = 470;
    map.getPane("liveNavPane").style.pointerEvents = "none";
    const liveNavRenderer = L.svg({ pane: "liveNavPane" });
    const liveNavLayer = L.layerGroup().addTo(map);
    const liveNav = {
      active: false, track: null, reversed: false, routeIdx: null, turns: [],
      watchId: null, elapsedTimer: null, startTs: 0, follow: true,
      lastPos: null, lastSpeedKmh: 0, lastProjDist: null, lastProjFrac: null,
      trailCoords: [], routeLine: null, trailLine: null, nextTurnMarker: null,
      gpsMarker: null, accCircle: null, wakeLock: null, visHandler: null,
      lastOffRouteBuzz: 0, lastBuzzedTurnIdx: -1, zoomedOnce: false, climbs: []
    };
    L.control.zoom({ position: "topright" }).addTo(map);

    const BASEMAPS = {
      gmap: L.tileLayer(googleTileUrl("m"), { subdomains: "0123", maxZoom: 20, attribution: "&copy; Google" }),
      ghyb: L.tileLayer(googleTileUrl("y"), { subdomains: "0123", maxZoom: 20, attribution: "&copy; Google" }),
      gter: L.tileLayer(googleTileUrl("p"), { subdomains: "0123", maxZoom: 20, attribution: "&copy; Google" }),
      cyclosm: L.tileLayer("https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png", { subdomains: "abc", maxZoom: 19, attribution: "&copy; CyclOSM &amp; OpenStreetMap" }),
      dark: L.layerGroup([
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19, attribution: "&copy; Esri" }),
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19 })
      ]),
      topo: L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "&copy; Esri" }),
      otm:  L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17, attribution: "&copy; OpenTopoMap" }),
      sat:  L.layerGroup([
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19, attribution: "&copy; Esri" }),
        L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19 })
      ])
    };
    function syncGoogleTileLang() {
      BASEMAPS.gmap.setUrl(googleTileUrl("m"));
      BASEMAPS.ghyb.setUrl(googleTileUrl("y"));
      BASEMAPS.gter.setUrl(googleTileUrl("p"));
    }
    let currentBmKey = getSelectedBasemap();
    let currentBm = BASEMAPS[currentBmKey].addTo(map);
    const TRAIL_OVERLAYS = {
      mtb:     L.tileLayer("https://tile.waymarkedtrails.org/mtb/{z}/{x}/{y}.png", { maxZoom: 18, opacity: 0.88, zIndex: 230, attribution: "&copy; Waymarked Trails" }),
      hiking:  L.tileLayer("https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png", { maxZoom: 18, opacity: 0.88, zIndex: 230, attribution: "&copy; Waymarked Trails" }),
      cycling: L.tileLayer("https://tile.waymarkedtrails.org/cycling/{z}/{x}/{y}.png", { maxZoom: 18, opacity: 0.88, zIndex: 230, attribution: "&copy; Waymarked Trails" }),
      osm_gps: L.tileLayer("https://gps-{s}.tile.openstreetmap.org/lines/{z}/{x}/{y}.png", { subdomains: "abc", maxZoom: 19, opacity: 0.86, zIndex: 232, attribution: "&copy; OpenStreetMap GPS" })
    };
    const activeTrails = new Set();
    let explorerMode = false;
    let explorerStatsCache = null;

    const decodedCache = new Map();
    const lodCache = new Map();
    const MERC_RAD = Math.PI / 180;
    const MERC_INV4PI = 1 / (4 * Math.PI);
    function latToMercY(lat) {
      const c = Math.max(-85.05112878, Math.min(85.05112878, lat));
      const s = Math.sin(c * MERC_RAD);
      return 0.5 - Math.log((1 + s) / (1 - s)) * MERC_INV4PI;
    }
    function lonToMercX(lon) { return (lon + 180) / 360; }

    function getLod(t) {
      let lod = lodCache.get(t.id);
      if (lod) return lod;
      const encs = Array.isArray(t.p) ? t.p : [t.p];
      const tolDeg = 0.000035;
      let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
      let firstPt = null, lastPt = null;
      const segs = [];
      for (let eIdx = 0; eIdx < encs.length; eIdx++) {
        const str = encs[eIdx] || "";
        const n = str.length;
        let idx = 0, ilat = 0, ilng = 0;
        let lastKeptLat = 999, lastKeptLon = 999;
        let curLat = 0, curLon = 0;
        const buf = [];
        while (idx < n) {
          let b, shift = 0, res = 0;
          do { b = str.charCodeAt(idx++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && idx < n);
          ilat += (res & 1) ? ~(res >> 1) : (res >> 1);
          shift = 0; res = 0;
          do { b = str.charCodeAt(idx++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20 && idx < n);
          ilng += (res & 1) ? ~(res >> 1) : (res >> 1);
          curLat = ilat * 1e-5;
          curLon = ilng * 1e-5;
          if (curLat < minLat) minLat = curLat;
          if (curLat > maxLat) maxLat = curLat;
          if (curLon < minLon) minLon = curLon;
          if (curLon > maxLon) maxLon = curLon;
          if (!firstPt) firstPt = [curLat, curLon];
          if (buf.length === 0 || (Math.abs(curLat - lastKeptLat) + Math.abs(curLon - lastKeptLon) >= tolDeg)) {
            buf.push(lonToMercX(curLon), latToMercY(curLat));
            lastKeptLat = curLat;
            lastKeptLon = curLon;
          }
        }
        if (buf.length >= 2) {
          lastPt = [curLat, curLon];
          const mxEnd = lonToMercX(curLon), myEnd = latToMercY(curLat);
          if (buf[buf.length - 2] !== mxEnd || buf[buf.length - 1] !== myEnd) {
            buf.push(mxEnd, myEnd);
          }
          segs.push(new Float32Array(buf));
        }
      }
      const bbox = [minLat, minLon, maxLat, maxLon];
      const mbox = minLat <= maxLat
        ? [lonToMercX(minLon), latToMercY(maxLat), lonToMercX(maxLon), latToMercY(minLat)]
        : [1, 1, 0, 0];
      lod = { bbox, mbox, segs, first: firstPt, last: lastPt };
      lodCache.set(t.id, lod);
      return lod;
    }

    function getSegments(t) {
      let segs = decodedCache.get(t.id);
      if (!segs) {
        segs = Array.isArray(t.p) ? t.p.map(decodePolyline) : [decodePolyline(t.p)];
        decodedCache.set(t.id, segs);
      }
      return segs;
    }
    function getBBox(t) { return getLod(t).bbox; }
    function getFlatCoords(t) {
      const segs = getSegments(t);
      return segs.length === 1 ? segs[0] : segs.flat();
    }

    // SPATIAL_HELPERS_START
    const SPATIAL_Z10_N = 1024;
    function buildSpatialGrid(items, getMboxFn) {
      const grid = new Map();
      for (let i = 0; i < items.length; i++) {
        const mb = getMboxFn(items[i]);
        if (!mb || mb[0] > mb[2] || mb[1] > mb[3]) continue;
        const x0 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(mb[0] * SPATIAL_Z10_N)));
        const x1 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(mb[2] * SPATIAL_Z10_N)));
        const y0 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(mb[1] * SPATIAL_Z10_N)));
        const y1 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(mb[3] * SPATIAL_Z10_N)));
        for (let cx = x0; cx <= x1; cx++) {
          const base = cx * SPATIAL_Z10_N;
          for (let cy = y0; cy <= y1; cy++) {
            const k = base + cy;
            let bucket = grid.get(k);
            if (!bucket) { bucket = []; grid.set(k, bucket); }
            bucket.push(i);
          }
        }
      }
      return { items, grid };
    }
    function querySpatialGrid(idxObj, mx0, my0, mx1, my1) {
      if (!idxObj || !idxObj.items.length) return [];
      const { items, grid } = idxObj;
      const x0 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(mx0 * SPATIAL_Z10_N)));
      const x1 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(mx1 * SPATIAL_Z10_N)));
      const y0 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(my0 * SPATIAL_Z10_N)));
      const y1 = Math.max(0, Math.min(SPATIAL_Z10_N - 1, Math.floor(my1 * SPATIAL_Z10_N)));
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) return items;
      const seen = new Set();
      const outIdx = [];
      for (let cx = x0; cx <= x1; cx++) {
        const base = cx * SPATIAL_Z10_N;
        for (let cy = y0; cy <= y1; cy++) {
          const bucket = grid.get(base + cy);
          if (!bucket) continue;
          for (let bi = 0; bi < bucket.length; bi++) {
            const idx = bucket[bi];
            if (!seen.has(idx)) { seen.add(idx); outIdx.push(idx); }
          }
        }
      }
      outIdx.sort((a, b) => a - b);
      const res = new Array(outIdx.length);
      for (let k = 0; k < outIdx.length; k++) res[k] = items[outIdx[k]];
      return res;
    }
    // SPATIAL_HELPERS_END

    // Ultra-fast 2D L.GridLayer (512x512 async time-sliced Canvas tiles + Z10 spatial index + Float32Array LOD)
    let drawPlanMain = [];
    let drawCompletedMain = [];
    let drawPlanOverlay = [];
    let spatialPlanMain = { items: [], grid: new Map() };
    let spatialCompletedMain = { items: [], grid: new Map() };
    let spatialPlanOverlay = { items: [], grid: new Map() };
    let drawBaseW = 2.4;
    let drawBaseO = 0.72;

    function rebuildSpatialIndices() {
      const mboxOf = (t) => getLod(t).mbox;
      spatialPlanMain = buildSpatialGrid(drawPlanMain, mboxOf);
      spatialCompletedMain = buildSpatialGrid(drawCompletedMain, mboxOf);
      spatialPlanOverlay = buildSpatialGrid(drawPlanOverlay, mboxOf);
    }

    const HEAT_LUT = (() => {
      const stops = [
        [0,   [49,  46, 129,   0]],
        [14,  [67,  56, 202, 165]],
        [48,  [37,  99, 235, 205]],
        [92,  [6,  182, 212, 225]],
        [145, [245,158,  11, 240]],
        [205, [239, 68,  68, 248]],
        [245, [254,240, 138, 255]],
        [255, [255,255, 255, 255]]
      ];
      const lut = new Uint8ClampedArray(256 * 4);
      for (let v = 1; v < 256; v++) {
        let s0 = stops[0], s1 = stops[stops.length - 1];
        for (let k = 0; k < stops.length - 1; k++) {
          if (v >= stops[k][0] && v <= stops[k + 1][0]) { s0 = stops[k]; s1 = stops[k + 1]; break; }
        }
        const f = (v - s0[0]) / Math.max(1, s1[0] - s0[0]);
        const o = v * 4;
        lut[o]     = Math.round(s0[1][0] + (s1[1][0] - s0[1][0]) * f);
        lut[o + 1] = Math.round(s0[1][1] + (s1[1][1] - s0[1][1]) * f);
        lut[o + 2] = Math.round(s0[1][2] + (s1[1][2] - s0[1][2]) * f);
        lut[o + 3] = Math.round(s0[1][3] + (s1[1][3] - s0[1][3]) * f);
      }
      return lut;
    })();
    const heatBufCanvas = document.createElement("canvas");
    heatBufCanvas.width = 256;
    heatBufCanvas.height = 256;
    const heatBufCtx = heatBufCanvas.getContext("2d", { willReadFrequently: true });

    const RoutesTileLayer = L.GridLayer.extend({
      initialize(options) {
        L.GridLayer.prototype.initialize.call(this, options);
        this._queue = [];
        this._qHead = 0;
        this._rafId = 0;
        this._renderGen = 0;
        this.on("tileunload", (e) => { if (e && e.tile) e.tile._alive = false; });
      },
      _drawTileSync(tile, coords) {
        const sz = this.getTileSize();
        tile.width = sz.x;
        tile.height = sz.y;
        const ctx = tile.getContext("2d");
        ctx.lineCap = (coords.z >= 15 || heatMode) ? "round" : "butt";
        ctx.lineJoin = (coords.z >= 15 || heatMode) ? "round" : "bevel";

        const tileScale = 256 * Math.pow(2, coords.z);
        const ox = coords.x * sz.x, oy = coords.y * sz.y;
        const mx0 = ox / tileScale, mx1 = (ox + sz.x) / tileScale;
        const my0 = oy / tileScale, my1 = (oy + sz.y) / tileScale;
        const padM = (heatMode ? 12 : 6) / tileScale;
        const tMinX = mx0 - padM, tMaxX = mx1 + padM;
        const tMinY = my0 - padM, tMaxY = my1 + padM;
        const step = coords.z < 9 ? 4 : (coords.z < 11 ? 2 : 1);
        const vStride = step * 2;
        const minPxStep = coords.z <= 11 ? 3.8 : (coords.z <= 12 ? 3.0 : (coords.z >= 15 ? 0.9 : 2.2));
        const commuteCap = (coords.z <= 12 && !heatMode) ? 120 : 1e9;

        const strokeThermalCompleted = () => {
          if (!spatialCompletedMain || !spatialCompletedMain.items.length) return;
          const items = querySpatialGrid(spatialCompletedMain, tMinX, tMinY, tMaxX, tMaxY);
          if (!items.length) return;
          if (heatBufCanvas.width !== sz.x || heatBufCanvas.height !== sz.y) {
            heatBufCanvas.width = sz.x;
            heatBufCanvas.height = sz.y;
          } else {
            heatBufCtx.globalCompositeOperation = "source-over";
            heatBufCtx.clearRect(0, 0, sz.x, sz.y);
          }
          heatBufCtx.globalCompositeOperation = "lighter";
          heatBufCtx.lineCap = "round";
          heatBufCtx.lineJoin = "round";
          const zoomGain = coords.z <= 10 ? 0.68 : (coords.z <= 12 ? 0.85 : 1);
          const haloW = coords.z <= 11 ? 3.8 : (coords.z <= 14 ? 5.2 : 6.4);
          const coreW = coords.z <= 11 ? 1.6 : (coords.z <= 14 ? 2.3 : 3.0);
          const haloCol = `rgba(255, 255, 255, ${(0.055 * zoomGain).toFixed(3)})`;
          const coreCol = `rgba(255, 255, 255, ${(0.095 * zoomGain).toFixed(3)})`;

          let drawn = 0;
          for (let i = 0; i < items.length; i++) {
            const lod = getLod(items[i]);
            const mb = lod.mbox;
            if (mb[2] < tMinX || mb[0] > tMaxX || mb[3] < tMinY || mb[1] > tMaxY) continue;
            const path = new Path2D();
            const segs = lod.segs;
            for (let si = 0; si < segs.length; si++) {
              const arr = segs[si];
              const len = arr.length;
              if (len < 4) continue;
              let lx = -9999, ly = -9999;
              for (let pi = 0; pi < len; pi += vStride) {
                const px = arr[pi] * tileScale - ox;
                const py = arr[pi + 1] * tileScale - oy;
                if (pi === 0) {
                  path.moveTo(px, py);
                  lx = px; ly = py;
                } else if (Math.abs(px - lx) + Math.abs(py - ly) >= minPxStep) {
                  path.lineTo(px, py);
                  lx = px; ly = py;
                }
              }
              const lastIdx = len - 2;
              path.lineTo(arr[lastIdx] * tileScale - ox, arr[lastIdx + 1] * tileScale - oy);
            }
            heatBufCtx.strokeStyle = haloCol;
            heatBufCtx.lineWidth = haloW;
            heatBufCtx.stroke(path);
            heatBufCtx.strokeStyle = coreCol;
            heatBufCtx.lineWidth = coreW;
            heatBufCtx.stroke(path);
            drawn++;
          }
          if (!drawn) return;
          const img = heatBufCtx.getImageData(0, 0, sz.x, sz.y);
          const d = img.data;
          for (let i = 0; i < d.length; i += 4) {
            const a = d[i + 3];
            if (a === 0) continue;
            const o = a * 4;
            d[i] = HEAT_LUT[o];
            d[i + 1] = HEAT_LUT[o + 1];
            d[i + 2] = HEAT_LUT[o + 2];
            d[i + 3] = HEAT_LUT[o + 3];
          }
          ctx.putImageData(img, 0, 0);
        };

        const strokeTileGroup = (spatialObj, styleFn, dashed, applyCommuteCap) => {
          if (!spatialObj || !spatialObj.items.length) return;
          const items = querySpatialGrid(spatialObj, tMinX, tMinY, tMaxX, tMaxY);
          if (!items.length) return;
          const buckets = new Map();
          let commuteCnt = 0;
          for (let i = items.length - 1; i >= 0; i--) {
            const t = items[i];
            if (applyCommuteCap && t.cm) {
              if (commuteCnt >= commuteCap) continue;
              commuteCnt++;
            }
            const lod = getLod(t);
            const mb = lod.mbox;
            if (mb[2] < tMinX || mb[0] > tMaxX || mb[3] < tMinY || mb[1] > tMaxY) continue;
            const st = styleFn(t);
            let arr = buckets.get(st.key);
            if (!arr) { arr = { st, lods: [] }; buckets.set(st.key, arr); }
            arr.lods.push(lod);
          }
          ctx.setLineDash(dashed ? [7, 5] : []);
          buckets.forEach(({ st, lods }) => {
            ctx.strokeStyle = st.color;
            ctx.lineWidth = st.weight;
            ctx.globalAlpha = st.opacity;
            ctx.beginPath();
            for (let li = 0; li < lods.length; li++) {
              const segs = lods[li].segs;
              for (let si = 0; si < segs.length; si++) {
                const arr = segs[si];
                const len = arr.length;
                if (len < 4) continue;
                let lx = -9999, ly = -9999;
                for (let pi = 0; pi < len; pi += vStride) {
                  const px = arr[pi] * tileScale - ox;
                  const py = arr[pi + 1] * tileScale - oy;
                  if (pi === 0) {
                    ctx.moveTo(px, py);
                    lx = px; ly = py;
                  } else if (Math.abs(px - lx) + Math.abs(py - ly) >= minPxStep) {
                    ctx.lineTo(px, py);
                    lx = px; ly = py;
                  }
                }
                const lastIdx = len - 2;
                ctx.lineTo(arr[lastIdx] * tileScale - ox, arr[lastIdx + 1] * tileScale - oy);
              }
            }
            ctx.stroke();
          });
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        };

        if (heatMode && drawCompletedMain.length) {
          strokeThermalCompleted();
        }
        if (drawPlanMain.length) {
          const w = drawBaseW + 0.6, o = Math.max(drawBaseO, 0.85);
          strokeTileGroup(spatialPlanMain, () => ({ key: "pm", color: "#c026d3", weight: w, opacity: o }), true, false);
        }
        if (!heatMode && drawCompletedMain.length) {
          strokeTileGroup(spatialCompletedMain, (t) => {
            const color = t.cm ? "#a855f7" : CATS[t.c].color;
            const weight = (t.c === "hike" ? drawBaseW + 0.5 : drawBaseW);
            return { key: color + "|" + weight + "|" + drawBaseO, color, weight, opacity: drawBaseO };
          }, false, true);
        }
        if (drawPlanOverlay.length) {
          const w = drawBaseW + 0.5;
          strokeTileGroup(spatialPlanOverlay, () => ({ key: "po", color: "#c026d3", weight: w, opacity: 0.85 }), true, false);
        }
      },
      _pump() {
        this._rafId = 0;
        const start = performance.now();
        while (this._qHead < this._queue.length) {
          const job = this._queue[this._qHead++];
          if (job.tile._alive && job.gen === this._renderGen) {
            this._drawTileSync(job.tile, job.coords);
          }
          job.done(null, job.tile);
          if (performance.now() - start >= 8) break;
        }
        if (this._qHead >= this._queue.length) {
          this._queue.length = 0;
          this._qHead = 0;
        } else if (!this._rafId) {
          this._rafId = requestAnimationFrame(() => this._pump());
        }
      },
      createTile(coords, done) {
        const tile = document.createElement("canvas");
        tile._alive = true;
        this._queue.push({ tile, coords, gen: this._renderGen, done });
        if (!this._rafId) {
          this._rafId = requestAnimationFrame(() => this._pump());
        }
        return tile;
      },
      forceRedraw() {
        this._renderGen++;
        if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = 0; }
        while (this._qHead < this._queue.length) {
          const job = this._queue[this._qHead++];
          job.done(null, job.tile);
        }
        this._queue.length = 0;
        this._qHead = 0;
        this.redraw();
      },
      onRemove(mapRef) {
        if (this._rafId) { cancelAnimationFrame(this._rafId); this._rafId = 0; }
        while (this._qHead < this._queue.length) {
          const job = this._queue[this._qHead++];
          job.done(null, job.tile);
        }
        this._queue.length = 0;
        this._qHead = 0;
        return L.GridLayer.prototype.onRemove.call(this, mapRef);
      }
    });
    const fastRoutesLayer = new RoutesTileLayer({ tileSize: 512, zIndex: 250, keepBuffer: 1, updateWhenIdle: true, updateWhenZooming: false }).addTo(map);
    const Z14_N = 16384;
    function tile14ToLatLon(tx, ty) {
      const lon = (tx / Z14_N) * 360 - 180;
      const n = Math.PI * (1 - (2 * ty) / Z14_N);
      const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI;
      return [lat, lon];
    }

    function computeExplorerStats(tileKeysIterable, seaKeysIterable = []) {
      const sea = new Set();
      if (seaKeysIterable) {
        for (const item of seaKeysIterable) {
          sea.add(Array.isArray(item) ? `${item[0]},${item[1]}` : String(item));
        }
      }
      const visited = new Set();
      for (const item of tileKeysIterable) {
        const k = Array.isArray(item) ? `${item[0]},${item[1]}` : String(item);
        if (!sea.has(k)) visited.add(k);
      }
      const total = visited.size;
      if (!total) {
        return { visited, sea, coords: [], total: 0, maxSq: { size: 0, x: 0, y: 0, visCnt: 0, seaCnt: 0 }, regionSquares: [], maxClusterSize: 0, maxClusterSet: new Set() };
      }
      const coords = [];
      visited.forEach((k) => {
        const i = k.indexOf(",");
        coords.push([parseInt(k.slice(0, i), 10), parseInt(k.slice(i + 1), 10)]);
      });
      coords.sort((a, b) => (a[1] - b[1]) || (a[0] - b[0]));

      // Spatial regions (Chebyshev <= 3 tiles apart) + coastal-fair Max Square per region
      const seenReg = new Set();
      const regionSquares = [];
      for (let i = 0; i < coords.length; i++) {
        const startKey = `${coords[i][0]},${coords[i][1]}`;
        if (seenReg.has(startKey)) continue;
        seenReg.add(startKey);
        const queue = [coords[i]];
        const regPts = [coords[i]];
        while (queue.length) {
          const [cx, cy] = queue.pop();
          for (let dx = -3; dx <= 3; dx++) {
            for (let dy = -3; dy <= 3; dy++) {
              if (!dx && !dy) continue;
              const nx = cx + dx, ny = cy + dy;
              const nk = `${nx},${ny}`;
              if (visited.has(nk) && !seenReg.has(nk)) {
                seenReg.add(nk);
                const pt = [nx, ny];
                queue.push(pt);
                regPts.push(pt);
              }
            }
          }
        }
        if (regPts.length < 4) continue;
        let x0 = regPts[0][0], x1 = x0, y0 = regPts[0][1], y1 = y0;
        for (let pi = 1; pi < regPts.length; pi++) {
          const [px, py] = regPts[pi];
          if (px < x0) x0 = px; if (px > x1) x1 = px;
          if (py < y0) y0 = py; if (py > y1) y1 = py;
        }
        const W = x1 - x0 + 1, H = y1 - y0 + 1, stride = W + 1;
        const pVis = new Int32Array((H + 1) * stride);
        const pCov = new Int32Array((H + 1) * stride);
        for (let r = 0; r < H; r++) {
          let rowVis = 0, rowCov = 0;
          const base = (r + 1) * stride, prev = r * stride;
          for (let c = 0; c < W; c++) {
            const k = `${x0 + c},${y0 + r}`;
            const isV = visited.has(k) ? 1 : 0;
            const isC = (isV || sea.has(k)) ? 1 : 0;
            rowVis += isV;
            rowCov += isC;
            pVis[base + c + 1] = pVis[prev + c + 1] + rowVis;
            pCov[base + c + 1] = pCov[prev + c + 1] + rowCov;
          }
        }
        const rSum = (p, ox, oy, rw, rh) =>
          p[(oy + rh) * stride + (ox + rw)] - p[oy * stride + (ox + rw)] - p[(oy + rh) * stride + ox] + p[oy * stride + ox];

        let best = { size: 1, x: regPts[0][0], y: regPts[0][1], visCnt: 1, seaCnt: 0 };
        for (let oy = 0; oy < H; oy++) {
          for (let ox = 0; ox < W; ox++) {
            const maxP = Math.min(W - ox, H - oy);
            if (maxP <= best.size) continue;
            for (let sz = best.size + 1; sz <= maxP; sz++) {
              if (rSum(pCov, ox, oy, sz, sz) !== sz * sz) break;
              const visCnt = rSum(pVis, ox, oy, sz, sz);
              if (visCnt * 2 < sz * sz) continue;
              if (rSum(pVis, ox, oy, sz, 1) > 0 &&
                  rSum(pVis, ox, oy + sz - 1, sz, 1) > 0 &&
                  rSum(pVis, ox, oy, 1, sz) > 0 &&
                  rSum(pVis, ox + sz - 1, oy, 1, sz) > 0) {
                best = { size: sz, x: x0 + ox, y: y0 + oy, visCnt, seaCnt: sz * sz - visCnt };
              }
            }
          }
        }
        if (best.size >= 3) regionSquares.push(best);
      }
      regionSquares.sort((a, b) => (b.size - a.size) || (b.visCnt - a.visCnt) || ((a.x + a.y) - (b.x + b.y)));
      const bestSq = regionSquares[0] || { size: 1, x: coords[0][0], y: coords[0][1], visCnt: 1, seaCnt: 0 };

      const clusterTiles = new Set();
      for (let idx = 0; idx < coords.length; idx++) {
        const [x, y] = coords[idx];
        const okN = (nx, ny) => { const nk = `${nx},${ny}`; return visited.has(nk) || sea.has(nk); };
        if (okN(x - 1, y) && okN(x + 1, y) && okN(x, y - 1) && okN(x, y + 1)) {
          clusterTiles.add(`${x},${y}`);
        }
      }
      const seenC = new Set();
      let maxClusterSet = new Set();
      clusterTiles.forEach((startKey) => {
        if (seenC.has(startKey)) return;
        const comp = new Set([startKey]);
        const stack = [startKey];
        seenC.add(startKey);
        while (stack.length) {
          const cur = stack.pop();
          const ci = cur.indexOf(",");
          const cx = parseInt(cur.slice(0, ci), 10);
          const cy = parseInt(cur.slice(ci + 1), 10);
          const nbs = [`${cx - 1},${cy}`, `${cx + 1},${cy}`, `${cx},${cy - 1}`, `${cx},${cy + 1}`];
          for (let ni = 0; ni < 4; ni++) {
            const nk = nbs[ni];
            if (clusterTiles.has(nk) && !seenC.has(nk)) {
              seenC.add(nk);
              comp.add(nk);
              stack.push(nk);
            }
          }
        }
        if (comp.size > maxClusterSet.size) maxClusterSet = comp;
      });

      return {
        visited,
        sea,
        coords,
        total,
        maxSq: bestSq,
        regionSquares,
        maxClusterSize: maxClusterSet.size,
        maxClusterSet
      };
    }

    function getExplorerStats() {
      if (explorerStatsCache) return explorerStatsCache;
      const visited = new Set();
      for (let i = 0; i < TRACKS.length; i++) {
        const segs = getLod(TRACKS[i]).segs;
        for (let si = 0; si < segs.length; si++) {
          const arr = segs[si];
          if (arr.length < 2) continue;
          let ptx = Math.max(0, Math.min(Z14_N - 1, Math.floor(arr[0] * Z14_N)));
          let pty = Math.max(0, Math.min(Z14_N - 1, Math.floor(arr[1] * Z14_N)));
          visited.add(`${ptx},${pty}`);
          for (let pi = 2; pi < arr.length; pi += 2) {
            const tx = Math.max(0, Math.min(Z14_N - 1, Math.floor(arr[pi] * Z14_N)));
            const ty = Math.max(0, Math.min(Z14_N - 1, Math.floor(arr[pi + 1] * Z14_N)));
            const steps = Math.min(80, Math.max(Math.abs(tx - ptx), Math.abs(ty - pty)));
            for (let k = 1; k <= steps; k++) {
              const ix = Math.round(ptx + ((tx - ptx) * k) / steps);
              const iy = Math.round(pty + ((ty - pty) * k) / steps);
              visited.add(`${ix},${iy}`);
            }
            ptx = tx; pty = ty;
          }
        }
      }
      explorerStatsCache = computeExplorerStats(visited, SEA_TILES);
      return explorerStatsCache;
    }

    const ExplorerTileLayer = L.GridLayer.extend({
      createTile(coords) {
        const tile = document.createElement("canvas");
        const sz = this.getTileSize();
        tile.width = sz.x; tile.height = sz.y;
        const ctx = tile.getContext("2d");
        const exp = getExplorerStats();
        if (!exp.total) return tile;

        const numTiles = Math.pow(2, coords.z);
        const mx0 = coords.x / numTiles, mx1 = (coords.x + 1) / numTiles;
        const my0 = coords.y / numTiles, my1 = (coords.y + 1) / numTiles;
        const tileScale = sz.x * numTiles;
        const ox = coords.x * sz.x, oy = coords.y * sz.y;
        const tx0 = Math.max(0, Math.floor(mx0 * Z14_N));
        const tx1 = Math.min(Z14_N - 1, Math.floor((mx1 - 1e-12) * Z14_N));
        const ty0 = Math.max(0, Math.floor(my0 * Z14_N));
        const ty1 = Math.min(Z14_N - 1, Math.floor((my1 - 1e-12) * Z14_N));
        const drawStroke = coords.z >= 9;

        const paintSquare = (tx, ty, fill, stroke) => {
          const px0 = (tx / Z14_N) * tileScale - ox;
          const py0 = (ty / Z14_N) * tileScale - oy;
          const px1 = ((tx + 1) / Z14_N) * tileScale - ox;
          const py1 = ((ty + 1) / Z14_N) * tileScale - oy;
          const w = Math.max(1.2, px1 - px0), h = Math.max(1.2, py1 - py0);
          ctx.fillStyle = fill;
          ctx.fillRect(px0, py0, w, h);
          if (drawStroke && w >= 4) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1;
            ctx.strokeRect(px0 + 0.5, py0 + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
          }
        };

        if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) <= 1200) {
          for (let ty = ty0; ty <= ty1; ty++) {
            for (let tx = tx0; tx <= tx1; tx++) {
              const k = `${tx},${ty}`;
              if (!exp.visited.has(k)) continue;
              if (exp.maxClusterSet.has(k)) {
                paintSquare(tx, ty, "rgba(34,197,94,0.28)", "rgba(74,222,128,0.65)");
              } else {
                paintSquare(tx, ty, "rgba(56,189,248,0.22)", "rgba(56,189,248,0.55)");
              }
            }
          }
        } else {
          for (let i = 0; i < exp.coords.length; i++) {
            const tx = exp.coords[i][0], ty = exp.coords[i][1];
            if (tx < tx0 || tx > tx1 || ty < ty0 || ty > ty1) continue;
            const k = `${tx},${ty}`;
            if (exp.maxClusterSet.has(k)) {
              paintSquare(tx, ty, "rgba(34,197,94,0.28)", "rgba(74,222,128,0.65)");
            } else {
              paintSquare(tx, ty, "rgba(56,189,248,0.22)", "rgba(56,189,248,0.55)");
            }
          }
        }

        const drawSqList = (exp.regionSquares || []).filter(r => r.size >= 4);
        const sqRenderList = drawSqList.length ? drawSqList : (exp.maxSq.size > 0 ? [exp.maxSq] : []);
        for (let si = 0; si < sqRenderList.length; si++) {
          const sq = sqRenderList[si];
          const sx0 = sq.x, sx1 = sx0 + sq.size - 1;
          const sy0 = sq.y, sy1 = sy0 + sq.size - 1;
          if (sx1 >= tx0 && sx0 <= tx1 && sy1 >= ty0 && sy0 <= ty1) {
            const xA = (sx0 / Z14_N) * tileScale - ox;
            const yA = (sy0 / Z14_N) * tileScale - oy;
            const xB = ((sx1 + 1) / Z14_N) * tileScale - ox;
            const yB = ((sy1 + 1) / Z14_N) * tileScale - oy;
            ctx.fillStyle = si === 0 ? "rgba(250,204,21,0.13)" : "rgba(251,191,36,0.09)";
            ctx.fillRect(xA, yA, xB - xA, yB - yA);
            ctx.setLineDash(si === 0 ? [] : [6, 4]);
            ctx.strokeStyle = si === 0 ? "#facc15" : "#fbbf24";
            ctx.lineWidth = si === 0 ? 2.6 : 2.2;
            ctx.strokeRect(xA, yA, xB - xA, yB - yA);
          }
        }
        ctx.setLineDash([]);
        return tile;
      }
    });
    const explorerLayer = new ExplorerTileLayer({ tileSize: 256, zIndex: 220, keepBuffer: 2, updateWhenZooming: false });
    const highlightLayer = L.layerGroup().addTo(map);
    let arrowLayer = null;
    let activeArrowSegs = null;
    let arrowProjCache = null;
    let arrowRenderTimer = null;
    let myLocMarker = null;

    function computeRouteDirectionArrows(pixelSegs, opts = {}) {
      const spacingPx = opts.spacingPx || 90;
      const edgeClearPx = opts.edgeClearPx || 20;
      const maxArrows = opts.maxArrows || 40;
      const sizePx = opts.sizePx || 10;
      const viewBounds = opts.viewBounds || null;
      if (!Array.isArray(pixelSegs) || !pixelSegs.length) return [];

      let startPt = null;
      let endPt = null;
      const segInfos = [];

      for (let si = 0; si < pixelSegs.length; si++) {
        const seg = pixelSegs[si];
        if (!Array.isArray(seg) || seg.length < 2) continue;
        if (!startPt) startPt = seg[0];
        endPt = seg[seg.length - 1];
        const cum = [0];
        let len = 0;
        let minX = seg[0].x, maxX = seg[0].x;
        let minY = seg[0].y, maxY = seg[0].y;
        for (let i = 1; i < seg.length; i++) {
          const p = seg[i];
          const dx = p.x - seg[i - 1].x;
          const dy = p.y - seg[i - 1].y;
          len += Math.hypot(dx, dy);
          cum.push(len);
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        if (len < spacingPx) continue;
        if (viewBounds && (maxX < viewBounds.minX || minX > viewBounds.maxX || maxY < viewBounds.minY || minY > viewBounds.maxY)) {
          continue;
        }
        segInfos.push({ seg, cum, len });
      }
      if (!segInfos.length || !startPt || !endPt) return [];

      const step = spacingPx;
      const halfLen = sizePx * 0.5;
      const halfW = sizePx * 0.42;
      const edgeSq = edgeClearPx * edgeClearPx;
      const arrows = [];

      for (let s = 0; s < segInfos.length && arrows.length < maxArrows; s++) {
        const { seg, cum, len } = segInfos[s];
        let target = Math.min(len * 0.5, step * 0.6);
        let idx = 1;
        while (target <= len && arrows.length < maxArrows) {
          while (idx < cum.length - 1 && cum[idx] < target) idx++;
          const segDx = seg[idx].x - seg[idx - 1].x;
          const segDy = seg[idx].y - seg[idx - 1].y;
          const subLen = cum[idx] - cum[idx - 1];
          if (subLen > 1e-6) {
            const t = (target - cum[idx - 1]) / subLen;
            const px = seg[idx - 1].x + segDx * t;
            const py = seg[idx - 1].y + segDy * t;
            if (!viewBounds || (px >= viewBounds.minX && px <= viewBounds.maxX && py >= viewBounds.minY && py <= viewBounds.maxY)) {
              const dStartSq = (px - startPt.x) ** 2 + (py - startPt.y) ** 2;
              const dEndSq = (px - endPt.x) ** 2 + (py - endPt.y) ** 2;
              if (dStartSq >= edgeSq && dEndSq >= edgeSq) {
                const ux = segDx / subLen;
                const uy = segDy / subLen;
                const nx = -uy;
                const ny = ux;
                arrows.push([
                  { x: px + ux * halfLen, y: py + uy * halfLen },
                  { x: px - ux * halfLen + nx * halfW, y: py - uy * halfLen + ny * halfW },
                  { x: px - ux * halfLen - nx * halfW, y: py - uy * halfLen - ny * halfW }
                ]);
              }
            }
          }
          target += step;
        }
      }
      return arrows;
    }

    function renderDirectionArrows(segs) {
      if (!arrowLayer) return;
      arrowLayer.clearLayers();
      const zoom = map.getZoom();
      if (!Array.isArray(segs) || !segs.length || zoom < 12) return;
      if (!arrowProjCache || arrowProjCache.segs !== segs || arrowProjCache.zoom !== zoom) {
        arrowProjCache = {
          segs,
          zoom,
          pixelSegs: segs.map(seg => seg.map(pt => map.project(pt, zoom)))
        };
      }
      const b = map.getBounds().pad(0.2);
      const nw = map.project(b.getNorthWest(), zoom);
      const se = map.project(b.getSouthEast(), zoom);
      const viewBounds = {
        minX: Math.min(nw.x, se.x),
        maxX: Math.max(nw.x, se.x),
        minY: Math.min(nw.y, se.y),
        maxY: Math.max(nw.y, se.y)
      };
      const tris = computeRouteDirectionArrows(arrowProjCache.pixelSegs, { viewBounds });
      for (let i = 0; i < tris.length; i++) {
        const tri = tris[i];
        L.polygon(
          [map.unproject(tri[0], zoom), map.unproject(tri[1], zoom), map.unproject(tri[2], zoom)],
          {
            renderer: hiRenderer,
            interactive: false,
            color: "#ffffff",
            weight: 1,
            opacity: 0.95,
            fillColor: "#10141a",
            fillOpacity: 0.92
          }
        ).addTo(arrowLayer);
      }
    }

    function scheduleDirectionArrows() {
      if (!selectedTrack || !activeArrowSegs) return;
      if (arrowRenderTimer) clearTimeout(arrowRenderTimer);
      arrowRenderTimer = setTimeout(() => {
        arrowRenderTimer = null;
        if (selectedTrack && activeArrowSegs) renderDirectionArrows(activeArrowSegs);
      }, 100);
    }

    map.on("zoomend moveend", scheduleDirectionArrows);

    function distSqPtSeg(px, py, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      if (lenSq === 0) return (px - ax) * (px - ax) + (py - ay) * (py - ay);
      let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const cx = ax + t * dx, cy = ay + t * dy;
      return (px - cx) * (px - cx) + (py - cy) * (py - cy);
    }

    function findTrackNear(containerPt, maxPx) {
      const lp = map.containerPointToLayerPoint(containerPt);
      const origin = map.getPixelOrigin();
      const tx = lp.x + origin.x, ty = lp.y + origin.y;
      const worldScale = 256 * Math.pow(2, map.getZoom());
      const mx = tx / worldScale, my = ty / worldScale;
      const padM = maxPx / worldScale;
      const maxDistSq = maxPx * maxPx;

      const lists = viewMode === "planned"
        ? [{ idx: spatialPlanMain, isPlan: true }]
        : (showPlannedOverlay
            ? [{ idx: spatialPlanOverlay, isPlan: true }, { idx: spatialCompletedMain, isPlan: false }]
            : [{ idx: spatialCompletedMain, isPlan: false }]);

      let bestTrack = null, bestDistSq = maxDistSq;
      for (const entry of lists) {
        const items = querySpatialGrid(entry.idx, mx - padM, my - padM, mx + padM, my + padM);
        for (let i = 0; i < items.length; i++) {
          const t = items[i];
          const lod = getLod(t);
          const mb = lod.mbox;
          if (mx < mb[0] - padM || mx > mb[2] + padM || my < mb[1] - padM || my > mb[3] + padM) continue;
          const segs = lod.segs;
          for (let si = 0; si < segs.length; si++) {
            const arr = segs[si];
            if (arr.length < 4) continue;
            let ax = arr[0] * worldScale, ay = arr[1] * worldScale;
            for (let pi = 2; pi < arr.length; pi += 2) {
              const bx = arr[pi] * worldScale, by = arr[pi + 1] * worldScale;
              if (tx >= (ax < bx ? ax : bx) - maxPx && tx <= (ax > bx ? ax : bx) + maxPx &&
                  ty >= (ay < by ? ay : by) - maxPx && ty <= (ay > by ? ay : by) + maxPx) {
                const d2 = distSqPtSeg(tx, ty, ax, ay, bx, by);
                if (d2 < bestDistSq) { bestDistSq = d2; bestTrack = t; }
              }
              ax = bx; ay = by;
            }
          }
        }
        if (bestTrack && entry.isPlan) break;
      }
      return bestTrack;
    }

    let isMapDragging = false;
    let lastDragEndTs = 0;
    let lastHoverTs = 0;
    const mapContainer = map.getContainer();
    map.on("dragstart movestart zoomstart", () => { isMapDragging = true; if (mapContainer.style.cursor) mapContainer.style.cursor = ""; });
    map.on("dragstart", () => { if (liveNav.active && liveNav.follow) setLiveFollow(false); });
    map.on("dragend", () => { isMapDragging = false; lastDragEndTs = performance.now(); });
    map.on("moveend zoomend", () => { isMapDragging = false; persistCurrentViewport(); });
    map.on("mousemove", (ev) => {
      if (isMapDragging || (ev.originalEvent && (ev.originalEvent.buttons & 1))) return;
      const now = performance.now();
      if (now - lastHoverTs < 65) return;
      lastHoverTs = now;
      const hit = findTrackNear(ev.containerPoint, 11);
      const want = isPlannerDrawing() ? "crosshair" : (hit ? "pointer" : "");
      if (mapContainer.style.cursor !== want) mapContainer.style.cursor = want;
    });
    // Dok se crta u Planeru ruta, klik dodaje točku i ne otvara postojeću rutu ispod kursora.
    function isPlannerDrawing() { return !!(window.MojeRutePlanner && window.MojeRutePlanner.isActive()); }
    map.on("click", (ev) => {
      if (isPlannerDrawing()) return;
      if (performance.now() - lastDragEndTs < 240) return;
      const hit = findTrackNear(ev.containerPoint, 16);
      if (hit) selectTrack(hit, false);
      else if (selectedTrack) closeDetailCard();
    });

    const activeCats = new Set(COMPLETED_CAT_KEYS);
    let viewMode = "completed"; // "completed" | "planned"
    let showPlannedOverlay = false;
    let excludeCommuteMap = false;
    let onlyCommuteMap = false;
    let selectedTrack = null;
    let filteredTracks = [];
    let heatMode = false;
    const osmCache = new Map();
    const surfaceCache = new Map();
    const hrZonesCache = new Map();
    function cacheSetBounded(cache, key, val, maxEntries = 40) {
      if (cache.has(key)) cache.delete(key);
      cache.set(key, val);
      while (cache.size > maxEntries) {
        const oldestKey = cache.keys().next().value;
        cache.delete(oldestKey);
      }
    }

    const sidebar = document.getElementById("sidebar");
    const isMobile = window.matchMedia ? window.matchMedia("(max-width: 768px)").matches : window.innerWidth <= 768;
    if (isMobile) {
      sidebar.classList.add("collapsed");
      document.getElementById("toggleSidebarBtn").classList.remove("active");
    }

    document.getElementById("toggleSidebarBtn").onclick = () => {
      sidebar.classList.toggle("collapsed");
      document.getElementById("toggleSidebarBtn").classList.toggle("active", !sidebar.classList.contains("collapsed"));
    };

    function syncBasemapMenuState(activeKey) {
      document.querySelectorAll("#basemapMenu .bm-opt").forEach((btn) => {
        const isOn = btn.dataset.bm === activeKey;
        btn.classList.toggle("active", isOn);
        btn.setAttribute("aria-checked", isOn ? "true" : "false");
      });
    }
    syncBasemapMenuState(currentBmKey);

    function setBasemap(bmKey) {
      if (!BASEMAPS[bmKey]) return;
      currentBmKey = bmKey;
      try { localStorage.setItem(BASEMAP_LS_KEY, bmKey); } catch (_) {}
      map.removeLayer(currentBm);
      currentBm = BASEMAPS[bmKey].addTo(map);
      syncBasemapMenuState(bmKey);
      if (explorerMode) explorerLayer.bringToFront();
      activeTrails.forEach(k => TRAIL_OVERLAYS[k] && TRAIL_OVERLAYS[k].bringToFront());
      fastRoutesLayer.bringToFront();
      if (typeof appView !== "undefined" && appView === "home" && typeof renderHomeFeed === "function") {
        renderHomeFeed();
      }
    }

    (() => {
      const wrap = document.getElementById("basemapControl");
      const toggleBtn = document.getElementById("basemapToggleBtn");
      const menu = document.getElementById("basemapMenu");
      if (!wrap || !toggleBtn || !menu) return;
      const closeMenu = () => {
        menu.classList.remove("open");
        toggleBtn.setAttribute("aria-expanded", "false");
      };
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const willOpen = !menu.classList.contains("open");
        menu.classList.toggle("open", willOpen);
        toggleBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      });
      menu.addEventListener("click", (e) => {
        const opt = e.target.closest(".bm-opt[data-bm]");
        if (!opt) return;
        setBasemap(opt.dataset.bm);
        closeMenu();
      });
      document.addEventListener("click", (e) => {
        if (!wrap.contains(e.target)) closeMenu();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && menu.classList.contains("open")) closeMenu();
      });
    })();

    function toggleTrailOverlay(key, btnId) {
      const layer = TRAIL_OVERLAYS[key];
      const btn = document.getElementById(btnId);
      if (!layer || !btn) return;
      if (activeTrails.has(key)) {
        activeTrails.delete(key);
        map.removeLayer(layer);
        btn.classList.remove("on");
      } else {
        activeTrails.add(key);
        layer.addTo(map);
        btn.classList.add("on");
        fastRoutesLayer.bringToFront();
      }
    }
    document.getElementById("trailMtbBtn").onclick = () => toggleTrailOverlay("mtb", "trailMtbBtn");
    document.getElementById("trailHikeBtn").onclick = () => toggleTrailOverlay("hiking", "trailHikeBtn");
    document.getElementById("trailCycBtn").onclick = () => toggleTrailOverlay("cycling", "trailCycBtn");
    document.getElementById("trailOsmGpsBtn").onclick = () => toggleTrailOverlay("osm_gps", "trailOsmGpsBtn");

    let expRegionIdx = 0;
    let explorerHudHidden = false;
    function syncExplorerHudVisibility() {
      const hud = document.getElementById("explorerHud");
      const mini = document.getElementById("explorerMiniBtn");
      if (hud) hud.classList.toggle("open", explorerMode && !explorerHudHidden);
      if (mini) mini.classList.toggle("open", explorerMode && explorerHudHidden);
    }
    function updateExplorerHud(regSq = null) {
      const exp = getExplorerStats();
      const bigRegs = (exp.regionSquares || []).filter(r => r.size >= 4);
      const regBtn = document.getElementById("nextRegSqBtn");
      if (regBtn) {
        if (bigRegs.length > 1) {
          regBtn.style.display = "";
          regBtn.innerHTML = `${ic("map")} ${tr("Regije", "Regions")} (${bigRegs.length})`;
        } else {
          regBtn.style.display = "none";
        }
      }
      const mini = document.getElementById("explorerMiniBtn");
      if (mini) {
        mini.innerHTML = exp.maxSq.size ? `${ic("grid")} ${exp.maxSq.size}×${exp.maxSq.size}` : ic("grid");
      }
      const regNote = regSq ? ` · ${tr("Fokus:", "Focus:")} <b>${regSq.size}×${regSq.size}</b>` : "";
      document.getElementById("explorerSummary").innerHTML =
        `${ic("grid")} ${tr("Osvojeno:", "Tiles:")} <b>${fmtNum(exp.total)}</b> ${tr("kv.", "sq.")} · ${tr("Max kvadrat:", "Max square:")} <b>${exp.maxSq.size}×${exp.maxSq.size}</b> · ${tr("Klaster:", "Cluster:")} <b>${exp.maxClusterSize}</b>${regNote}`;
    }
    document.getElementById("explorerBtn").onclick = () => {
      explorerMode = !explorerMode;
      document.getElementById("explorerBtn").classList.toggle("exp-on", explorerMode);
      if (explorerMode) {
        sendAppMetric("app_explorer", "grid");
        expRegionIdx = 0;
        explorerHudHidden = false;
        updateExplorerHud();
        explorerLayer.addTo(map);
        explorerLayer.redraw();
        fastRoutesLayer.bringToFront();
      } else {
        map.removeLayer(explorerLayer);
      }
      syncExplorerHudVisibility();
    };
    document.getElementById("closeExplorerHudBtn").onclick = () => {
      explorerHudHidden = true;
      syncExplorerHudVisibility();
    };
    document.getElementById("explorerMiniBtn").onclick = () => {
      explorerHudHidden = false;
      syncExplorerHudVisibility();
    };
    (() => {
      const hudEl = document.getElementById("explorerHud");
      if (!hudEl) return;
      let touchY0 = null;
      hudEl.addEventListener("touchstart", (e) => {
        touchY0 = e.touches && e.touches.length === 1 ? e.touches[0].clientY : null;
      }, { passive: true });
      hudEl.addEventListener("touchend", (e) => {
        if (touchY0 === null || !e.changedTouches || !e.changedTouches.length) return;
        const dy = e.changedTouches[0].clientY - touchY0;
        touchY0 = null;
        if (dy > 32) {
          explorerHudHidden = true;
          syncExplorerHudVisibility();
        }
      }, { passive: true });
    })();
    document.getElementById("zoomMaxSqBtn").onclick = () => {
      const exp = getExplorerStats();
      if (!exp.maxSq.size) return;
      expRegionIdx = 0;
      const [nLat, wLon] = tile14ToLatLon(exp.maxSq.x, exp.maxSq.y);
      const [sLat, eLon] = tile14ToLatLon(exp.maxSq.x + exp.maxSq.size, exp.maxSq.y + exp.maxSq.size);
      map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [55, 55] });
      updateExplorerHud(exp.maxSq);
    };
    document.getElementById("nextRegSqBtn").onclick = () => {
      const exp = getExplorerStats();
      const bigRegs = (exp.regionSquares || []).filter(r => r.size >= 4);
      if (!bigRegs.length) return;
      expRegionIdx = (expRegionIdx + 1) % bigRegs.length;
      const sq = bigRegs[expRegionIdx];
      const [nLat, wLon] = tile14ToLatLon(sq.x, sq.y);
      const [sLat, eLon] = tile14ToLatLon(sq.x + sq.size, sq.y + sq.size);
      map.fitBounds([[sLat, wLon], [nLat, eLon]], { padding: [55, 55] });
      updateExplorerHud(sq);
    };

    document.getElementById("heatBtn").onclick = () => {
      heatMode = !heatMode;
      document.getElementById("heatBtn").classList.toggle("heat-on", heatMode);
      document.getElementById("heatLegend")?.classList.toggle("open", heatMode);
      fastRoutesLayer.forceRedraw();
    };

    let years = [];
    const yFrom = document.getElementById("yearFrom"), yTo = document.getElementById("yearTo");
    function refreshYearSelects() {
      const prevF = yFrom.value, prevT = yTo.value;
      years = Array.from(new Set(TRACKS.map(t => t.y))).sort((a,b) => a - b);
      yFrom.innerHTML = ""; yTo.innerHTML = "";
      years.forEach(y => { yFrom.add(new Option(y, y)); yTo.add(new Option(y, y)); });
      if (years.length) {
        yFrom.value = (prevF && years.includes(+prevF)) ? prevF : years[0];
        yTo.value = (prevT && years.includes(+prevT)) ? prevT : years[years.length - 1];
      }
      updateSidebarModeCounts();
    }
    function updateSidebarModeCounts() {
      const tb = document.getElementById("totalBadge");
      const cb = document.getElementById("modeCompletedBtn");
      const pb = document.getElementById("modePlannedBtn");
      if (tb) tb.textContent = `(${TRACKS.length} + ${PLANNED.length} ${tr("pl.", "plan.")})`;
      if (cb) cb.textContent = `${tr("Odrađene", "Completed")} (${TRACKS.length})`;
      if (pb) pb.textContent = `${tr("Planirane", "Planned")} (${PLANNED.length})`;
    }
    refreshYearSelects();

    function setViewMode(m, doFit = false) {
      viewMode = m;
      const isPlan = m === "planned";
      document.getElementById("catSection").style.display = isPlan ? "none" : "";
      document.getElementById("yearSection").style.display = isPlan ? "none" : "";
      document.getElementById("overlayPlannedBtn").style.display = isPlan ? "none" : "";
      document.getElementById("plannedToolsRow").style.display = isPlan ? "flex" : "none";
      document.getElementById("modeCompletedBtn").style.borderColor = isPlan ? "var(--border)" : "var(--accent)";
      document.getElementById("modeCompletedBtn").style.color = isPlan ? "var(--muted)" : "var(--accent)";
      document.getElementById("modeCompletedBtn").style.fontWeight = isPlan ? "500" : "700";
      document.getElementById("modePlannedBtn").style.borderColor = isPlan ? "#c026d3" : "var(--border)";
      document.getElementById("modePlannedBtn").style.color = isPlan ? "#e879f9" : "var(--muted)";
      document.getElementById("modePlannedBtn").style.fontWeight = isPlan ? "700" : "500";
      if (typeof appView !== "undefined" && appView === "map") {
        document.getElementById("navMapBtn")?.classList.toggle("active", true);
        document.getElementById("mNavMap")?.classList.toggle("active", true);
      }
      document.getElementById("mapBarCompletedBtn")?.classList.toggle("active", !isPlan);
      document.getElementById("mapBarPlannedBtn")?.classList.toggle("active", isPlan);
      document.getElementById("mapBarPlannedBtn")?.classList.toggle("plan-on", isPlan);
      const mbOv = document.getElementById("mapBarOverlayPlannedBtn");
      if (mbOv) mbOv.style.display = isPlan ? "none" : "";
      applyFilters(doFit);
    }
    document.getElementById("modeCompletedBtn").onclick = () => setViewMode("completed");
    document.getElementById("modePlannedBtn").onclick = () => setViewMode("planned");
    document.getElementById("mapBarCompletedBtn")?.addEventListener("click", () => setViewMode("completed"));
    document.getElementById("mapBarPlannedBtn")?.addEventListener("click", () => setViewMode("planned"));
    document.getElementById("overlayPlannedBtn").onclick = () => {
      showPlannedOverlay = !showPlannedOverlay;
      const btn = document.getElementById("overlayPlannedBtn");
      btn.style.borderColor = showPlannedOverlay ? "#c026d3" : "var(--border)";
      btn.style.color = showPlannedOverlay ? "#e879f9" : "var(--muted)";
      btn.innerHTML = ic("map") + (showPlannedOverlay ? tr(" Sakrij planirane s karte", " Hide planned from map") : tr(" Prikaži planirane na karti", " Show planned on map"));
      const mbOv = document.getElementById("mapBarOverlayPlannedBtn");
      if (mbOv) mbOv.classList.toggle("plan-on", showPlannedOverlay);
      applyFilters(false);
    };
    document.getElementById("mapBarOverlayPlannedBtn")?.addEventListener("click", () => {
      document.getElementById("overlayPlannedBtn")?.click();
    });

    function renderCatButtons() {
      const catGrid = document.getElementById("catGrid");
      catGrid.innerHTML = "";
      for (const key of COMPLETED_CAT_KEYS) {
        const cfg = CATS[key];
        const subset = TRACKS.filter(t => t.c === key);
        const kmSum = subset.reduce((s, t) => s + t.km, 0);
        const btn = document.createElement("button");
        btn.className = "cat-btn" + (activeCats.has(key) ? "" : " off");
        btn.innerHTML = `
          <div class="cat-head"><span class="swatch" style="background:${cfg.color}"></span><span>${cfg.label}</span></div>
          <div class="cat-meta">${subset.length} · ${fmtNum(Math.round(distVal(kmSum)))} ${distUnit()}</div>
        `;
        btn.onclick = () => {
          if (activeCats.has(key)) activeCats.delete(key); else activeCats.add(key);
    renderCatButtons();
          applyFilters(false);
        };
        catGrid.appendChild(btn);
      }
    }

    function applyCatGroupPreset(p) {
      activeCats.clear();
      if (p === "all" || p === "bike") { activeCats.add("bike_road"); activeCats.add("bike_gravel"); activeCats.add("bike_mtb"); activeCats.add("bike_ride"); }
      if (p === "all" || p === "foot") { activeCats.add("hike"); activeCats.add("walk"); }
      if (CATS[p]) activeCats.add(p);
      renderCatButtons();
    }

    document.querySelectorAll("[data-preset]").forEach(btn => {
      btn.onclick = () => {
        // Izbor skupine u bočnoj traci poništava filtar Commuting / Bez vožnji na posao s Pregleda.
        excludeCommuteMap = false;
        onlyCommuteMap = false;
        syncHomeMapModeBtns();
        if (homeFeedFilter === "long" || homeFeedFilter === "commute") setHomeFeedPill("all");
        applyCatGroupPreset(btn.dataset.preset);
        applyFilters(false);
      };
    });

    function extendBoundsFast(items, bounds) {
      if (!bounds) return;
      for (let i = 0; i < items.length; i++) {
        const b = getBBox(items[i]);
        if (b && b[0] <= b[2]) { bounds.extend([b[0], b[1]]); bounds.extend([b[2], b[3]]); }
      }
    }

    // Kad su na karti samo demo rute, prikaz se uklapa na one u Europi (izvan nje bi karta bila predaleka).
    function demoFitTracks(items) {
      if (items.length < 2 || !items.every(isDemoTrack)) return items;
      const inEurope = items.filter(t => {
        const b = getBBox(t); // [jug, zapad, sjever, istok]
        return b && b[0] >= 35 && b[2] <= 65 && b[1] >= -10 && b[3] <= 30;
      });
      return inEurope.length ? inEurope : items;
    }

