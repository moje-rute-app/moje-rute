    const APP_VERSION = "v0.9.7";
    const CATS = {
      bike_road:   { label: "Cesta",        color: "#0284c7", group: "bike" },
      bike_gravel: { label: "Gravel",       color: "#d97706", group: "bike" },
      bike_mtb:    { label: "MTB",          color: "#0891b2", group: "bike" },
      bike_ride:   { label: "Biciklizam",   color: "#1d4ed8", group: "bike" },
      hike:        { label: "Planinarenje", color: "#ea580c", group: "foot" },
      walk:        { label: "Hodanje",      color: "#059669", group: "foot" },
      planned:     { label: "Planirano",    color: "#c026d3", group: "planned" }
    };
    const COMPLETED_CAT_KEYS = ["bike_road", "bike_gravel", "bike_mtb", "bike_ride", "hike", "walk"];
    const MONTHS_HR = ["Sij","Velj","Ožu","Tra","Svi","Lip","Srp","Kol","Ruj","Lis","Stu","Pro"];
    const MONTHS_EN = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    const MONTHS_LONG_HR = ["Siječanj","Veljača","Ožujak","Travanj","Svibanj","Lipanj","Srpanj","Kolovoz","Rujan","Listopad","Studeni","Prosinac"];
    const MONTHS_LONG_EN = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    const WEEKDAYS_HR = ["Pon","Uto","Sri","Čet","Pet","Sub","Ned"];
    const WEEKDAYS_EN = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
    function getMonthsShort() { return APP_LANG === "en" ? MONTHS_EN : MONTHS_HR; }
    function getMonthsFull() { return APP_LANG === "en" ? MONTHS_LONG_EN : MONTHS_LONG_HR; }
    function getWeekdaysShort() { return APP_LANG === "en" ? WEEKDAYS_EN : WEEKDAYS_HR; }
    function fmtNum(n, opts) { return Number(n || 0).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR", opts); }

    const LIVE_DATA = window.GARMIN_MAP_DATA;
    const HAS_LIVE = !!(LIVE_DATA && (((LIVE_DATA.tracks || []).length > 0) || ((LIVE_DATA.planned || []).length > 0)));
    if (HAS_LIVE) {
      try { localStorage.setItem("moje_rute_has_live", "1"); } catch (_) {}
    }
    let HAD_LIVE = false;
    try { HAD_LIVE = localStorage.getItem("moje_rute_has_live") === "1"; } catch (_) {}
    const _urlParams = new URLSearchParams(location.search);
    const WANT_DEMO = _urlParams.get("demo") === "1";
    const WANT_APP_PARAM = _urlParams.get("app") === "1";
    if (WANT_APP_PARAM) {
      try { localStorage.setItem("moje_rute_mode", "app"); } catch (_) {}
    }
    let _savedMode = "";
    try { _savedMode = localStorage.getItem("moje_rute_mode") || ""; } catch (_) {}
    const WANT_APP = !WANT_DEMO && (WANT_APP_PARAM || _savedMode === "app");
    // ?demo=1 je izolirani prikaz za razgledavanje: samo ugrađene demo rute. Ne čita i ne piše
    // korisnikove podatke (IndexedDB, Google Drive, privacy zone, spremljeni pogled, geolokacija, poslužitelj).
    const DEMO_ONLY = WANT_DEMO;
    // Stara postavka miješanja demo i vlastitih ruta više ne postoji.
    try { localStorage.removeItem("moje_rute_hide_demo"); } catch (_) {}
    const IS_DEMO_MODE = WANT_DEMO || (!WANT_APP && !HAS_LIVE && !HAD_LIVE && !!window.GARMIN_MAP_DEMO_DATA);
    const IS_OFFLINE_MISSING = !HAS_LIVE && HAD_LIVE && !WANT_DEMO;
    const EMPTY_DATA = { summary: {}, gear: [], tracks: [], planned: [] };
    let BASE_DATA = DEMO_ONLY
      ? (window.GARMIN_MAP_DEMO_DATA || EMPTY_DATA)
      : ((IS_DEMO_MODE && window.GARMIN_MAP_DEMO_DATA) ? window.GARMIN_MAP_DEMO_DATA : (LIVE_DATA || EMPTY_DATA));
    let DATA = BASE_DATA;
    let LOCAL_ROUTES = [];
    let serverApiAvailable = HAS_LIVE && !DEMO_ONLY;
    let serverAuthRequired = false;
    let serverTokenValid = false;
    let serverHealth = null;

    let UNIT_MODE = "metric";
    try {
      const savedUnit = localStorage.getItem("moje_rute_units");
      if (savedUnit === "imperial" || savedUnit === "metric") UNIT_MODE = savedUnit;
    } catch (_) {}

    function detectInitialLang(navLang, savedLang, urlLang) {
      if (urlLang === "en" || urlLang === "hr") return urlLang;
      if (savedLang === "en" || savedLang === "hr") return savedLang;
      const nl = String(navLang || "").toLowerCase().trim();
      if (nl && !nl.startsWith("hr")) return "en";
      return "hr";
    }

    let APP_LANG = "hr";
    try {
      const uLang = _urlParams.get("lang");
      const sLang = localStorage.getItem("moje_rute_lang");
      const nLang = (typeof navigator !== "undefined" && (navigator.language || (navigator.languages && navigator.languages[0]))) || "";
      APP_LANG = detectInitialLang(nLang, sLang, uLang);
      if (uLang === "en" || uLang === "hr") localStorage.setItem("moje_rute_lang", APP_LANG);
    } catch (_) {}

    function tr(hr, en) { return APP_LANG === "en" ? en : hr; }
    // Bez hl Google sam bira jezik natpisa, pa ih miješa (ćirilica, mađarski, engleski).
    function googleTileUrl(lyrs, { s = "{s}", x = "{x}", y = "{y}", z = "{z}" } = {}) {
      return `https://mt${s}.google.com/vt/lyrs=${lyrs}&hl=${APP_LANG === "en" ? "en" : "hr"}&x=${x}&y=${y}&z=${z}`;
    }
    // Gumb ima data-en: osvježi i izvornik, inače promjena jezika vrati početnu vrijednost.
    function setReliefLabel(btn, val) {
      const x = val.toFixed(1) + "×";
      btn.dataset.hrText = "Reljef " + x;
      btn.dataset.en = "Relief " + x;
      btn.textContent = tr(btn.dataset.hrText, btn.dataset.en);
    }

    const SENT_APP_METRICS = new Set();
    function isAppMetricsOptedOut() {
      try { return localStorage.getItem("moje_rute_metrics_optout") === "1"; } catch (_) { return false; }
    }
    // Aktivni korisnici se broje bez identifikatora: preglednik lokalno pamti samo datum zadnjeg
    // posjeta (UTC) i sam odlučuje je li ovo prvi posjet danas, ovaj tjedan (od pon) ili ovaj mjesec.
    function newActivePeriods(last, today) {
      if (last === today) return [];
      const weekStart = (iso) => {
        const d = new Date(`${iso}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        return d.getTime();
      };
      const out = ["day"];
      if (!last || weekStart(last) !== weekStart(today)) out.push("week");
      if (!last || last.slice(0, 7) !== today.slice(0, 7)) out.push("month");
      return out;
    }
    function reportActivePeriods() {
      if (location.hostname !== "mojerute.app" || isAppMetricsOptedOut()) return "new";
      try {
        // Ostaci ranije verzije koja je slala nasumični ID
        localStorage.removeItem("moje_rute_cohort");
        localStorage.removeItem("moje_rute_seen");
        const raw = localStorage.getItem("moje_rute_last_visit") || "";
        const last = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : "";
        const today = new Date().toISOString().slice(0, 10);
        const periods = newActivePeriods(last, today);
        if (periods.length) localStorage.setItem("moje_rute_last_visit", today);
        for (const p of periods) sendAppMetric("app_active", p, false);
        return last ? "returning" : "new";
      } catch (_) { return "new"; }
    }
    function sendAppMetric(event, target = "", dedup = true) {
      if (location.hostname !== "mojerute.app" || isAppMetricsOptedOut()) return false;
      const key = target ? `${event}:${target}` : event;
      if (dedup) {
        if (SENT_APP_METRICS.has(key)) return false;
        SENT_APP_METRICS.add(key);
      }
      try {
        const device = (typeof window !== "undefined" && window.innerWidth < 640) ? "mobile" : "desktop";
        const payload = JSON.stringify({ event, lang: APP_LANG, path: "/app/", target, device });
        if (typeof navigator !== "undefined" && navigator.sendBeacon) {
          return navigator.sendBeacon("/metrics/event", new Blob([payload], { type: "application/json" }));
        }
        if (typeof fetch !== "undefined") {
          fetch("/metrics/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
        }
        return true;
      } catch (_) { return false; }
    }

    function fmtRuteWord(n) {
      if (APP_LANG === "en") return Math.abs(Number(n) || 0) === 1 ? "route" : "routes";
      const absN = Math.abs(Number(n) || 0);
      const mod100 = absN % 100, mod10 = absN % 10;
      if (mod10 === 1 && mod100 !== 11) return "ruta";
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "rute";
      return "ruta";
    }

    function fmtCount(n, hrForms, enForms) {
      const absN = Math.abs(Number(n) || 0);
      if (APP_LANG === "en") return absN === 1 ? enForms[0] : enForms[1];
      const mod100 = absN % 100, mod10 = absN % 10;
      if (mod10 === 1 && mod100 !== 11) return hrForms[0];
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return hrForms[1];
      return hrForms[2];
    }

    function computeTracksDateRange(list) {
      let minD = "", maxD = "";
      for (const t of (list || [])) {
        if (!t || !t.d) continue;
        if (!minD || t.d < minD) minD = t.d;
        if (!maxD || t.d > maxD) maxD = t.d;
      }
      return {
        min_date: minD || (DATA.summary && DATA.summary.min_date) || "",
        max_date: maxD || (DATA.summary && DATA.summary.max_date) || ""
      };
    }

    function syncDemoBanner() {
      const db = document.getElementById("demoBanner");
      const dbl = document.getElementById("demoBannerTxt");
      const dbr = document.getElementById("demoReloadBtn");
      const dbc = document.getElementById("demoCloseBtn");
      const showDemo = DEMO_ONLY || (!WANT_APP && ((IS_DEMO_MODE && LOCAL_ROUTES.length === 0) || IS_OFFLINE_MISSING));
      if (!db) return;
      if (!showDemo) { db.style.display = "none"; return; }
      if (dbl) {
        dbl.textContent = IS_OFFLINE_MISSING
          ? (typeof tr === "function" ? tr("Offline / nema veze s poslužiteljem", "Offline / no server connection") : "Offline / nema veze s poslužiteljem")
          : (typeof tr === "function" ? tr("Demo podaci", "Demo data") : "Demo podaci");
      }
      if (dbr) {
        dbr.style.display = IS_OFFLINE_MISSING ? "inline-block" : "none";
        dbr.onclick = () => location.reload();
      }
      db.style.display = "inline-flex";
      if (dbc) dbc.onclick = () => { db.style.display = "none"; };
    }
    syncDemoBanner();

    let TRACKS = DATA.tracks || [];
    let PLANNED = DATA.planned || [];
    let GEAR = DATA.gear || [];
    let SEA_TILES = DATA.sea_tiles || [];
    let trackById = new Map();
    function rebuildTrackIndex() {
      trackById.clear();
      PLANNED.forEach(x => { if (x && x.id) trackById.set(x.id, x); });
      TRACKS.forEach(x => { if (x && x.id) trackById.set(x.id, x); });
    }
    rebuildTrackIndex();

    // --- Lokalna IndexedDB baza i klijentski parseri (GPX / TCX / KML / FIT / ZIP / JSON) ---
    const MojeRuteDB = (() => {
      const DB_NAME = "moje_rute_local_db";
      const STORE = "routes";
      // Demo prikaz nikad ne otvara korisnikovu bazu: ne čita je i ne piše u nju.
      const demoOnly = () => typeof DEMO_ONLY !== "undefined" && DEMO_ONLY;
      const demoBlocked = () => Promise.reject(new Error(
        (typeof tr === "function" ? tr("Demo prikaz je samo za razgledavanje. Za svoje rute otvori aplikaciju.", "Demo view is for browsing only. Open the app for your own routes.") : "Demo prikaz je samo za razgledavanje.")
      ));
      function openDb() {
        return new Promise((resolve, reject) => {
          if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB nije dostupan")); return; }
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error("IndexedDB greška"));
        });
      }
      async function withStore(mode, fn) {
        const db = await openDb();
        try {
          return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const st = tx.objectStore(STORE);
            let resVal;
            const res = fn(st, (v) => { resVal = v; });
            tx.oncomplete = () => resolve(resVal !== undefined ? resVal : res);
            tx.onerror = () => reject(tx.error);
          });
        } finally {
          try { db.close(); } catch (_) {}
        }
      }
      return {
        async getAll() {
          if (demoOnly()) return [];
          try {
            const out = await withStore("readonly", (st, setRes) => {
              const rq = st.getAll();
              rq.onsuccess = () => setRes(rq.result || []);
            });
            return Array.isArray(out) ? out : [];
          } catch (_) { return []; }
        },
        async putMany(items) {
          if (demoOnly()) return demoBlocked();
          if (!items.length) return;
          return withStore("readwrite", (st) => {
            items.forEach(item => st.put(item));
          });
        },
        async remove(id) {
          if (demoOnly()) return demoBlocked();
          return withStore("readwrite", (st) => {
            st.delete(id);
          });
        },
        async clearAll() {
          if (demoOnly()) return demoBlocked();
          return withStore("readwrite", (st) => {
            st.clear();
          });
        }
      };
    })();

    function encodePolyline(coords) {
      let lastLat = 0, lastLng = 0, out = "";
      const encVal = (v) => {
        let n = v < 0 ? ~(v << 1) : (v << 1);
        let s = "";
        while (n >= 0x20) {
          s += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
          n >>= 5;
        }
        return s + String.fromCharCode(n + 63);
      };
      for (let i = 0; i < coords.length; i++) {
        const lat = Math.round(coords[i][0] * 1e5);
        const lng = Math.round(coords[i][1] * 1e5);
        out += encVal(lat - lastLat) + encVal(lng - lastLng);
        lastLat = lat; lastLng = lng;
      }
      return out;
    }

    function mapSportToCat(sportRaw, km, speedKmh, targetMode) {
      if (targetMode === "planned") return { c: "planned", ty: sportRaw || "mountain_biking" };
      const s = String(sportRaw || "").toLowerCase().trim();
      if (s.includes("hike") || s.includes("hik") || s.includes("planin")) return { c: "hike", ty: "hiking" };
      if (s.includes("walk") || s.includes("hod")) return { c: "walk", ty: "walking" };
      if (s.includes("run") || s.includes("trail")) return { c: "hike", ty: "hiking" };
      if (s.includes("road") || s.includes("virtual") || s.includes("cest")) {
        return { c: "bike_road", ty: s.includes("virtual") ? "virtual_ride" : "road_biking" };
      }
      if (s.includes("gravel") || s.includes("cyclocross")) {
        return { c: "bike_gravel", ty: s.includes("cyclocross") ? "cyclocross" : "gravel_cycling" };
      }
      if (s.includes("mountain") || s.includes("mtb")) {
        return { c: "bike_mtb", ty: s.includes("e_bike") ? "e_bike_mountain" : "mountain_biking" };
      }
      if (s.includes("cycl") || s.includes("bik") || s.includes("e_bike")) {
        return { c: "bike_ride", ty: "cycling" };
      }
      if (speedKmh > 0 && speedKmh < 8.5) return { c: km >= 6 ? "hike" : "walk", ty: km >= 6 ? "hiking" : "walking" };
      return { c: "bike_ride", ty: "cycling" };
    }

    function finalizeParsedRoute({ name, pts, eles, hrs, times, sportRaw, srcName, targetMode, fallbackDateMs = null }) {
      if (!pts || pts.length < 2) throw new Error(typeof tr === "function" ? tr("Datoteka nema dovoljno GPS koordinata", "File does not have enough GPS coordinates") : "Datoteka nema dovoljno GPS koordinata");
      let totalM = 0;
      const toRad = Math.PI / 180;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
        totalM += 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
      }
      const km = +(totalM / 1000).toFixed(2);
      let eleGain = 0, mine = null, maxe = null, ep = [];
      const rawFiniteEles = eles.map(e => (e !== null && Number.isFinite(e) && e > -500 && e < 9000) ? e : null);
      const hasHighEle = rawFiniteEles.some(e => e !== null && e > 50);
      const allZeroEle = rawFiniteEles.some(e => e !== null) && rawFiniteEles.every(e => e === null || e === 0);
      const validEles = allZeroEle
        ? []
        : rawFiniteEles.filter(e => e !== null && !(hasHighEle && e === 0));
      if (validEles.length >= 2) {
        mine = Math.round(Math.min(...validEles));
        maxe = Math.round(Math.max(...validEles));
        let prevE = validEles[0];
        for (let i = 1; i < validEles.length; i++) {
          const diff = validEles[i] - prevE;
          if (diff >= 1.5) { eleGain += diff; prevE = validEles[i]; }
          else if (diff <= -1.5) { prevE = validEles[i]; }
        }
        const epStep = Math.max(1, Math.floor(validEles.length / 80));
        for (let i = 0; i < validEles.length; i += epStep) ep.push(Math.round(validEles[i]));
        if ((validEles.length - 1) % epStep !== 0) ep.push(Math.round(validEles[validEles.length - 1]));
      }
      let dur = 0;
      let startMs = Date.now();
      const validTimes = times.filter(t => t && Number.isFinite(t));
      if (validTimes.length >= 2) {
        let minT = validTimes[0], maxT = validTimes[0];
        for (let i = 1; i < validTimes.length; i++) {
          if (validTimes[i] < minT) minT = validTimes[i];
          if (validTimes[i] > maxT) maxT = validTimes[i];
        }
        startMs = minT;
        dur = Math.max(0, Math.round((maxT - minT) / 1000));
      } else if (validTimes.length === 1) {
        startMs = validTimes[0];
      } else if (fallbackDateMs && Number.isFinite(fallbackDateMs)) {
        startMs = fallbackDateMs;
      }
      const dt = new Date(startMs);
      const y = dt.getFullYear(), m = dt.getMonth() + 1;
      const d = `${y}-${String(m).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      const tm = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
      const spd = (km > 0 && dur > 30) ? +((km / (dur / 3600))).toFixed(1) : 0;
      const validHrs = hrs.filter(h => h && h > 30 && h < 240);
      const hr = validHrs.length ? Math.round(validHrs.reduce((s, x) => s + x, 0) / validHrs.length) : 0;
      const maxhr = validHrs.length ? Math.max(...validHrs) : 0;
      let spArr = [];
      if (times.length === pts.length && validTimes.length >= 3 && totalM > 15) {
        const samples = [];
        let cKm = 0;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
          const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
          const dM = 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
          const midKm = cKm + (dM / 2000);
          cKm += dM / 1000;
          if (times[i - 1] && times[i]) {
            const dtS = (times[i] - times[i - 1]) / 1000;
            if (dtS >= 1 && dtS <= 180 && dM >= 0.8) {
              const sKmh = (dM / 1000) / (dtS / 3600);
              if (sKmh >= 0 && sKmh <= 110) samples.push([midKm, sKmh]);
            }
          }
        }
        if (samples.length >= 3 && cKm > 0.01) {
          const halfW = Math.max(0.08, cKm / 36);
          for (let b = 0; b < 48; b++) {
            const tgt = (b / 47) * cKm;
            let acc = 0, wsum = 0;
            for (let j = 0; j < samples.length; j++) {
              const diff = Math.abs(samples[j][0] - tgt);
              if (diff <= halfW) {
                const w = Math.max(0.1, 1 - diff / (halfW * 1.15));
                acc += samples[j][1] * w;
                wsum += w;
              }
            }
            if (wsum > 0) spArr.push(+(acc / wsum).toFixed(1));
            else {
              let bestS = samples[0][1], bestD = Infinity;
              for (let j = 0; j < samples.length; j++) {
                const dd = Math.abs(samples[j][0] - tgt);
                if (dd < bestD) { bestD = dd; bestS = samples[j][1]; }
              }
              spArr.push(+bestS.toFixed(1));
            }
          }
        }
      }
      const { c, ty } = mapSportToCat(sportRaw, km, spd, targetMode);
      const cm = c.startsWith("bike_") ? computeCommuteFlag(pts, null, null) : 0;
      const pubPts = trimPointsWithPrivacyZones(pts);
      const poly = pubPts.length >= 2 ? encodePolyline(pubPts) : "";
      const id = (c === "planned" ? "plan_idb_" : "idb_") + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
      const outRoute = {
        id,
        n: name || srcName || "Lokalna ruta",
        c,
        ty,
        d,
        t: tm,
        y,
        m,
        km,
        dur,
        ele: Math.round(eleGain),
        spd,
        hr,
        maxhr,
        cal: dur > 0 ? Math.round((dur / 60) * (c === "hike" ? 7 : 9)) : 0,
        pts: pts.length,
        p: poly,
        ep: ep.length >= 2 ? ep : undefined,
        sp: spArr.length >= 2 ? spArr : undefined,
        mine: mine !== null ? mine : undefined,
        maxe: maxe !== null ? maxe : undefined,
        src: srcName ? `Lokalno (${srcName})` : "Lokalno (IndexedDB)",
        desc: "Uvezeno izravno u preglednik (IndexedDB)",
        local: true
      };
      if (cm) {
        outRoute.cm = 1;
        outRoute.cm_src = "places";
      }
      return outRoute;
    }

    function isGenericRouteName(name, creator = "") {
      const s = String(name || "").trim();
      if (!s) return true;
      const low = s.toLowerCase();
      if (low.startsWith("created with") || low.startsWith("exported from")) return true;
      if (/^(gpx|gpx track|gpx file|track|route|untitled)$/i.test(low)) return true;
      const cr = String(creator || "").trim().toLowerCase();
      return Boolean(cr && low === cr);
    }

    function parseGpxText(xmlText, fallbackName, sportOverride, targetMode) {
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      const creator = doc.documentElement ? (doc.documentElement.getAttribute("creator") || "") : "";
      const trkNode = doc.querySelector("trk > name, rte > name");
      const metaNode = doc.querySelector("metadata > name");
      const trkName = trkNode ? trkNode.textContent.trim() : "";
      const metaName = metaNode ? metaNode.textContent.trim() : "";
      const rawName = trkName || (!isGenericRouteName(metaName, creator) ? metaName : "") || fallbackName;
      const typeNode = doc.querySelector("trk > type");
      const sport = sportOverride || (typeNode && typeNode.textContent.trim()) || "";
      let nodes = Array.from(doc.querySelectorAll("trkpt"));
      if (!nodes.length) nodes = Array.from(doc.querySelectorAll("rtept"));
      if (!nodes.length) nodes = Array.from(doc.querySelectorAll("wpt"));
      const pts = [], eles = [], hrs = [], times = [];
      nodes.forEach(pt => {
        const lat = parseFloat(pt.getAttribute("lat")), lon = parseFloat(pt.getAttribute("lon"));
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        pts.push([lat, lon]);
        const eEl = pt.querySelector("ele");
        eles.push(eEl ? parseFloat(eEl.textContent) : null);
        const tEl = pt.querySelector("time");
        times.push(tEl ? Date.parse(tEl.textContent) : null);
        const hrEl = pt.getElementsByTagNameNS("*", "hr")[0] || pt.querySelector("hr");
        hrs.push(hrEl ? parseInt(hrEl.textContent, 10) : 0);
      });
      const metaTimeEl = doc.querySelector("metadata > time");
      const fallbackDateMs = metaTimeEl ? Date.parse(metaTimeEl.textContent) : null;
      return [finalizeParsedRoute({ name: rawName, pts, eles, hrs, times, sportRaw: sport, srcName: "GPX", targetMode, fallbackDateMs })];
    }

    function parseTcxText(xmlText, fallbackName, sportOverride, targetMode) {
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      const actNode = doc.querySelector("Activity");
      const sport = sportOverride || (actNode && actNode.getAttribute("Sport")) || "";
      const notesNode = doc.querySelector("Activity > Notes, Course > Name");
      const rawName = (notesNode && notesNode.textContent.trim()) || fallbackName;
      const tps = Array.from(doc.querySelectorAll("Trackpoint"));
      const pts = [], eles = [], hrs = [], times = [];
      tps.forEach(tp => {
        const la = tp.querySelector("Position > LatitudeDegrees");
        const lo = tp.querySelector("Position > LongitudeDegrees");
        if (!la || !lo) return;
        const lat = parseFloat(la.textContent), lon = parseFloat(lo.textContent);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        pts.push([lat, lon]);
        const eEl = tp.querySelector("AltitudeMeters");
        eles.push(eEl ? parseFloat(eEl.textContent) : null);
        const tEl = tp.querySelector("Time");
        times.push(tEl ? Date.parse(tEl.textContent) : null);
        const hrEl = tp.querySelector("HeartRateBpm > Value");
        hrs.push(hrEl ? parseInt(hrEl.textContent, 10) : 0);
      });
      return [finalizeParsedRoute({ name: rawName, pts, eles, hrs, times, sportRaw: sport, srcName: "TCX", targetMode })];
    }

    function parseKmlText(xmlText, fallbackName, sportOverride, targetMode) {
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      const pmName = doc.querySelector("Placemark > name");
      const docName = doc.querySelector("Document > name");
      const pick = (pmName && pmName.textContent.trim()) || (docName && docName.textContent.trim()) || fallbackName;
      const rawName = String(pick || "").replace(/\.(kml|kmz)$/i, "").trim() || fallbackName;
      const coordEls = Array.from(doc.querySelectorAll("LineString > coordinates, gx\\:Track"));
      const pts = [], eles = [];
      coordEls.forEach(el => {
        if (el.tagName.endsWith("Track")) {
          Array.from(el.getElementsByTagNameNS("*", "coord")).forEach(c => {
            const parts = c.textContent.trim().split(/\s+/);
            if (parts.length >= 2) {
              const lon = parseFloat(parts[0]), lat = parseFloat(parts[1]);
              if (Number.isFinite(lat) && Number.isFinite(lon)) {
                pts.push([lat, lon]);
                eles.push(parts[2] !== undefined ? parseFloat(parts[2]) : null);
              }
            }
          });
        } else {
          el.textContent.trim().split(/\s+/).forEach(tok => {
            const parts = tok.split(",");
            if (parts.length >= 2) {
              const lon = parseFloat(parts[0]), lat = parseFloat(parts[1]);
              if (Number.isFinite(lat) && Number.isFinite(lon)) {
                pts.push([lat, lon]);
                eles.push(parts[2] !== undefined ? parseFloat(parts[2]) : null);
              }
            }
          });
        }
      });
      return [finalizeParsedRoute({ name: rawName, pts, eles, hrs: [], times: [], sportRaw: sportOverride, srcName: "KML", targetMode })];
    }

    function mapFitSportToRaw(sp, subSp) {
      if (sp === 2) {
        if (subSp === 8 || subSp === 9 || subSp === 47) return "mountain_biking";
        if (subSp === 7) return "road_biking";
        if (subSp === 46 || subSp === 11) return "gravel_cycling";
        if (subSp === 6 || subSp === 58) return "__skip__";
        return "cycling";
      }
      if (sp === 17) return "hiking";
      if (sp === 11) return "walking";
      if (sp !== null && sp !== undefined && sp !== 255) return "__unsupported__";
      return "";
    }

    function parseFitBuffer(buf, fallbackName, sportOverride, targetMode, opts = {}) {
      const dv = new DataView(buf);
      if (dv.byteLength < 16) throw new Error("FIT datoteka je prekratka");
      const headerSize = dv.getUint8(0);
      const dataSize = dv.getUint32(4, true);
      const endPos = Math.min(dv.byteLength, headerSize + dataSize);
      let pos = headerSize;
      const defs = {};
      const pts = [], eles = [], hrs = [], times = [];
      const preferFileSport = Boolean(opts && opts.preferFileSport);
      let fitSport = preferFileSport ? "" : (sportOverride || "");
      let fitFileType = null;
      let sessionSportRaw = null;
      let sessionSubSportRaw = null;
      const FIT_EPOCH_MS = 631065600000; // 1989-12-31T00:00:00Z
      const SEMICIRCLE = 180 / 2147483648;
      const readFieldVal = (offset, size, baseType, le) => {
        const bt = baseType & 0x1f;
        if (bt === 1 || bt === 0 || bt === 13) return size === 1 ? dv.getInt8(offset) : null;
        if (bt === 2 || bt === 10) return size === 1 ? dv.getUint8(offset) : null;
        if (bt === 3 && size >= 2) return dv.getInt16(offset, le);
        if ((bt === 4 || bt === 11) && size >= 2) return dv.getUint16(offset, le);
        if (bt === 5 && size >= 4) return dv.getInt32(offset, le);
        if ((bt === 6 || bt === 12) && size >= 4) return dv.getUint32(offset, le);
        if (bt === 8 && size >= 4) return dv.getFloat32(offset, le);
        return null;
      };
      while (pos < endPos) {
        const hdr = dv.getUint8(pos++);
        if (hdr & 0x80) {
          const lmt = (hdr >> 5) & 0x03;
          const def = defs[lmt];
          if (!def) break;
          pos += def.totalSize;
          continue;
        }
        const isDef = (hdr & 0x40) !== 0;
        const hasDev = (hdr & 0x20) !== 0;
        const lmt = hdr & 0x0f;
        if (isDef) {
          if (pos + 5 > dv.byteLength) break;
          pos++; // reserved
          const arch = dv.getUint8(pos++);
          const le = arch === 0;
          const globalNum = dv.getUint16(pos, le); pos += 2;
          const numFields = dv.getUint8(pos++);
          if (pos + numFields * 3 > dv.byteLength) break;
          const fields = [];
          let totalSize = 0;
          for (let i = 0; i < numFields; i++) {
            const fNum = dv.getUint8(pos++), fSize = dv.getUint8(pos++), fType = dv.getUint8(pos++);
            fields.push({ fNum, fSize, fType });
            totalSize += fSize;
          }
          if (hasDev) {
            if (pos + 1 > dv.byteLength) break;
            const numDev = dv.getUint8(pos++);
            if (pos + numDev * 3 > dv.byteLength) break;
            for (let i = 0; i < numDev; i++) { pos++; totalSize += dv.getUint8(pos++); pos++; }
          }
          defs[lmt] = { globalNum, le, fields, totalSize };
        } else {
          const def = defs[lmt];
          if (!def || pos + def.totalSize > dv.byteLength) break;
          if (def.globalNum === 20) {
            let off = pos, lat = null, lon = null, alt = null, enhAlt = null, hr = 0, ts = null;
            for (let i = 0; i < def.fields.length; i++) {
              const f = def.fields[i];
              if (f.fNum === 0) { const v = readFieldVal(off, f.fSize, f.fType, def.le); if (v !== null && v !== 0x7fffffff) lat = v * SEMICIRCLE; }
              else if (f.fNum === 1) { const v = readFieldVal(off, f.fSize, f.fType, def.le); if (v !== null && v !== 0x7fffffff) lon = v * SEMICIRCLE; }
              else if (f.fNum === 2) { const v = readFieldVal(off, f.fSize, f.fType, def.le); if (v !== null && v !== 0xffff) alt = v / 5 - 500; }
              else if (f.fNum === 78) { const v = readFieldVal(off, f.fSize, f.fType, def.le); if (v !== null && v !== 0xffffffff) enhAlt = v / 5 - 500; }
              else if (f.fNum === 3) { const v = readFieldVal(off, f.fSize, f.fType, def.le); if (v !== null && v !== 255) hr = v; }
              else if (f.fNum === 253) { const v = readFieldVal(off, f.fSize, f.fType, def.le); if (v !== null && v !== 0xffffffff) ts = FIT_EPOCH_MS + v * 1000; }
              off += f.fSize;
            }
            if (lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
              pts.push([lat, lon]);
              eles.push(enhAlt !== null ? enhAlt : alt);
              hrs.push(hr);
              times.push(ts);
            }
          } else if (def.globalNum === 0) {
            let off = pos;
            for (let i = 0; i < def.fields.length; i++) {
              const f = def.fields[i];
              if (f.fNum === 0) fitFileType = readFieldVal(off, f.fSize, f.fType, def.le);
              off += f.fSize;
            }
          } else if (def.globalNum === 18 && (preferFileSport || !fitSport)) {
            let off = pos;
            for (let i = 0; i < def.fields.length; i++) {
              const f = def.fields[i];
              if (f.fNum === 5) sessionSportRaw = readFieldVal(off, f.fSize, f.fType, def.le);
              else if (f.fNum === 6) sessionSubSportRaw = readFieldVal(off, f.fSize, f.fType, def.le);
              off += f.fSize;
            }
          }
          pos += def.totalSize;
        }
      }
      if (fitFileType !== null && fitFileType !== 4 && fitFileType !== 31 && fitFileType !== 255) {
        return [];
      }
      if (sessionSportRaw !== null) {
        const mapped = mapFitSportToRaw(sessionSportRaw, sessionSubSportRaw);
        if (mapped === "__skip__" || mapped === "__unsupported__") {
          if (preferFileSport) {
            if (opts && typeof opts.onUnsupported === "function") opts.onUnsupported(sessionSportRaw);
            return [];
          }
        } else if (mapped) {
          fitSport = mapped;
        }
      }
      if (pts.length < 2 && opts && typeof opts.onNoGps === "function") {
        opts.onNoGps();
        return [];
      }
      if (!fitSport) fitSport = sportOverride || "";
      const out = finalizeParsedRoute({ name: fallbackName, pts, eles, hrs, times, sportRaw: fitSport, srcName: "FIT", targetMode });
      if (out && out.n && /@|^\d+_tap-sync-|^\d{6,}(_|$)/i.test(out.n)) {
        out.n = cleanGarminFileRouteName(out.n, out.d || "");
      }
      return [out];
    }

    async function readStreamBounded(stream, maxBytes) {
      const reader = stream.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (_) {}
          throw new Error("Dekomprimirana arhiva prelazi sigurnosni limit");
        }
        chunks.push(value);
      }
      const res = new Uint8Array(total);
      let off = 0;
      for (const ch of chunks) { res.set(ch, off); off += ch.byteLength; }
      return res.buffer;
    }

    async function gunzipBuffer(buf, maxBytes = 25 * 1024 * 1024) {
      if (typeof DecompressionStream === "undefined") {
        throw new Error(typeof tr === "function" ? tr("Preglednik ne podržava gzip (.gz) dekompresiju", "Browser does not support gzip (.gz) decompression") : "Preglednik ne podržava gzip (.gz) dekompresiju");
      }
      const ds = new DecompressionStream("gzip");
      return await readStreamBounded(new Blob([buf]).stream().pipeThrough(ds), maxBytes);
    }

    function parseCsvRows(text) {
      const s = String(text || "").replace(/^\uFEFF/, "");
      const rows = [];
      let row = [];
      let field = "";
      let inQuotes = false;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inQuotes) {
          if (ch === '"') {
            if (s[i + 1] === '"') { field += '"'; i++; }
            else inQuotes = false;
          } else {
            field += ch;
          }
        } else if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field);
          field = "";
        } else if (ch === "\r" || ch === "\n") {
          if (ch === "\r" && s[i + 1] === "\n") i++;
          row.push(field);
          if (row.length > 1 || row[0] !== "") rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
      if (field !== "" || row.length > 0) {
        row.push(field);
        if (row.length > 1 || row[0] !== "") rows.push(row);
      }
      return rows;
    }

    function mapStravaTypeToSportRaw(rawType) {
      const t = String(rawType || "").trim().toLowerCase();
      if (!t) return "";
      if (t.includes("e-mountain") || t.includes("emountain") || t.includes("mountain bike") || t === "mtb") return "mountain_biking";
      if (t.includes("gravel") || t.includes("cyclocross")) return "gravel_cycling";
      if (t.includes("virtual ride") || t.includes("road")) return "road_biking";
      if (t.includes("ride") || t.includes("cycling") || t.includes("handcycle") || t.includes("velomobile")) return "cycling";
      if (t.includes("hike") || t.includes("mountaineer")) return "hiking";
      if (t.includes("walk")) return "walking";
      return "";
    }

    function parseStravaActivitiesCsv(text) {
      const rows = parseCsvRows(text);
      const map = new Map();
      if (rows.length < 2) return map;
      const hdr = rows[0].map(h => String(h || "").trim().toLowerCase());
      const col = (names) => {
        for (const n of names) {
          const idx = hdr.indexOf(n);
          if (idx >= 0) return idx;
        }
        return -1;
      };
      const iFile = col(["filename", "file name", "file"]);
      const iName = col(["activity name", "name"]);
      const iType = col(["activity type", "type"]);
      const iCommute = col(["commute"]);
      const iGear = col(["activity gear", "gear"]);
      if (iFile < 0) return map;
      for (let r = 1; r < rows.length; r++) {
        const row = rows[r];
        const rawFile = String(row[iFile] || "").trim().replace(/\\/g, "/");
        if (!rawFile) continue;
        const normPath = rawFile.replace(/^\.?\//, "").toLowerCase();
        const baseName = normPath.split("/").pop();
        const cRaw = iCommute >= 0 ? String(row[iCommute] || "").trim().toLowerCase() : "";
        const meta = {
          name: iName >= 0 ? String(row[iName] || "").trim() : "",
          sport: iType >= 0 ? mapStravaTypeToSportRaw(row[iType]) : "",
          commute: cRaw === "true" || cRaw === "1" || cRaw === "yes",
          gear: iGear >= 0 ? String(row[iGear] || "").trim() : ""
        };
        map.set(normPath, meta);
        if (baseName && !map.has(baseName)) map.set(baseName, meta);
      }
      return map;
    }

    async function iterateZipEntries(buf, onEntry, opts = {}) {
      const MAX_ZIP_ENTRIES = 50000;
      const MAX_ENTRY_BYTES = 25 * 1024 * 1024;
      const MAX_NESTED_ZIP_BYTES = 1024 * 1024 * 1024;
      const zip64Msg = typeof tr === "function"
        ? tr("Arhiva je u ZIP64 formatu (veća od 4 GB). Raspakiraj je i učitaj datoteke DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip (možeš ih označiti sve odjednom).", "Archive uses ZIP64 format (larger than 4 GB). Extract it and upload DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip files (you can select all of them at once).")
        : "Arhiva je u ZIP64 formatu (veća od 4 GB).";
      const budgetMsg = typeof tr === "function"
        ? tr("Arhiva prelazi sigurnosni limit (4 GB raspakirano). Učitaj Part datoteke pojedinačno.", "Archive exceeds safety limit (4 GB unpacked). Upload Part files individually.")
        : "Arhiva prelazi sigurnosni limit (4 GB raspakirano). Učitaj Part datoteke pojedinačno.";
      const dv = new DataView(buf);
      const u8 = new Uint8Array(buf);
      let eocd = -1;
      for (let i = dv.byteLength - 22; i >= Math.max(0, dv.byteLength - 65560); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new Error(typeof tr === "function" ? tr("Neispravna ZIP/KMZ arhiva", "Invalid ZIP/KMZ archive") : "Neispravna ZIP/KMZ arhiva");
      const rawTotalEntries = dv.getUint16(eocd + 10, true);
      const rawCdOff = dv.getUint32(eocd + 16, true);
      if (rawTotalEntries === 0xffff || rawCdOff === 0xffffffff) throw new Error(zip64Msg);
      const totalEntries = Math.min(MAX_ZIP_ENTRIES, rawTotalEntries);
      let cdOff = rawCdOff;
      const decoder = new TextDecoder();
      const descriptors = [];
      const acceptFn = (opts && typeof opts.accept === "function") ? opts.accept : null;
      for (let idx = 0; idx < totalEntries && cdOff + 46 <= dv.byteLength; idx++) {
        if (dv.getUint32(cdOff, true) !== 0x02014b50) break;
        const compMethod = dv.getUint16(cdOff + 10, true);
        const compSize = dv.getUint32(cdOff + 20, true);
        const uncompSize = dv.getUint32(cdOff + 24, true);
        const nameLen = dv.getUint16(cdOff + 28, true);
        const extraLen = dv.getUint16(cdOff + 30, true);
        const cmtLen = dv.getUint16(cdOff + 32, true);
        const lfhOff = dv.getUint32(cdOff + 42, true);
        const fname = decoder.decode(u8.subarray(cdOff + 46, cdOff + 46 + nameLen)).replace(/\\/g, "/");
        cdOff += 46 + nameLen + extraLen + cmtLen;
        if (fname.endsWith("/") || compSize === 0 || lfhOff + 30 > dv.byteLength) continue;
        if (acceptFn && !acceptFn(fname)) continue;
        descriptors.push({ fname, compMethod, compSize, uncompSize, lfhOff });
      }
      if (opts && opts.csvFirst) {
        descriptors.sort((a, b) => {
          const ac = /(?:^|\/)activities\.csv$/i.test(a.fname) ? 0 : 1;
          const bc = /(?:^|\/)activities\.csv$/i.test(b.fname) ? 0 : 1;
          return ac - bc;
        });
      }
      const budget = opts && opts.budget;
      const maxEntries = (budget && budget.maxEntries) || 50000;
      const maxInflated = (budget && budget.maxInflated) || (4 * 1024 * 1024 * 1024);
      for (let i = 0; i < descriptors.length; i++) {
        const d = descriptors[i];
        if (budget) {
          budget.entries = (budget.entries || 0) + 1;
          if (budget.entries > maxEntries) throw new Error(budgetMsg);
        }
        const isZip = /\.zip$/i.test(d.fname);
        const entryLimit = isZip ? MAX_NESTED_ZIP_BYTES : MAX_ENTRY_BYTES;
        if (d.uncompSize > entryLimit || d.compSize > entryLimit) {
          if (opts && typeof opts.onOversized === "function") opts.onOversized(d.fname);
          continue;
        }
        const lfhNameLen = dv.getUint16(d.lfhOff + 26, true);
        const lfhExtraLen = dv.getUint16(d.lfhOff + 28, true);
        const dataStart = d.lfhOff + 30 + lfhNameLen + lfhExtraLen;
        if (dataStart + d.compSize > dv.byteLength) continue;
        const rawSlice = u8.subarray(dataStart, dataStart + d.compSize);
        let inflated = null;
        if (d.compMethod === 0) {
          if (rawSlice.byteLength > entryLimit) {
            if (opts && typeof opts.onOversized === "function") opts.onOversized(d.fname);
            continue;
          }
          inflated = rawSlice.slice().buffer;
        } else if (d.compMethod === 8 && typeof DecompressionStream !== "undefined") {
          const rem = budget ? Math.max(0, maxInflated - (budget.inflated || 0)) : entryLimit;
          if (budget && rem <= 0) throw new Error(budgetMsg);
          const ds = new DecompressionStream("deflate-raw");
          try {
            inflated = await readStreamBounded(new Blob([rawSlice]).stream().pipeThrough(ds), Math.min(entryLimit, rem));
          } catch (e) {
            if (budget && (budget.inflated || 0) + Math.min(entryLimit, rem) >= maxInflated) throw new Error(budgetMsg);
            throw e;
          }
        }
        if (inflated) {
          if (budget) {
            budget.inflated = (budget.inflated || 0) + inflated.byteLength;
            if (budget.inflated > maxInflated) throw new Error(budgetMsg);
          }
          await onEntry({
            name: d.fname.split("/").pop(),
            fullPath: d.fname.replace(/^\.?\//, "").toLowerCase(),
            buffer: inflated
          }, i, descriptors.length);
        }
      }
      return descriptors.length;
    }

    async function extractZipFiles(buf) {
      const out = [];
      await iterateZipEntries(buf, (ent) => { out.push({ name: ent.name, fullPath: ent.fullPath, buffer: ent.buffer }); });
      return out;
    }

    function normalizeCategory(c, ty = "", cm = undefined, cmSrc = undefined) {
      const cStr = String(c || "").trim();
      const tyLow = String(ty || "").trim().toLowerCase();
      const validSrc = cmSrc === "manual" || cmSrc === "places";
      const cmVal = (validSrc && cm) ? 1 : 0;
      const srcObj = validSrc ? { cm_src: cmSrc } : {};
      const mapTy = () => {
        if (tyLow === "road_biking" || tyLow === "virtual_ride") return "bike_road";
        if (tyLow === "gravel_cycling" || tyLow === "cyclocross") return "bike_gravel";
        if (tyLow === "mountain_biking" || tyLow === "e_bike_mountain") return "bike_mtb";
        if (tyLow === "cycling" || tyLow === "biking" || tyLow === "e_bike_fitness") return "bike_ride";
        if (tyLow === "hiking" || tyLow === "mountaineering") return "hike";
        if (tyLow === "walking" || tyLow === "casual_walking") return "walk";
        return "";
      };
      if (cStr === "bike_commute") {
        const mapped = mapTy();
        const cat = mapped && mapped.startsWith("bike_") ? mapped : "bike_ride";
        return { c: cat, cm: cmVal, ...srcObj };
      }
      if (cStr === "bike_mtb") {
        if (tyLow === "road_biking" || tyLow === "virtual_ride") return { c: "bike_road", cm: cmVal, ...srcObj };
        if (tyLow === "gravel_cycling" || tyLow === "cyclocross") return { c: "bike_gravel", cm: cmVal, ...srcObj };
        if (tyLow === "cycling" || tyLow === "biking" || tyLow === "e_bike_fitness") return { c: "bike_ride", cm: cmVal, ...srcObj };
        return { c: "bike_mtb", cm: cmVal, ...srcObj };
      }
      if (["bike_road", "bike_gravel", "bike_mtb", "bike_ride", "hike", "walk"].includes(cStr)) {
        return { c: cStr, cm: cmVal, ...srcObj };
      }
      return { c: mapTy() || "bike_ride", cm: cmVal, ...srcObj };
    }

    function clearLocalPrivacySettings(storage = (typeof localStorage !== "undefined" ? localStorage : null)) {
      if (!storage || typeof storage.removeItem !== "function") return;
      try {
        storage.removeItem("moje_rute_privacy_zones");
        storage.removeItem("moje_rute_commute_places");
      } catch (_) {}
    }

    function getEffectiveBrowserPrivacyZones(explicitZones = null, explicitPlaces = null) {
      const readLs = (key) => {
        if (typeof DEMO_ONLY !== "undefined" && DEMO_ONLY) return [];
        try {
          const raw = typeof localStorage !== "undefined" ? localStorage.getItem(key) : "";
          const parsed = raw ? JSON.parse(raw) : [];
          return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
          return [];
        }
      };
      const baseZones = Array.isArray(explicitZones) ? explicitZones : readLs("moje_rute_privacy_zones");
      const places = Array.isArray(explicitPlaces) ? explicitPlaces : readLs("moje_rute_commute_places");
      const toRad = Math.PI / 180;
      const dMeters = (a, b) => {
        const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
      };
      const merged = [];
      for (const z of [...baseZones, ...places]) {
        if (!z || !Number.isFinite(Number(z.lat)) || !Number.isFinite(Number(z.lon))) continue;
        const lat = Number(z.lat), lon = Number(z.lon);
        const rad = Math.max(50, Number(z.radius_m) || 300);
        const existing = merged.find(m => dMeters([lat, lon], [m.lat, m.lon]) <= 10);
        if (existing) existing.radius_m = Math.max(existing.radius_m, rad);
        else merged.push({ lat, lon, radius_m: rad });
      }
      return merged;
    }

    function trimPointsWithPrivacyZones(pts, zones = null) {
      const zList = Array.isArray(zones) ? zones : getEffectiveBrowserPrivacyZones();
      if (!zList.length || !Array.isArray(pts) || pts.length < 2) return pts;
      const toRad = Math.PI / 180;
      const dMeters = (a, b) => {
        const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
      };
      const inZone = (pt) => zList.some(z => dMeters(pt, [z.lat, z.lon]) <= z.radius_m);
      let s = 0;
      while (s < pts.length && inZone(pts[s])) s++;
      let e = pts.length;
      while (e > s && inZone(pts[e - 1])) e--;
      const trimmed = pts.slice(s, e);
      return trimmed.length >= 2 ? trimmed : [];
    }

    function trimPolylineWithZones(poly, zones = null) {
      const zList = Array.isArray(zones) ? zones : getEffectiveBrowserPrivacyZones();
      if (!zList.length) return poly;
      if (Array.isArray(poly)) {
        const outSegs = [];
        for (const seg of poly) {
          if (typeof seg !== "string" || !seg) continue;
          const pts = decodePolyline(seg);
          if (!pts.length) continue;
          const trimmed = trimPointsWithPrivacyZones(pts, zList);
          if (trimmed.length >= 2) outSegs.push(encodePolyline(trimmed));
        }
        return outSegs.length === 0 ? "" : (outSegs.length === 1 ? outSegs[0] : outSegs);
      }
      if (typeof poly === "string" && poly) {
        const pts = decodePolyline(poly);
        if (!pts.length) return "";
        const trimmed = trimPointsWithPrivacyZones(pts, zList);
        return trimmed.length >= 2 ? encodePolyline(trimmed) : "";
      }
      return poly;
    }

    async function applyPrivacyZonesToLocalRoutes() {
      const zones = getEffectiveBrowserPrivacyZones();
      if (!zones.length) {
        showSyncToast(tr("Nema definiranih privacy zona ni mjesta vožnje na posao.", "No privacy zones or commute places defined."), "err");
        return 0;
      }
      const all = await MojeRuteDB.getAll();
      const changed = [];
      const nowIso = new Date().toISOString();
      for (const r of all) {
        if (!r || !r.p) continue;
        const newPoly = trimPolylineWithZones(r.p, zones);
        if (JSON.stringify(newPoly) !== JSON.stringify(r.p)) {
          changed.push({ ...r, p: newPoly, updated_at: nowIso });
        }
      }
      if (!changed.length) {
        showSyncToast(tr("Sve lokalne rute već su usklađene s privacy zonama.", "All local routes already match your privacy zones."), "ok");
        return 0;
      }
      await MojeRuteDB.putMany(changed);
      await refreshFromLocalDb(null);
      await syncCloudIfSignedIn();
      showSyncToast(tr(`Privacy zone primijenjene na ${changed.length} ${fmtRuteWord(changed.length)}.`, `Privacy zones applied to ${changed.length} ${fmtRuteWord(changed.length)}.`), "ok");
      return changed.length;
    }

    function computeCommuteFlag(pts, places = null, manualCm = null) {
      if (manualCm === 0 || manualCm === false) return 0;
      if (manualCm === 1 || manualCm === true) return 1;
      let plList = Array.isArray(places) ? places : null;
      if (!plList) {
        try {
          const raw = typeof localStorage !== "undefined" ? localStorage.getItem("moje_rute_commute_places") : "";
          plList = raw ? JSON.parse(raw) : [];
        } catch (_) {
          plList = [];
        }
      }
      if (!Array.isArray(plList) || plList.length < 2 || !Array.isArray(pts) || pts.length < 2) return 0;
      const toRad = Math.PI / 180;
      const dMeters = (a, b) => {
        const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
        return 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
      };
      const matchPlace = (pt) => plList.findIndex(pl => pl && Number.isFinite(Number(pl.lat)) && Number.isFinite(Number(pl.lon)) && dMeters(pt, [Number(pl.lat), Number(pl.lon)]) <= Math.max(50, Number(pl.radius_m) || 300));
      const sIdx = matchPlace(pts[0]);
      if (sIdx < 0) return 0;
      const eIdx = matchPlace(pts[pts.length - 1]);
      return (eIdx >= 0 && eIdx !== sIdx) ? 1 : 0;
    }

    function sanitizeImportedTrack(x, targetMode) {
      let pValid = typeof x.p === "string"
        ? x.p
        : (Array.isArray(x.p) ? x.p.filter(s => typeof s === "string") : null);
      if (pValid === null) return null;
      if (Array.isArray(pValid) && !pValid.length) pValid = "";
      const numOr = (v, d = 0) => (typeof v === "number" && Number.isFinite(v)) ? v : d;
      const norm = targetMode === "planned"
        ? { c: "planned", cm: 0 }
        : normalizeCategory(x.c, x.ty, x.cm, x.cm_src);
      const cat = norm.c;
      const dStr = (typeof x.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.d)) ? x.d : new Date().toISOString().slice(0, 10);
      const tStr = (typeof x.t === "string" && /^\d{2}:\d{2}/.test(x.t)) ? x.t.slice(0, 5) : "12:00";
      const out = {
        id: String(x.id || ("loc_" + Math.random().toString(36).slice(2, 10))).slice(0, 80),
        n: String(x.n || "Uvezena ruta").slice(0, 140),
        d: dStr,
        t: tStr,
        y: Number.isInteger(x.y) ? x.y : parseInt(dStr.slice(0, 4), 10),
        m: Number.isInteger(x.m) ? x.m : parseInt(dStr.slice(5, 7), 10),
        c: cat,
        ty: x.ty ? String(x.ty).slice(0, 40) : undefined,
        km: numOr(x.km, 0),
        dur: numOr(x.dur, 0),
        spd: numOr(x.spd, 0),
        ele: numOr(x.ele, 0),
        cal: numOr(x.cal, 0),
        hr: numOr(x.hr, 0),
        maxhr: numOr(x.maxhr, 0),
        pts: numOr(x.pts, 0),
        mine: Number.isFinite(x.mine) ? x.mine : undefined,
        maxe: Number.isFinite(x.maxe) ? x.maxe : undefined,
        loop: Boolean(x.loop),
        src: String(x.src || "JSON uvoz").slice(0, 80),
        g: (x.g || x.gear) ? String(x.g || x.gear).slice(0, 80) : undefined,
        desc: x.desc ? String(x.desc).slice(0, 400) : "",
        p: pValid,
        ep: Array.isArray(x.ep) ? x.ep.filter(v => typeof v === "number" && Number.isFinite(v)).slice(0, 48) : undefined,
        sp: Array.isArray(x.sp) ? x.sp.filter(v => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 150).slice(0, 96) : undefined,
        updated_at: (typeof x.updated_at === "string" && x.updated_at) ? x.updated_at.slice(0, 40) : undefined,
        local: true
      };
      if (norm.cm && norm.cm_src) {
        out.cm = 1;
        out.cm_src = norm.cm_src;
      } else if (x.cm === 0 && x.cm_src === "manual") {
        out.cm = 0;
        out.cm_src = "manual";
      }
      if (x.wx && typeof x.wx === "object") {
        out.wx = {
          ic: Number.isFinite(x.wx.ic) ? x.wx.ic : 0,
          t1: numOr(x.wx.t1, 0),
          t2: numOr(x.wx.t2, 0),
          p: numOr(x.wx.p, 0),
          w: numOr(x.wx.w, 0),
          txt: String(x.wx.txt || "").slice(0, 60)
        };
      }
      return out;
    }

    function mergeRouteVaultState(localRoutes, remoteItems, localTombstones = []) {
      const activeById = new Map();
      const tombsById = new Map();
      const tsMs = (iso) => {
        if (!iso || typeof iso !== "string") return 0;
        const n = Date.parse(iso);
        return Number.isFinite(n) ? n : 0;
      };
      const ingestTombs = (arr) => {
        for (const t of (arr || [])) {
          if (!t || typeof t !== "object" || !t.deleted || !t.id) continue;
          const id = String(t.id).slice(0, 80);
          const uAt = typeof t.updated_at === "string" ? t.updated_at.slice(0, 40) : "";
          const prev = tombsById.get(id);
          if (!prev || tsMs(uAt) >= tsMs(prev.updated_at)) {
            tombsById.set(id, { id, deleted: true, updated_at: uAt || new Date().toISOString() });
          }
        }
      };
      const ingestTracks = (arr, preferLocal) => {
        for (const raw of (arr || [])) {
          if (!raw || typeof raw !== "object" || raw.deleted) continue;
          const clean = sanitizeImportedTrack(raw, raw.c === "planned" ? "planned" : "completed");
          if (!clean) continue;
          const prev = activeById.get(clean.id);
          if (!prev) {
            activeById.set(clean.id, clean);
          } else {
            const cTs = tsMs(clean.updated_at);
            const pTs = tsMs(prev.updated_at);
            if (cTs > pTs || (cTs === pTs && preferLocal)) {
              activeById.set(clean.id, clean);
            }
          }
        }
      };
      ingestTombs(remoteItems);
      ingestTombs(localTombstones);
      ingestTracks(remoteItems, false);
      ingestTracks(localRoutes, true);

      for (const [id, tomb] of tombsById.entries()) {
        const tr = activeById.get(id);
        if (tr) {
          if (tsMs(tr.updated_at) > tsMs(tomb.updated_at)) {
            tombsById.delete(id);
          } else {
            activeById.delete(id);
          }
        }
      }
      const activeRoutes = Array.from(activeById.values());
      const tombstones = Array.from(tombsById.values());
      return { activeRoutes, tombstones, vaultItems: [...activeRoutes, ...tombstones] };
    }

    function canPushRouteVault(vaultItems, remoteItems) {
      const rLen = Array.isArray(remoteItems) ? remoteItems.length : 0;
      const vLen = Array.isArray(vaultItems) ? vaultItems.length : 0;
      if (rLen > 0 && vLen === 0) return false;
      if (vLen < rLen) return false;
      return true;
    }

    function mergeRouteVaults(localRoutes, remoteRoutes, localTombstones = []) {
      return mergeRouteVaultState(localRoutes, remoteRoutes, localTombstones).activeRoutes;
    }

    function buildRouteImportDedupKey(r) {
      if (!r || typeof r !== "object") return "";
      const kind = r.c === "planned" ? "p" : "c";
      const d = String(r.d || "");
      const tm = String(r.t || "");
      const dur = Math.round(Number(r.dur || 0));
      const km = Number(r.km || 0).toFixed(2);
      const pts = Number(r.pts || 0);
      const base = `${kind}|${d}|${tm}|${km}|${dur}|${pts}`;
      return (!tm && dur === 0) ? `${base}|${String(r.n || "").trim().toLowerCase()}` : base;
    }

    function filterDuplicateImportedRoutes(newRoutes, existingRoutes = []) {
      const seen = new Set();
      for (const r of (existingRoutes || [])) {
        const k = buildRouteImportDedupKey(r);
        if (k) seen.add(k);
      }
      const unique = [];
      let duplicates = 0;
      for (const r of (newRoutes || [])) {
        const k = buildRouteImportDedupKey(r);
        if (k && seen.has(k)) {
          duplicates++;
          continue;
        }
        if (k) seen.add(k);
        unique.push(r);
      }
      return { unique, duplicates };
    }

    function cleanGarminFileRouteName(rawName, routeDate = "") {
      const s = String(rawName || "").trim();
      if (!s) return s;
      const prefix = typeof tr === "function" ? tr("Garmin aktivnost", "Garmin activity") : "Garmin aktivnost";
      const stripped = s.replace(/^[^_]*@[^_]*_/, "");
      if (/^\d+_tap-sync-/i.test(stripped) || /^\d{6,}(_|$)/.test(stripped.trim()) || (stripped !== s && /^\d+(_|$)/.test(stripped.trim()))) {
        return routeDate ? `${prefix} ${routeDate}` : prefix;
      }
      return stripped;
    }

    async function parseAnyRouteFile(fileName, arrayBuffer, customName, sportOverride, targetMode, opts = {}) {
      const lower = fileName.toLowerCase();
      const baseName = customName || fileName.replace(/\.(gpx|kml|kmz|tcx|fit|zip|json)(\.gz)?$/i, "");
      const forceOverride = Boolean(opts && opts.forceSportOverride);
      const stats = (opts && opts.stats && typeof opts.stats === "object") ? opts.stats : null;
      const zipDepth = Number((opts && opts.zipDepth) || 0);
      const partialResults = (opts && Array.isArray(opts.partialResults)) ? opts.partialResults : null;
      if (lower.endsWith(".gz")) {
        const plainBuf = await gunzipBuffer(arrayBuffer);
        return await parseAnyRouteFile(fileName.replace(/\.gz$/i, ""), plainBuf, customName, sportOverride, targetMode, opts);
      }
      if (lower.endsWith(".zip") || lower.endsWith(".kmz")) {
        if (zipDepth > 2) return [];
        const res = [];
        let stravaMap = null;
        const onProgress = (opts && typeof opts.onProgress === "function") ? opts.onProgress : null;
        const acceptEntry = (fname) => {
          const fl = String(fname || "").toLowerCase();
          if (/(?:^|\/)activities\.csv$/.test(fl)) return true;
          if (fl.endsWith(".zip")) return zipDepth < 2;
          return /\.(gpx|tcx|kml|fit|json)(\.gz)?$/.test(fl);
        };
        const totalEntries = await iterateZipEntries(arrayBuffer, async (ent, idx, total) => {
          const el = (ent.fullPath || ent.name || "").toLowerCase();
          if (/(?:^|\/)activities\.csv$/.test(el)) {
            try {
              const csvTxt = new TextDecoder().decode(new Uint8Array(ent.buffer));
              stravaMap = parseStravaActivitiesCsv(csvTxt);
            } catch (_) {}
            return;
          }
          if (el.endsWith(".zip") && zipDepth < 2) {
            const nested = await parseAnyRouteFile(ent.name, ent.buffer, "", sportOverride, targetMode, { ...opts, zipDepth: zipDepth + 1 });
            res.push(...nested);
            if (onProgress && ((idx + 1) % 10 === 0 || idx + 1 === total)) onProgress(idx + 1, total, res.length);
            return;
          }
          if (!/\.(gpx|tcx|kml|fit|json)(\.gz)?$/.test(el)) return;
          try {
            let itemName = ent.name;
            let itemBuf = ent.buffer;
            if (el.endsWith(".gz")) {
              itemBuf = await gunzipBuffer(itemBuf);
              itemName = itemName.replace(/\.gz$/i, "");
            }
            const il = itemName.toLowerCase();
            const stravaMeta = stravaMap ? (stravaMap.get(ent.fullPath) || stravaMap.get(ent.name.toLowerCase()) || null) : null;
            if (stravaMeta && !stravaMeta.sport && !forceOverride) {
              if (stats) stats.unsupported = (stats.unsupported || 0) + 1;
              return;
            }
            let itemSport = sportOverride;
            if (stravaMeta && stravaMeta.sport && !forceOverride) {
              itemSport = stravaMeta.sport;
            } else {
              const extM = il.match(/\.(gpx|tcx|kml)$/);
              if (!forceOverride && extM && typeof DOMParser !== "undefined") {
                try {
                  const xmlTxt = new TextDecoder().decode(new Uint8Array(itemBuf));
                  const doc = new DOMParser().parseFromString(xmlTxt, "application/xml");
                  const detected = detectUploadTypeFromXml(doc, extM[0]);
                  if (detected) itemSport = detected;
                } catch (_) {}
              }
            }
            const singleCustom = (total === 1 && zipDepth === 0) ? baseName : "";
            const itemOpts = { ...opts, preferFileSport: !forceOverride, onUnsupported: () => { if (stats) stats.unsupported = (stats.unsupported || 0) + 1; }, onNoGps: () => { if (stats) stats.noGps = (stats.noGps || 0) + 1; } };
            const parsed = await parseAnyRouteFile(itemName, itemBuf, singleCustom, itemSport, targetMode, itemOpts);
            for (const r of parsed) {
              if (stravaMeta) {
                if (stravaMeta.name && !singleCustom) r.n = stravaMeta.name;
                if (stravaMeta.commute && r.c !== "planned") {
                  r.cm = 1;
                  r.cm_src = "manual";
                }
                if (stravaMeta.gear && !r.g) r.g = stravaMeta.gear;
              } else if (!singleCustom && r.n && /@|^\d+_tap-sync-|^\d{6,}(_|$)/i.test(r.n)) {
                r.n = cleanGarminFileRouteName(r.n, r.d || "");
              }
            }
            res.push(...parsed);
            if (partialResults && parsed.length) partialResults.push(...parsed);
          } catch (_) {
            if (stats) stats.skipped = (stats.skipped || 0) + 1;
          }
          if (onProgress && ((idx + 1) % 25 === 0 || idx + 1 === total)) onProgress(idx + 1, total, res.length);
        }, {
          csvFirst: true,
          accept: acceptEntry,
          budget: opts && opts.budget,
          onOversized: () => { if (stats) stats.oversized = (stats.oversized || 0) + 1; }
        });
        if (zipDepth === 0 && !res.length && totalEntries >= 0 && !(stats && (stats.unsupported > 0 || stats.skipped > 0 || stats.noGps > 0 || stats.oversized > 0))) {
          throw new Error(typeof tr === "function" ? tr("U arhivi nisu pronađene podržane GPS rute", "No supported GPS routes found in the archive") : "U arhivi nisu pronađene podržane GPS rute");
        }
        return res;
      }
      if (lower.endsWith(".fit")) return parseFitBuffer(arrayBuffer, baseName, sportOverride, targetMode, { preferFileSport: Boolean((opts && opts.preferFileSport) ?? !forceOverride), onUnsupported: opts && opts.onUnsupported, onNoGps: opts && opts.onNoGps });
      const txt = new TextDecoder().decode(new Uint8Array(arrayBuffer));
      if (lower.endsWith(".json")) {
        const obj = JSON.parse(txt);
        const list = Array.isArray(obj) ? obj : [...(obj.tracks || []), ...(obj.planned || [])];
        const zones = getEffectiveBrowserPrivacyZones();
        return list
          .map(x => {
            if (!x || x.p === undefined || x.p === null) return null;
            const san = sanitizeImportedTrack(x, targetMode);
            if (!san) return null;
            if (zones.length && san.p) san.p = trimPolylineWithZones(san.p, zones);
            return san;
          })
          .filter(Boolean);
      }
      if (lower.endsWith(".tcx")) return parseTcxText(txt, baseName, sportOverride, targetMode);
      if (lower.endsWith(".kml")) return parseKmlText(txt, baseName, sportOverride, targetMode);
      return parseGpxText(txt, baseName, sportOverride, targetMode);
    }

    function applyMergedTracks() {
      const serverIds = new Set([...(BASE_DATA.tracks || []), ...(BASE_DATA.planned || [])].map(x => x.id));
      // Demo i vlastite rute se nikad ne prikazuju zajedno: demo baza vrijedi samo dok nema vlastitih ruta.
      const useDemoBase = DEMO_ONLY || !IS_DEMO_MODE || LOCAL_ROUTES.length === 0;
      const normalizeLiveTrack = (t) => {
        if (!t || t.c === "planned") return t;
        if (COMPLETED_CAT_KEYS.includes(t.c) && (!t.cm || t.cm_src === "manual" || t.cm_src === "places")) return t;
        const norm = normalizeCategory(t.c, t.ty, t.cm, t.cm_src);
        const out = { ...t, c: norm.c };
        if (norm.cm && norm.cm_src) {
          out.cm = 1;
          out.cm_src = norm.cm_src;
        } else {
          delete out.cm;
          delete out.cm_src;
        }
        return out;
      };
      const localizeTrackName = (r) => {
        if (!r || !r.n_en) return r;
        const hr = r._n_hr || r.n;
        const lang = typeof APP_LANG !== "undefined" ? APP_LANG : "hr";
        return { ...r, _n_hr: hr, n: lang === "en" ? r.n_en : hr };
      };
      const baseTracks = (useDemoBase ? (BASE_DATA.tracks || []) : []).map(normalizeLiveTrack).map(localizeTrackName);
      const basePlanned = (useDemoBase ? (BASE_DATA.planned || []) : []).map(localizeTrackName);
      const localDone = LOCAL_ROUTES.filter(x => x.c !== "planned" && !serverIds.has(x.id)).map(normalizeLiveTrack);
      const localPlan = LOCAL_ROUTES.filter(x => x.c === "planned" && !serverIds.has(x.id));
      TRACKS = [...localDone, ...baseTracks].sort((a, b) => (b.d || "").localeCompare(a.d || "") || (b.t || "").localeCompare(a.t || ""));
      PLANNED = [...localPlan, ...basePlanned];
      const baseGear = useDemoBase ? (BASE_DATA.gear || []) : [];
      GEAR = baseGear.length ? baseGear : buildLocalGearFromTracks(TRACKS);
      SEA_TILES = BASE_DATA.sea_tiles || [];
      DATA = { ...BASE_DATA, tracks: TRACKS, planned: PLANNED };
      rebuildTrackIndex();
      syncDemoBanner();
    }

    function buildLocalGearFromTracks(tracks) {
      const byName = new Map();
      for (const t of (tracks || [])) {
        const name = String(t && t.g || "").trim();
        if (!name) continue;
        let rec = byName.get(name);
        if (!rec) {
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "gear";
          rec = { id: `local_gear_${slug}`, name, type: "Bike", status: "active", date_begin: "", max_km: 0, km: 0, cnt: 0, last_used: "", _foot: 0, _bike: 0 };
          byName.set(name, rec);
        }
        rec.km = Math.round((rec.km + Number(t.km || 0)) * 10) / 10;
        rec.cnt += 1;
        const d = String(t.d || "").trim();
        const ts = `${d} ${String(t.t || "").trim()}`.trim();
        if (d && (!rec.date_begin || d < rec.date_begin)) rec.date_begin = d;
        if (ts && (!rec.last_used || ts > rec.last_used)) rec.last_used = ts;
        if (t.c === "hike" || t.c === "walk") rec._foot += 1;
        else rec._bike += 1;
      }
      return Array.from(byName.values()).map((r) => {
        const type = r._foot > r._bike ? "Shoes" : "Bike";
        return { id: r.id, name: r.name, type, status: "active", date_begin: r.date_begin, max_km: 0, km: r.km, cnt: r.cnt, last_used: r.last_used };
      });
    }

    function decodePolyline(str) {
      let index = 0, lat = 0, lng = 0, coords = [];
      while (index < str.length) {
        let b, shift = 0, result = 0;
        do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        lat += (result & 1) ? ~(result >> 1) : (result >> 1);
        shift = 0; result = 0;
        do { b = str.charCodeAt(index++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
        lng += (result & 1) ? ~(result >> 1) : (result >> 1);
        coords.push([lat * 1e-5, lng * 1e-5]);
      }
      return coords;
    }

    function isImperial() { return UNIT_MODE === "imperial"; }
    function distVal(km) { return isImperial() ? Number(km || 0) * 0.621371 : Number(km || 0); }
    function distUnit() { return isImperial() ? "mi" : "km"; }
    function fmtDist(km, dec = 2) { return `${distVal(km).toFixed(dec)} ${distUnit()}`; }
    function eleVal(m) { return isImperial() ? Math.round(Number(m || 0) * 3.28084) : Math.round(Number(m || 0)); }
    function eleUnit() { return isImperial() ? "ft" : "m"; }
    function fmtEle(m, plus = false) {
      const v = eleVal(m);
      return `${plus ? "+" : ""}${v.toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")} ${eleUnit()}`;
    }
    function spdVal(kmh) { return isImperial() ? Number(kmh || 0) * 0.621371 : Number(kmh || 0); }
    function spdUnit() { return isImperial() ? "mph" : "km/h"; }
    function fmtSpd(kmh, dec = 1) { return `${spdVal(kmh).toFixed(dec)} ${spdUnit()}`; }
    function fmtTemp(c) { return isImperial() ? `${Math.round(Number(c) * 9 / 5 + 32)} °F` : `${Math.round(Number(c))} °C`; }
    function fmtShortDistM(m) {
      const valM = Number(m || 0);
      if (isImperial()) {
        const ft = valM * 3.28084;
        return ft < 528 ? `${Math.round(ft)} ft` : `${(valM / 1609.344).toFixed(2)} mi`;
      }
      return valM >= 1000 ? `${(valM / 1000).toFixed(2)} km` : `${Math.round(valM)} m`;
    }
    const SOURCE_LABELS_EN = {
      "Lokalna ruta": "Local route",
      "Lokalno (GPX)": "Local (GPX)",
      "Uvezeno izravno u preglednik (IndexedDB)": "Imported directly in browser (IndexedDB)",
      "Uvezena ruta": "Imported route",
      "Uvezeno s Google Drivea": "Imported from Google Drive",
      "Demo / Planirano": "Demo / Planned"
    };
    function fmtSourceLabel(s) {
      const str = String(s || "");
      return APP_LANG === "en" ? (SOURCE_LABELS_EN[str] || str) : str;
    }

    function fmtDur(sec) {
      if (!sec) return "–";
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      return h > 0 ? `${h}h ${String(m).padStart(2,"0")}m` : `${m}m ${String(s).padStart(2,"0")}s`;
    }
    function fmtPace(km, sec) {
      if (!km || !sec || km <= 0.05) return "–";
      const unitDist = isImperial() ? (km * 0.621371) : km;
      const minPerUnit = (sec / 60) / unitDist;
      const m = Math.floor(minPerUnit), s = Math.round((minPerUnit - m) * 60);
      return `${m}:${String(s === 60 ? 59 : s).padStart(2,"0")} /${distUnit()}`;
    }
    function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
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
    let currentBm = BASEMAPS.gmap.addTo(map);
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
      const want = hit ? "pointer" : "";
      if (mapContainer.style.cursor !== want) mapContainer.style.cursor = want;
    });
    map.on("click", (ev) => {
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

    document.getElementById("basemapSel").onchange = (e) => {
      map.removeLayer(currentBm);
      currentBm = BASEMAPS[e.target.value].addTo(map);
      if (explorerMode) explorerLayer.bringToFront();
      activeTrails.forEach(k => TRAIL_OVERLAYS[k] && TRAIL_OVERLAYS[k].bringToFront());
      fastRoutesLayer.bringToFront();
      if (typeof appView !== "undefined" && appView === "home" && typeof renderHomeFeed === "function") {
        renderHomeFeed();
      }
    };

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
        document.getElementById("navMapBtn")?.classList.toggle("active", !isPlan);
        document.getElementById("navPlannedBtn")?.classList.toggle("active", isPlan);
        document.getElementById("mNavMap")?.classList.toggle("active", !isPlan);
        document.getElementById("mNavPlanned")?.classList.toggle("active", isPlan);
      }
      applyFilters(doFit);
    }
    document.getElementById("modeCompletedBtn").onclick = () => setViewMode("completed");
    document.getElementById("modePlannedBtn").onclick = () => setViewMode("planned");
    document.getElementById("overlayPlannedBtn").onclick = () => {
      showPlannedOverlay = !showPlannedOverlay;
      const btn = document.getElementById("overlayPlannedBtn");
      btn.style.borderColor = showPlannedOverlay ? "#c026d3" : "var(--border)";
      btn.style.color = showPlannedOverlay ? "#e879f9" : "var(--muted)";
      btn.innerHTML = ic("map") + (showPlannedOverlay ? tr(" Sakrij planirane s karte", " Hide planned from map") : tr(" Prikaži planirane na karti", " Show planned on map"));
      applyFilters(false);
    };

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

    // SEARCH_HELPERS_START
    const MONTHS_FULL_HR = ["sijecanj", "veljaca", "ozujak", "travanj", "svibanj", "lipanj", "srpanj", "kolovoz", "rujan", "listopad", "studeni", "prosinac"];
    function normSearchStr(s) {
      return String(s || "").toLowerCase()
        .replace(/đ/g, "d")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    }
    function formatHrDateVariants(iso) {
      if (!iso || typeof iso !== "string") return "";
      const p = iso.split("-");
      if (p.length !== 3) return iso;
      const y = p[0], mNum = parseInt(p[1], 10), dNum = parseInt(p[2], 10);
      const mName = MONTHS_FULL_HR[(mNum || 1) - 1] || "";
      return `${iso} ${p[2]}.${p[1]}.${y} ${dNum}.${mNum}.${y} ${p[1]}.${y} ${mName}`;
    }
    function trackSearchBlob(t, catsObj) {
      const canUseDefault = !catsObj || (typeof CATS !== "undefined" && catsObj === CATS);
      if (t && typeof t._searchBlob === "string" && canUseDefault) return t._searchBlob;
      const catLbl = (catsObj && t.c && catsObj[t.c]) ? catsObj[t.c].label : "";
      const blob = normSearchStr([
        t.n, t.desc, t.src, t.g, t.loc, t.place, t.city, t.region,
        catLbl, formatHrDateVariants(t.d), t.t
      ].filter(Boolean).join(" "));
      if (t && canUseDefault) t._searchBlob = blob;
      return blob;
    }
    function trackMatchesQuery(t, rawQ, catsObj) {
      const nq = normSearchStr(rawQ).trim();
      if (!nq) return true;
      const tokens = nq.split(/\s+/).filter(Boolean);
      const blob = trackSearchBlob(t, catsObj);
      return tokens.every(tok => blob.includes(tok));
    }
    function trackMatchesDates(t, dFrom, dTo) {
      if (!dFrom && !dTo) return true;
      if (!t.d) return false;
      if (dFrom && t.d < dFrom) return false;
      if (dTo && t.d > dTo) return false;
      return true;
    }
    // SEARCH_HELPERS_END

    let activePlaceFilter = null;
    const placeGeoCache = new Map();
    function trackWithinRadiusKm(t, lat, lng, radiusKm) {
      const maxR = radiusKm * 1000;
      const dLatTol = radiusKm / 100;
      const dLngTol = radiusKm / 70;
      if (typeof getLod === "function") {
        const bb = getLod(t).bbox;
        if (!bb || lat < bb[0] - dLatTol || lat > bb[2] + dLatTol || lng < bb[1] - dLngTol || lng > bb[3] + dLngTol) {
          return false;
        }
      }
      const segs = getSegments(t);
      if (!segs || !segs.length) return false;
      for (const pts of segs) {
        if (!pts || !pts.length) continue;
        const step = Math.max(1, Math.floor(pts.length / 70));
        for (let i = 0; i < pts.length; i += step) {
          const p = pts[i];
          if (Math.abs(p[0] - lat) <= dLatTol && Math.abs(p[1] - lng) <= dLngTol) {
            if (havM(p, [lat, lng]) <= maxR) return true;
          }
        }
        const last = pts[pts.length - 1];
        if (last && Math.abs(last[0] - lat) <= dLatTol && Math.abs(last[1] - lng) <= dLngTol) {
          if (havM(last, [lat, lng]) <= maxR) return true;
        }
      }
      return false;
    }

    function updateMapPlaceBadge() {
      const row = document.getElementById("mapPlaceBadgeRow");
      const clr = document.getElementById("clearMapSearchBtn");
      const qVal = (document.getElementById("searchInput")?.value || "").trim();
      const dF = document.getElementById("dateFrom")?.value || "";
      const dT = document.getElementById("dateTo")?.value || "";
      const hasAny = !!(qVal || dF || dT || activePlaceFilter);
      if (clr) {
        clr.style.opacity = hasAny ? "1" : "0.5";
        clr.style.borderColor = hasAny ? "var(--accent)" : "";
      }
      if (!row) return;
      if (!activePlaceFilter) {
        row.style.display = "none";
        row.innerHTML = "";
        return;
      }
      row.style.display = "flex";
      const placeRadiusStr = isImperial() ? `${(activePlaceFilter.radiusKm * 0.621371).toFixed(0)} mi` : `${activePlaceFilter.radiusKm} km`;
      row.innerHTML = `<button type="button" class="feed-filter-chip" id="clearMapPlaceChip" title="${tr("Ukloni filter mjesta", "Remove place filter")}">${ic("locate")} ${esc(activePlaceFilter.name)} (&le;${placeRadiusStr}) ${ic("x")}</button>`;
      const chip = document.getElementById("clearMapPlaceChip");
      if (chip) chip.onclick = () => { activePlaceFilter = null; applyFilters(true); renderHomeFeed(); };
    }

    async function searchPlaceRoutes(rawQuery, syncBoth = true) {
      const q = String(rawQuery || "").trim();
      if (!q) {
        showSyncToast(tr("Upiši naziv mjesta ili grada (npr. Samobor, Poreč, Velebit).", "Enter a place or city name (e.g. Zagreb, Alps, London)."), "err");
        return;
      }
      const cacheKey = normSearchStr(q);
      let geo = placeGeoCache.get(cacheKey);
      if (!geo) {
        showSyncToast(tr(`Tražim mjesto "${q}"…`, `Searching for "${q}"…`));
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=${APP_LANG === "en" ? "en" : "hr"}&q=${encodeURIComponent(q)}`);
          if (!r.ok) throw new Error("HTTP " + r.status);
          const arr = await r.json();
          if (!Array.isArray(arr) || !arr.length) {
            showSyncToast(tr(`Mjesto "${q}" nije pronađeno na karti.`, `Place "${q}" not found on map.`), "err");
            return;
          }
          const top = arr[0];
          const shortName = String(top.display_name || q).split(",")[0].trim() || q;
          geo = { query: q, name: shortName, lat: parseFloat(top.lat), lng: parseFloat(top.lon), radiusKm: 10 };
          cacheSetBounded(placeGeoCache, cacheKey, geo, 50);
        } catch (err) {
          showSyncToast(tr(`Greška traženja mjesta: ${err.message}`, `Place search error: ${err.message}`), "err");
          return;
        }
      }
      activePlaceFilter = geo;
      if (syncBoth) {
        const hs = document.getElementById("homeSearchInput");
        const ms = document.getElementById("searchInput");
        if (hs && !hs.value.trim()) hs.value = q;
        if (ms) ms.value = q;
        const hdF = document.getElementById("homeDateFrom"), hdT = document.getElementById("homeDateTo");
        const mdF = document.getElementById("dateFrom"), mdT = document.getElementById("dateTo");
        if (hdF && mdF && hdF.value !== mdF.value) mdF.value = hdF.value;
        if (hdT && mdT && hdT.value !== mdT.value) mdT.value = hdT.value;
        if (viewMode !== "completed" && homeFeedFilter === "planned") setViewMode("completed");
      }
      homeFeedPage = 1;
      applyFilters(true);
      if (!filteredTracks.length && map) {
        map.setView([geo.lat, geo.lng], 12);
      }
      renderHomeView();
      const radStr = isImperial() ? `${(geo.radiusKm * 0.621371).toFixed(0)} mi` : `${geo.radiusKm} km`;
      showSyncToast(tr(`Prikazano ${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)} unutar ${radStr} od "${geo.name}".`, `Showing ${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)} within ${radStr} of "${geo.name}".`), "ok");
    }

    function applyFilters(doFit = false) {
      const yf = parseInt(yFrom.value || "2000", 10);
      const yt = parseInt(yTo.value || "2099", 10);
      const dFrom = document.getElementById("dateFrom")?.value || "";
      const dTo = document.getElementById("dateTo")?.value || "";
      const rawQ = document.getElementById("searchInput").value.trim();
      const effQ = (activePlaceFilter && normSearchStr(rawQ) === normSearchStr(activePlaceFilter.query)) ? "" : rawQ;
      drawBaseW = parseFloat(document.getElementById("lineWeight").value);
      drawBaseO = parseFloat(document.getElementById("lineOpacity").value);

      const bounds = L.latLngBounds([]);

      if (viewMode === "planned") {
        filteredTracks = PLANNED.filter(t => {
          if (!trackMatchesQuery(t, effQ, CATS)) return false;
          if (activePlaceFilter && !trackWithinRadiusKm(t, activePlaceFilter.lat, activePlaceFilter.lng, activePlaceFilter.radiusKm)) return false;
          return true;
        });
        drawPlanMain = filteredTracks;
        drawCompletedMain = [];
        drawPlanOverlay = [];
        rebuildSpatialIndices();
        if (doFit) {
          extendBoundsFast((!effQ && !activePlaceFilter) ? demoFitTracks(filteredTracks) : filteredTracks, bounds);
          if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36] });
        }
        fastRoutesLayer.forceRedraw();

        const sumKm = filteredTracks.reduce((s, t) => s + t.km, 0);
        const sumEle = filteredTracks.reduce((s, t) => s + (t.ele || 0), 0);
        const srcCount = new Set(filteredTracks.map(t => t.src)).size;
        document.getElementById("kpiGrid").innerHTML = `
          <div class="kpi"><div class="kpi-val">${filteredTracks.length}</div><div class="kpi-lbl">${tr("Planiranih", "Planned")}</div></div>
          <div class="kpi"><div class="kpi-val">${Math.round(distVal(sumKm)).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")}</div><div class="kpi-lbl">${distUnit()}</div></div>
          <div class="kpi"><div class="kpi-val">${Math.round(eleVal(sumEle)).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")}</div><div class="kpi-lbl">+${eleUnit()}</div></div>
          <div class="kpi"><div class="kpi-val">${srcCount}</div><div class="kpi-lbl">${tr("Izvora", "Sources")}</div></div>
        `;
      } else {
        filteredTracks = TRACKS.filter(t => {
          if (!activeCats.has(t.c)) return false;
          if (excludeCommuteMap && t.cm) return false;
          if (onlyCommuteMap && !t.cm) return false;
          if (!dFrom && !dTo && (t.y < yf || t.y > yt)) return false;
          if (!trackMatchesDates(t, dFrom, dTo)) return false;
          if (!trackMatchesQuery(t, effQ, CATS)) return false;
          if (activePlaceFilter && !trackWithinRadiusKm(t, activePlaceFilter.lat, activePlaceFilter.lng, activePlaceFilter.radiusKm)) return false;
          return true;
        });
        drawPlanMain = [];
        drawCompletedMain = filteredTracks;
        drawPlanOverlay = showPlannedOverlay ? PLANNED : [];
        rebuildSpatialIndices();
        if (doFit) {
          extendBoundsFast((!effQ && !activePlaceFilter) ? demoFitTracks(filteredTracks) : filteredTracks, bounds);
          if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36] });
        }
        fastRoutesLayer.forceRedraw();

        const sumKm = filteredTracks.reduce((s, t) => s + t.km, 0);
        const sumEle = filteredTracks.reduce((s, t) => s + (t.ele || 0), 0);
        const sumHrs = filteredTracks.reduce((s, t) => s + (t.dur || 0), 0) / 3600;
        document.getElementById("filteredBadge").textContent = `${filteredTracks.length} / ${TRACKS.length}`;
        document.getElementById("kpiGrid").innerHTML = `
          <div class="kpi"><div class="kpi-val">${filteredTracks.length}</div><div class="kpi-lbl">${tr("Ruta", "Routes")}</div></div>
          <div class="kpi"><div class="kpi-val">${Math.round(distVal(sumKm)).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")}</div><div class="kpi-lbl">${distUnit()}</div></div>
          <div class="kpi"><div class="kpi-val">${Math.round(eleVal(sumEle)).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")}</div><div class="kpi-lbl">+${eleUnit()}</div></div>
          <div class="kpi"><div class="kpi-val">${Math.round(sumHrs)}</div><div class="kpi-lbl">${tr("sati", "hrs")}</div></div>
        `;
      }
      renderList();
      updateMapPlaceBadge();
      const homeBadge = document.getElementById("homeMapCountBadge");
      if (homeBadge) homeBadge.textContent = `${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)} ${tr("na karti", "on map")}`;
    }

    function renderList() {
      const el = document.getElementById("actList");
      const titleEl = document.getElementById("listTitle");
      let slice;
      if (viewMode === "planned") {
        titleEl.textContent = tr("Planirane rute", "Planned routes");
        slice = filteredTracks.slice(0, 120);
        document.getElementById("listNote").textContent = filteredTracks.length > 120 ? tr("prvih 120", "first 120") : `${filteredTracks.length}`;
      } else {
        titleEl.textContent = tr("Zadnjih 5 ruta (bez vožnji na posao)", "Last 5 routes (excl. commutes)");
        const longNonCommute = filteredTracks.filter(t => !t.cm);
        slice = longNonCommute.slice(0, 5);
        document.getElementById("listNote").textContent = longNonCommute.length > 5 ? `5 / ${longNonCommute.length}` : `${longNonCommute.length}`;
      }
      el.innerHTML = slice.length ? slice.map(t => {
        const subLeft = t.c === "planned" ? esc(fmtSourceLabel(t.src || tr("Planirano", "Planned"))) : `${esc(t.d)} ${esc(t.t)}`;
        return `
        <div class="act-item ${selectedTrack && selectedTrack.id === t.id ? "sel" : ""}" data-id="${esc(t.id)}">
          <div class="act-top">
            <span class="swatch" style="background:${CATS[t.c]?.color || "#38bdf8"}"></span>
            <span class="act-name">${esc(t.n)}</span>
          </div>
          <div class="act-sub">
            <span>${subLeft}</span>
            <span><b>${fmtDist(t.km || 0, 2)}</b> · ${fmtEle(t.ele || 0, true)}</span>
          </div>
        </div>`;
      }).join("") : `<div style="font-size:11.5px;color:var(--muted);padding:8px;">${tr("Nema ruta za zadani filter.", "No routes match the current filter.")}</div>`;
      el.querySelectorAll(".act-item").forEach(node => {
        node.onclick = () => {
          const found = filteredTracks.find(x => x.id === node.dataset.id);
          if (found) selectTrack(found, true);
        };
      });
    }

    function havM(a, b) {
      const R = 6371000, rad = Math.PI / 180;
      const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
      return 2 * R * Math.asin(Math.sqrt(Math.min(1, h)));
    }

    let endpointCache = null;
    function getMatchedRides(t, includeReverse = false) {
      if (t.c === "planned") return [];
      if (!endpointCache) {
        endpointCache = new Map();
        TRACKS.forEach(x => {
          const lod = getLod(x);
          if (lod.first && lod.last) endpointCache.set(x.id, [lod.first, lod.last]);
        });
      }
      const ep = endpointCache.get(t.id);
      if (!ep) return [];
      const grp = CATS[t.c].group;
      return TRACKS.filter(x => {
        if (x.c === "planned" || CATS[x.c].group !== grp) return false;
        if (Math.abs(x.km - t.km) / Math.max(1, t.km) > 0.22) return false;
        const xep = endpointCache.get(x.id);
        if (!xep) return false;
        const sameDir = havM(ep[0], xep[0]) <= 500 && havM(ep[1], xep[1]) <= 500;
        if (sameDir) return true;
        return includeReverse && havM(ep[0], xep[1]) <= 500 && havM(ep[1], xep[0]) <= 500;
      });
    }

    let eleScrubState = null;
    let eleCursorMarker = null;
    let climbHiLayer = null;

    function detectClimbs(ep, totalKm) {
      if (!ep || ep.length < 3 || !totalKm || totalKm < 0.4) return [];
      const n = ep.length;
      const stepKm = totalKm / (n - 1);
      const stepM = stepKm * 1000;
      if (stepM < 5) return [];
      const grades = [];
      for (let i = 0; i < n - 1; i++) {
        const g = ((ep[i + 1] - ep[i]) / stepM) * 100;
        grades.push(Math.max(-35, Math.min(35, g)));
      }
      const raw = [];
      let i = 0;
      while (i < grades.length) {
        if (grades[i] >= 2.2) {
          const i0 = i;
          while (i < grades.length) {
            if (grades[i] >= 2.2) {
              i++;
            } else if (grades[i] >= -1.0 && (i + 1) < grades.length && grades[i + 1] >= 2.5) {
              i++;
            } else {
              break;
            }
          }
          let i1 = i;
          while (i1 > i0 + 1 && grades[i1 - 1] < 2.0) i1--;
          if (i1 > i0) raw.push([i0, i1]);
        } else {
          i++;
        }
      }
      const climbs = [];
      for (const [idx0, idx1] of raw) {
        const lenKm = (idx1 - idx0) * stepKm;
        const gainM = Math.round(ep[idx1] - ep[idx0]);
        if (gainM < 40 || lenKm < 0.3) continue;
        const avgGrade = (gainM / (lenKm * 1000)) * 100;
        if (avgGrade < 3.0 && !(gainM >= 80 && avgGrade >= 2.2)) continue;
        let maxGrade = 0;
        for (let k = idx0; k < idx1; k++) {
          if (grades[k] > maxGrade) maxGrade = grades[k];
        }
        const cls = classifyClimb(gainM, avgGrade);
        const color = cls.catColor;
        climbs.push({
          idx0,
          idx1,
          startFrac: idx0 / (n - 1),
          endFrac: idx1 / (n - 1),
          startKm: idx0 * stepKm,
          endKm: idx1 * stepKm,
          lenKm,
          gainM,
          avgGrade,
          maxGrade,
          topEle: ep[idx1],
          color,
          cat: cls.cat,
          catCls: cls.catCls,
          score: cls.score
        });
      }
      return climbs;
    }

    function classifyClimb(gainM, avgGrade) {
      const score = gainM * avgGrade;
      if (score >= 8000 || (gainM >= 1000 && avgGrade >= 6.0)) return { cat: "HC", catCls: "cat-hc", catColor: "#ef4444", score };
      if (score >= 4000) return { cat: "Kat. 1", catCls: "cat-1", catColor: "#f97316", score };
      if (score >= 2000) return { cat: "Kat. 2", catCls: "cat-2", catColor: "#f59e0b", score };
      if (score >= 900)  return { cat: "Kat. 3", catCls: "cat-3", catColor: "#eab308", score };
      return { cat: "Kat. 4", catCls: "cat-4", catColor: "#22c55e", score };
    }

    function classifyOsmWaySurface(tags) {
      if (!tags) return "unknown";
      const surf = String(tags.surface || "").toLowerCase();
      const hw = String(tags.highway || "").toLowerCase();
      const tt = String(tags.tracktype || "").toLowerCase();
      if (/^(asphalt|paved|concrete|concrete:lanes|concrete:plates|paving_stones|sett|cobblestone|metal)$/.test(surf)) return "paved";
      if (/^(gravel|fine_gravel|compacted|unpaved|pebblestone|crushed_limestone)$/.test(surf)) return "gravel";
      if (/^(dirt|earth|ground|mud|grass|sand|clay|woodchips)$/.test(surf)) return "dirt";
      if (hw === "track") {
        return (tt === "grade1" || tt === "grade2" || tt === "grade3") ? "gravel" : "dirt";
      }
      if (/^(path|footway|bridleway|steps|pedestrian|via_ferrata)$/.test(hw)) return "path";
      if (/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|cycleway|road)/.test(hw)) return "paved";
      return hw ? "dirt" : "unknown";
    }

    // Najveći nagib mjeri se na odsječku duljem od 20 m, jer je na kraćem šum visine prevelik.
    function maxProfileGrade(ep, totalKm) {
      const stepKm = totalKm / (ep.length - 1);
      const w = Math.floor(0.02 / stepKm) + 1;
      let maxGrade = 0;
      for (let i = w; i < ep.length; i++) {
        const g = Math.abs(((ep[i] - ep[i - w]) / (w * stepKm * 1000)) * 100);
        if (g > maxGrade && g <= 35) maxGrade = g;
      }
      return maxGrade;
    }

    function drawElevationSvg(ep, mine, maxe, t, coords) {
      const box = document.getElementById("eleBox");
      const wrap = document.getElementById("eleWrap");
      const tip = document.getElementById("eleTip");
      const climbsEl = document.getElementById("eleClimbs");
      tip.textContent = "";
      if (climbHiLayer) { highlightLayer.removeLayer(climbHiLayer); climbHiLayer = null; }
      if (!ep || ep.length < 2) {
        if (wrap) wrap.style.display = "none";
        if (climbsEl) climbsEl.innerHTML = "";
        eleScrubState = null;
        if (t && (!t.ele || t.ele === 0) && t.mine == null && t.maxe == null) {
          box.style.display = "block";
          document.getElementById("eleRange").textContent = "Datoteka nema podatke o visini";
        } else {
          box.style.display = "none";
        }
        return;
      }
      if (wrap) wrap.style.display = "";
      box.style.display = "block";
      const mn = Math.min(...ep), mx = Math.max(...ep), span = Math.max(5, mx - mn);
      const maxGrade = maxProfileGrade(ep, t.km || 1);
      document.getElementById("eleRange").textContent = `${eleVal(mine ?? mn)}–${eleVal(maxe ?? mx)} ${eleUnit()} · ${tr("maks.", "max")} ${maxGrade.toFixed(1)}%`;
      const pts = ep.map((v, i) => {
        const x = (i / (ep.length - 1)) * 300;
        const y = 48 - ((v - mn) / span) * 40;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      });
      const climbs = detectClimbs(ep, t.km || 0);
      const climbSvgs = climbs.map((c) => {
        const segPts = pts.slice(c.idx0, c.idx1 + 1);
        const x0 = ((c.idx0 / (ep.length - 1)) * 300).toFixed(1);
        const x1 = ((c.idx1 / (ep.length - 1)) * 300).toFixed(1);
        return `<polygon points="${x0},54 ${segPts.join(" ")} ${x1},54" fill="${c.color}" fill-opacity="0.32" /><polyline points="${segPts.join(" ")}" fill="none" stroke="${c.color}" stroke-width="2.4" />`;
      }).join("");
      const baseSvg = `
        <polygon points="0,54 ${pts.join(" ")} 300,54" fill="rgba(56,189,248,0.22)" />
        <polyline points="${pts.join(" ")}" fill="none" stroke="#38bdf8" stroke-width="2" />
        ${climbSvgs}
      `;
      document.getElementById("eleSvg").innerHTML = baseSvg +
        `<line id="eleLiveLine" x1="-10" y1="0" x2="-10" y2="54" stroke="#22c55e" stroke-width="2" style="display:none;" />` +
        `<circle id="eleLiveDot" cx="-10" cy="27" r="3.6" fill="#22c55e" stroke="#0f172a" stroke-width="1.5" style="display:none;" />` +
        `<line id="eleCross" x1="-10" y1="0" x2="-10" y2="54" stroke="#facc15" stroke-width="1.5" style="display:none;" />`;
      if (climbsEl) {
        const showClimbCat = !t || (CATS[t.c]?.group === "bike");
        climbsEl.innerHTML = climbs.map((c, idx) => {
          const catTxt = APP_LANG === "en" ? String(c.cat || "Kat. 4").replace("Kat.", "Cat.") : (c.cat || "Kat. 4");
          return `<button class="climb-chip" data-cidx="${idx}" title="${tr("Klikni za prikaz uspona na karti", "Click to show climb on map")} (${fmtDist(c.startKm, 1)}–${fmtDist(c.endKm, 1)} · ${tr("maks.", "max")} ${c.maxGrade.toFixed(1)}%)"><span class="climb-dot" style="background:${c.color}"></span>${showClimbCat ? `<span class="climb-cat ${esc(c.catCls || "cat-4")}">${esc(catTxt)}</span>` : ""}<span>${tr("Uspon", "Climb")} ${idx + 1}: ${fmtDist(c.lenKm, 1)} · ${fmtEle(c.gainM, true)} (${c.avgGrade.toFixed(1)}%)</span></button>`;
        }).join("");
        climbsEl.querySelectorAll("[data-cidx]").forEach((btn) => {
          btn.onclick = () => {
            const c = climbs[parseInt(btn.dataset.cidx, 10)];
            if (!c || !coords || coords.length < 2) return;
            const c0 = Math.max(0, Math.floor(c.startFrac * (coords.length - 1)));
            const c1 = Math.min(coords.length - 1, Math.ceil(c.endFrac * (coords.length - 1)));
            const sub = coords.slice(c0, c1 + 1);
            if (sub.length < 2) return;
            if (climbHiLayer) highlightLayer.removeLayer(climbHiLayer);
            climbHiLayer = L.polyline(sub, { renderer: hiRenderer, interactive: false, color: c.color, weight: 7, opacity: 0.95 }).addTo(highlightLayer);
            map.fitBounds(climbHiLayer.getBounds(), { padding: [55, 55] });
          };
        });
      }
      eleScrubState = { ep, t, coords, mn, span, climbs };
      if (liveNav.active && selectedTrack && liveNav.track && selectedTrack.id === liveNav.track.id && liveNav.lastProjFrac !== null) {
        updateEleLiveCursor(liveNav.lastProjFrac);
      }
    }

    function updateEleLiveCursor(frac) {
      const line = document.getElementById("eleLiveLine");
      const dot = document.getElementById("eleLiveDot");
      if (!line || !dot) return;
      if (frac == null || !eleScrubState || !liveNav.active || !selectedTrack || !liveNav.track || selectedTrack.id !== liveNav.track.id) {
        line.style.display = "none";
        dot.style.display = "none";
        return;
      }
      const { ep, mn, span } = eleScrubState;
      const clamped = Math.max(0, Math.min(1, frac));
      const x = (clamped * 300).toFixed(1);
      const idx = Math.min(ep.length - 1, Math.round(clamped * (ep.length - 1)));
      const y = (48 - ((ep[idx] - mn) / span) * 40).toFixed(1);
      line.setAttribute("x1", x);
      line.setAttribute("x2", x);
      line.style.display = "block";
      dot.setAttribute("cx", x);
      dot.setAttribute("cy", y);
      dot.style.display = "block";
    }

    let eleWrapRect = null;
    function handleEleScrub(clientX) {
      if (!eleScrubState) return;
      const wrap = document.getElementById("eleWrap");
      const rect = eleWrapRect || (eleWrapRect = wrap.getBoundingClientRect());
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const { ep, t, coords } = eleScrubState;
      const idx = Math.min(ep.length - 1, Math.round(frac * (ep.length - 1)));
      const prevIdx = Math.max(0, idx - 1);
      const stepM = ((t.km || 1) * 1000) / Math.max(1, ep.length - 1);
      const grade = idx > 0 && stepM > 15 ? (((ep[idx] - ep[prevIdx]) / stepM) * 100) : 0;
      const distKm = frac * (t.km || 0);
      const cross = document.getElementById("eleCross");
      if (cross) {
        cross.setAttribute("x1", (frac * 300).toFixed(1));
        cross.setAttribute("x2", (frac * 300).toFixed(1));
        cross.style.display = "block";
      }
      const eleLine = isImperial() ? `${eleVal(ep[idx])} ft` : `${ep[idx]} m n.v.`;
      document.getElementById("eleTip").textContent = `${fmtDist(distKm, 1)} · ${eleLine} · ${tr("nagib", "grade")} ${grade >= 0 ? "+" : ""}${grade.toFixed(1)}%`;
      if (coords && coords.length >= 2) {
        const pt = coords[Math.min(coords.length - 1, Math.round(frac * (coords.length - 1)))];
        if (!eleCursorMarker) {
          eleCursorMarker = L.marker(pt, {
            pane: "liveNavPane",
            interactive: false,
            icon: L.divIcon({
              className: "",
              iconSize: [28, 28],
              iconAnchor: [14, 14],
              html: `<div class="mtb-cursor-badge">${activityCursorSvg(selectedTrack)}</div>`
            })
          }).addTo(highlightLayer);
        } else {
          eleCursorMarker.setLatLng(pt);
        }
      }
    }
    function clearEleScrub() {
      eleWrapRect = null;
      const cross = document.getElementById("eleCross");
      if (cross) cross.style.display = "none";
      document.getElementById("eleTip").textContent = "";
      if (eleCursorMarker) { highlightLayer.removeLayer(eleCursorMarker); eleCursorMarker = null; }
    }
    const eleWrapEl = document.getElementById("eleWrap");
    eleWrapEl.addEventListener("mouseenter", () => { eleWrapRect = eleWrapEl.getBoundingClientRect(); });
    eleWrapEl.addEventListener("touchstart", () => { eleWrapRect = eleWrapEl.getBoundingClientRect(); }, { passive: true });
    eleWrapEl.addEventListener("mousemove", (e) => handleEleScrub(e.clientX));
    eleWrapEl.addEventListener("touchmove", (e) => { if (e.touches[0]) { e.stopPropagation(); handleEleScrub(e.touches[0].clientX); } }, { passive: false });
    eleWrapEl.addEventListener("mouseleave", clearEleScrub);
    eleWrapEl.addEventListener("touchend", clearEleScrub);

    function plotPois(pois) {
      if (!pois || !pois.length) return;
      pois.forEach(p => {
        if (p.lat == null || p.lon == null) return;
        L.circleMarker([p.lat, p.lon], {
          renderer: hiRenderer,
          interactive: false,
          radius: 5.5,
          color: "#fef08a",
          fillColor: "#a855f7",
          fillOpacity: 0.95,
          weight: 1.5
        }).bindTooltip(esc(p.name)).addTo(highlightLayer);
      });
    }

    let isReversed = false;
    function setDetailMinimized(min) {
      const card = document.getElementById("detailCard");
      card.classList.toggle("minimized", min);
      document.getElementById("toggleMinBtn").title = min ? tr("Proširi karticu", "Expand card") : tr("Minimiziraj karticu", "Minimize card");
    }
    function closeDetailCard() {
      const card = document.getElementById("detailCard");
      card.classList.remove("open", "minimized");
      card.style.transform = "";
      highlightLayer.clearLayers();
      arrowLayer = null;
      activeArrowSegs = null;
      arrowProjCache = null;
      if (arrowRenderTimer) {
        clearTimeout(arrowRenderTimer);
        arrowRenderTimer = null;
      }
      eleCursorMarker = null;
      selectedTrack = null;
      isReversed = false;
      renderList();
      updateMapPlaceBadge();
      const homeBadge = document.getElementById("homeMapCountBadge");
      if (homeBadge) homeBadge.textContent = `${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)} ${tr("na karti", "on map")}`;
    }

    function renderTrackMarkersAndBtns(t) {
      const segsRaw = getSegments(t);
      const segs = isReversed ? [...segsRaw].reverse().map(s => [...s].reverse()) : segsRaw;
      const coords = segs.length === 1 ? segs[0] : segs.flat();
      highlightLayer.clearLayers();
      arrowLayer = L.layerGroup().addTo(highlightLayer);
      activeArrowSegs = segs;
      arrowProjCache = null;
      eleCursorMarker = null;
      const isPlan = t.c === "planned";
      let bounds = null;
      const gaps = [];
      if (coords.length >= 2) {
        const hi = L.polyline(segs, { renderer: hiRenderer, interactive: false, color: isPlan ? "#e879f9" : "#facc15", weight: 4.5, opacity: 1, dashArray: isPlan ? "8 5" : null }).addTo(highlightLayer);
        renderDirectionArrows(segs);
        L.circleMarker(coords[0], { renderer: hiRenderer, interactive: false, radius: 6, color: "#14532d", fillColor: "#22c55e", fillOpacity: 1, weight: 2 }).bindTooltip("Start").addTo(highlightLayer);
        L.circleMarker(coords[coords.length - 1], { renderer: hiRenderer, interactive: false, radius: 6, color: "#7f1d1d", fillColor: "#ef4444", fillOpacity: 1, weight: 2 }).bindTooltip(tr("Cilj", "Finish")).addTo(highlightLayer);
        // Prekidi GPS zapisa (segmenti koje sync nije premostio): isprekidana siva linija + tooltip s razmakom,
        // da rupa na ruti ne izgleda kao greška u prikazu.
        for (let si = 0; si < segs.length - 1; si++) {
          const a = segs[si][segs[si].length - 1], b = segs[si + 1][0];
          if (!a || !b) continue;
          const gapM = havM(a, b);
          gaps.push(gapM);
          L.polyline([a, b], { renderer: hiRenderer, interactive: true, color: "#94a3b8", weight: 3, opacity: 0.9, dashArray: "2 7", lineCap: "round" })
            .bindTooltip(`${tr("Prekid GPS zapisa", "GPS gap")} · ${fmtShortDistM(gapM)} ${tr("bez točaka", "without points")}`, { sticky: true })
            .addTo(highlightLayer);
        }
        bounds = hi.getBounds();
        document.getElementById("navStartBtn").href = `https://www.google.com/maps/dir/?api=1&destination=${coords[0][0].toFixed(5)},${coords[0][1].toFixed(5)}`;
      }
      const revBtn = document.getElementById("revDirBtn");
      revBtn.textContent = isReversed ? tr("⇄ Obrnuto ✓", "⇄ Reversed ✓") : tr("⇄ Obrni", "⇄ Reverse");
      revBtn.style.borderColor = isReversed ? "#facc15" : "var(--border)";
      return { coords, bounds, gaps };
    }

    function syncLiveNavBtn() {
      const btn = document.getElementById("liveNavBtn");
      if (!btn) return;
      const isThisActive = liveNav.active && selectedTrack && liveNav.track && liveNav.track.id === selectedTrack.id;
      if (isThisActive) {
        btn.innerHTML = `${ic("stop")} ${tr("Zaustavi praćenje", "Stop tracking")}`;
        btn.style.background = "linear-gradient(135deg,#dc2626,#ef4444)";
        btn.style.borderColor = "#f87171";
      } else {
        btn.innerHTML = `${ic("nav")} ${tr("Prati rutu", "Follow route")}`;
        btn.style.background = "linear-gradient(135deg,#059669,#10b981)";
        btn.style.borderColor = "#34d399";
      }
    }

    function selectTrack(t, zoomTo = true) {
      if (typeof appView !== "undefined" && appView !== "map" && typeof setAppView === "function") {
        setAppView("map", { skipListRender: true });
      }
      selectedTrack = t;
      sendAppMetric("app_route_open", t && t.c === "planned" ? "planned" : "completed");
      isReversed = (liveNav.active && liveNav.track && liveNav.track.id === t.id) ? liveNav.reversed : false;
      const allow3d = t.c !== "walk";
      document.getElementById("openCubeBtn").style.display = allow3d ? "" : "none";
      document.getElementById("openFlyBtn").style.display = allow3d ? "" : "none";
      const { coords, bounds, gaps } = renderTrackMarkersAndBtns(t);
      if (zoomTo && bounds) {
        clearTimeout(viewportRestoreTimer);
        const fitTarget = bounds;
        const doFitTrack = () => {
          restoringViewport = true;
          try { map.invalidateSize({ animate: false, pan: false }); } finally { restoringViewport = false; }
          const detW = (window.innerWidth > 900 && !document.getElementById("detailCard")?.classList.contains("minimized")) ? 430 : 55;
          map.fitBounds(fitTarget, { paddingTopLeft: [55, 55], paddingBottomRight: [detW, 55], animate: false });
        };
        doFitTrack();
        requestAnimationFrame(() => { if (selectedTrack === t && appView === "map") doFitTrack(); });
      }
      const isPlan = t.c === "planned";

      document.getElementById("detTitle").textContent = t.n;
      const mergedBadge = (t.merged && t.merged.length > 1) ? ` · ${tr("spojeno", "merged")} (${t.merged.length})` : "";
      const commuteBadge = t.cm ? ` · Commuting` : "";
      document.getElementById("detDate").textContent = isPlan
        ? `${tr("Planirana ruta", "Planned route")} · ${fmtDist(t.km, 1)} · ${fmtEle(t.ele, true)} · ${fmtSourceLabel(t.src || tr("Planirano", "Planned"))}`
        : `${t.d} ${tr("u", "at")} ${t.t} · ${fmtDist(t.km, 1)} · ${fmtEle(t.ele, true)} · ${CATS[t.c].label}${commuteBadge}${mergedBadge}`;
      const gapTxt = gaps.length
        ? `${gaps.length} ${tr(gaps.length === 1 ? "prekid" : "prekida", gaps.length === 1 ? "gap" : "gaps")} GPS (${gaps.map(g => fmtShortDistM(g)).join(", ")}) – ${tr("isprekidano na karti", "dashed on map")}`
        : "";
      document.getElementById("detGear").textContent = [t.g ? `${tr("Oprema:", "Gear:")} ${t.g}` : "", gapTxt].filter(Boolean).join(" · ");
      const wxEl = document.getElementById("detWx");
      if (t.wx && (CATS[t.c]?.group === "bike" || t.c === "hike")) {
        const tTxt = t.wx.t1 === t.wx.t2 ? fmtTemp(t.wx.t1) : `${isImperial() ? Math.round(t.wx.t1 * 9 / 5 + 32) : t.wx.t1}–${fmtTemp(t.wx.t2)}`;
        const rainTxt = t.wx.p > 0 ? ` · ${tr("oborine", "precip")} ${t.wx.p} mm` : "";
        wxEl.innerHTML = `${wxIc(t.wx.ic)} ${tr("Vrijeme", "Weather")}: ${tTxt} · ${esc(fmtWxText(t.wx.txt))} · ${tr("vjetar", "wind")} ${fmtSpd(t.wx.w, 0)}${rainTxt}`;
      } else {
        wxEl.textContent = "";
      }
      if (isPlan) {
        document.getElementById("detGrid").innerHTML = `
          <div class="det-stat"><b>${fmtDist(t.km, 2)}</b><span>${tr("Duljina", "Length")}</span></div>
          <div class="det-stat"><b>${fmtEle(t.ele, true)}</b><span>${tr("Ukupan uspon", "Total ascent")}</span></div>
          <div class="det-stat"><b>${t.pts}</b><span>${tr("GPS točaka", "GPS points")}</span></div>
        `;
      } else {
        const paceOrSpd = CATS[t.c].group === "foot"
          ? ((t.dur && t.km)
              ? `<b>${fmtPace(t.km, t.dur)}</b><span>${tr("Tempo", "Pace")}${t.spd ? ` (${fmtSpd(t.spd, 1)})` : ""}</span>`
              : `<b>–</b><span>${tr("Tempo", "Pace")}</span>`)
          : `<b>${t.spd ? fmtSpd(t.spd, 1) : "–"}</b><span>${tr("Prosječna brzina", "Avg speed")}</span>`;
        document.getElementById("detGrid").innerHTML = `
          <div class="det-stat"><b>${fmtDist(t.km, 2)}</b><span>${tr("Udaljenost", "Distance")}</span></div>
          <div class="det-stat"><b>${fmtDur(t.dur)}</b><span>${tr("Trajanje", "Duration")}</span></div>
          <div class="det-stat">${paceOrSpd}</div>
          <div class="det-stat"><b>${fmtEle(t.ele, true)}</b><span>${tr("Ukupan uspon", "Total ascent")}</span></div>
          <div class="det-stat"><b>${t.hr ? `${t.hr} / ${t.maxhr}` : "–"}</b><span>${tr("Puls avg/max", "HR avg/max")}</span></div>
          <div class="det-stat"><b>${t.cal ? `${t.cal} kcal` : "–"}</b><span>${t.pts} ${tr("GPS točaka", "GPS points")}</span></div>
        `;
      }
      drawElevationSvg(t.ep, t.mine, t.maxe, t, coords);

      const mBox = document.getElementById("matchedBox");
      const matches = getMatchedRides(t);
      if (matches.length >= 2) {
        const bestSpd = [...matches].sort((a, b) => (b.spd || 0) - (a.spd || 0))[0];
        mBox.innerHTML = `<span>${ic("repeat")} ${tr("Prijeđeno", "Completed")} <b>${matches.length}×</b></span>` +
          (bestSpd && bestSpd.id !== t.id ? `<button class="matched-link" id="jumpBestMatch">${tr("Najbrži prolaz:", "Fastest pass:")} ${fmtSpd(bestSpd.spd)} (${bestSpd.d})</button>` : `<span style="color:#86efac;">${ic("star")} ${tr("Ovo je najbrži prolaz!", "This is your fastest pass!")}</span>`) +
          `<button class="matched-link" id="openCompareBtn">${ic("chart")} ${tr("Usporedi sve", "Compare all")} (${matches.length})</button>`;
        mBox.classList.add("show");
        const jb = document.getElementById("jumpBestMatch");
        if (jb) jb.onclick = () => selectTrack(bestSpd, true);
        const cb = document.getElementById("openCompareBtn");
        if (cb) cb.onclick = () => openCompareModal(t, matches);
      } else {
        mBox.classList.remove("show");
        mBox.innerHTML = "";
      }
      const offBtn = document.getElementById("offlineCacheBtn");
      if (offBtn) { offBtn.innerHTML = `${ic("download")} ${tr("Offline karta", "Offline map")}`; offBtn.disabled = false; }

      const mergedInfo = (t.merged && t.merged.length > 1) ? ` ${tr("Spojeni Garmin Connect ID-ovi:", "Merged Garmin Connect IDs:")} ${t.merged.join(", ")}.` : "";
      document.getElementById("detDesc").textContent = (t.desc ? fmtSourceLabel(t.desc) : "") + mergedInfo;
      const cachedOsm = osmCache.get(t.id);
      document.getElementById("osmResult").innerHTML = cachedOsm ? cachedOsm.html : "";
      if (cachedOsm) plotPois(cachedOsm.pois);
      const surfBox = document.getElementById("surfaceBox");
      const surfBtn = document.getElementById("surfaceBtn");
      if (surfBtn) { surfBtn.disabled = false; surfBtn.textContent = tr("Podloga (OSM)", "Surface (OSM)"); }
      if (surfBox) {
        const cachedSurf = surfaceCache.get(t.id);
        if (cachedSurf) {
          surfBox.innerHTML = cachedSurf;
          surfBox.classList.add("show");
        } else {
          surfBox.innerHTML = "";
          surfBox.classList.remove("show");
        }
      }
      const hrBox = document.getElementById("hrZonesBox");
      const hrBtn = document.getElementById("hrZonesBtn");
      if (hrBtn) {
        hrBtn.style.display = (!isPlan && t.hr > 0) ? "" : "none";
        hrBtn.disabled = false;
        hrBtn.textContent = tr("Zone pulsa", "HR Zones");
      }
      if (hrBox) {
        const cachedHr = hrZonesCache.get(t.id);
        if (cachedHr && !isPlan && t.hr > 0) {
          hrBox.innerHTML = renderSingleRouteHrZonesHtml(t, cachedHr);
          hrBox.classList.add("show");
        } else {
          hrBox.innerHTML = "";
          hrBox.classList.remove("show");
        }
      }
      const gcBtn = document.getElementById("gcLinkBtn");
      if (t.local) {
        gcBtn.style.display = "none";
      } else if (isPlan) {
        gcBtn.style.display = t.course_id ? "" : "none";
        if (t.course_id) gcBtn.href = `https://connect.garmin.com/modern/course/${encodeURIComponent(t.course_id)}`;
      } else {
        gcBtn.style.display = t.extra ? "none" : "";
        gcBtn.href = `https://connect.garmin.com/modern/activity/${encodeURIComponent(t.id)}`;
      }
      const demoLocked = isDemoTrack(t);
      const editBtn = document.getElementById("editTrackBtn");
      if (editBtn) {
        editBtn.disabled = demoLocked;
        editBtn.style.display = demoLocked ? "none" : "";
        editBtn.title = demoLocked ? tr("Demo rute se ne mogu uređivati", "Demo routes cannot be edited") : tr("Preimenuj ili promijeni kategoriju", "Rename or change category");
      }
      document.getElementById("delPlanBtn").style.display = (t.local || (isPlan && t.id.startsWith("plan_"))) ? "" : "none";
      document.getElementById("webSearchBtn").href = `https://www.google.com/search?q=${encodeURIComponent(t.n + " gpx ruta")}`;
      document.getElementById("zoomRouteBtn").onclick = () => selectTrack(t, true);

      setDetailMinimized(false);
      document.getElementById("detailCard").classList.add("open");
      syncLiveNavBtn();
      if (isMobile && !sidebar.classList.contains("collapsed")) {
        sidebar.classList.add("collapsed");
        document.getElementById("toggleSidebarBtn").classList.remove("active");
      }
      renderList();
      updateMapPlaceBadge();
      const homeBadge = document.getElementById("homeMapCountBadge");
      if (homeBadge) homeBadge.textContent = `${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)} ${tr("na karti", "on map")}`;
    }

    document.getElementById("revDirBtn").onclick = () => {
      if (!selectedTrack) return;
      isReversed = !isReversed;
      const { coords } = renderTrackMarkersAndBtns(selectedTrack);
      const revEp = selectedTrack.ep ? [...selectedTrack.ep].reverse() : [];
      drawElevationSvg(isReversed ? revEp : selectedTrack.ep, selectedTrack.mine, selectedTrack.maxe, selectedTrack, coords);
      if (liveNav.active && liveNav.track && liveNav.track.id === selectedTrack.id) {
        rebuildLiveNavRoute(selectedTrack, isReversed);
      }
    };

    document.getElementById("dlGpxBtn").onclick = () => {
      if (!selectedTrack) return;
      const t = selectedTrack, segsRaw = getSegments(t);
      const segs = isReversed ? [...segsRaw].reverse().map(s => [...s].reverse()) : segsRaw;
      const trksegs = segs.map(coords =>
        `    <trkseg>\n${coords.map(([la, lo]) => `      <trkpt lat="${la.toFixed(6)}" lon="${lo.toFixed(6)}"/>`).join("\n")}\n    </trkseg>`
      ).join("\n");
      const titleSuffix = (t.d ? ` (${t.d})` : "") + (isReversed ? " [Obrnuto]" : "");
      const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Moje Rute" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>${esc(t.n)}${titleSuffix}</name>\n${trksegs}\n  </trk>\n</gpx>\n`;
      const safeName = (t.n || t.id).replace(/[^a-zA-Z0-9čćžšđČĆŽŠĐ_-]+/g, "_").replace(/^_+|_+$/g, "");
      const revTag = isReversed ? "_obrnuto" : "";
      const a = document.createElement("a");
      const blobUrl = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
      a.href = blobUrl;
      a.download = t.c === "planned" ? `${safeName || t.id}${revTag}.gpx` : `${t.d}_${safeName || t.id}${revTag}.gpx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    };

    document.getElementById("closeDetailBtn").onclick = (e) => {
      e.stopPropagation();
      closeDetailCard();
    };
    document.getElementById("toggleMinBtn").onclick = (e) => {
      e.stopPropagation();
      const card = document.getElementById("detailCard");
      setDetailMinimized(!card.classList.contains("minimized"));
    };

    // Swipe-down (samo minimizira!) / swipe-up & klik na zaglavlje #detailCard
    (() => {
      const card = document.getElementById("detailCard");
      const handle = document.getElementById("detHandle");
      const head = document.getElementById("detHead");
      let startY = null, curDy = 0, activeDrag = false, startFromHeader = false;
      function beginDrag(y, target) {
        if (target.closest("button, a, input")) return;
        const fromHandle = !!target.closest("#detHandle, #detHead");
        if (!fromHandle && card.scrollTop > 2) return;
        startY = y; curDy = 0; activeDrag = true; startFromHeader = fromHandle;
        card.style.transition = "none";
      }
      function moveDrag(y, ev) {
        if (!activeDrag || startY === null) return;
        curDy = y - startY;
        const isMin = card.classList.contains("minimized");
        if ((isMin && curDy < 0) || (!isMin && curDy > 0)) {
          if (ev && ev.cancelable) ev.preventDefault();
          const clamped = isMin ? Math.max(-75, curDy) : Math.min(110, Math.max(0, curDy));
          card.style.transform = `translateY(${clamped}px)`;
        }
      }
      function endDrag() {
        if (!activeDrag) return;
        activeDrag = false;
        card.style.transition = "";
        card.style.transform = "";
        const isMin = card.classList.contains("minimized");
        if (!isMin && curDy > 35) {
          setDetailMinimized(true);
        } else if (isMin && curDy < -25) {
          setDetailMinimized(false);
        } else if (startFromHeader && Math.abs(curDy) < 6) {
          setDetailMinimized(!isMin);
        }
        startY = null; curDy = 0; startFromHeader = false;
      }
      card.addEventListener("touchstart", (e) => { if (e.touches.length === 1) beginDrag(e.touches[0].clientY, e.target); }, { passive: true });
      card.addEventListener("touchmove", (e) => { if (e.touches.length === 1) moveDrag(e.touches[0].clientY, e); }, { passive: false });
      card.addEventListener("touchend", endDrag);
      handle.addEventListener("mousedown", (e) => beginDrag(e.clientY, e.target));
      head.addEventListener("mousedown", (e) => beginDrag(e.clientY, e.target));
      window.addEventListener("mousemove", (e) => moveDrag(e.clientY, null));
      window.addEventListener("mouseup", endDrag);
      window.addEventListener("keydown", (e) => {
        if (e.key !== "Escape" || !card.classList.contains("open")) return;
        if (card.classList.contains("minimized")) closeDetailCard();
        else setDetailMinimized(true);
      });
    })();

    function samplePoints(coords, maxCount) {
      if (coords.length <= maxCount) return coords;
      const out = [];
      for (let i = 0; i < maxCount; i++) {
        out.push(coords[Math.round((i * (coords.length - 1)) / (maxCount - 1))]);
      }
      return out;
    }

    const OVERPASS_ENDPOINTS = [
      "https://overpass.openstreetmap.fr/api/interpreter",
      "https://overpass-api.de/api/interpreter",
      "https://overpass.private.coffee/api/interpreter"
    ];

    async function postOverpassQuery(q, timeoutMs = 15000) {
      for (const ep of OVERPASS_ENDPOINTS) {
        let timer = 0;
        try {
          const ctrl = new AbortController();
          timer = setTimeout(() => ctrl.abort(), timeoutMs);
          const r = await fetch(ep, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
            body: "data=" + encodeURIComponent(q),
            signal: ctrl.signal
          });
          clearTimeout(timer);
          if (!r.ok) continue;
          const j = await r.json();
          if (j && Array.isArray(j.elements) && !String(j.remark || "").toLowerCase().includes("error")) {
            return j.elements;
          }
        } catch (_) {
          clearTimeout(timer);
        }
      }
      return null;
    }

    async function fetchOverpassPois(sample) {
      const clauses = sample.map(([la, lo]) => {
        const c = `${la.toFixed(5)},${lo.toFixed(5)}`;
        return `nwr(around:350,${c})[historic];nwr(around:350,${c})[military];nwr(around:350,${c})[tourism~"viewpoint|attraction|museum|ruins"];nwr(around:350,${c})[natural~"cape|peak|cave_entrance|waterfall|spring|cliff"];nwr(around:350,${c})[man_made~"lighthouse|bunker|tower"];`;
      }).join("");
      const elements = await postOverpassQuery(`[out:json][timeout:12];(${clauses});out center 35;`, 12000);
      if (!elements) return [];
      const pois = [];
      const seen = new Set();
      for (const el of elements) {
        const tags = el.tags || {};
        let lbl = tags.name || tags["name:hr"] || "";
        if (!lbl) {
          if (tags.military === "bunker" || tags.historic === "bunker" || tags.man_made === "bunker") lbl = "Vojni bunker";
          else if (tags.tourism === "viewpoint") lbl = "Vidikovac";
          else if (tags.natural === "cave_entrance") lbl = "Špilja";
          else if (tags.historic === "ruins") lbl = "Ruševine";
        }
        if (!lbl) continue;
        const lat = el.lat ?? el.center?.lat;
        const lon = el.lon ?? el.center?.lon;
        const key = lbl.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          pois.push({ name: lbl, lat, lon });
        }
      }
      return pois;
    }

    async function fetchWikiPois(pts3) {
      const titles = [];
      const reqs = [];
      for (const [lat, lon] of pts3) {
        for (const lang of ["hr", "en"]) {
          reqs.push(
            fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=geosearch&gscoord=${lat.toFixed(5)}|${lon.toFixed(5)}&gsradius=650&gslimit=5&format=json&origin=*`)
              .then(r => r.json())
              .then(j => (j.query?.geosearch || []).map(x => x.title).filter(Boolean))
              .catch(() => [])
          );
        }
      }
      const chunks = await Promise.all(reqs);
      for (const list of chunks) {
        for (const title of list) {
          if (!titles.includes(title)) titles.push(title);
        }
      }
      return titles;
    }

    document.getElementById("osmBtn").onclick = async () => {
      if (!selectedTrack) return;
      const t = selectedTrack, out = document.getElementById("osmResult");
      const cached = osmCache.get(t.id);
      if (cached) { out.innerHTML = cached.html; plotPois(cached.pois); return; }
      const coords = getFlatCoords(t);
      if (coords.length < 2) return;
      out.textContent = tr("Dohvaćam mjesta i zanimljive lokacije duž rute...", "Fetching places and points of interest along the route...");

      const pts3 = samplePoints(coords, 3);
      const pts7 = samplePoints(coords, 7);

      const placesPromise = Promise.all(
        pts3.map(([lat, lon]) =>
          fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}&zoom=14`)
            .then(r => r.json())
            .then(j => {
              const a = j.address || {};
              return a.suburb || a.village || a.town || a.city_district || a.city || a.road || j.name || "";
            })
            .catch(() => "")
        )
      ).then(res => {
        const names = [];
        for (const lbl of res) {
          if (lbl && !names.includes(lbl)) names.push(lbl);
        }
        return names;
      });

      const [names, osmPois, wikiTitles] = await Promise.all([
        placesPromise,
        fetchOverpassPois(pts7),
        fetchWikiPois(pts3)
      ]);

      const poiNames = [];
      const seenLow = new Set();
      osmPois.forEach(p => { seenLow.add(p.name.toLowerCase()); poiNames.push(p.name); });
      wikiTitles.forEach(w => {
        if (!seenLow.has(w.toLowerCase())) { seenLow.add(w.toLowerCase()); poiNames.push(w); }
      });

      const lines = [];
      lines.push(names.length ? `<b>${tr("Mjesta:", "Places:")}</b> ${names.map(esc).join(" → ")}` : tr("Nije moguće dohvatiti nazive mjesta.", "Unable to fetch place names."));
      if (poiNames.length) {
        lines.push(`<b>${tr("Zanimljivosti uz rutu:", "Points of interest:")}</b> ${poiNames.slice(0, 14).map(esc).join(", ")}`);
      }
      const html = lines.join("<br>");
      cacheSetBounded(osmCache, t.id, { html, pois: osmPois }, 40);
      if (selectedTrack && selectedTrack.id === t.id) {
        out.innerHTML = html;
        plotPois(osmPois);
      }
    };

    const SURFACE_META = [
      { key: "paved",   label: "Asfalt / Beton",        labelEn: "Paved / Asphalt",    color: "#64748b" },
      { key: "gravel",  label: "Makadam / Šljunak",     labelEn: "Gravel",             color: "#f59e0b" },
      { key: "dirt",    label: "Šumski / Zemljani put", labelEn: "Forest / Dirt road", color: "#b45309" },
      { key: "path",    label: "Staza / Singletrack",   labelEn: "Trail / Singletrack",color: "#22c55e" },
      { key: "unknown", label: "Ostalo",                labelEn: "Other",              color: "#475569" }
    ];

    function ptToSegDistM(lat, lon, aLat, aLon, bLat, bLon) {
      const mLat = 111320;
      const mLon = 111320 * Math.cos(lat * Math.PI / 180);
      const ax = (aLon - lon) * mLon, ay = (aLat - lat) * mLat;
      const bx = (bLon - lon) * mLon, by = (bLat - lat) * mLat;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      const cx = ax + t * dx, cy = ay + t * dy;
      return Math.hypot(cx, cy);
    }

    async function fetchOverpassWays(sample) {
      const clauses = sample.map(([la, lo]) => `way(around:30,${la.toFixed(5)},${lo.toFixed(5)})[highway];`).join("");
      return postOverpassQuery(`[out:json][timeout:16];(${clauses});out geom qt;`, 16000);
    }

    document.getElementById("surfaceBtn").onclick = async () => {
      if (!selectedTrack) return;
      const t = selectedTrack;
      const box = document.getElementById("surfaceBox");
      const btn = document.getElementById("surfaceBtn");
      const cached = surfaceCache.get(t.id);
      if (cached) {
        box.innerHTML = cached;
        box.classList.add("show");
        return;
      }
      const coords = getFlatCoords(t);
      if (coords.length < 2) return;
      btn.disabled = true;
      btn.textContent = tr("Analiziram...", "Analyzing...");
      box.innerHTML = `<div class="surf-head"><span>${tr("Dohvaćam OSM podlogu duž rute...", "Fetching OSM surface data along route...")}</span></div>`;
      box.classList.add("show");

      const sample = samplePoints(coords, Math.min(18, Math.max(8, Math.round((t.km || 5) * 0.9))));
      const ways = await fetchOverpassWays(sample);
      if (!selectedTrack || selectedTrack.id !== t.id) return;
      btn.disabled = false;
      btn.textContent = tr("Podloga (OSM)", "Surface (OSM)");

      if (!ways) {
        box.innerHTML = `<div class="surf-head"><span style="color:#fca5a5;">${tr("Overpass API privremeno nije dostupan. Pokušaj ponovno za minutu.", "Overpass API is temporarily unavailable. Try again in a minute.")}</span></div>`;
        return;
      }
      const counts = { paved: 0, gravel: 0, dirt: 0, path: 0, unknown: 0 };
      for (const [lat, lon] of sample) {
        let bestD = 55;
        let bestTags = null;
        for (const w of ways) {
          const geom = w.geometry;
          if (!geom || geom.length < 2) continue;
          for (let i = 0; i < geom.length - 1; i++) {
            const d = ptToSegDistM(lat, lon, geom[i].lat, geom[i].lon, geom[i + 1].lat, geom[i + 1].lon);
            if (d < bestD) { bestD = d; bestTags = w.tags; }
          }
        }
        counts[classifyOsmWaySurface(bestTags)]++;
      }
      const n = Math.max(1, sample.length);
      const totalKm = t.km || 0;
      const barSegs = [];
      const legItems = [];
      for (const m of SURFACE_META) {
        const cnt = counts[m.key];
        if (!cnt) continue;
        const pct = Math.round((cnt / n) * 100);
        const kmPart = fmtDist(totalKm * (cnt / n), 1);
        const mLbl = APP_LANG === "en" ? (m.labelEn || m.label) : m.label;
        barSegs.push(`<div style="width:${(cnt / n) * 100}%;background:${m.color};" title="${esc(mLbl)}: ${pct}% (${kmPart})"></div>`);
        legItems.push(`<span class="surf-item"><i class="surf-dot" style="background:${m.color}"></i><b>${esc(mLbl)}</b> ${pct}% (${kmPart})</span>`);
      }
      const html = `
        <div class="surf-head">
          <span>${tr(`Podloga (OSM · ${sample.length} dionica)`, `Surface (OSM · ${sample.length} segments)`)}</span>
          <strong>${fmtDist(totalKm, 1)}</strong>
        </div>
        <div class="surf-bar">${barSegs.join("")}</div>
        <div class="surf-legend">${legItems.join("")}</div>
      `;
      cacheSetBounded(surfaceCache, t.id, html, 40);
      if (selectedTrack && selectedTrack.id === t.id) {
        box.innerHTML = html;
        box.classList.add("show");
      }
    };

    function fmtMmSsHr(sec) {
      const s = Math.max(0, Math.round(sec || 0));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      if (h > 0) return `${h} h ${String(m).padStart(2, "0")} m`;
      return `${m} min ${String(s % 60).padStart(2, "0")} s`;
    }

    function renderSingleRouteHrZonesHtml(t, tel) {
      const prefs = loadHrPrefs();
      const trimp = Math.round(calcTrackTrimp(t, prefs.hrMax, prefs.hrRest, true));
      if (tel && tel.has_hr && Array.isArray(tel.hr_dist) && tel.hr_dist.length) {
        const { zonesSec, totalSec } = computeHrDistributionZones(tel.hr_dist, prefs.hrMax);
        const tot = Math.max(1, totalSec);
        const barSegs = [];
        const legItems = [];
        HR_ZONES.forEach((z, idx) => {
          const s = zonesSec[idx];
          if (s <= 0) return;
          const pct = Math.round((s / tot) * 100);
          const zName = APP_LANG === "en" ? (z.nameEn || z.name) : z.name;
          barSegs.push(`<div style="width:${(s / tot) * 100}%;background:${z.color};" title="${esc(zName)}: ${pct}% (${fmtMmSsHr(s)})"></div>`);
          legItems.push(`<span class="surf-item"><i class="surf-dot" style="background:${z.color}"></i><b>Z${idx + 1}</b> ${pct}% (${fmtMmSsHr(s)})</span>`);
        });
        return `
          <div class="surf-head">
            <span>${tr("Zone pulsa", "HR Zones")} (HRmax ${prefs.hrMax} bpm · GPX)</span>
            <strong>TRIMP ${trimp}</strong>
          </div>
          <div class="surf-bar">${barSegs.join("")}</div>
          <div class="surf-legend">${legItems.join("")}</div>
        `;
      }
      const zi = hrZoneIndex(t.hr || 0, prefs.hrMax);
      const z = HR_ZONES[zi];
      const zName = APP_LANG === "en" ? (z.nameEn || z.name) : z.name;
      return `
        <div class="surf-head">
          <span>${tr("Prosj. zona:", "Avg zone:")} <b style="color:${z.color};">${esc(zName)}</b> (${Number(t.hr)} bpm)</span>
          <strong>TRIMP ${trimp}</strong>
        </div>
        <div class="surf-bar"><div style="width:100%;background:${z.color};"></div></div>
      `;
    }

    document.getElementById("hrZonesBtn").onclick = async () => {
      if (!selectedTrack || !(selectedTrack.hr > 0)) return;
      const t = selectedTrack;
      const box = document.getElementById("hrZonesBox");
      const btn = document.getElementById("hrZonesBtn");
      const cached = hrZonesCache.get(t.id);
      if (cached) {
        box.innerHTML = renderSingleRouteHrZonesHtml(t, cached);
        box.classList.add("show");
        return;
      }
      if (!serverApiAvailable || t.local || t.c === "planned") {
        const fallback = { has_hr: false, hr_dist: [] };
        cacheSetBounded(hrZonesCache, t.id, fallback, 40);
        box.innerHTML = renderSingleRouteHrZonesHtml(t, fallback);
        box.classList.add("show");
        return;
      }
      btn.disabled = true;
      btn.textContent = "Učitavam...";
      box.innerHTML = `<div class="surf-head"><span>Čitam HR uzorke iz GPX zapisa...</span></div>`;
      box.classList.add("show");
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 10000);
        const r = await apiFetch(`/api/track-telemetry?id=${encodeURIComponent(t.id)}`, { signal: ctrl.signal });
        clearTimeout(timer);
        if (!selectedTrack || selectedTrack.id !== t.id) return;
        const j = r.ok ? await r.json() : null;
        const tel = (j && j.ok) ? { has_hr: !!j.has_hr, hr_dist: Array.isArray(j.hr_dist) ? j.hr_dist : [] } : { has_hr: false, hr_dist: [] };
        cacheSetBounded(hrZonesCache, t.id, tel, 40);
        box.innerHTML = renderSingleRouteHrZonesHtml(t, tel);
      } catch (_) {
        if (!selectedTrack || selectedTrack.id !== t.id) return;
        box.innerHTML = renderSingleRouteHrZonesHtml(t, { has_hr: false, hr_dist: [] });
      } finally {
        if (selectedTrack && selectedTrack.id === t.id) {
          btn.disabled = false;
          btn.textContent = "Zone pulsa";
        }
      }
    };

    // Statistika i analitika (puni prikaz)
    let activeTab = "summary";
    let selectedStatsYear = years.length ? years[years.length - 1] : null;
    let top10Cat = "all";
    let top10Sort = "effort";
    let sumViewType = "week";
    let sumAnchorIso = new Date().toISOString().slice(0, 10);
    let sumCatFilter = "all";
    let sumNoCommute = false;
    let sumBreakPage = 1;
    let sumActPage = 1;
    let trainingWindowDays = 180;
    let yearsActFilter = "all";
    let calActFilter = "all";
    let ytdActFilter = "all";
    let trendsActFilter = "all";
    let trainingActFilter = "all";
    let recBikeFilter = "bike";
    const HR_PREFS_KEY = "moje_rute_hr_prefs_v1";

    function isBikeFilterVal(v) {
      return v === "bike" || v === "bike_mtb" || v === "bike_gravel" || v === "bike_road" || v === "bike_ride";
    }
    function matchesActGroup(t, grp, noCommute = false) {
      if (noCommute && t.cm) return false;
      if (!grp || grp === "all") return true;
      if (grp === "bike" || grp === "foot") return CATS[t.c]?.group === grp;
      return t.c === grp;
    }
    function statsFilterLabel(v) {
      if (!v || v === "all") return tr("Sve aktivnosti", "All activities");
      if (v === "bike") return tr("Sav biciklizam", "All cycling");
      if (v === "bike_ride") return tr("Opći / Gradski biciklizam", "General / City cycling");
      if (v === "foot") return tr("Pješačenje i planinarenje", "Walking & Hiking");
      return CATS[v]?.label || v;
    }

    function buildActFilterPillsHtml(attrName, curVal) {
      const bikeActive = isBikeFilterVal(curVal);
      const subPills = bikeActive ? `
        <div class="stats-sub-pills">
          <span style="font-size:11px;color:var(--muted);margin-right:4px;">${tr("Vrsta biciklizma:", "Cycling type:")}</span>
          <button type="button" class="top10-pill ${curVal === "bike" ? "active" : ""}" ${attrName}="bike">${tr("Sav biciklizam", "All cycling")}</button>
          <button type="button" class="top10-pill ${curVal === "bike_mtb" ? "active" : ""}" ${attrName}="bike_mtb">MTB</button>
          <button type="button" class="top10-pill ${curVal === "bike_gravel" ? "active" : ""}" ${attrName}="bike_gravel">Gravel</button>
          <button type="button" class="top10-pill ${curVal === "bike_road" ? "active" : ""}" ${attrName}="bike_road">${tr("Cesta", "Road")}</button>
          <button type="button" class="top10-pill ${curVal === "bike_ride" ? "active" : ""}" ${attrName}="bike_ride">${tr("Opći / Gradski", "General / City")}</button>
        </div>` : "";
      return `
        <div>
          <div class="top10-pills">
            <button type="button" class="top10-pill ${curVal === "all" ? "active" : ""}" ${attrName}="all">${tr("Sve", "All")}</button>
            <button type="button" class="top10-pill ${bikeActive ? "active" : ""}" ${attrName}="bike">${ic("bike")} ${tr("Biciklizam (sve)", "Cycling (all)")}</button>
            <button type="button" class="top10-pill ${curVal === "hike" ? "active" : ""}" ${attrName}="hike">${ic("mountain")} ${tr("Planinarenje", "Hiking")}</button>
            <button type="button" class="top10-pill ${curVal === "walk" ? "active" : ""}" ${attrName}="walk">${ic("hike")} ${tr("Hodanje", "Walking")}</button>
          </div>
          ${subPills}
        </div>`;
    }

    // TRAINING_HELPERS_START
    const HR_ZONES = [
      { id: "z1", name: "Z1 Oporavak",     nameEn: "Z1 Recovery",     minPct: 0.00, maxPct: 0.60, color: "#64748b", lbl: "< 60%" },
      { id: "z2", name: "Z2 Aerobna baza", nameEn: "Z2 Aerobic base", minPct: 0.60, maxPct: 0.70, color: "#3b82f6", lbl: "60–70%" },
      { id: "z3", name: "Z3 Tempo",        nameEn: "Z3 Tempo",        minPct: 0.70, maxPct: 0.80, color: "#22c55e", lbl: "70–80%" },
      { id: "z4", name: "Z4 Prag",         nameEn: "Z4 Threshold",    minPct: 0.80, maxPct: 0.90, color: "#f59e0b", lbl: "80–90%" },
      { id: "z5", name: "Z5 Maksimum",     nameEn: "Z5 Maximum",      minPct: 0.90, maxPct: 9.99, color: "#ef4444", lbl: "≥ 90%" }
    ];

    function estimateDefaultHrMax(tracks) {
      const vals = (tracks || [])
        .map(t => Number(t.maxhr || 0))
        .filter(v => Number.isFinite(v) && v >= 135 && v <= 215)
        .sort((a, b) => a - b);
      if (vals.length < 3) return 188;
      return Math.round(vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))]);
    }

    function hrZoneIndex(bpm, hrMax) {
      const pct = (bpm || 0) / Math.max(120, hrMax || 188);
      if (pct < 0.60) return 0;
      if (pct < 0.70) return 1;
      if (pct < 0.80) return 2;
      if (pct < 0.90) return 3;
      return 4;
    }

    function calcTrackTrimp(t, hrMax, hrRest, includeNonHr = true, catsMap = null) {
      const durMin = Math.max(0, (Number(t.dur) || 0) / 60);
      if (durMin <= 0) return 0;
      const avgHr = Number(t.hr || 0);
      if (avgHr >= 40) {
        const span = Math.max(40, (hrMax || 188) - (hrRest || 58));
        const hrr = Math.max(0.05, Math.min(1.05, (avgHr - (hrRest || 58)) / span));
        return durMin * hrr * 0.64 * Math.exp(1.92 * hrr);
      }
      if (!includeNonHr) return 0;
      const cats = catsMap || (typeof CATS !== "undefined" ? CATS : null);
      const grp = (cats && cats[t.c]) ? cats[t.c].group : "bike";
      let estHrr = grp === "foot" ? 0.42 : (t.cm ? 0.46 : 0.58);
      const climbDens = (Number(t.ele) || 0) / Math.max(1, (Number(t.km) || 1) * 20);
      estHrr = Math.min(0.76, estHrr + 0.06 * Math.min(1, climbDens));
      return durMin * estHrr * 0.64 * Math.exp(1.92 * estHrr);
    }

    function computeHrDistributionZones(hrDist, hrMax) {
      const zonesSec = [0, 0, 0, 0, 0];
      let totalSec = 0;
      for (const pair of (hrDist || [])) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        const bpm = Number(pair[0]);
        const sec = Number(pair[1]);
        if (!Number.isFinite(bpm) || !Number.isFinite(sec) || sec <= 0) continue;
        zonesSec[hrZoneIndex(bpm, hrMax)] += sec;
        totalSec += sec;
      }
      return { zonesSec, totalSec };
    }

    function computeTrainingCurve(tracks, opts = {}) {
      const hrMax = opts.hrMax || 188;
      const hrRest = opts.hrRest || 58;
      const includeNonHr = opts.includeNonHr !== false;
      const windowDays = Math.max(30, opts.windowDays || 180);
      const catsMap = opts.catsMap || (typeof CATS !== "undefined" ? CATS : null);

      const dayMap = new Map();
      let maxTrackIso = "";
      let hrCount = 0;
      let totalCount = 0;
      const DAY_MS = 86400000;
      const parseIsoUtc = (iso) => {
        const p = String(iso || "").split("-");
        if (p.length !== 3) return NaN;
        return Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
      };
      const fmtUtcIso = (ms) => new Date(ms).toISOString().slice(0, 10);

      for (const t of (tracks || [])) {
        if (!t || !t.d) continue;
        totalCount++;
        if ((t.hr || 0) >= 40) hrCount++;
        if (!maxTrackIso || t.d > maxTrackIso) maxTrackIso = t.d;
        const tr = calcTrackTrimp(t, hrMax, hrRest, includeNonHr, catsMap);
        if (tr > 0) dayMap.set(t.d, (dayMap.get(t.d) || 0) + tr);
      }

      const endIso = opts.endIso || maxTrackIso || new Date().toISOString().slice(0, 10);
      const endMs = parseIsoUtc(endIso);
      const winStartMs = endMs - (windowDays - 1) * DAY_MS;
      const warmStartMs = winStartMs - 120 * DAY_MS;

      let ctl = 0, atl = 0;
      const days = [];
      for (let ms = warmStartMs; ms <= endMs; ms += DAY_MS) {
        const iso = fmtUtcIso(ms);
        const load = dayMap.get(iso) || 0;
        ctl = ctl + (load - ctl) / 42;
        atl = atl + (load - atl) / 7;
        const tsb = ctl - atl;
        if (ms >= winStartMs) {
          days.push({ iso, trimp: load, ctl, atl, tsb });
        }
      }
      const last = days[days.length - 1] || { ctl: 0, atl: 0, tsb: 0 };
      let weekTrimp = 0, weekCnt = 0;
      const weekStartIso = fmtUtcIso(endMs - 6 * DAY_MS);
      for (const t of (tracks || [])) {
        if (t && t.d && t.d >= weekStartIso && t.d <= endIso) {
          const tr = calcTrackTrimp(t, hrMax, hrRest, includeNonHr, catsMap);
          if (tr > 0) { weekTrimp += tr; weekCnt++; }
        }
      }
      const isEn = typeof APP_LANG !== "undefined" && APP_LANG === "en";
      let stateLabel = isEn ? "Maintenance" : "Održavanje", stateColor = "#38bdf8";
      if (last.tsb >= 5) { stateLabel = isEn ? "Fresh / Ready" : "Svjež / Spreman"; stateColor = "#34d399"; }
      else if (last.tsb < -28) { stateLabel = isEn ? "High fatigue" : "Visok umor"; stateColor = "#ef4444"; }
      else if (last.tsb < -10) { stateLabel = isEn ? "Optimal training" : "Optimalan trening"; stateColor = "#f59e0b"; }

      return {
        endIso,
        days,
        curCtl: Math.round(last.ctl),
        curAtl: Math.round(last.atl),
        curTsb: Math.round(last.tsb),
        weekTrimp: Math.round(weekTrimp),
        weekCnt,
        hrPct: totalCount ? Math.round((hrCount / totalCount) * 100) : 0,
        stateLabel,
        stateColor
      };
    }
    // TRAINING_HELPERS_END

    function loadHrPrefs() {
      const defMax = estimateDefaultHrMax(TRACKS);
      try {
        const raw = JSON.parse(localStorage.getItem(HR_PREFS_KEY) || "null");
        if (raw && typeof raw === "object") {
          const hrMax = Math.max(140, Math.min(225, parseInt(raw.hrMax, 10) || defMax));
          const hrRest = Math.max(35, Math.min(100, parseInt(raw.hrRest, 10) || 58));
          const includeNonHr = raw.includeNonHr !== false;
          return { hrMax, hrRest, includeNonHr };
        }
      } catch (_) {}
      return { hrMax: defMax, hrRest: 58, includeNonHr: true };
    }
    function saveHrPrefs(p) {
      try { localStorage.setItem(HR_PREFS_KEY, JSON.stringify(p)); } catch (_) {}
    }

    function buildPagerHtml(scope, page, totalPages, totalItems, unitLbl) {
      if (totalPages <= 1) return "";
      return `
        <div class="pager-bar" data-pager-scope="${scope}">
          <button type="button" class="mini-btn pager-btn" data-pg="${page - 1}" ${page <= 1 ? "disabled" : ""}>${ic("chev-l")} <span>${tr("Prethodna", "Previous")}</span></button>
          <span class="pager-info">${tr("Str.", "Pg.")} <b>${page}</b> / ${totalPages} <span class="hide-xs">(${totalItems} ${unitLbl})</span></span>
          <button type="button" class="mini-btn pager-btn" data-pg="${page + 1}" ${page >= totalPages ? "disabled" : ""}><span>${tr("Sljedeća", "Next")}</span> ${ic("chev-r")}</button>
        </div>`;
    }

    function calcEffortScore(t) {
      const km = t.km || 0, ele = t.ele || 0;
      return CATS[t.c] && CATS[t.c].group === "bike" ? (km + ele / 15) : (km + ele / 100);
    }

    let statsMiniMap = null;
    let activePreviewTrigger = null;
    let statsReturnCtx = null;

    function createMiniTileLayer(bmKey) {
      if (bmKey === "ghyb") return L.tileLayer(googleTileUrl("y"), { subdomains: "0123", maxZoom: 20 });
      if (bmKey === "gter") return L.tileLayer(googleTileUrl("p"), { subdomains: "0123", maxZoom: 20 });
      if (bmKey === "dark") return L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", { maxNativeZoom: 16, maxZoom: 19 });
      if (bmKey === "topo") return L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19 });
      if (bmKey === "otm") return L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { maxZoom: 17 });
      if (bmKey === "cyclosm") return L.tileLayer("https://{s}.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png", { subdomains: "abc", maxZoom: 19 });
      if (bmKey === "sat") return L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 19 });
      return L.tileLayer(googleTileUrl("m"), { subdomains: "0123", maxZoom: 20 });
    }

    function closeStatsTrackPreview() {
      if (statsMiniMap) {
        try { statsMiniMap.remove(); } catch (_) {}
        statsMiniMap = null;
      }
      const body = document.getElementById("statsBody");
      if (body) {
        body.querySelectorAll(".stats-preview-row, .stats-preview-box").forEach(el => el.remove());
      }
      if (activePreviewTrigger) {
        activePreviewTrigger.classList.remove("preview-active");
        activePreviewTrigger = null;
      }
    }

    function buildMiniEleSvg(t) {
      const ep = t.ep || [];
      if (ep.length < 2) return "";
      const mn = Math.min(...ep), mx = Math.max(...ep), span = Math.max(5, mx - mn);
      const pts = ep.map((v, i) => {
        const x = (i / (ep.length - 1)) * 400;
        const y = 40 - ((v - mn) / span) * 34;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(" ");
      const col = (CATS[t.c] && CATS[t.c].color) || "#38bdf8";
      return `
        <div class="sp-ele">
          <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);margin-bottom:2px;">
            <span>Visinski profil</span>
            <span>${Number.isFinite(t.mine) ? t.mine : Math.round(mn)}–${Number.isFinite(t.maxe) ? t.maxe : Math.round(mx)} m n.v.</span>
          </div>
          <svg viewBox="0 0 400 44" style="width:100%;height:42px;display:block;background:rgba(15,23,42,0.55);border-radius:6px;">
            <polygon points="0,44 ${pts} 400,44" fill="${col}" fill-opacity="0.22"></polygon>
            <polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2"></polyline>
          </svg>
        </div>`;
    }

    function toggleStatsTrackPreview(id, triggerEl, dayIdsCsv = "") {
      const dayIds = dayIdsCsv ? dayIdsCsv.split(",").filter(Boolean) : [];
      if (activePreviewTrigger === triggerEl && !dayIdsCsv) {
        closeStatsTrackPreview();
        return;
      }
      const switchingSameTrigger = activePreviewTrigger === triggerEl && dayIds.length > 1;
      if (switchingSameTrigger) {
        const curBox = document.getElementById("statsBody")?.querySelector(".stats-preview-box");
        if (curBox && curBox.dataset.trackId === id) {
          closeStatsTrackPreview();
          return;
        }
      }
      closeStatsTrackPreview();

      const t = trackById.get(id);
      if (!t || !triggerEl) return;

      triggerEl.classList.add("preview-active");
      activePreviewTrigger = triggerEl;

      const cat = CATS[t.c] || { label: t.c, color: "#38bdf8", group: "bike" };
      const spdTxt = t.spd
        ? (cat.group === "foot" ? fmtPace(t.km, t.dur) : fmtSpd(t.spd, 1))
        : "–";
      const wxTxt = t.wx ? `${wxIc(t.wx.ic)} ${isImperial() ? `${Math.round(Number(t.wx.t1) * 9/5 + 32)}–${Math.round(Number(t.wx.t2) * 9/5 + 32)}°F` : `${t.wx.t1}–${t.wx.t2}°C`} (${esc(t.wx.txt)})` : "";

      let daySwitcher = "";
      if (dayIds.length > 1) {
        daySwitcher = `<div class="sp-day-pills">${dayIds.map(did => {
          const dt = trackById.get(did);
          if (!dt) return "";
          return `<button type="button" class="top10-pill ${did === id ? "active" : ""}" data-day-pick="${esc(did)}">${esc(dt.n)} (${fmtDist(dt.km || 0, 1)})</button>`;
        }).join("")}</div>`;
      }

      const box = document.createElement("div");
      box.className = "stats-preview-box";
      box.dataset.trackId = t.id;
      box.innerHTML = `
        ${daySwitcher}
        <div class="sp-head">
          <div>
            <div class="sp-title"><span class="swatch" style="background:${cat.color}"></span><span>${esc(t.n)}</span></div>
            <div class="sp-sub">${esc(t.d)} ${tr("u", "at")} ${esc(t.t)} · ${esc(cat.label)}${t.g ? ` · ${esc(t.g)}` : ""}</div>
          </div>
          <div class="sp-actions">
            <button type="button" class="mini-btn" style="flex:0 0 auto;white-space:nowrap;padding:4px 10px;border-color:var(--accent);color:var(--accent);" data-open-map="${esc(t.id)}">${ic("map")} ${tr("Velika karta", "Full map")}</button>
            <button type="button" class="mini-btn" style="flex:0 0 auto;padding:4px 8px;" data-close-preview="1" aria-label="${tr("Zatvori pregled", "Close preview")}">✕</button>
          </div>
        </div>
        <div class="sp-chips">
          <span class="sp-chip">${ic("ruler")} <b>${fmtDist(t.km || 0, 2)}</b></span>
          <span class="sp-chip">${ic("mountain")} <b>${fmtEle(t.ele || 0, true)}</b></span>
          <span class="sp-chip">${ic("clock")} <b>${fmtDur(t.dur)}</b></span>
          <span class="sp-chip">${ic("gauge")} <b>${spdTxt}</b></span>
          ${t.hr ? `<span class="sp-chip">${ic("heart")} <b>${Number(t.hr)}</b> bpm</span>` : ""}
          ${wxTxt ? `<span class="sp-chip">${wxTxt}</span>` : ""}
        </div>
        <div class="sp-map"></div>
        ${buildMiniEleSvg(t)}
        ${t.desc ? `<div class="sp-desc">${esc(t.desc)}</div>` : ""}`;

      if (triggerEl.tagName === "TR") {
        const tr = document.createElement("tr");
        tr.className = "stats-preview-row";
        const td = document.createElement("td");
        td.colSpan = Math.max(1, triggerEl.children.length || 8);
        td.appendChild(box);
        tr.appendChild(td);
        triggerEl.after(tr);
      } else if (triggerEl.classList.contains("sk-card")) {
        box.style.gridColumn = "1 / -1";
        triggerEl.after(box);
      } else {
        const calWrap = triggerEl.closest(".cal-wrap");
        if (calWrap) calWrap.after(box);
        else triggerEl.after(box);
      }

      const mapEl = box.querySelector(".sp-map");
      if (mapEl && typeof L !== "undefined") {
        const bmKey = (document.getElementById("basemapSel") && document.getElementById("basemapSel").value) || "gmap";
        statsMiniMap = L.map(mapEl, { zoomControl: true, attributionControl: false, scrollWheelZoom: false });
        createMiniTileLayer(bmKey).addTo(statsMiniMap);
        const segs = getSegments(t);
        const allPts = [];
        segs.forEach(seg => {
          if (seg && seg.length > 1) {
            L.polyline(seg, { color: cat.color, weight: 3.5, opacity: 0.95 }).addTo(statsMiniMap);
            allPts.push(...seg);
          }
        });
        if (allPts.length) {
          L.circleMarker(allPts[0], { radius: 5, color: "#fff", weight: 1.5, fillColor: "#22c55e", fillOpacity: 1 }).addTo(statsMiniMap);
          L.circleMarker(allPts[allPts.length - 1], { radius: 5, color: "#fff", weight: 1.5, fillColor: "#ef4444", fillOpacity: 1 }).addTo(statsMiniMap);
          statsMiniMap.fitBounds(L.latLngBounds(allPts), { padding: [18, 18], maxZoom: 16 });
        }
        setTimeout(() => { if (statsMiniMap) statsMiniMap.invalidateSize(); }, 60);
      }

      box.querySelector("[data-close-preview]").onclick = () => closeStatsTrackPreview();
      box.querySelector("[data-open-map]").onclick = () => jumpToTrack(t.id, true);
      box.querySelectorAll("[data-day-pick]").forEach(btn => {
        btn.onclick = () => toggleStatsTrackPreview(btn.dataset.dayPick, triggerEl, dayIdsCsv);
      });
      box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function jumpToTrack(id, saveReturn = false) {
      const sv = document.getElementById("statsView");
      if (saveReturn) {
        statsReturnCtx = { tab: activeTab, scrollTop: sv ? sv.scrollTop : 0 };
        document.getElementById("backToStatsBtn").classList.add("open");
      } else {
        statsReturnCtx = null;
        document.getElementById("backToStatsBtn").classList.remove("open");
      }
      closeStatsTrackPreview();
      const t = trackById.get(id);
      if (t) {
        setAppView("map", { mode: "completed" });
        if (viewMode !== "completed") setViewMode("completed");
        yFrom.value = years[0]; yTo.value = years[years.length-1];
        applyFilters(false);
        selectTrack(t, true);
      }
    }

    function fmtIsoDateHr(iso) {
      if (!iso) return "";
      const [yy, mm, dd] = iso.split("-").map(Number);
      const ms = getMonthsShort();
      if (APP_LANG === "en") return `${ms[(mm || 1) - 1]} ${dd}, ${yy}`;
      return `${dd}. ${ms[(mm || 1) - 1].toLowerCase()} ${yy}.`;
    }

    function computeSummaryPeriod() {
      const anchor = new Date((sumAnchorIso || new Date().toISOString().slice(0, 10)) + "T00:00:00Z");
      const pad2 = (n) => String(n).padStart(2, "0");
      const toIso = (d) => `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
      const wdNames = APP_LANG === "en"
        ? ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
        : ["Ponedjeljak", "Utorak", "Srijeda", "Četvrtak", "Petak", "Subota", "Nedjelja"];
      const mFull = getMonthsFull();

      let startIso = "2000-01-01", endIso = "2099-12-31", rangeLabel = tr("Sve zabilježene aktivnosti", "All recorded activities");
      let buckets = [];

      if (sumViewType === "week") {
        const shift = (anchor.getUTCDay() + 6) % 7;
        const mon = new Date(anchor.getTime() - shift * 86400000);
        const sun = new Date(mon.getTime() + 6 * 86400000);
        startIso = toIso(mon); endIso = toIso(sun);
        rangeLabel = `${fmtIsoDateHr(startIso)} – ${fmtIsoDateHr(endIso)}`;
        for (let i = 0; i < 7; i++) {
          const d = new Date(mon.getTime() + i * 86400000);
          buckets.push({ key: toIso(d), label: wdNames[i], km: 0, dur: 0, ele: 0, cal: 0, cnt: 0, firstId: null, ids: [] });
        }
      } else if (sumViewType === "month") {
        const yy = anchor.getUTCFullYear(), mm = anchor.getUTCMonth();
        const daysInM = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
        startIso = `${yy}-${pad2(mm + 1)}-01`;
        endIso = `${yy}-${pad2(mm + 1)}-${pad2(daysInM)}`;
        rangeLabel = APP_LANG === "en" ? `${mFull[mm]} ${yy}` : `${mFull[mm]} ${yy}.`;
        const ms = getMonthsShort();
        for (let d = 1; d <= daysInM; d++) {
          const k = `${yy}-${pad2(mm + 1)}-${pad2(d)}`;
          const lbl = APP_LANG === "en" ? `${ms[mm]} ${d}` : `${d}. ${ms[mm].toLowerCase()}`;
          buckets.push({ key: k, label: lbl, km: 0, dur: 0, ele: 0, cal: 0, cnt: 0, firstId: null, ids: [] });
        }
      } else if (sumViewType === "year") {
        const yy = anchor.getUTCFullYear();
        startIso = `${yy}-01-01`; endIso = `${yy}-12-31`;
        rangeLabel = APP_LANG === "en" ? `Year ${yy}` : `Godina ${yy}.`;
        for (let m = 0; m < 12; m++) {
          const k = `${yy}-${pad2(m + 1)}`;
          buckets.push({ key: k, label: mFull[m], km: 0, dur: 0, ele: 0, cal: 0, cnt: 0, firstId: null, ids: [] });
        }
      } else {
        const allYrs = Array.from(new Set(TRACKS.map(t => t.y))).filter(Boolean).sort((a, b) => a - b);
        const minY = allYrs[0] || new Date().getFullYear(), maxY = allYrs[allYrs.length - 1] || minY;
        startIso = `${minY}-01-01`; endIso = `${maxY}-12-31`;
        rangeLabel = APP_LANG === "en" ? `${minY} – ${maxY} (All-time)` : `${minY}. – ${maxY}. (Sveukupno)`;
        allYrs.forEach(y => {
          buckets.push({ key: String(y), label: APP_LANG === "en" ? String(y) : `${y}.`, km: 0, dur: 0, ele: 0, cal: 0, cnt: 0, firstId: null, ids: [] });
        });
      }

      const periodTracks = TRACKS.filter(t => {
        if (!t.d || t.d < startIso || t.d > endIso) return false;
        return matchesActGroup(t, sumCatFilter, sumNoCommute);
      });

      const bMap = new Map(buckets.map(b => [b.key, b]));
      const byType = {};
      COMPLETED_CAT_KEYS.forEach(k => { byType[k] = { c: k, km: 0, dur: 0, ele: 0, cal: 0, cnt: 0 }; });

      let totKm = 0, totDur = 0, totEle = 0, totCal = 0;
      periodTracks.forEach(t => {
        totKm += t.km || 0; totDur += t.dur || 0; totEle += t.ele || 0; totCal += t.cal || 0;
        const bKey = (sumViewType === "week" || sumViewType === "month") ? t.d : (sumViewType === "year" ? t.d.slice(0, 7) : String(t.y));
        const bk = bMap.get(bKey);
        if (bk) {
          bk.km += t.km || 0; bk.dur += t.dur || 0; bk.ele += t.ele || 0; bk.cal += t.cal || 0; bk.cnt++;
          if (!bk.firstId) bk.firstId = t.id;
          bk.ids.push(t.id);
        }
        const bt = byType[t.c];
        if (bt) { bt.km += t.km || 0; bt.dur += t.dur || 0; bt.ele += t.ele || 0; bt.cal += t.cal || 0; bt.cnt++; }
      });

      return { startIso, endIso, rangeLabel, periodTracks, buckets, byType, totKm, totDur, totEle, totCal };
    }

    function shiftSumAnchor(dir) {
      const d = new Date((sumAnchorIso || new Date().toISOString().slice(0, 10)) + "T00:00:00Z");
      if (sumViewType === "week") d.setUTCDate(d.getUTCDate() + dir * 7);
      else if (sumViewType === "month") d.setUTCMonth(d.getUTCMonth() + dir);
      else if (sumViewType === "year") d.setUTCFullYear(d.getUTCFullYear() + dir);
      sumAnchorIso = d.toISOString().slice(0, 10);
      sumBreakPage = 1;
      sumActPage = 1;
      renderStatsBody();
    }

    function renderStatsBody() {
      closeStatsTrackPreview();
      const body = document.getElementById("statsBody");
      const totalBikeKm = TRACKS.filter(t => CATS[t.c].group === "bike").reduce((s, t) => s + t.km, 0);
      const totalFootKm = TRACKS.filter(t => CATS[t.c].group === "foot").reduce((s, t) => s + t.km, 0);
      const totalEle = TRACKS.reduce((s, t) => s + (t.ele || 0), 0);
      const totalHrs = TRACKS.reduce((s, t) => s + (t.dur || 0), 0) / 3600;

      const dr = computeTracksDateRange(TRACKS);
      document.getElementById("statsSub").textContent = TRACKS.length
        ? tr(`Razdoblje ${dr.min_date} – ${dr.max_date} · Ukupno ${TRACKS.length} GPS aktivnosti`, `Period ${dr.min_date} – ${dr.max_date} · Total ${TRACKS.length} GPS activities`)
        : tr("Nema učitanih ruta", "No routes loaded");

      if (!TRACKS.length) {
        body.innerHTML = `<div class="e-card" style="padding:26px;text-align:center;color:var(--muted);font-size:13.5px;display:flex;flex-direction:column;align-items:center;gap:10px;">
          <strong style="color:var(--text);font-size:15px;">${tr("Još nemaš ruta za statistiku", "No routes for statistics yet")}</strong>
          <span>${tr("Učitaj svoje GPX, FIT, TCX ili ZIP datoteke u Pregledu kako bi se prikazali grafikoni, rekordi i trening opterećenje.", "Upload your GPX, FIT, TCX or ZIP files in Overview to see charts, records and training load.")}</span>
          <button type="button" id="statsEmptyUploadBtn" class="pill-btn brand">${tr("Učitaj GPX / FIT / TCX / ZIP", "Upload GPX / FIT / TCX / ZIP")}</button>
        </div>`;
        const sb = document.getElementById("statsEmptyUploadBtn");
        if (sb) sb.onclick = () => openUploadModal();
        return;
      }

      if (activeTab === "ytd") activeTab = "records";
      if (activeTab === "summary") {
        const sp = computeSummaryPeriod();
        const typeRows = Object.values(sp.byType).filter(r => r.cnt > 0);
        const navDisabled = sumViewType === "lifetime" ? "disabled" : "";
        const BR_PER_PAGE = 12;
        const brTotalPages = Math.max(1, Math.ceil(sp.buckets.length / BR_PER_PAGE));
        sumBreakPage = Math.min(Math.max(1, sumBreakPage), brTotalPages);
        const brSlice = sp.buckets.slice((sumBreakPage - 1) * BR_PER_PAGE, sumBreakPage * BR_PER_PAGE);

        const ACT_PER_PAGE = 6;
        const actTotalPages = Math.max(1, Math.ceil(sp.periodTracks.length / ACT_PER_PAGE));
        sumActPage = Math.min(Math.max(1, sumActPage), actTotalPages);
        const actSlice = sp.periodTracks.slice((sumActPage - 1) * ACT_PER_PAGE, sumActPage * ACT_PER_PAGE);

        body.innerHTML = `
          <div class="e-card sum-ctrl-card">
            <div class="sum-ctrl-bar">
              <div class="sum-seg-4" id="sumViewTabs">
                <button class="seg-btn ${sumViewType === "week" ? "active" : ""}" data-sv="week">${tr("Tjedan", "Week")}</button>
                <button class="seg-btn ${sumViewType === "month" ? "active" : ""}" data-sv="month">${tr("Mjesec", "Month")}</button>
                <button class="seg-btn ${sumViewType === "year" ? "active" : ""}" data-sv="year">${tr("Godina", "Year")}</button>
                <button class="seg-btn ${sumViewType === "lifetime" ? "active" : ""}" data-sv="lifetime">${tr("Sveukupno", "All-time")}</button>
              </div>
              <div class="sum-ctrl-right">
                <select id="sumCatSel" aria-label="${tr("Tip aktivnosti", "Activity type")}" style="width:auto;min-width:175px;padding:6px 10px;">
                  <option value="all" ${sumCatFilter === "all" ? "selected" : ""}>${tr("Sve aktivnosti", "All activities")}</option>
                  <option value="bike" ${sumCatFilter === "bike" ? "selected" : ""}>${tr("Biciklizam (sve)", "Cycling (all)")}</option>
                  <optgroup label="${tr("Vrste biciklizma", "Cycling types")}">
                    <option value="bike_mtb" ${sumCatFilter === "bike_mtb" ? "selected" : ""}>MTB</option>
                    <option value="bike_gravel" ${sumCatFilter === "bike_gravel" ? "selected" : ""}>Gravel</option>
                    <option value="bike_road" ${sumCatFilter === "bike_road" ? "selected" : ""}>${tr("Cesta", "Road")}</option>
                    <option value="bike_ride" ${sumCatFilter === "bike_ride" ? "selected" : ""}>${tr("Opći / Gradski", "General / City")}</option>
                  </optgroup>
                  <optgroup label="${tr("Na nogama", "On foot")}">
                    <option value="hike" ${sumCatFilter === "hike" ? "selected" : ""}>${tr("Planinarenje", "Hiking")}</option>
                    <option value="walk" ${sumCatFilter === "walk" ? "selected" : ""}>${tr("Hodanje", "Walking")}</option>
                  </optgroup>
                </select>
                <label style="display:inline-flex;align-items:center;gap:5px;font-size:12px;color:var(--muted);cursor:pointer;white-space:nowrap;">
                  <input type="checkbox" id="sumNoCommuteChk" ${sumNoCommute ? "checked" : ""} />
                  <span>${tr("Bez commutinga", "No commutes")}</span>
                </label>
                <span class="sum-range-pill">${esc(sp.rangeLabel)}</span>
                <div class="sum-nav-grp">
                  <button id="sumPrevBtn" class="pill-btn" style="padding:6px 9px;" ${navDisabled} title="${tr("Prethodno razdoblje", "Previous period")}">${ic("chev-l")}</button>
                  <input id="sumDateInput" class="input feed-date-inp" type="date" value="${esc(sumAnchorIso)}" style="width:138px;" ${navDisabled} />
                  <button id="sumNextBtn" class="pill-btn" style="padding:6px 9px;" ${navDisabled} title="${tr("Sljedeće razdoblje", "Next period")}">${ic("chev-r")}</button>
                </div>
              </div>
            </div>
          </div>

          <div class="sum-kpi-row">
            <div class="sum-kpi-card"><div class="sum-kpi-lbl">${tr("Udaljenost", "Distance")}</div><div class="sum-kpi-val" style="color:var(--m-dist);">${distVal(sp.totKm).toFixed(2)}<span class="fm-unit">${distUnit()}</span></div></div>
            <div class="sum-kpi-card"><div class="sum-kpi-lbl">${tr("Trajanje", "Duration")}</div><div class="sum-kpi-val">${fmtDur(sp.totDur)}</div></div>
            <div class="sum-kpi-card"><div class="sum-kpi-lbl">${tr("Uspon", "Elevation")}</div><div class="sum-kpi-val" style="color:var(--m-ele);">${fmtNum(eleVal(sp.totEle))}<span class="fm-unit">${eleUnit()}</span></div></div>
            <div class="sum-kpi-card"><div class="sum-kpi-lbl">${tr("Kalorije", "Calories")}</div><div class="sum-kpi-val" style="color:var(--m-cal);">${fmtNum(Math.round(sp.totCal))}<span class="fm-unit">kcal</span></div></div>
            <div class="sum-kpi-card"><div class="sum-kpi-lbl">${tr("Aktivnosti", "Activities")}</div><div class="sum-kpi-val">${sp.periodTracks.length}</div></div>
          </div>

          <div class="sum-split-grid">
            <div class="e-card" style="padding:12px;">
              <div class="e-card-title" style="margin-bottom:8px;"><span>${tr("Dinamika", "Breakdown")} (${sumViewType === "week" ? tr("po danima", "by day") : sumViewType === "month" ? tr("po danima u mjesecu", "by day of month") : sumViewType === "year" ? tr("po mjesecima", "by month") : tr("po godinama", "by year")})</span></div>
              <div class="tbl-wrap" style="max-height:none;overflow:visible;">
                <table class="stbl sum-tbl">
                  <thead><tr><th>${tr("Razdoblje", "Period")}</th><th>${tr("Udaljenost", "Distance")}</th><th>${tr("Trajanje", "Duration")}</th><th>${tr("Uspon", "Elevation")}</th><th class="sum-hide-sm">${tr("Kalorije", "Calories")}</th><th>${tr("Akt.", "Act.")}</th></tr></thead>
                  <tbody>
                    ${brSlice.map(b => b.cnt > 0
                      ? `<tr class="sum-has" data-jump="${esc(b.firstId)}" data-day-ids="${esc(b.ids.join(","))}"><td><b>${esc(b.label)}</b></td><td style="color:var(--m-dist);font-weight:600;">${fmtDist(b.km)}</td><td>${fmtDur(b.dur)}</td><td style="color:var(--m-ele);">${fmtEle(b.ele)}</td><td class="sum-hide-sm" style="color:var(--m-cal);">${fmtNum(Math.round(b.cal))} kcal</td><td><b>${b.cnt}</b></td></tr>`
                      : `<tr class="sum-empty"><td>${esc(b.label)}</td><td>${fmtDist(0)}</td><td>0m</td><td>${fmtEle(0)}</td><td class="sum-hide-sm">0 kcal</td><td>0</td></tr>`
                    ).join("")}
                  </tbody>
                </table>
              </div>
              ${buildPagerHtml("break", sumBreakPage, brTotalPages, sp.buckets.length, tr("stavki", "items"))}
            </div>

            <div class="sum-right-col">
              <div class="e-card" style="padding:12px;">
                <div class="e-card-title" style="margin-bottom:8px;"><span>${tr("Po tipu aktivnosti", "By activity type")}</span></div>
                ${typeRows.length ? (() => {
                  const bikeSubKeys = ["bike_mtb", "bike_gravel", "bike_road", "bike_ride"];
                  const bikeSubRows = bikeSubKeys.map(k => sp.byType[k]).filter(r => r && r.cnt > 0);
                  const bikeTot = bikeSubRows.reduce((a, r) => ({ cnt: a.cnt + r.cnt, km: a.km + r.km, dur: a.dur + r.dur, ele: a.ele + r.ele }), { cnt: 0, km: 0, dur: 0, ele: 0 });
                  const hikeRow = sp.byType.hike && sp.byType.hike.cnt > 0 ? sp.byType.hike : null;
                  const walkRow = sp.byType.walk && sp.byType.walk.cnt > 0 ? sp.byType.walk : null;
                  return `
                  <div class="tbl-wrap" style="max-height:none;overflow:visible;">
                    <table class="stbl sum-tbl">
                      <thead><tr><th>${tr("Tip", "Type")}</th><th>${tr("Udaljenost", "Distance")}</th><th>${tr("Trajanje", "Duration")}</th><th>${tr("Uspon", "Elevation")}</th><th>${tr("Akt.", "Act.")}</th></tr></thead>
                      <tbody>
                        ${bikeTot.cnt ? `
                          <tr class="sum-grp-row"><td><span style="display:inline-flex;align-items:center;gap:6px;">${ic("bike")} ${tr("Biciklizam (ukupno)", "Cycling (total)")}</span></td><td style="color:var(--m-dist);">${fmtDist(bikeTot.km)}</td><td>${fmtDur(bikeTot.dur)}</td><td style="color:var(--m-ele);">${fmtEle(bikeTot.ele)}</td><td><b>${bikeTot.cnt}</b></td></tr>
                          ${bikeSubRows.map(r => `<tr class="sum-sub-row"><td><span class="sport-pill ${esc(r.c)}">${esc(r.c === "bike_ride" ? tr("Opći / Gradski", "General / City") : CATS[r.c].label)}</span></td><td style="color:var(--m-dist);font-weight:600;">${fmtDist(r.km)}</td><td>${fmtDur(r.dur)}</td><td style="color:var(--m-ele);">${fmtEle(r.ele)}</td><td><b>${r.cnt}</b></td></tr>`).join("")}
                        ` : ""}
                        ${hikeRow ? `<tr class="sum-grp-row"><td><span class="sport-pill hike">${ic("mountain")} ${esc(CATS.hike.label)}</span></td><td style="color:var(--m-dist);">${fmtDist(hikeRow.km)}</td><td>${fmtDur(hikeRow.dur)}</td><td style="color:var(--m-ele);">${fmtEle(hikeRow.ele)}</td><td><b>${hikeRow.cnt}</b></td></tr>` : ""}
                        ${walkRow ? `<tr class="sum-grp-row"><td><span class="sport-pill walk">${ic("hike")} ${esc(CATS.walk.label)}</span></td><td style="color:var(--m-dist);">${fmtDist(walkRow.km)}</td><td>${fmtDur(walkRow.dur)}</td><td style="color:var(--m-ele);">${fmtEle(walkRow.ele)}</td><td><b>${walkRow.cnt}</b></td></tr>` : ""}
                      </tbody>
                    </table>
                  </div>`;
                })() : `<div style="font-size:13px;color:var(--muted);">${tr("Nema aktivnosti u odabranom razdoblju.", "No activities in the selected period.")}</div>`}
              </div>

              ${sp.periodTracks.length ? `
              <div class="e-card" style="padding:12px;">
                <div class="e-card-title" style="margin-bottom:8px;"><span>${tr("Aktivnosti u razdoblju", "Activities in period")} (${sp.periodTracks.length})</span></div>
                <div class="tbl-wrap" style="max-height:none;overflow:visible;">
                  <table class="stbl sum-tbl">
                    <thead><tr><th>${tr("Naziv", "Name")}</th><th>${tr("Datum", "Date")}</th><th>${tr("Udaljenost", "Distance")}</th><th class="sum-hide-sm">${tr("Trajanje", "Duration")}</th><th>${tr("Uspon", "Elevation")}</th></tr></thead>
                    <tbody>
                      ${actSlice.map(t => `<tr class="yr-row" data-jump="${esc(t.id)}"><td><b>${esc(t.n)}</b></td><td style="white-space:nowrap;">${esc(t.d)}</td><td style="color:var(--m-dist);font-weight:600;white-space:nowrap;">${fmtDist(t.km || 0)}</td><td class="sum-hide-sm" style="white-space:nowrap;">${fmtDur(t.dur)}</td><td style="color:var(--m-ele);white-space:nowrap;">${fmtEle(t.ele || 0, true)}</td></tr>`).join("")}
                    </tbody>
                  </table>
                </div>
                ${buildPagerHtml("act", sumActPage, actTotalPages, sp.periodTracks.length, "akt.")}
              </div>` : ""}
            </div>
          </div>
        `;

        body.querySelectorAll("#sumViewTabs [data-sv]").forEach(btn => {
          btn.onclick = () => { sumViewType = btn.dataset.sv; sumBreakPage = 1; sumActPage = 1; renderStatsBody(); };
        });
        document.getElementById("sumCatSel").onchange = (e) => { sumCatFilter = e.target.value; sumBreakPage = 1; sumActPage = 1; renderStatsBody(); };
        const sumNc = document.getElementById("sumNoCommuteChk");
        if (sumNc) sumNc.onchange = (e) => { sumNoCommute = !!e.target.checked; sumBreakPage = 1; sumActPage = 1; renderStatsBody(); };
        document.getElementById("sumPrevBtn").onclick = () => shiftSumAnchor(-1);
        document.getElementById("sumNextBtn").onclick = () => shiftSumAnchor(1);
        document.getElementById("sumDateInput").onchange = (e) => { if (e.target.value) { sumAnchorIso = e.target.value; sumBreakPage = 1; sumActPage = 1; renderStatsBody(); } };
        body.querySelectorAll("[data-pager-scope] [data-pg]").forEach(btn => {
          btn.onclick = () => {
            const scope = btn.closest("[data-pager-scope]").dataset.pagerScope;
            const pg = parseInt(btn.dataset.pg, 10);
            if (!Number.isFinite(pg)) return;
            if (scope === "break") sumBreakPage = pg;
            else if (scope === "act") sumActPage = pg;
            renderStatsBody();
          };
        });
        body.querySelectorAll("[data-jump]").forEach(el => {
          el.onclick = () => toggleStatsTrackPreview(el.dataset.jump, el, el.dataset.dayIds || "");
        });
      }

      else if (activeTab === "years") {
        const yrTracks = TRACKS.filter(t => matchesActGroup(t, yearsActFilter));
        const totalHikeKm = TRACKS.filter(t => t.c === "hike").reduce((s, t) => s + t.km, 0);
        const totalWalkKm = TRACKS.filter(t => t.c === "walk").reduce((s, t) => s + t.km, 0);
        const byYear = {};
        yrTracks.forEach(t => {
          if (!byYear[t.y]) byYear[t.y] = { y: t.y, bc:0, bkm:0, hc:0, hkm:0, wc:0, wkm:0, ele:0, dur:0, maxT:null };
          const Y = byYear[t.y];
          if (CATS[t.c].group === "bike") { Y.bc++; Y.bkm += t.km; }
          else if (t.c === "hike") { Y.hc++; Y.hkm += t.km; }
          else { Y.wc++; Y.wkm += t.km; }
          Y.ele += (t.ele || 0); Y.dur += (t.dur || 0);
          if (!Y.maxT || t.km > Y.maxT.km) Y.maxT = t;
        });
        const yRows = Object.values(byYear).sort((a,b) => a.y - b.y);
        if (yRows.length && !yRows.some(r => r.y === selectedStatsYear)) {
          selectedStatsYear = yRows[yRows.length - 1].y;
        }
        const maxYearKm = Math.max(1, ...yRows.map(r => r.bkm + r.hkm + r.wkm));

        const mRows = Array.from({ length: 12 }, (_, idx) => ({ m: idx + 1, bc:0, bkm:0, hc:0, hkm:0, wc:0, wkm:0, ele:0, dur:0 }));
        yrTracks.filter(t => t.y === selectedStatsYear).forEach(t => {
          const M = mRows[t.m - 1];
          if (CATS[t.c].group === "bike") { M.bc++; M.bkm += t.km; }
          else if (t.c === "hike") { M.hc++; M.hkm += t.km; }
          else { M.wc++; M.wkm += t.km; }
          M.ele += (t.ele || 0); M.dur += (t.dur || 0);
        });
        const maxMonthKm = Math.max(1, ...mRows.map(r => r.bkm + r.hkm + r.wkm));
        const filtKm = yrTracks.reduce((s, t) => s + t.km, 0);
        const filtEle = yrTracks.reduce((s, t) => s + (t.ele || 0), 0);
        const filtHrs = yrTracks.reduce((s, t) => s + (t.dur || 0), 0) / 3600;
        const yrFilterLbl = statsFilterLabel(yearsActFilter);
        const ms = getMonthsShort();
        const bikeFiltered = isBikeFilterVal(yearsActFilter);
        const legendHtml = `<span><span class="stats-legend-dot" style="background:#38bdf8;"></span>${tr("Biciklizam", "Cycling")}<span class="stats-legend-dot" style="background:#ea580c;"></span>${tr("Planinarenje", "Hiking")}<span class="stats-legend-dot" style="background:#059669;"></span>${tr("Hodanje", "Walking")}</span>`;

        body.innerHTML = `
          <div class="stats-kpi">
            <div class="sk-card clickable ${bikeFiltered ? "filter-bike" : ""}" data-yfilter="bike" title="${tr("Klikni za filtriranje svih biciklističkih aktivnosti", "Click to filter all cycling activities")}">
              ${bikeFiltered ? `<span class="sk-filter-tag">${ic("check")} ${tr("Filtrirano", "Filtered")}</span>` : ""}
              <b>${fmtNum(Math.round(distVal(totalBikeKm)))} ${distUnit()}</b>
              <span>${ic("bike")} ${tr("Biciklizam (sve)", "Cycling (all)")} (${TRACKS.filter(t=>CATS[t.c].group==="bike").length})</span>
            </div>
            <div class="sk-card clickable ${yearsActFilter === "hike" ? "filter-hike" : ""}" data-yfilter="hike" title="${tr("Klikni za filtriranje samo planinarenja", "Click to filter hiking only")}">
              ${yearsActFilter === "hike" ? `<span class="sk-filter-tag">${ic("check")} ${tr("Filtrirano", "Filtered")}</span>` : ""}
              <b style="color:#fb923c;">${fmtNum(Math.round(distVal(totalHikeKm)))} ${distUnit()}</b>
              <span>${ic("mountain")} ${tr("Planinarenje", "Hiking")} (${TRACKS.filter(t=>t.c==="hike").length})</span>
            </div>
            <div class="sk-card clickable ${yearsActFilter === "walk" ? "filter-walk" : ""}" data-yfilter="walk" title="${tr("Klikni za filtriranje samo hodanja i šetnji", "Click to filter walking only")}">
              ${yearsActFilter === "walk" ? `<span class="sk-filter-tag">${ic("check")} ${tr("Filtrirano", "Filtered")}</span>` : ""}
              <b style="color:#34d399;">${fmtNum(Math.round(distVal(totalWalkKm)))} ${distUnit()}</b>
              <span>${ic("hike")} ${tr("Hodanje", "Walking")} (${TRACKS.filter(t=>t.c==="walk").length})</span>
            </div>
            <div class="sk-card ${yearsActFilter !== "all" ? "clickable" : ""}" data-yfilter="all" title="${yearsActFilter !== "all" ? tr("Klikni za poništavanje filtera", "Click to clear filter") : ""}">
              <b style="color:var(--text);">${fmtNum(Math.round(distVal(filtKm)))} ${distUnit()}</b>
              <span>${yearsActFilter === "all" ? tr("Sveukupno", "All-time") : `${tr("Filtrirano", "Filtered")} (${yrTracks.length}) · ${tr("klikni za reset", "click to reset")}`} · +${fmtNum(eleVal(filtEle))} ${eleUnit()} · ${Math.round(filtHrs)} ${tr("h", "hrs")}</span>
            </div>
          </div>
          ${bikeFiltered ? `
          <div class="stats-sub-pills" style="margin-bottom:4px;">
            <span style="font-size:11px;color:var(--muted);margin-right:4px;">${tr("Vrsta biciklizma:", "Cycling type:")}</span>
            <button type="button" class="top10-pill ${yearsActFilter === "bike" ? "active" : ""}" data-ysub="bike">${tr("Sav biciklizam", "All cycling")}</button>
            <button type="button" class="top10-pill ${yearsActFilter === "bike_mtb" ? "active" : ""}" data-ysub="bike_mtb">MTB</button>
            <button type="button" class="top10-pill ${yearsActFilter === "bike_gravel" ? "active" : ""}" data-ysub="bike_gravel">Gravel</button>
            <button type="button" class="top10-pill ${yearsActFilter === "bike_road" ? "active" : ""}" data-ysub="bike_road">${tr("Cesta", "Road")}</button>
            <button type="button" class="top10-pill ${yearsActFilter === "bike_ride" ? "active" : ""}" data-ysub="bike_ride">${tr("Opći / Gradski", "General / City")}</button>
          </div>` : ""}
          <div class="e-card">
            <div class="sec-title"><span>${tr("Kilometri po godinama", "Distance by year")} · ${yrFilterLbl} (${tr("klikni godinu za mjesečni detalj", "click a year for monthly detail")})</span>${legendHtml}</div>
            <div class="bars-wrap">
              ${yRows.map(r => {
                const bH = Math.round((r.bkm / maxYearKm) * 115);
                const hH = Math.round((r.hkm / maxYearKm) * 115);
                const wH = Math.round((r.wkm / maxYearKm) * 115);
                return `
                  <div class="bar-col ${r.y === selectedStatsYear ? "active" : ""}" data-yr="${r.y}">
                    <div class="bar-top">${Math.round(distVal(r.bkm + r.hkm + r.wkm))}</div>
                    <div class="bar-stack"><div class="bar-seg-bike" style="height:${bH}px"></div><div class="bar-seg-hike" style="height:${hH}px"></div><div class="bar-seg-walk" style="height:${wH}px"></div></div>
                    <div class="bar-lbl">${r.y}</div>
                  </div>`;
              }).join("")}
            </div>
          </div>
          <div class="e-card">
            <div class="sec-title"><span>${APP_LANG === "en" ? `Monthly breakdown for ${selectedStatsYear}` : `Mjesečni pregled za ${selectedStatsYear}. godinu`} · ${yrFilterLbl}</span><button class="mini-btn" style="flex:0 0 auto;white-space:nowrap;padding:4px 12px;" id="filterYearBtn">${APP_LANG === "en" ? `Show ${selectedStatsYear} on map` : `Prikaži ${selectedStatsYear}. na karti`}</button></div>
            <div class="bars-wrap" style="height:125px;">
              ${mRows.map(r => {
                const bH = Math.round((r.bkm / maxMonthKm) * 82), hH = Math.round((r.hkm / maxMonthKm) * 82), wH = Math.round((r.wkm / maxMonthKm) * 82);
                const totM = r.bkm + r.hkm + r.wkm;
                return `<div class="bar-col"><div class="bar-top">${totM>0?Math.round(distVal(totM)):""}</div><div class="bar-stack"><div class="bar-seg-bike" style="height:${bH}px"></div><div class="bar-seg-hike" style="height:${hH}px"></div><div class="bar-seg-walk" style="height:${wH}px"></div></div><div class="bar-lbl">${ms[r.m-1]}</div></div>`;
              }).join("")}
            </div>
            <div class="tbl-wrap" style="margin-top:10px;max-height:190px;">
              <table class="stbl">
                <thead><tr><th>${tr("Mjesec", "Month")}</th><th>${tr("Bicikl", "Bike")}</th><th>${tr("Bicikl", "Bike")} ${distUnit()}</th><th>${tr("Planin.", "Hiking")}</th><th>${tr("Planin.", "Hiking")} ${distUnit()}</th><th>${tr("Hod.", "Walk")}</th><th>${tr("Hod.", "Walk")} ${distUnit()}</th><th>${tr("Uspon", "Elev.")}</th><th>${tr("Sati", "Hours")}</th></tr></thead>
                <tbody>${mRows.filter(r => r.bc + r.hc + r.wc > 0).map(r => `<tr><td><b>${ms[r.m-1]} ${selectedStatsYear}</b></td><td>${r.bc}</td><td>${distVal(r.bkm).toFixed(1)}</td><td>${r.hc}</td><td>${distVal(r.hkm).toFixed(1)}</td><td>${r.wc}</td><td>${distVal(r.wkm).toFixed(1)}</td><td>${fmtEle(r.ele, true)}</td><td>${(r.dur/3600).toFixed(1)} h</td></tr>`).join("")}</tbody>
              </table>
            </div>
          </div>
          <div class="e-card">
            <div class="tbl-wrap" style="max-height:none;">
              <table class="stbl">
                <thead><tr><th>${tr("Godina", "Year")}</th><th>${tr("Bicikl", "Bike")}</th><th>${tr("Bicikl", "Bike")} ${distUnit()}</th><th>${tr("Planin.", "Hiking")}</th><th>${tr("Planin.", "Hiking")} ${distUnit()}</th><th>${tr("Hod.", "Walk")}</th><th>${tr("Hod.", "Walk")} ${distUnit()}</th><th>${tr("Ukupno", "Total")} ${distUnit()}</th><th>${tr("Uspon", "Elev.")}</th><th>${tr("Najdulja", "Longest")}</th></tr></thead>
                <tbody>${[...yRows].reverse().map(r => `<tr class="yr-row ${r.y===selectedStatsYear?"active":""}" data-yr="${r.y}"><td><b>${r.y}</b></td><td>${r.bc}</td><td>${distVal(r.bkm).toFixed(1)}</td><td>${r.hc}</td><td>${distVal(r.hkm).toFixed(1)}</td><td>${r.wc}</td><td>${distVal(r.wkm).toFixed(1)}</td><td><b>${distVal(r.bkm+r.hkm+r.wkm).toFixed(1)}</b></td><td>${fmtEle(r.ele, true)}</td><td>${r.maxT?`${fmtDist(r.maxT.km, 1)} (${esc(r.maxT.n)})`:"–"}</td></tr>`).join("")}</tbody>
              </table>
            </div>
          </div>`;
        body.querySelectorAll("[data-yfilter]").forEach(el => {
          el.onclick = () => {
            const next = el.dataset.yfilter;
            if (next === "all") yearsActFilter = "all";
            else if (next === "bike") yearsActFilter = isBikeFilterVal(yearsActFilter) ? "all" : "bike";
            else yearsActFilter = yearsActFilter === next ? "all" : next;
            renderStatsBody();
          };
        });
        body.querySelectorAll("[data-ysub]").forEach(el => {
          el.onclick = () => { yearsActFilter = el.dataset.ysub; renderStatsBody(); };
        });
        body.querySelectorAll("[data-yr]").forEach(el => { el.onclick = () => { selectedStatsYear = parseInt(el.dataset.yr, 10); renderStatsBody(); }; });
        const fyBtn = document.getElementById("filterYearBtn");
        if (fyBtn) fyBtn.onclick = () => { applyCatGroupPreset(yearsActFilter); yFrom.value = selectedStatsYear; yTo.value = selectedStatsYear; setAppView("map", { mode: "completed" }); applyFilters(true); };
      }

      else if (activeTab === "calendar") {
        const dayMap = new Map();
        const yrTracks = TRACKS.filter(t => t.y === selectedStatsYear && matchesActGroup(t, calActFilter));
        yrTracks.forEach(t => {
          if (!dayMap.has(t.d)) dayMap.set(t.d, []);
          dayMap.get(t.d).push(t);
        });
        const jan1 = new Date(Date.UTC(selectedStatsYear, 0, 1));
        const shift = (jan1.getUTCDay() + 6) % 7;
        const start = new Date(jan1.getTime() - shift * 86400000);
        const cells = [];
        for (let i = 0; i < 53 * 7; i++) {
          const cur = new Date(start.getTime() + i * 86400000);
          const iso = cur.toISOString().slice(0, 10);
          const items = cur.getUTCFullYear() === selectedStatsYear ? (dayMap.get(iso) || []) : [];
          let bg = "rgba(148,163,184,0.10)";
          if (items.length) {
            const km = items.reduce((s, x) => s + x.km, 0);
            const hasHike = items.some(x => x.c === "hike"), hasBike = items.some(x => CATS[x.c].group === "bike");
            const alpha = km >= 35 ? 1 : km >= 15 ? 0.8 : km >= 6 ? 0.6 : 0.42;
            const rgb = hasHike ? "245,158,11" : (hasBike ? "0,124,195" : "34,197,94");
            bg = `rgba(${rgb},${alpha})`;
          }
          const title = items.length ? `${iso}: ${items.map(x => `${x.n} (${fmtDist(x.km, 1)})`).join(", ")}` : iso;
          cells.push(`<div class="cal-cell ${items.length?"has":""}" style="background:${bg}" title="${esc(title)}" ${items.length?`data-jump="${esc(items[0].id)}" data-day-ids="${esc(items.map(x=>x.id).join(","))}"`:""}></div>`);
        }
        const activeDays = dayMap.size;
        body.innerHTML = `
          <div class="e-card">
            <div class="row" style="justify-content:space-between;flex-wrap:wrap;margin-bottom:12px;gap:8px;">
              <div class="row" style="gap:8px;flex-wrap:wrap;">
                <span style="font-size:13px;font-weight:600;">${tr("Godina:", "Year:")}</span>
                <select id="calYearSel" style="width:110px;">${[...years].reverse().map(y=>`<option value="${y}" ${y===selectedStatsYear?"selected":""}>${y}</option>`).join("")}</select>
                ${buildActFilterPillsHtml("data-calact", calActFilter)}
              </div>
              <div style="font-size:12px;color:var(--muted);">${tr("Aktivnih dana:", "Active days:")} <b style="color:var(--text);">${activeDays}</b> · ${tr("Aktivnosti:", "Activities:")} <b style="color:var(--text);">${yrTracks.length}</b></div>
            </div>
            <div class="sec-title"><span>${APP_LANG === "en" ? `Activity calendar ${selectedStatsYear} (click a colored day for route)` : `Kalendar aktivnosti ${selectedStatsYear}. (klikni obojeni dan za rutu)`}</span><span>${tr("Plava = Bicikl · Amber = Planinarenje · Zelena = Hodanje", "Blue = Bike · Amber = Hiking · Green = Walking")}</span></div>
            <div class="cal-wrap"><div class="cal-grid">${cells.join("")}</div></div>
          </div>`;
        document.getElementById("calYearSel").onchange = (e) => { selectedStatsYear = parseInt(e.target.value, 10); renderStatsBody(); };
        body.querySelectorAll("[data-calact]").forEach(btn => { btn.onclick = () => { calActFilter = btn.dataset.calact; renderStatsBody(); }; });
        body.querySelectorAll("[data-jump]").forEach(el => { el.onclick = () => toggleStatsTrackPreview(el.dataset.jump, el, el.dataset.dayIds || ""); });
      }

      else if (activeTab === "trends") {
        const wdLabels = getWeekdaysShort();
        const ms = getMonthsShort();
        const wdRows = Array.from({ length: 7 }, (_, i) => ({ lbl: wdLabels[i], bc: 0, bkm: 0, fc: 0, fkm: 0 }));
        const mAgg = Array.from({ length: 12 }, (_, i) => ({ m: i + 1, lbl: ms[i], bkm: 0, fkm: 0, cnt: 0 }));
        const bBuckets = isImperial() ? [
          { lbl: "< 6 mi", min: 0, max: 10, cnt: 0, km: 0 },
          { lbl: "6–15 mi", min: 10, max: 25, cnt: 0, km: 0 },
          { lbl: "15–30 mi", min: 25, max: 50, cnt: 0, km: 0 },
          { lbl: "30–60 mi", min: 50, max: 100, cnt: 0, km: 0 },
          { lbl: "60+ mi", min: 100, max: 1e9, cnt: 0, km: 0 }
        ] : [
          { lbl: "< 10 km", min: 0, max: 10, cnt: 0, km: 0 },
          { lbl: "10–25 km", min: 10, max: 25, cnt: 0, km: 0 },
          { lbl: "25–50 km", min: 25, max: 50, cnt: 0, km: 0 },
          { lbl: "50–100 km", min: 50, max: 100, cnt: 0, km: 0 },
          { lbl: "100+ km", min: 100, max: 1e9, cnt: 0, km: 0 }
        ];
        const catStats = {};
        COMPLETED_CAT_KEYS.forEach(k => { catStats[k] = { cnt: 0, km: 0, ele: 0, dur: 0, spdSum: 0, spdCnt: 0, cmCnt: 0, cmKm: 0 }; });

        let wxCold = null, wxHot = null, wxWet = null, wxWind = null;
        TRACKS.forEach(t => {
          const cs = catStats[t.c];
          if (cs) {
            cs.cnt++; cs.km += t.km; cs.ele += (t.ele || 0); cs.dur += (t.dur || 0);
            if (t.spd > 0) { cs.spdSum += t.spd; cs.spdCnt++; }
            if (t.cm) { cs.cmCnt++; cs.cmKm += (t.km || 0); }
          }
          if (!matchesActGroup(t, trendsActFilter)) return;
          const dt = new Date(t.d + "T00:00:00Z");
          const wd = (dt.getUTCDay() + 6) % 7;
          const grp = CATS[t.c].group;
          if (grp === "bike") { wdRows[wd].bc++; wdRows[wd].bkm += t.km; mAgg[t.m - 1].bkm += t.km; }
          else { wdRows[wd].fc++; wdRows[wd].fkm += t.km; mAgg[t.m - 1].fkm += t.km; }
          mAgg[t.m - 1].cnt++;

          if (grp === "bike") {
            const b = bBuckets.find(x => t.km >= x.min && t.km < x.max);
            if (b) { b.cnt++; b.km += t.km; }
          }
          if (t.wx && (CATS[t.c]?.group === "bike" || t.c === "hike")) {
            if (!wxCold || t.wx.t1 < wxCold.wx.t1) wxCold = t;
            if (!wxHot || t.wx.t2 > wxHot.wx.t2) wxHot = t;
            if ((t.wx.p || 0) > 0 && (!wxWet || t.wx.p > wxWet.wx.p)) wxWet = t;
            if (!wxWind || (t.wx.w || 0) > (wxWind.wx.w || 0)) wxWind = t;
          }
        });

        const nYrs = Math.max(1, years.length);
        const maxWdKm = Math.max(1, ...wdRows.map(r => r.bkm + r.fkm));
        const maxMonthAvgKm = Math.max(1, ...mAgg.map(r => (r.bkm + r.fkm) / nYrs));
        const maxBuckCnt = Math.max(1, ...bBuckets.map(b => b.cnt));
        const topList = TRACKS
          .filter(t => matchesActGroup(t, top10Cat))
          .sort((a, b) => {
            if (top10Sort === "km") return b.km - a.km;
            if (top10Sort === "ele") return (b.ele || 0) - (a.ele || 0);
            return calcEffortScore(b) - calcEffortScore(a);
          })
          .slice(0, 10);

        body.innerHTML = `
          <div class="tr-ctrl-bar">
            <span style="font-size:12.5px;font-weight:600;">${tr("Prikaz trendova i grafova po aktivnosti:", "Show trends & charts by activity:")}</span>
            ${buildActFilterPillsHtml("data-trendact", trendsActFilter)}
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;">
            <div class="chart-card">
              <div class="sec-title"><span>${tr("Kilometri po danima u tjednu", "Distance by day of week")}</span><span>${tr("Pon–Ned", "Mon–Sun")}</span></div>
              <div class="bars-wrap" style="height:135px;">
                ${wdRows.map(r => {
                  const tot = r.bkm + r.fkm;
                  const bH = Math.round((r.bkm / maxWdKm) * 92);
                  const fH = Math.round((r.fkm / maxWdKm) * 92);
                  return `<div class="bar-col" title="${r.lbl}: ${Math.round(distVal(tot))} ${distUnit()} (${r.bc + r.fc} ${tr("akt.", "act.")})"><div class="bar-top">${Math.round(distVal(tot))}</div><div class="bar-stack"><div class="bar-seg-bike" style="height:${bH}px"></div><div class="bar-seg-foot" style="height:${fH}px"></div></div><div class="bar-lbl">${r.lbl}</div></div>`;
                }).join("")}
              </div>
            </div>
            <div class="chart-card">
              <div class="sec-title"><span>${tr(`Sezonalnost (prosjek ${distUnit()} / mjesec)`, `Seasonality (avg ${distUnit()} / month)`)}</span><span>${tr("Prosjek", "Avg")} ${nYrs} ${tr("g.", "yr")}</span></div>
              <div class="bars-wrap" style="height:135px;">
                ${mAgg.map(r => {
                  const avgB = r.bkm / nYrs, avgF = r.fkm / nYrs, avgT = avgB + avgF;
                  const bH = Math.round((avgB / maxMonthAvgKm) * 92);
                  const fH = Math.round((avgF / maxMonthAvgKm) * 92);
                  return `<div class="bar-col" title="${r.lbl}: ${tr("prosj.", "avg")} ${Math.round(distVal(avgT))} ${distUnit()} (${r.cnt} ${tr("ukupno", "total")})"><div class="bar-top">${Math.round(distVal(avgT))}</div><div class="bar-stack"><div class="bar-seg-bike" style="height:${bH}px"></div><div class="bar-seg-foot" style="height:${fH}px"></div></div><div class="bar-lbl">${r.lbl}</div></div>`;
                }).join("")}
              </div>
            </div>
          </div>

          <div class="chart-card">
            <div class="sec-title"><span>${tr("Distribucija duljine vožnji (Bicikl)", "Ride distance distribution (Bike)")}</span><span>${tr("Ukupno", "Total")} ${bBuckets.reduce((s,b)=>s+b.cnt,0)} ${tr("vožnji", "rides")}</span></div>
            <div style="display:flex;flex-direction:column;gap:7px;">
              ${bBuckets.map(b => {
                const wPct = Math.round((b.cnt / maxBuckCnt) * 100);
                return `<div class="dist-row"><b>${b.lbl}</b><div class="dist-bar-bg"><div class="dist-bar-fill" style="width:${wPct}%"></div></div><span style="text-align:right;color:var(--muted);">${b.cnt} · ${Math.round(distVal(b.km))} ${distUnit()}</span></div>`;
              }).join("")}
            </div>
          </div>

          ${(wxCold || wxHot || wxWet || wxWind) ? `
          <div class="stats-kpi">
            ${wxCold ? `<div class="sk-card clickable" style="border-top:2px solid var(--wx-cold);" data-jump="${esc(wxCold.id)}"><b style="color:var(--wx-cold);">${fmtTemp(wxCold.wx.t1)} ${wxIc(wxCold.wx.ic)}</b><span>${tr("Najhladnija tura:", "Coldest tour:")} ${esc(wxCold.n)} (${esc(wxCold.d)})</span></div>` : ""}
            ${wxHot ? `<div class="sk-card clickable" style="border-top:2px solid var(--wx-hot);" data-jump="${esc(wxHot.id)}"><b style="color:var(--wx-hot);">${fmtTemp(wxHot.wx.t2)} ${wxIc(wxHot.wx.ic)}</b><span>${tr("Najtoplija tura:", "Warmest tour:")} ${esc(wxHot.n)} (${esc(wxHot.d)})</span></div>` : ""}
            ${wxWet ? `<div class="sk-card clickable" style="border-top:2px solid var(--wx-wet);" data-jump="${esc(wxWet.id)}"><b style="color:var(--wx-wet);">${Number(wxWet.wx.p)} mm ${wxIc(wxWet.wx.ic)}</b><span>${tr("Najkišovitija tura:", "Wettest tour:")} ${esc(wxWet.n)} (${esc(wxWet.d)})</span></div>` : ""}
            ${wxWind ? `<div class="sk-card clickable" style="border-top:2px solid var(--m-cal);" data-jump="${esc(wxWind.id)}"><b style="color:var(--m-cal);">${fmtSpd(wxWind.wx.w, 0)} ${ic("wind")}</b><span>${tr("Najvjetrovitija tura:", "Windiest tour:")} ${esc(wxWind.n)} (${esc(wxWind.d)})</span></div>` : ""}
          </div>` : ""}

          <div class="cat-stat-grid">
            ${COMPLETED_CAT_KEYS.map(k => {
              const cs = catStats[k];
              const avgKm = cs.cnt ? fmtDist(cs.km / cs.cnt, 1) : fmtDist(0, 0);
              const avgSpd = cs.spdCnt ? fmtSpd(cs.spdSum / cs.spdCnt, 1) : "–";
              const cmNote = (CATS[k].group === "bike" && cs.cmKm > 0) ? `<br>${tr("od toga na posao:", "commute:")} ${fmtNum(Math.round(distVal(cs.cmKm)))} ${distUnit()}` : "";
              return `
                <div class="cat-stat-card" style="border-top:3px solid ${CATS[k].color};">
                  <div class="cs-lbl"><span class="swatch" style="background:${CATS[k].color}"></span><span>${CATS[k].label}</span></div>
                  <div class="cs-km">${fmtNum(Math.round(distVal(cs.km)))} ${distUnit()}</div>
                  <div class="cs-meta">${cs.cnt} ${fmtRuteWord(cs.cnt)} · ${tr("prosj.", "avg")} ${avgKm}<br>${fmtEle(cs.ele, true)} · ${avgSpd}${cmNote}</div>
                </div>`;
            }).join("")}
          </div>

          <div class="chart-card">
            <div class="top10-head">
              <div class="sec-title" style="margin-bottom:0;"><span>${tr("Top 10 najzahtjevnijih tura", "Top 10 toughest tours")}</span></div>
              <div class="top10-pills">
                ${buildActFilterPillsHtml("data-t10cat", top10Cat)}
                <span style="color:var(--border);margin:0 2px;">|</span>
                <button class="top10-pill ${top10Sort === "effort" ? "active" : ""}" data-t10sort="effort">${ic("flame")} ${tr("Zahtjevnost", "Effort")}</button>
                <button class="top10-pill ${top10Sort === "ele" ? "active" : ""}" data-t10sort="ele">${ic("mountain")} ${tr("Po usponu", "By elev.")} (+${eleUnit()})</button>
                <button class="top10-pill ${top10Sort === "km" ? "active" : ""}" data-t10sort="km">${ic("ruler")} ${tr("Po duljini", "By distance")} (${distUnit()})</button>
              </div>
            </div>
            <div class="tbl-wrap full">
              <table class="stbl">
                <thead><tr><th>#</th><th>${tr("Naziv ture", "Route name")}</th><th>${tr("Datum", "Date")}</th><th>${tr("Tip", "Type")}</th><th>${tr("Duljina", "Distance")}</th><th>${tr("Uspon", "Elev.")}</th><th>${tr("Indeks", "Score")}</th><th>${tr("Prosj. brzina", "Avg speed")}</th></tr></thead>
                <tbody>
                  ${topList.map((t, idx) => {
                    const sc = calcEffortScore(t).toFixed(1);
                    return `<tr class="yr-row" data-jump="${esc(t.id)}"><td><b>${idx + 1}</b></td><td><b>${esc(t.n)}</b></td><td>${esc(t.d)}</td><td>${esc(CATS[t.c]?.label || t.c)}</td><td>${fmtDist(t.km || 0, 1)}</td><td>${fmtEle(t.ele || 0, true)}</td><td style="color:${top10Sort==="effort"?"var(--accent)":"inherit"};">${top10Sort==="effort"?`<b>${sc}</b>`:sc}</td><td>${t.spd ? fmtSpd(t.spd, 1) : "–"}</td></tr>`;
                  }).join("")}
                </tbody>
              </table>
            </div>
          </div>`;
        body.querySelectorAll("[data-jump]").forEach(el => { el.onclick = () => toggleStatsTrackPreview(el.dataset.jump, el); });
        body.querySelectorAll("[data-trendact]").forEach(el => { el.onclick = () => { trendsActFilter = el.dataset.trendact; top10Cat = trendsActFilter; renderStatsBody(); }; });
        body.querySelectorAll("[data-t10cat]").forEach(el => { el.onclick = () => { top10Cat = el.dataset.t10cat; renderStatsBody(); }; });
        body.querySelectorAll("[data-t10sort]").forEach(el => { el.onclick = () => { top10Sort = el.dataset.t10sort; renderStatsBody(); }; });
      }

      else if (activeTab === "records") {
        const bikesAll = TRACKS.filter(t => CATS[t.c].group === "bike");
        const bikes = bikesAll.filter(t => matchesActGroup(t, recBikeFilter));
        const hikes = TRACKS.filter(t => t.c === "hike");
        const walks = TRACKS.filter(t => t.c === "walk");
        const recLongestBike = [...bikes].sort((a,b)=>b.km-a.km)[0];
        const recClimbBike   = [...bikes].sort((a,b)=>b.ele-a.ele)[0];
        const recFastBike    = [...bikes].filter(t=>t.km>=10).sort((a,b)=>b.spd-a.spd)[0];
        const recDurBike     = [...bikes].sort((a,b)=>b.dur-a.dur)[0];
        const recLongestHike = [...hikes].sort((a,b)=>b.km-a.km)[0];
        const recClimbHike   = [...hikes].sort((a,b)=>b.ele-a.ele)[0];
        const recLongestWalk = [...walks].sort((a,b)=>b.km-a.km)[0];

        // Best month & streaks
        const byMonth = {}, byWeek = {};
        TRACKS.forEach(t => {
          const ym = t.d.slice(0, 7);
          byMonth[ym] = (byMonth[ym] || 0) + t.km;
          const dt = new Date(t.d + "T00:00:00Z");
          const thurs = new Date(dt.getTime() + (3 - ((dt.getUTCDay() + 6) % 7)) * 86400000);
          const wk = `${thurs.getUTCFullYear()}-W${String(Math.ceil((((thurs - new Date(Date.UTC(thurs.getUTCFullYear(),0,1))) / 86400000) + 1) / 7)).padStart(2,"0")}`;
          byWeek[wk] = (byWeek[wk] || 0) + t.km;
        });
        const bestMonth = Object.entries(byMonth).sort((a,b)=>b[1]-a[1])[0];
        const bestWeek = Object.entries(byWeek).sort((a,b)=>b[1]-a[1])[0];

        // Longest day streak
        const uniqDays = Array.from(new Set(TRACKS.map(t => t.d))).sort();
        let maxDayStreak = 0, curStreak = 0, prevMs = null;
        uniqDays.forEach(d => {
          const ms = Date.parse(d + "T00:00:00Z");
          curStreak = (prevMs !== null && ms - prevMs === 86400000) ? curStreak + 1 : 1;
          if (curStreak > maxDayStreak) maxDayStreak = curStreak;
          prevMs = ms;
        });

        // Eddingtonov broj (biciklizam)
        const bikeByDay = {};
        bikesAll.forEach(t => { bikeByDay[t.d] = (bikeByDay[t.d] || 0) + distVal(t.km || 0); });
        const dayKms = Object.values(bikeByDay).sort((a, b) => b - a);
        let eddington = 0;
        for (let i = 0; i < dayKms.length; i++) {
          if (dayKms[i] >= i + 1) eddington = i + 1;
          else break;
        }
        const needNext = (eddington + 1) - dayKms.filter(v => v >= eddington + 1).length;

        const exp = getExplorerStats();
        const card = (lbl, t, val, col = "var(--m-dist)") => t ? `<div class="sk-card clickable" data-jump="${esc(t.id)}"><b style="color:${col};">${esc(String(val))}</b><span>${esc(lbl)}: ${esc(t.n)} (${esc(t.d)})</span></div>` : "";

        // YTD kumulativni kilometri kroz godinu (zadnje 4 godine + rekordna godina)
        const ytdTracks = TRACKS.filter(t => matchesActGroup(t, ytdActFilter));
        const totByY = {};
        ytdTracks.forEach(t => { totByY[t.y] = (totByY[t.y] || 0) + t.km; });
        const bestYr = parseInt(Object.entries(totByY).sort((a,b)=>b[1]-a[1])[0]?.[0] || years[years.length-1], 10);
        const compareYears = Array.from(new Set([...years.slice(-4), bestYr])).sort((a,b)=>a-b);
        const palette = ["#94a3b8", "#f59e0b", "#38bdf8", "#a3e635", "#29a9f8"];
        const ytdSeries = compareYears.map((yr, idx) => {
          const days = new Array(366).fill(0);
          ytdTracks.filter(t => t.y === yr).forEach(t => {
            const dt = new Date(t.d + "T00:00:00Z");
            const doy = Math.floor((dt - new Date(Date.UTC(yr, 0, 1))) / 86400000);
            if (doy >= 0 && doy < 366) days[doy] += t.km;
          });
          let acc = 0;
          const cum = days.map(v => (acc += v));
          return { yr, color: palette[idx % palette.length], cum, total: acc };
        });
        const maxYtd = Math.max(10, ...ytdSeries.map(s => s.total));
        const W = 680, H = 225;
        const ytdPaths = ytdSeries.map(s => {
          const pts = [];
          for (let d = 0; d < 366; d += 3) {
            const x = 35 + (d / 365) * (W - 50);
            const y = H - 25 - (s.cum[d] / maxYtd) * (H - 45);
            pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
          }
          pts.push(`${(W - 15).toFixed(1)},${(H - 25 - (s.total / maxYtd) * (H - 45)).toFixed(1)}`);
          return `<polyline points="${pts.join(" ")}" fill="none" stroke="${s.color}" stroke-width="${s.yr===years[years.length-1]?2.8:1.8}" />`;
        }).join("");

        const ms = getMonthsShort();
        body.innerHTML = `
          <div class="e-card" style="padding:10px 12px;">
            <div class="sec-title" style="margin-bottom:6px;">
              <span>${ic("bike")} ${tr("Rekordi — Biciklizam", "Records — Cycling")} (${statsFilterLabel(recBikeFilter)})</span>
              <div class="top10-pills">
                <button type="button" class="top10-pill ${recBikeFilter === "bike" ? "active" : ""}" data-recbike="bike">${tr("Sav biciklizam", "All cycling")}</button>
                <button type="button" class="top10-pill ${recBikeFilter === "bike_mtb" ? "active" : ""}" data-recbike="bike_mtb">MTB</button>
                <button type="button" class="top10-pill ${recBikeFilter === "bike_gravel" ? "active" : ""}" data-recbike="bike_gravel">Gravel</button>
                <button type="button" class="top10-pill ${recBikeFilter === "bike_road" ? "active" : ""}" data-recbike="bike_road">${tr("Cesta", "Road")}</button>
                <button type="button" class="top10-pill ${recBikeFilter === "bike_ride" ? "active" : ""}" data-recbike="bike_ride">${tr("Opći / Gradski", "General / City")}</button>
              </div>
            </div>
            <div class="stats-kpi">
              ${card(tr("Najdulja vožnja", "Longest ride"), recLongestBike, recLongestBike ? fmtDist(recLongestBike.km) : "", "var(--m-dist)")}
              ${card(tr("Najveći uspon (bicikl)", "Biggest climb (bike)"), recClimbBike, recClimbBike ? fmtEle(recClimbBike.ele, true) : "", "var(--m-ele)")}
              ${card(isImperial() ? tr("Najbrža vožnja (≥6 mi)", "Fastest ride (≥6 mi)") : tr("Najbrža vožnja (≥10 km)", "Fastest ride (≥10 km)"), recFastBike, recFastBike ? fmtSpd(recFastBike.spd) : "", "var(--m-spd)")}
              ${card(tr("Najdulje trajanje", "Longest duration"), recDurBike, recDurBike ? fmtDur(recDurBike.dur) : "", "var(--m-time)")}
            </div>
          </div>
          <div class="stats-kpi">
            ${card(tr("Najdulji pohod (planinarenje)", "Longest hike"), recLongestHike, recLongestHike ? fmtDist(recLongestHike.km) : "", "#fb923c")}
            ${card(tr("Najveći uspon (planinarenje)", "Biggest climb (hiking)"), recClimbHike, recClimbHike ? fmtEle(recClimbHike.ele, true) : "", "#fb923c")}
            ${card(tr("Najdulja šetnja (hodanje)", "Longest walk"), recLongestWalk, recLongestWalk ? fmtDist(recLongestWalk.km) : "", "#34d399")}
            ${bestMonth ? `<div class="sk-card"><b style="color:var(--m-dist);">${fmtDist(bestMonth[1], 0)}</b><span>${tr("Najbolji mjesec:", "Best month:")} ${esc(bestMonth[0])}</span></div>` : ""}
            ${bestWeek ? `<div class="sk-card"><b style="color:var(--m-dist);">${fmtDist(bestWeek[1], 0)}</b><span>${tr("Najbolji tjedan:", "Best week:")} ${esc(bestWeek[0])}</span></div>` : ""}
            <div class="sk-card"><b style="color:var(--wx-hot);">${maxDayStreak} ${tr("dana", "days")}</b><span>${tr("Najdulji dnevni niz aktivnosti", "Longest daily streak")}</span></div>
            <div class="sk-card"><b style="color:var(--m-cal);">E = ${eddington}</b><span>${tr(`Eddingtonov broj (još ${needNext} ${needNext === 1 ? "dan" : "dana"} ≥${eddington + 1} ${distUnit()} za E+1)`, `Eddington number (${needNext} more ${needNext === 1 ? "day" : "days"} ≥${eddington + 1} ${distUnit()} for E+1)`)}</span></div>
            <div class="sk-card"><b style="color:var(--accent);">${fmtNum(exp.total)} ${tr("kv.", "sq.")}</b><span>${tr("Osvojeni kvadrati", "Explorer tiles")} (Z14 · Max cluster ${exp.maxClusterSize})</span></div>
            <div class="sk-card"><b style="color:var(--highlight);">${exp.maxSq.size} × ${exp.maxSq.size}</b><span>${tr("Max kvadrat (Explorer Tiles)", "Max square (Explorer Tiles)")}</span></div>
          </div>
          <div class="e-card">
            <div class="sec-title" style="flex-wrap:wrap;gap:8px;">
              <span>${tr("Kumulativni kilometri kroz godinu (YTD usporedba)", "Year-to-date distance comparison (YTD)")}</span>
              ${buildActFilterPillsHtml("data-ytdact", ytdActFilter)}
              <span>${ytdSeries.map(s=>`<b style="color:${s.color};margin-left:8px;">${s.yr}: ${Math.round(distVal(s.total))} ${distUnit()}</b>`).join("")}</span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" width="100%" height="235">
              <line x1="35" y1="${H-25}" x2="${W-15}" y2="${H-25}" stroke="rgba(148,163,184,0.3)" />
              <line x1="35" y1="20" x2="35" y2="${H-25}" stroke="rgba(148,163,184,0.3)" />
              <text x="4" y="26" fill="#94a3b8" font-size="10">${Math.round(distVal(maxYtd))}</text>
              <text x="4" y="${H/2}" fill="#94a3b8" font-size="10">${Math.round(distVal(maxYtd/2))}</text>
              <text x="16" y="${H-22}" fill="#94a3b8" font-size="10">0</text>
              ${ms.map((m,i)=>`<text x="${35+(i/12)*(W-50)}" y="${H-8}" fill="#94a3b8" font-size="10">${m}</text>`).join("")}
              ${ytdPaths}
            </svg>
          </div>`;
        body.querySelectorAll("[data-ytdact]").forEach(el => { el.onclick = () => { ytdActFilter = el.dataset.ytdact; renderStatsBody(); }; });
        body.querySelectorAll("[data-recbike]").forEach(el => { el.onclick = () => { recBikeFilter = el.dataset.recbike; renderStatsBody(); }; });
        body.querySelectorAll("[data-jump]").forEach(el => { el.onclick = () => toggleStatsTrackPreview(el.dataset.jump, el); });
      }

      else if (activeTab === "training") {
        const prefs = loadHrPrefs();
        const trTracks = TRACKS.filter(t => matchesActGroup(t, trainingActFilter));
        const todayIso = new Date().toISOString().slice(0, 10);
        let maxTrkIso = "";
        trTracks.forEach(t => { if (t.d && t.d > maxTrkIso) maxTrkIso = t.d; });
        const endIso = maxTrkIso > todayIso ? maxTrkIso : todayIso;
        const curve = computeTrainingCurve(trTracks, {
          hrMax: prefs.hrMax,
          hrRest: prefs.hrRest,
          includeNonHr: prefs.includeNonHr,
          windowDays: trainingWindowDays,
          endIso
        });

        const winStartIso = curve.days.length ? curve.days[0].iso : "";
        const zoneAgg = Array.from({ length: 5 }, (_, i) => ({ ...HR_ZONES[i], dur: 0, cnt: 0 }));
        let totHrDur = 0, totHrCnt = 0;
        trTracks.forEach(t => {
          if (!t.hr || t.hr < 40 || !t.dur) return;
          if (winStartIso && t.d && t.d < winStartIso) return;
          const zi = hrZoneIndex(t.hr, prefs.hrMax);
          zoneAgg[zi].dur += t.dur;
          zoneAgg[zi].cnt++;
          totHrDur += t.dur;
          totHrCnt++;
        });

        // SVG krivulja Fitness (CTL), Umor (ATL), Forma (TSB) i dnevni TRIMP
        const W = 820, H = 210, padL = 36, padR = 14, padT = 18, padB = 26;
        const plotW = W - padL - padR, plotH = H - padT - padB;
        const dArr = curve.days;
        const maxLoadY = Math.max(25, ...dArr.map(d => Math.max(d.ctl, d.atl, d.trimp * 0.45)));
        const minTsb = Math.min(-15, ...dArr.map(d => d.tsb));
        const maxTsb = Math.max(15, ...dArr.map(d => d.tsb));
        const tsbSpan = Math.max(20, maxTsb - minTsb);
        const xAt = (i) => padL + (dArr.length > 1 ? (i / (dArr.length - 1)) * plotW : plotW / 2);
        const yLoad = (v) => padT + plotH - (Math.min(maxLoadY, Math.max(0, v)) / maxLoadY) * plotH;
        const tsbBandTop = padT + plotH * 0.55;
        const tsbBandH = plotH * 0.45;
        const yTsb = (v) => tsbBandTop + ((maxTsb - v) / tsbSpan) * tsbBandH;

        const barW = Math.max(1.5, Math.min(5, plotW / Math.max(1, dArr.length) - 0.5));
        const trimpBars = dArr.map((d, i) => {
          if (d.trimp <= 0) return "";
          const bh = Math.max(2, plotH - (yLoad(d.trimp * 0.45) - padT));
          const y0 = padT + plotH - bh;
          return `<rect x="${(xAt(i) - barW / 2).toFixed(1)}" y="${y0.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="rgba(148,163,184,0.24)" />`;
        }).join("");
        const ctlPts = dArr.map((d, i) => `${xAt(i).toFixed(1)},${yLoad(d.ctl).toFixed(1)}`).join(" ");
        const atlPts = dArr.map((d, i) => `${xAt(i).toFixed(1)},${yLoad(d.atl).toFixed(1)}`).join(" ");
        const tsbPts = dArr.map((d, i) => `${xAt(i).toFixed(1)},${yTsb(d.tsb).toFixed(1)}`).join(" ");
        const stepLbl = Math.max(1, Math.floor(dArr.length / 5));
        const xTicks = dArr.filter((_, i) => i === 0 || i === dArr.length - 1 || i % stepLbl === 0)
          .map(d => {
            const i = dArr.indexOf(d);
            return `<text x="${xAt(i).toFixed(1)}" y="${H - 6}" fill="#94a3b8" font-size="10" text-anchor="middle">${esc(d.iso.slice(5))}</text>`;
          }).join("");

        const bpmRangeFor = (z) => {
          const lo = z.minPct > 0 ? Math.round(prefs.hrMax * z.minPct) : 0;
          const hi = z.maxPct < 5 ? Math.round(prefs.hrMax * z.maxPct) : 0;
          if (!lo) return `< ${hi} bpm`;
          if (!hi) return `≥ ${lo} bpm`;
          return `${lo}–${hi} bpm`;
        };

        body.innerHTML = `
          <div class="tr-ctrl-bar">
            <div class="tr-inp-grp">
              <label style="display:inline-flex;align-items:center;gap:6px;">HR max:
                <input id="trHrMax" class="input tr-num" type="number" min="140" max="225" value="${prefs.hrMax}" /> bpm
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;">${tr("HR mir.:", "HR rest:")}
                <input id="trHrRest" class="input tr-num" type="number" min="35" max="100" value="${prefs.hrRest}" /> bpm
              </label>
              <label class="tr-chk">
                <input id="trNonHrChk" type="checkbox" ${prefs.includeNonHr ? "checked" : ""} /> ${tr(`Procjena za ture bez pulsa (${curve.hrPct}% tura ima HR)`, `Estimate non-HR tours (${curve.hrPct}% have HR)`)}
              </label>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
              ${buildActFilterPillsHtml("data-tract", trainingActFilter)}
              <div class="top10-pills">
                ${[90, 180, 365].map(w => `<button type="button" class="top10-pill ${trainingWindowDays === w ? "active" : ""}" data-trwin="${w}">${w === 365 ? tr("1 god.", "1 yr") : w + " " + tr("dana", "days")}</button>`).join("")}
              </div>
            </div>
          </div>

          <div class="stats-kpi">
            <div class="sk-card"><b style="color:var(--accent);">${curve.curCtl}</b><span>${tr("Fitness (CTL · 42d opterećenje)", "Fitness (CTL · 42d load)")}</span></div>
            <div class="sk-card"><b style="color:#f472b6;">${curve.curAtl}</b><span>${tr("Umor (ATL · 7d opterećenje)", "Fatigue (ATL · 7d load)")}</span></div>
            <div class="sk-card"><b style="color:${curve.stateColor};">${curve.curTsb > 0 ? "+" + curve.curTsb : curve.curTsb}</b><span>${tr("Forma", "Form")} (TSB · ${esc(curve.stateLabel)})</span></div>
            <div class="sk-card"><b style="color:var(--green);">${curve.weekTrimp}</b><span>${tr(`TRIMP zadnjih 7 dana (${curve.weekCnt} tura)`, `TRIMP last 7 days (${curve.weekCnt} tours)`)}</span></div>
          </div>

          <div class="chart-card">
            <div class="sec-title" style="flex-wrap:wrap;gap:6px;">
              <span>${tr("Krivulja forme — Fitness (CTL), Umor (ATL) & Forma (TSB)", "Form curve — Fitness (CTL), Fatigue (ATL) & Form (TSB)")}</span>
              <span style="font-size:11px;color:var(--muted);">
                <b style="color:#38bdf8;">— CTL</b> · <b style="color:#f472b6;">— ATL</b> · <b style="color:#34d399;">-- TSB</b> · ${tr("Sivo: Dnevni TRIMP", "Gray: Daily TRIMP")}
              </span>
            </div>
            <svg viewBox="0 0 ${W} ${H}" width="100%" height="210">
              <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.28)" />
              <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="rgba(148,163,184,0.22)" />
              <line x1="${padL}" y1="${yTsb(0).toFixed(1)}" x2="${W - padR}" y2="${yTsb(0).toFixed(1)}" stroke="rgba(52,211,153,0.22)" stroke-dasharray="3 3" />
              <text x="6" y="${padT + 8}" fill="#94a3b8" font-size="10">${Math.round(maxLoadY)}</text>
              <text x="6" y="${padT + plotH / 2}" fill="#94a3b8" font-size="10">${Math.round(maxLoadY / 2)}</text>
              <text x="12" y="${padT + plotH}" fill="#94a3b8" font-size="10">0</text>
              ${trimpBars}
              ${ctlPts ? `<polyline points="${ctlPts}" fill="none" stroke="#38bdf8" stroke-width="2.6" />` : ""}
              ${atlPts ? `<polyline points="${atlPts}" fill="none" stroke="#f472b6" stroke-width="2.1" />` : ""}
              ${tsbPts ? `<polyline points="${tsbPts}" fill="none" stroke="#34d399" stroke-width="1.6" stroke-dasharray="4 3" />` : ""}
              ${xTicks}
            </svg>
          </div>

          <div class="chart-card">
            <div class="sec-title" style="flex-wrap:wrap;gap:6px;">
              <span>${tr(`Raspodjela aktivnosti po zonama pulsa (Z1–Z5 · zadnjih ${trainingWindowDays === 365 ? "1 god." : trainingWindowDays + " dana"})`, `Activity distribution by HR zones (Z1–Z5 · last ${trainingWindowDays === 365 ? "1 yr" : trainingWindowDays + " days"})`)}</span>
              <span>${totHrCnt} ${tr("tura s pulsom", "tours with HR")} (${fmtDur(totHrDur)})</span>
            </div>
            ${totHrDur > 0 ? `
              <div class="zone-bar">
                ${zoneAgg.map(z => z.dur > 0 ? `<div style="width:${(z.dur / totHrDur) * 100}%;background:${z.color};" title="${esc(APP_LANG === "en" ? (z.nameEn || z.name) : z.name)}: ${Math.round((z.dur / totHrDur) * 100)}%"></div>` : "").join("")}
              </div>
              <div class="tbl-wrap full" style="margin-top:8px;">
                <table class="stbl">
                  <thead><tr><th>${tr("Zona", "Zone")}</th><th>${tr("Raspon (% HRmax / bpm)", "Range (% HRmax / bpm)")}</th><th>${tr("Tura", "Tours")}</th><th>${tr("Vrijeme", "Time")}</th><th>${tr("Udio", "Share")}</th></tr></thead>
                  <tbody>
                    ${zoneAgg.map(z => {
                      const pct = Math.round((z.dur / totHrDur) * 100);
                      const zName = APP_LANG === "en" ? (z.nameEn || z.name) : z.name;
                      return `<tr><td><span class="zone-dot" style="background:${z.color}"></span><b>${esc(zName)}</b></td><td>${esc(z.lbl)} (${esc(bpmRangeFor(z))})</td><td>${z.cnt}</td><td>${fmtDur(z.dur)}</td><td><b>${pct}%</b></td></tr>`;
                    }).join("")}
                  </tbody>
                </table>
              </div>
            ` : `<div style="font-size:12.5px;color:var(--muted);">${tr("Nema aktivnosti s izmjerenim pulsom u odabranom razdoblju.", "No activities with heart rate data in the selected period.")}</div>`}
          </div>`;

        const syncAndRender = () => {
          const nextMax = Math.max(140, Math.min(225, parseInt(document.getElementById("trHrMax").value, 10) || 188));
          const nextRest = Math.max(35, Math.min(100, parseInt(document.getElementById("trHrRest").value, 10) || 58));
          const nextNonHr = !!document.getElementById("trNonHrChk").checked;
          saveHrPrefs({ hrMax: nextMax, hrRest: nextRest, includeNonHr: nextNonHr });
          renderStatsBody();
        };
        document.getElementById("trHrMax").onchange = syncAndRender;
        document.getElementById("trHrRest").onchange = syncAndRender;
        document.getElementById("trNonHrChk").onchange = syncAndRender;
        body.querySelectorAll("[data-tract]").forEach(btn => {
          btn.onclick = () => { trainingActFilter = btn.dataset.tract; renderStatsBody(); };
        });
        body.querySelectorAll("[data-trwin]").forEach(btn => {
          btn.onclick = () => { trainingWindowDays = parseInt(btn.dataset.trwin, 10) || 180; renderStatsBody(); };
        });
      }

      else if (activeTab === "gear") {
        const maintData = loadGearMaint();
        const trackLast = {};
        TRACKS.forEach(t => {
          if (!t.g) return;
          const ts = `${t.d || ""} ${t.t || ""}`.trim();
          if (ts && (!trackLast[t.g] || ts > trackLast[t.g])) trackLast[t.g] = ts;
        });
        const sortedGear = GEAR.map(g => {
          const bLast = g.last_used || "";
          const tLast = trackLast[g.name] || "";
          return { ...g, _effLast: bLast >= tLast ? bLast : tLast };
        }).sort((a, b) => {
          if (a._effLast !== b._effLast) return b._effLast.localeCompare(a._effLast);
          const db = (b.date_begin || "").localeCompare(a.date_begin || "");
          if (db !== 0) return db;
          return (a.name || "").localeCompare(b.name || "");
        });
        body.innerHTML = sortedGear.length ? `
          <div class="gear-grid">
            ${sortedGear.map(g => {
              const hasLimit = (g.max_km || 0) > 0;
              const pct = hasLimit ? Math.min(100, Math.round((g.km / g.max_km) * 100)) : 0;
              const comps = g.status === "active" ? getGearComponents(g) : [];
              const gStore = maintData[g.id] || {};
              const maintHtml = comps.length ? `
                <div class="maint-list">
                  ${comps.map(c => {
                    const rec = gStore[c.key] || { lastKm: 0, intervalKm: c.defKm, date: "" };
                    const intKm = rec.intervalKm || c.defKm;
                    const sinceKm = Math.max(0, Math.round(g.km - (rec.lastKm || 0)));
                    const mpct = Math.round((sinceKm / Math.max(1, intKm)) * 100);
                    const mcol = mpct >= 100 ? "#ef4444" : (mpct >= 75 ? "#f59e0b" : "#22c55e");
                    const dueTag = mpct >= 100 ? ` <b style="color:#fca5a5;">${ic("alert")} ${tr("Servis!", "Service!")}</b>` : "";
                    return `
                      <div class="maint-item">
                        <div class="maint-top">
                          <span>${esc(c.label)}${dueTag}</span>
                          <span style="display:flex;align-items:center;gap:4px;">
                            <span style="color:var(--muted);">${Math.round(distVal(sinceKm))}/${Math.round(distVal(intKm))} ${distUnit()}</span>
                            <button class="maint-btn" data-mserv="${esc(g.id)}|${esc(c.key)}|${Number(g.km)}" title="${rec.date ? tr("Zadnje: ", "Last: ") + esc(rec.date) : tr("Označi kao servisirano", "Mark as serviced")}">✓ ${tr("Servisirano", "Serviced")}</button>
                            <button class="maint-btn" data-medit="${esc(g.id)}|${esc(c.key)}|${Number(intKm)}" title="${tr("Promijeni interval", "Change interval")}">✎</button>
                          </span>
                        </div>
                        <div class="maint-bar"><div class="maint-fill" style="width:${Math.min(100, mpct)}%;background:${mcol};"></div></div>
                      </div>`;
                  }).join("")}
                </div>` : "";
              const lastStr = g._effLast ? ` · ${tr("zadnje", "last")} ${g._effLast.slice(0, 10)}` : "";
              const limitHtml = hasLimit
                ? `/ ${fmtNum(Math.round(distVal(g.max_km)))} ${distUnit()} (${pct}%)`
                : tr("(bez limita)", "(no limit)");
              return `
                <div class="gear-card">
                  <div class="gear-head">
                    <strong style="font-size:14px;">${esc(g.name)}</strong>
                    <span class="badge ${g.status==="active"?"act":"ret"}">${g.status==="active"?tr("Aktivno", "Active"):tr("Umirovljeno", "Retired")}</span>
                  </div>
                  <div style="font-size:12px;color:var(--muted);">${esc(g.type)} · ${tr("od", "since")} ${g.date_begin || "–"}${lastStr} · <b>${g.activities}</b> ${tr("povezanih aktivnosti", "linked activities")}</div>
                  <div style="font-size:14px;font-weight:700;margin-top:6px;">${fmtNum(Math.round(distVal(g.km)))} ${distUnit()} <span style="font-size:11px;color:var(--muted);font-weight:400;">${limitHtml}</span></div>
                  ${hasLimit ? `<div class="prog-bg"><div class="prog-fill" style="width:${pct}%"></div></div>` : ""}
                  ${maintHtml}
                </div>`;
            }).join("")}
          </div>` : `<div class="desc-box">${tr("Nema podataka o opremi u arhivi.", "No gear data in archive.")}</div>`;
        body.querySelectorAll("[data-mserv]").forEach(btn => {
          btn.onclick = () => {
            const [gid, ckey, kmStr] = btn.dataset.mserv.split("|");
            const store = loadGearMaint();
            if (!store[gid]) store[gid] = {};
            const curInt = (store[gid][ckey] && store[gid][ckey].intervalKm) || 0;
            store[gid][ckey] = { lastKm: parseFloat(kmStr) || 0, intervalKm: curInt || undefined, date: new Date().toISOString().slice(0, 10) };
            saveGearMaint(store);
            renderStatsBody();
          };
        });
        body.querySelectorAll("[data-medit]").forEach(btn => {
          btn.onclick = () => {
            const [gid, ckey, curInt] = btn.dataset.medit.split("|");
            const ans = prompt(tr("Interval servisa u km:", "Service interval in km:"), curInt);
            if (!ans) return;
            const val = parseInt(ans, 10);
            if (!isFinite(val) || val < 50) return;
            const store = loadGearMaint();
            if (!store[gid]) store[gid] = {};
            const prev = store[gid][ckey] || {};
            store[gid][ckey] = { lastKm: prev.lastKm || 0, intervalKm: val, date: prev.date || "" };
            saveGearMaint(store);
            renderStatsBody();
          };
        });
      }
    }

    document.querySelectorAll("#tabBar .tab-btn").forEach(btn => {
      btn.onclick = () => {
        activeTab = btn.dataset.tab;
        document.querySelectorAll("#tabBar .tab-btn").forEach(b => b.classList.toggle("active", b === btn));
        renderStatsBody();
      };
    });

    document.getElementById("statsBtn").onclick = () => {
      statsReturnCtx = null;
      document.getElementById("backToStatsBtn").classList.remove("open");
      setAppView("stats");
    };
    document.getElementById("backToStatsBtn").onclick = () => {
      const ctx = statsReturnCtx;
      statsReturnCtx = null;
      document.getElementById("backToStatsBtn").classList.remove("open");
      if (ctx && ctx.tab) {
        activeTab = ctx.tab;
        document.querySelectorAll("#tabBar .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === activeTab));
      }
      setAppView("stats");
      if (ctx && typeof ctx.scrollTop === "number") {
        setTimeout(() => { const sv = document.getElementById("statsView"); if (sv) sv.scrollTop = ctx.scrollTop; }, 20);
      }
    };

    yFrom.onchange = () => { if (+yFrom.value > +yTo.value) yTo.value = yFrom.value; applyFilters(false); };
    yTo.onchange = () => { if (+yTo.value < +yFrom.value) yFrom.value = yTo.value; applyFilters(false); };
    let searchTimer = null;
    const mapSearchInp = document.getElementById("searchInput");
    mapSearchInp.oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => applyFilters(false), 180); };
    mapSearchInp.onchange = () => { clearTimeout(searchTimer); applyFilters(false); };
    mapSearchInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); clearTimeout(searchTimer); applyFilters(false); } });
    let styleSliderTimer = null;
    document.getElementById("lineWeight").oninput = (e) => {
      document.getElementById("wVal").textContent = e.target.value;
      drawBaseW = parseFloat(e.target.value);
      clearTimeout(styleSliderTimer);
      styleSliderTimer = setTimeout(() => fastRoutesLayer.forceRedraw(), 70);
    };
    document.getElementById("lineOpacity").oninput = (e) => {
      document.getElementById("oVal").textContent = e.target.value;
      drawBaseO = parseFloat(e.target.value);
      clearTimeout(styleSliderTimer);
      styleSliderTimer = setTimeout(() => fastRoutesLayer.forceRedraw(), 70);
    };
    document.getElementById("fitBtn").onclick = () => applyFilters(true);

    function locateDevice(isAuto = false) {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(pos => {
        const ll = [pos.coords.latitude, pos.coords.longitude];
        if (myLocMarker) map.removeLayer(myLocMarker);
        myLocMarker = L.circleMarker(ll, { renderer: hiRenderer, interactive: false, radius: 8, color: "#fff", fillColor: "#38bdf8", fillOpacity: 1, weight: 2.5 }).bindTooltip(tr("Moja lokacija", "My location")).addTo(map);
        map.setView(ll, 15);
      }, () => {
        if (!isAuto) alert(tr("Geolokacija nije dostupna u ovom pregledniku (HTTP ili uskraćeno dopuštenje).", "Geolocation is not available in this browser (HTTP or permission denied)."));
      }, { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 });
    }
    document.getElementById("locateBtn").onclick = () => locateDevice(false);

    // Live Route Navigation + Turn-by-Turn Engine
    function bearingDeg(a, b) {
      const rad = Math.PI / 180;
      const lat1 = a[0] * rad, lat2 = b[0] * rad;
      const dLon = (b[1] - a[1]) * rad;
      const y = Math.sin(dLon) * Math.cos(lat2);
      const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
      return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    }

    function normAngle180(deg) {
      let a = ((deg % 360) + 360) % 360;
      if (a > 180) a -= 360;
      return a;
    }

    function buildRouteIndex(t, reversed) {
      const segsRaw = getSegments(t);
      const segs = reversed ? [...segsRaw].reverse().map(s => [...s].reverse()) : segsRaw;
      const pts = [];
      const cumDist = [];
      const breakAfter = new Set();
      const breakS = [];
      for (let si = 0; si < segs.length; si++) {
        const seg = segs[si];
        if (!seg || !seg.length) continue;
        for (let pi = 0; pi < seg.length; pi++) {
          const cur = seg[pi];
          if (pts.length === 0) {
            pts.push(cur);
            cumDist.push(0);
          } else {
            const prev = pts[pts.length - 1];
            const d = havM(prev, cur);
            const isJump = (pi === 0) || d > 250;
            if (isJump) {
              breakAfter.add(pts.length - 1);
              breakS.push(cumDist[cumDist.length - 1]);
              pts.push(cur);
              cumDist.push(cumDist[cumDist.length - 1]);
            } else {
              pts.push(cur);
              cumDist.push(cumDist[cumDist.length - 1] + d);
            }
          }
        }
      }
      return {
        segs,
        pts,
        cumDist,
        breakAfter,
        breakS,
        totalM: cumDist.length ? cumDist[cumDist.length - 1] : 0
      };
    }

    function pointAtDist(routeIdx, s) {
      const { pts, cumDist, breakAfter, totalM } = routeIdx;
      if (!pts.length) return [0, 0];
      if (s <= 0) return pts[0];
      if (s >= totalM) return pts[pts.length - 1];
      let lo = 0, hi = cumDist.length - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (cumDist[mid] <= s) lo = mid;
        else hi = mid;
      }
      if (breakAfter.has(lo)) return pts[lo];
      const d0 = cumDist[lo], d1 = cumDist[hi];
      const span = d1 - d0;
      if (span <= 0.0001) return pts[lo];
      const f = (s - d0) / span;
      return [
        pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f,
        pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f
      ];
    }

    function isNearBreakS(routeIdx, s, tolM = 25) {
      const bs = routeIdx.breakS;
      for (let i = 0; i < bs.length; i++) {
        if (Math.abs(s - bs[i]) <= tolM) return true;
      }
      return false;
    }

    function spansBreakS(routeIdx, s0, s1) {
      const bs = routeIdx.breakS;
      for (let i = 0; i < bs.length; i++) {
        if (bs[i] > s0 && bs[i] < s1) return true;
      }
      return false;
    }

    function classifyTurnAngle(angle) {
      const absA = Math.abs(angle);
      const isRight = angle > 0;
      const isEn = typeof APP_LANG !== "undefined" && APP_LANG === "en";
      if (absA < 55) return { type: isRight ? "slight_right" : "slight_left", label: isEn ? (isRight ? "Slight right" : "Slight left") : (isRight ? "Blago desno" : "Blago lijevo") };
      if (absA < 120) return { type: isRight ? "right" : "left", label: isEn ? (isRight ? "Turn right" : "Turn left") : (isRight ? "Skreni desno" : "Skreni lijevo") };
      if (absA < 155) return { type: isRight ? "sharp_right" : "sharp_left", label: isEn ? (isRight ? "Sharp right" : "Sharp left") : (isRight ? "Oštro desno" : "Oštro lijevo") };
      return { type: isRight ? "uturn_right" : "uturn_left", label: isEn ? (isRight ? "U-turn right" : "U-turn left") : (isRight ? "Polukružno desno" : "Polukružno lijevo") };
    }

    function extractRouteTurns(routeIdx) {
      const totalM = routeIdx.totalM;
      if (!routeIdx.pts.length) return [];
      const candidates = [];
      let inRun = false, runStart = 0, runEnd = 0, runSign = 0, sPeak = 0, peakDelta = 0;

      const flushRun = () => {
        if (!inRun) return;
        inRun = false;
        const wBack = Math.max(0, runStart - 20);
        const wAhead = Math.min(totalM, runEnd + 20);
        let angle = peakDelta;
        if (!spansBreakS(routeIdx, wBack, wAhead) && (runStart - wBack >= 8) && (wAhead - runEnd >= 8)) {
          const bIn = bearingDeg(pointAtDist(routeIdx, wBack), pointAtDist(routeIdx, runStart));
          const bOut = bearingDeg(pointAtDist(routeIdx, runEnd), pointAtDist(routeIdx, wAhead));
          const totalDelta = normAngle180(bOut - bIn);
          if (Math.sign(totalDelta) === Math.sign(peakDelta) && Math.abs(totalDelta) > Math.abs(peakDelta) && Math.abs(totalDelta) < 175) {
            angle = totalDelta;
          }
        }
        if (Math.abs(angle) < 28) return;
        const pt = pointAtDist(routeIdx, sPeak);
        const cls = classifyTurnAngle(angle);
        candidates.push({ s: sPeak, lat: pt[0], lon: pt[1], type: cls.type, label: cls.label, angle: Math.round(angle) });
      };

      for (let s = 25; s <= totalM - 25; s += 10) {
        if (isNearBreakS(routeIdx, s, 25)) {
          flushRun();
          continue;
        }
        const pBack = pointAtDist(routeIdx, s - 25);
        const pCur = pointAtDist(routeIdx, s);
        const pAhead = pointAtDist(routeIdx, s + 25);
        const delta = normAngle180(bearingDeg(pCur, pAhead) - bearingDeg(pBack, pCur));
        const absD = Math.abs(delta);
        const sign = delta >= 0 ? 1 : -1;

        if (absD >= 24) {
          if (inRun && sign === runSign && (s - runStart) <= 75) {
            runEnd = s;
            if (absD > Math.abs(peakDelta)) {
              peakDelta = delta;
              sPeak = s;
            }
          } else {
            flushRun();
            inRun = true;
            runStart = s;
            runEnd = s;
            runSign = sign;
            sPeak = s;
            peakDelta = delta;
          }
        } else {
          flushRun();
        }
      }
      flushRun();

      const deduped = [];
      for (let i = 0; i < candidates.length; i++) {
        const cur = candidates[i];
        if (deduped.length && (cur.s - deduped[deduped.length - 1].s) < 35) {
          if (Math.abs(cur.angle) > Math.abs(deduped[deduped.length - 1].angle)) {
            deduped[deduped.length - 1] = cur;
          }
        } else {
          deduped.push(cur);
        }
      }
      const last = routeIdx.pts[routeIdx.pts.length - 1];
      const isEn = typeof APP_LANG !== "undefined" && APP_LANG === "en";
      deduped.push({ s: totalM, lat: last[0], lon: last[1], type: "finish", label: isEn ? "Route finish" : "Cilj rute", angle: 0 });
      return deduped;
    }

    function getTurnArrowSvg(type) {
      const common = `width="34" height="34" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"`;
      switch (type) {
        case "slight_right":
          return `<svg ${common}><path d="M13 30V18l9-9"/><polyline points="15 9 22 9 22 16"/></svg>`;
        case "slight_left":
          return `<svg ${common}><path d="M23 30V18l-9-9"/><polyline points="21 9 14 9 14 16"/></svg>`;
        case "right":
          return `<svg ${common}><path d="M11 30V16a4 4 0 0 1 4-4h12"/><polyline points="21 6 27 12 21 18"/></svg>`;
        case "left":
          return `<svg ${common}><path d="M25 30V16a4 4 0 0 0-4-4H9"/><polyline points="15 6 9 12 15 18"/></svg>`;
        case "sharp_right":
          return `<svg ${common}><path d="M11 29V11l15 15"/><polyline points="26 18 26 26 18 26"/></svg>`;
        case "sharp_left":
          return `<svg ${common}><path d="M25 29V11L10 26"/><polyline points="10 18 10 26 18 26"/></svg>`;
        case "uturn_right":
          return `<svg ${common}><path d="M11 30V14a7 7 0 0 1 14 0v13"/><polyline points="19 21 25 27 31 21"/></svg>`;
        case "uturn_left":
          return `<svg ${common}><path d="M25 30V14a7 7 0 0 0-14 0v13"/><polyline points="5 21 11 27 17 21"/></svg>`;
        case "finish":
          return `<svg ${common}><path d="M10 30V7"/><path d="M10 8h15l-3 5 3 5H10" fill="currentColor" fill-opacity="0.22"/></svg>`;
        case "offroute":
          return `<svg ${common}><circle cx="18" cy="18" r="12"/><line x1="18" y1="11" x2="18" y2="19"/><circle cx="18" cy="24" r="1" fill="currentColor"/></svg>`;
        case "straight":
        default:
          return `<svg ${common}><path d="M18 30V7"/><polyline points="11 14 18 7 25 14"/></svg>`;
      }
    }

    function fmtTurnDist(m) {
      if (!isFinite(m) || m < 0) return "–";
      if (m < 15) return tr("Sad", "Now");
      if (isImperial()) {
        const ft = m * 3.28084;
        if (ft < 528) return `${Math.max(15, Math.round(ft / 10) * 10)} ft`;
        return `${(m / 1609.344).toFixed(1)} mi`;
      }
      if (m < 100) return `${Math.max(5, Math.round(m / 5) * 5)} m`;
      if (m < 1000) return `${Math.round(m / 10) * 10} m`;
      return `${(m / 1000).toFixed(1)} km`;
    }

    function projectOntoRoute(lat, lon, routeIdx, lastProjDist) {
      const { pts, cumDist, breakAfter, totalM } = routeIdx;
      if (pts.length < 2) {
        const p = pts[0] || [lat, lon];
        return { s: 0, perpDistM: havM([lat, lon], p), projLat: p[0], projLon: p[1], frac: 0 };
      }
      const mPerDegLat = 111320;
      const mPerDegLon = 111320 * Math.max(0.1, Math.cos(lat * Math.PI / 180));

      const evalSeg = (i) => {
        const a = pts[i], b = pts[i + 1];
        const ax = (a[1] - lon) * mPerDegLon, ay = (a[0] - lat) * mPerDegLat;
        const bx = (b[1] - lon) * mPerDegLon, by = (b[0] - lat) * mPerDegLat;
        const dx = bx - ax, dy = by - ay;
        const lenSq = dx * dx + dy * dy;
        let f = 0;
        if (lenSq > 0.0001) {
          f = -((ax * dx + ay * dy) / lenSq);
          if (f < 0) f = 0; else if (f > 1) f = 1;
        }
        const px = ax + f * dx, py = ay + f * dy;
        const dM = Math.sqrt(px * px + py * py);
        const s = cumDist[i] + f * (cumDist[i + 1] - cumDist[i]);
        return { dM, s, projLat: a[0] + f * (b[0] - a[0]), projLon: a[1] + f * (b[1] - a[1]) };
      };

      let best = null;
      if (lastProjDist !== null) {
        const minS = Math.max(0, lastProjDist - 120);
        const maxS = Math.min(totalM, lastProjDist + 600);
        for (let i = 0; i < pts.length - 1; i++) {
          if (breakAfter.has(i)) continue;
          if (cumDist[i + 1] < minS || cumDist[i] > maxS) continue;
          const res = evalSeg(i);
          if (!best || res.dM < best.dM) best = res;
        }
        if (best && best.dM <= 65) {
          return {
            s: best.s, perpDistM: best.dM,
            projLat: best.projLat, projLon: best.projLon,
            frac: totalM > 0 ? best.s / totalM : 0
          };
        }
      }

      best = null;
      let startBest = null;
      const startCutoff = totalM * 0.25;
      for (let i = 0; i < pts.length - 1; i++) {
        if (breakAfter.has(i)) continue;
        const res = evalSeg(i);
        if (!best || res.dM < best.dM) best = res;
        if (lastProjDist === null && cumDist[i] <= startCutoff && res.dM <= 40) {
          if (!startBest || res.dM < startBest.dM) startBest = res;
        }
      }
      if (lastProjDist === null && startBest && best && (startBest.dM - best.dM) <= 25) {
        best = startBest;
      }
      if (!best) best = { dM: 0, s: 0, projLat: pts[0][0], projLon: pts[0][1] };
      return {
        s: best.s, perpDistM: best.dM,
        projLat: best.projLat, projLon: best.projLon,
        frac: totalM > 0 ? best.s / totalM : 0
      };
    }

    function setLiveFollow(on) {
      liveNav.follow = !!on;
      document.getElementById("liveFollowBtn").classList.toggle("active", liveNav.follow);
      if (liveNav.follow && liveNav.lastPos) {
        map.panTo([liveNav.lastPos.lat, liveNav.lastPos.lon], { animate: true, duration: 0.4 });
      }
    }

    function renderLiveNavRouteOverlay() {
      if (liveNav.routeLine) { liveNavLayer.removeLayer(liveNav.routeLine); liveNav.routeLine = null; }
      if (!liveNav.routeIdx) return;
      liveNav.routeLine = L.polyline(liveNav.routeIdx.segs, {
        renderer: liveNavRenderer,
        interactive: false,
        color: "#38bdf8",
        weight: 5,
        opacity: 0.92
      }).addTo(liveNavLayer);
      if (liveNav.routeLine) liveNav.routeLine.bringToBack();
    }

    function rebuildLiveNavRoute(t, reversed) {
      liveNav.track = t;
      liveNav.reversed = !!reversed;
      liveNav.routeIdx = buildRouteIndex(t, liveNav.reversed);
      liveNav.turns = extractRouteTurns(liveNav.routeIdx);
      const epUse = (t.ep && reversed) ? [...t.ep].reverse() : (t.ep || []);
      liveNav.climbs = detectClimbs(epUse, t.km || 0);
      liveNav.lastProjDist = null;
      liveNav.lastBuzzedTurnIdx = -1;
      renderLiveNavRouteOverlay();
      if (liveNav.lastPos) {
        processLiveNavCoords(liveNav.lastPos.lat, liveNav.lastPos.lon, liveNav.lastPos.accuracy, liveNav.lastPos.speedMs, liveNav.lastPos.heading, false);
      } else {
        document.getElementById("liveRemKm").textContent = `${(liveNav.routeIdx.totalM / 1000).toFixed(2)} km`;
      }
    }

    function fmtElapsed(sec) {
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
      return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }

    async function acquireLiveWakeLock() {
      if (!liveNav.active || !("wakeLock" in navigator) || liveNav.wakeLock) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (!liveNav.active) {
          try { await sentinel.release(); } catch (_) {}
          return;
        }
        liveNav.wakeLock = sentinel;
        liveNav.wakeLock.addEventListener("release", () => { liveNav.wakeLock = null; });
      } catch (_) {}
    }

    function stopLiveNav() {
      if (liveNav.watchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(liveNav.watchId);
      }
      if (liveNav.elapsedTimer) clearInterval(liveNav.elapsedTimer);
      if (liveNav.visHandler) document.removeEventListener("visibilitychange", liveNav.visHandler);
      if (liveNav.wakeLock) { try { liveNav.wakeLock.release(); } catch (_) {} }
      liveNav.active = false;
      liveNav.watchId = null;
      liveNav.elapsedTimer = null;
      liveNav.visHandler = null;
      liveNav.wakeLock = null;
      liveNav.routeLine = null;
      liveNav.trailLine = null;
      liveNav.nextTurnMarker = null;
      liveNav.gpsMarker = null;
      liveNav.accCircle = null;
      liveNav.trailCoords = [];
      liveNav.lastPos = null;
      liveNav.lastProjDist = null;
      liveNav.lastProjFrac = null;
      liveNav.climbs = [];
      liveNav.track = null;
      liveNavLayer.clearLayers();
      const hud = document.getElementById("liveNavHud");
      hud.classList.remove("open", "warn", "offroute", "finished");
      const lcRow = document.getElementById("liveClimbRow");
      if (lcRow) lcRow.classList.remove("show");
      updateEleLiveCursor(null);
      syncLiveNavBtn();
    }

    function updateGpsMarker(lat, lon, accuracy, heading) {
      const coneHtml = (heading !== null && isFinite(heading))
        ? `<svg class="live-gps-cone" style="transform:rotate(${Math.round(heading)}deg)" viewBox="0 0 42 42"><polygon points="21,2 28,15 21,12 14,15" fill="#4ade80" stroke="#0f172a" stroke-width="1"/></svg>`
        : "";
      const icon = L.divIcon({
        className: "",
        iconSize: [42, 42],
        iconAnchor: [21, 21],
        html: `<div class="live-gps-wrap"><div class="live-gps-ring"></div>${coneHtml}<div class="live-gps-dot"></div></div>`
      });
      if (!liveNav.gpsMarker) {
        liveNav.gpsMarker = L.marker([lat, lon], { pane: "liveNavPane", interactive: false, icon }).addTo(liveNavLayer);
      } else {
        liveNav.gpsMarker.setLatLng([lat, lon]);
        liveNav.gpsMarker.setIcon(icon);
      }
      if (accuracy && isFinite(accuracy)) {
        if (!liveNav.accCircle) {
          liveNav.accCircle = L.circle([lat, lon], {
            renderer: liveNavRenderer, interactive: false, radius: Math.min(accuracy, 150),
            color: "#4ade80", weight: 1, opacity: 0.45, fillColor: "#22c55e", fillOpacity: 0.1
          }).addTo(liveNavLayer);
        } else {
          liveNav.accCircle.setLatLng([lat, lon]);
          liveNav.accCircle.setRadius(Math.min(accuracy, 150));
        }
      }
    }

    function processLiveNavCoords(lat, lon, accuracy, speedMs, heading, updateBreadcrumb = true) {
      if (!liveNav.active || !liveNav.routeIdx) return;
      const now = Date.now();
      let useHeading = (heading !== null && isFinite(heading)) ? heading : null;
      let spdKmh = (speedMs !== null && isFinite(speedMs) && speedMs >= 0) ? (speedMs * 3.6) : null;

      if (liveNav.lastPos) {
        const dM = havM([liveNav.lastPos.lat, liveNav.lastPos.lon], [lat, lon]);
        const dt = (now - liveNav.lastPos.ts) / 1000;
        if (useHeading === null && dM >= 4) {
          useHeading = bearingDeg([liveNav.lastPos.lat, liveNav.lastPos.lon], [lat, lon]);
        }
        if (spdKmh === null && dt > 0.4 && dM >= 1.5) {
          const rawKmh = (dM / dt) * 3.6;
          spdKmh = liveNav.lastSpeedKmh ? (liveNav.lastSpeedKmh * 0.4 + rawKmh * 0.6) : rawKmh;
        }
      }
      if (spdKmh === null || spdKmh < 1.2) spdKmh = 0;
      liveNav.lastSpeedKmh = spdKmh;
      liveNav.lastPos = { lat, lon, accuracy, speedMs, heading: useHeading, ts: now };

      if (updateBreadcrumb && (!accuracy || accuracy <= 45)) {
        const lastTr = liveNav.trailCoords[liveNav.trailCoords.length - 1];
        if (!lastTr || havM(lastTr, [lat, lon]) >= 5) {
          liveNav.trailCoords.push([lat, lon]);
          if (!liveNav.trailLine) {
            liveNav.trailLine = L.polyline(liveNav.trailCoords, {
              renderer: liveNavRenderer, interactive: false, color: "#22c55e", weight: 3.5, opacity: 0.9
            }).addTo(liveNavLayer);
          } else {
            liveNav.trailLine.setLatLngs(liveNav.trailCoords);
          }
        }
      }

      updateGpsMarker(lat, lon, accuracy, useHeading);

      if (liveNav.follow) {
        if (!liveNav.zoomedOnce) {
          liveNav.zoomedOnce = true;
          map.setView([lat, lon], Math.max(map.getZoom(), 16), { animate: true });
        } else {
          map.panTo([lat, lon], { animate: true, duration: 0.45 });
        }
      }

      const proj = projectOntoRoute(lat, lon, liveNav.routeIdx, liveNav.lastProjDist);
      liveNav.lastProjDist = proj.s;
      liveNav.lastProjFrac = proj.frac;
      updateEleLiveCursor(proj.frac);

      const totalM = liveNav.routeIdx.totalM;
      const doneKm = proj.s / 1000;
      const remM = Math.max(0, totalM - proj.s);
      const remKm = remM / 1000;
      const pct = Math.min(100, Math.max(0, Math.round(proj.frac * 100)));

      document.getElementById("liveDoneKm").textContent = fmtDist(doneKm, 2);
      document.getElementById("liveRemKm").textContent = fmtDist(remKm, 2);
      document.getElementById("liveSpeed").textContent = fmtSpd(spdKmh, 0);
      document.getElementById("livePct").textContent = `${pct}%`;
      document.getElementById("liveProgFill").style.width = `${pct}%`;

      let nextTurnIdx = liveNav.turns.length - 1;
      for (let i = 0; i < liveNav.turns.length; i++) {
        if (liveNav.turns[i].s > proj.s + 12) {
          nextTurnIdx = i;
          break;
        }
      }
      const nextTurn = liveNav.turns[nextTurnIdx] || { s: totalM, lat, lon, type: "finish", label: tr("Cilj rute", "Route finish") };
      const distToTurn = Math.max(0, nextTurn.s - proj.s);

      if (!liveNav.nextTurnMarker) {
        liveNav.nextTurnMarker = L.circleMarker([nextTurn.lat, nextTurn.lon], {
          renderer: liveNavRenderer, interactive: false, radius: 7,
          color: "#0f172a", fillColor: "#facc15", fillOpacity: 1, weight: 2.2
        }).addTo(liveNavLayer);
      } else {
        liveNav.nextTurnMarker.setLatLng([nextTurn.lat, nextTurn.lon]);
      }

      const hud = document.getElementById("liveNavHud");
      const arrowBox = document.getElementById("liveArrowBox");
      const distEl = document.getElementById("liveTurnDist");
      const lblEl = document.getElementById("liveTurnLbl");
      hud.classList.remove("warn", "offroute", "finished");

      if (proj.perpDistM > 50) {
        hud.classList.add("offroute");
        arrowBox.innerHTML = getTurnArrowSvg("offroute");
        distEl.textContent = fmtShortDistM(proj.perpDistM);
        lblEl.textContent = tr("Izvan rute", "Off route");
        if (navigator.vibrate && (now - liveNav.lastOffRouteBuzz) > 25000) {
          liveNav.lastOffRouteBuzz = now;
          try { navigator.vibrate([180, 100, 180]); } catch (_) {}
        }
      } else if (remM <= 35 && proj.frac > 0.85) {
        hud.classList.add("finished");
        arrowBox.innerHTML = getTurnArrowSvg("finish");
        distEl.textContent = tr("Cilj!", "Finish!");
        lblEl.textContent = tr("Ruta završena", "Route finished");
      } else {
        const showStraight = nextTurn.type === "finish" && distToTurn > 180 && liveNav.turns.length > 1;
        arrowBox.innerHTML = getTurnArrowSvg(showStraight ? "straight" : nextTurn.type);
        distEl.textContent = fmtTurnDist(distToTurn);
        lblEl.textContent = showStraight ? tr("Nastavi ravno prema cilju", "Continue straight to finish") : nextTurn.label;
        if (distToTurn <= 100 && (nextTurn.type !== "finish" || distToTurn <= 100)) {
          hud.classList.add("warn");
        }
        if (distToTurn <= 60 && liveNav.lastBuzzedTurnIdx !== nextTurnIdx) {
          liveNav.lastBuzzedTurnIdx = nextTurnIdx;
          if (navigator.vibrate) { try { navigator.vibrate(120); } catch (_) {} }
        }
      }

      const climbRow = document.getElementById("liveClimbRow");
      if (climbRow && liveNav.climbs && liveNav.climbs.length) {
        let activeC = null, activeIdx = -1, upC = null, upDistM = 99999;
        for (let ci = 0; ci < liveNav.climbs.length; ci++) {
          const c = liveNav.climbs[ci];
          if (proj.frac >= c.startFrac && proj.frac <= c.endFrac) {
            activeC = c; activeIdx = ci; break;
          }
          const ds = c.startKm * 1000 - proj.s;
          if (ds > 0 && ds <= 400 && ds < upDistM) {
            upC = c; upDistM = ds;
          }
        }
        if (activeC) {
          const spanF = Math.max(0.001, activeC.endFrac - activeC.startFrac);
          const doneC = Math.max(0, Math.min(1, (proj.frac - activeC.startFrac) / spanF));
          const remClimbKm = Math.max(0, activeC.lenKm * (1 - doneC));
          const remClimbEle = Math.max(0, Math.round(activeC.gainM * (1 - doneC)));
          const cCat = APP_LANG === "en" && activeC.cat ? activeC.cat.replace("Kat.", "Cat.") : activeC.cat;
          document.getElementById("liveClimbDot").style.background = activeC.color;
          document.getElementById("liveClimbTxt").textContent =
            `${cCat ? `[${cCat}] ` : ""}${tr("Uspon", "Climb")} ${activeIdx + 1}/${liveNav.climbs.length}: ${tr("još", "left")} ${fmtDist(remClimbKm, 2)} · ${fmtEle(remClimbEle, true)} (${activeC.avgGrade.toFixed(1)}%)`;
          climbRow.classList.add("show");
        } else if (upC) {
          const uCat = APP_LANG === "en" && upC.cat ? upC.cat.replace("Kat.", "Cat.") : upC.cat;
          document.getElementById("liveClimbDot").style.background = upC.color;
          document.getElementById("liveClimbTxt").textContent =
            `${tr("Uskoro", "Upcoming")} ${uCat ? `[${uCat}] ` : ""}${tr("uspon", "climb")} (${fmtShortDistM(upDistM)}): ${fmtDist(upC.lenKm, 1)} · ${fmtEle(upC.gainM, true)} (${upC.avgGrade.toFixed(1)}%)`;
          climbRow.classList.add("show");
        } else {
          climbRow.classList.remove("show");
        }
      } else if (climbRow) {
        climbRow.classList.remove("show");
      }

      const accTxt = accuracy ? ` · GPS ±${fmtShortDistM(accuracy)}` : "";
      const wlTxt = liveNav.wakeLock ? tr(" · ekran budan", " · screen awake") : "";
      document.getElementById("liveSub").textContent = `${liveNav.track.n}${accTxt}${wlTxt}`;
    }

    function startLiveNav(t) {
      if (!t) return;
      stopLiveNav();
      const hud = document.getElementById("liveNavHud");
      if (!navigator.geolocation) {
        document.getElementById("liveArrowBox").innerHTML = getTurnArrowSvg("offroute");
        document.getElementById("liveTurnDist").textContent = tr("GPS nije dostupan", "GPS unavailable");
        document.getElementById("liveTurnLbl").textContent = tr("Otvori aplikaciju preko HTTPS-a", "Open app over HTTPS");
        document.getElementById("liveSub").textContent = window.location.origin;
        hud.classList.add("open", "offroute");
        return;
      }

      liveNav.active = true;
      liveNav.follow = true;
      liveNav.zoomedOnce = false;
      liveNav.startTs = Date.now();
      liveNav.lastSpeedKmh = 0;
      liveNav.trailCoords = [];
      liveNav.lastOffRouteBuzz = 0;

      rebuildLiveNavRoute(t, isReversed);
      document.getElementById("liveArrowBox").innerHTML = getTurnArrowSvg("straight");
      document.getElementById("liveTurnDist").textContent = "GPS…";
      document.getElementById("liveTurnLbl").textContent = tr("Tražim signal", "Searching for signal");
      document.getElementById("liveSub").textContent = t.n;
      document.getElementById("liveDoneKm").textContent = fmtDist(0, 2);
      document.getElementById("liveSpeed").textContent = fmtSpd(0, 0);
      document.getElementById("livePct").textContent = "0%";
      document.getElementById("liveElapsed").textContent = "00:00";
      document.getElementById("liveProgFill").style.width = "0%";
      document.getElementById("liveFollowBtn").classList.add("active");
      hud.classList.add("open");

      setDetailMinimized(true);
      if (!sidebar.classList.contains("collapsed")) {
        sidebar.classList.add("collapsed");
        document.getElementById("toggleSidebarBtn").classList.remove("active");
      }
      syncLiveNavBtn();

      liveNav.elapsedTimer = setInterval(() => {
        if (!liveNav.active) return;
        const sec = Math.floor((Date.now() - liveNav.startTs) / 1000);
        document.getElementById("liveElapsed").textContent = fmtElapsed(sec);
      }, 1000);

      acquireLiveWakeLock();
      liveNav.visHandler = () => {
        if (liveNav.active && document.visibilityState === "visible") acquireLiveWakeLock();
      };
      document.addEventListener("visibilitychange", liveNav.visHandler);

      liveNav.watchId = navigator.geolocation.watchPosition(
        (pos) => {
          const c = pos.coords;
          processLiveNavCoords(c.latitude, c.longitude, c.accuracy, c.speed, c.heading, true);
        },
        (err) => {
          if (!liveNav.active) return;
          document.getElementById("liveArrowBox").innerHTML = getTurnArrowSvg("offroute");
          document.getElementById("liveTurnDist").textContent = "GPS greška";
          document.getElementById("liveTurnLbl").textContent = err.code === 1 ? "Lokacija uskraćena" : "Čekam bolji signal…";
        },
        { enableHighAccuracy: true, maximumAge: 1500, timeout: 15000 }
      );
    }

    document.getElementById("liveNavBtn").onclick = () => {
      if (!selectedTrack) return;
      if (liveNav.active && liveNav.track && liveNav.track.id === selectedTrack.id) {
        stopLiveNav();
      } else {
        startLiveNav(selectedTrack);
      }
    };
    document.getElementById("liveFollowBtn").onclick = () => setLiveFollow(!liveNav.follow);
    document.getElementById("liveStopBtn").onclick = () => stopLiveNav();

    // Servisni intervali po komponentama (Gear Maintenance)
    const GEAR_MAINT_KEY = "moje_rute_gear_maint_v1";
    function loadGearMaint() {
      try { return JSON.parse(localStorage.getItem(GEAR_MAINT_KEY) || "{}") || {}; } catch (_) { return {}; }
    }
    function saveGearMaint(obj) {
      try { localStorage.setItem(GEAR_MAINT_KEY, JSON.stringify(obj)); } catch (_) {}
    }
    function getGearComponents(g) {
      if (g.type === "Bike") {
        return [
          { key: "chain", label: tr("Lanac (provjera/zamjena)", "Chain (check/replace)"), defKm: 1500 },
          { key: "pads",  label: tr("Kočione pakne", "Brake pads"), defKm: 1200 },
          { key: "tires", label: tr("Gume / Tubeless mlijeko", "Tires / Tubeless sealant"), defKm: 2000 },
          { key: "fork",  label: tr("Servis vilice (mali servis)", "Fork service (lower leg)"), defKm: 1000 }
        ];
      }
      if (g.type === "Shoes") {
        return [{ key: "sole", label: tr("Potplat / amortizacija", "Sole / cushioning"), defKm: 700 }];
      }
      return [];
    }

    // Modal za usporedbu svih prolazaka iste rute
    let cmpDocClick = null;
    let cmpKeyDown = null;
    function closeCompareModal() {
      const m = document.getElementById("compareModal");
      if (m) m.classList.remove("open");
      if (cmpDocClick) { document.removeEventListener("click", cmpDocClick); cmpDocClick = null; }
      if (cmpKeyDown) { document.removeEventListener("keydown", cmpKeyDown); cmpKeyDown = null; }
    }
    function openCompareModal(curTrack, matches) {
      sendAppMetric("app_stats_or_compare", "compare");
      const sameIds = new Set(matches.map(x => x.id));
      const bothMatches = getMatchedRides(curTrack, true);
      let includeReverse = false;
      let selectedId = curTrack.id;
      let popOpen = true;

      const fmtCmpWx = (wx) => {
        if (!wx) return "–";
        const c1 = Number(wx.t1), c2 = Number(wx.t2);
        const v1 = isImperial() ? Math.round(c1 * 9 / 5 + 32) : c1;
        const v2 = isImperial() ? Math.round(c2 * 9 / 5 + 32) : c2;
        const u = isImperial() ? "°F" : "°C";
        return `${wxIc(wx.ic)} ${v1 === v2 ? `${v1}${u}` : `${v1}–${v2}${u}`}`;
      };

      const segEl = document.getElementById("cmpDirSeg");
      const body = document.getElementById("cmpBody");
      const renderDirSeg = () => {
        if (!segEl) return;
        if (bothMatches.length <= matches.length) {
          segEl.style.display = "none";
          segEl.innerHTML = "";
          return;
        }
        segEl.style.display = "inline-flex";
        segEl.innerHTML = `
          <button type="button" id="cmpDirSameBtn" class="${!includeReverse ? "active" : ""}">${tr("Isti smjer", "Same direction")} (${matches.length}×)</button>
          <button type="button" id="cmpDirBothBtn" class="${includeReverse ? "active" : ""}">${tr("Oba smjera", "Both directions")} (${bothMatches.length}×)</button>
        `;
        document.getElementById("cmpDirSameBtn").onclick = (e) => {
          e.stopPropagation();
          includeReverse = false;
          renderDirSeg();
          renderCompareBody();
        };
        document.getElementById("cmpDirBothBtn").onclick = (e) => {
          e.stopPropagation();
          includeReverse = true;
          renderDirSeg();
          renderCompareBody();
        };
      };

      const renderCompareBody = () => {
        const activeList = includeReverse ? bothMatches : matches;
        const sorted = [...activeList].sort((a, b) => a.d.localeCompare(b.d));
        if (!sorted.some(x => x.id === selectedId) && sorted.length) selectedId = sorted[sorted.length - 1].id;
        const bestSpdT = [...sorted].sort((a, b) => (b.spd || 0) - (a.spd || 0))[0];
        const validDur = sorted.filter(x => (x.dur || 0) > 0);
        const bestDurT = [...validDur].sort((a, b) => a.dur - b.dur)[0];
        const spds = sorted.filter(x => (x.spd || 0) > 0).map(x => x.spd);
        const avgSpd = spds.length ? (spds.reduce((s, v) => s + v, 0) / spds.length) : 0;

        document.getElementById("cmpTitle").textContent = `${tr("Usporedba prolazaka", "Pass comparison")} (${sorted.length}×)`;
        document.getElementById("cmpSub").textContent = `${curTrack.n} · ~${fmtDist(curTrack.km, 1)}`;

        const W = 680, H = 205;
        const minSpd = spds.length ? Math.max(0, Math.floor(Math.min(...spds) - 2)) : 0;
        const maxSpd = spds.length ? Math.ceil(Math.max(...spds) + 2) : 30;
        const spanSpd = Math.max(2, maxSpd - minSpd);
        const hrs = sorted.filter(x => (x.hr || 0) > 0).map(x => x.hr);
        const minHr = hrs.length ? Math.floor(Math.min(...hrs) - 10) : 90;
        const maxHr = hrs.length ? Math.ceil(Math.max(...hrs) + 10) : 190;
        const spanHr = Math.max(10, maxHr - minHr);

        const xAt = (idx) => sorted.length === 1 ? W / 2 : (45 + (idx / (sorted.length - 1)) * (W - 75));
        const spdPts = [], hrPts = [], dots = [], guides = [];
        let selCoord = null, selItem = null;
        sorted.forEach((x, idx) => {
          const px = xAt(idx);
          const isCur = x.id === selectedId;
          let py = H / 2;
          if (x.spd > 0) {
            py = H - 28 - ((x.spd - minSpd) / spanSpd) * (H - 48);
            spdPts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
            dots.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isCur ? 6 : 4}" fill="${isCur ? "#facc15" : "#38bdf8"}" stroke="#0f172a" stroke-width="1.5" style="pointer-events:none;" /><circle class="cmp-dot-hit" data-cmppick="${esc(x.id)}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="14" fill="transparent" />`);
          }
          if (x.hr > 0) {
            const hy = H - 28 - ((x.hr - minHr) / spanHr) * (H - 48);
            hrPts.push(`${px.toFixed(1)},${hy.toFixed(1)}`);
            if (!(x.spd > 0)) {
              py = hy;
              dots.push(`<circle cx="${px.toFixed(1)}" cy="${hy.toFixed(1)}" r="${isCur ? 6 : 4}" fill="${isCur ? "#facc15" : "#fb923c"}" stroke="#0f172a" stroke-width="1.5" style="pointer-events:none;" /><circle class="cmp-dot-hit" data-cmppick="${esc(x.id)}" cx="${px.toFixed(1)}" cy="${hy.toFixed(1)}" r="14" fill="transparent" />`);
            }
          }
          if (isCur) {
            selCoord = { px, py };
            selItem = x;
            guides.push(`<line x1="${px.toFixed(1)}" y1="16" x2="${px.toFixed(1)}" y2="${H-28}" stroke="rgba(250,204,21,0.45)" stroke-dasharray="3 3" />`);
          }
        });

        body.innerHTML = `
          <div class="stats-kpi">
            <div class="sk-card"><b>${sorted.length}×</b><span>${tr("Ukupno ponavljanja", "Total passes")}</span></div>
            <div class="sk-card"><b>${bestSpdT && bestSpdT.spd ? fmtSpd(bestSpdT.spd, 1) : "–"}</b><span>${tr("PR Brzina", "PR Speed")} (${bestSpdT ? esc(bestSpdT.d) : "–"})</span></div>
            <div class="sk-card"><b>${bestDurT ? fmtDur(bestDurT.dur) : "–"}</b><span>${tr("Najbrže vrijeme", "Fastest time")} (${bestDurT ? esc(bestDurT.d) : "–"})</span></div>
            <div class="sk-card"><b>${avgSpd ? fmtSpd(avgSpd, 1) : "–"}</b><span>${tr("Prosječna brzina svih prolazaka", "Average speed across passes")}</span></div>
          </div>
          <div class="chart-card">
            <div class="sec-title"><span>${tr(`Trend brzine (${spdUnit()}) i pulsa (bpm)`, `Speed (${spdUnit()}) and HR (bpm) trend`)}</span><span>${tr("Plava = Brzina · Narančasta = Puls · Žuta točka = Odabrano", "Blue = Speed · Orange = HR · Yellow dot = Selected")}</span></div>
            <div class="cmp-chart-wrap">
              <svg viewBox="0 0 ${W} ${H}" width="100%" height="205">
                <line x1="45" y1="${H-28}" x2="${W-25}" y2="${H-28}" stroke="rgba(148,163,184,0.3)" />
                <line x1="45" y1="16" x2="45" y2="${H-28}" stroke="rgba(148,163,184,0.3)" />
                <text x="6" y="24" fill="#94a3b8" font-size="10">${Math.round(spdVal(maxSpd))}</text>
                <text x="6" y="${H-25}" fill="#94a3b8" font-size="10">${Math.round(spdVal(minSpd))}</text>
                <text x="45" y="${H-10}" fill="#94a3b8" font-size="10">${sorted[0].d}</text>
                <text x="${W-95}" y="${H-10}" fill="#94a3b8" font-size="10">${sorted[sorted.length-1].d}</text>
                ${guides.join("")}
                ${spdPts.length > 1 ? `<polyline points="${spdPts.join(" ")}" fill="none" stroke="#38bdf8" stroke-width="2.4" />` : ""}
                ${hrPts.length > 1 ? `<polyline points="${hrPts.join(" ")}" fill="none" stroke="#fb923c" stroke-width="1.8" stroke-dasharray="5 4" />` : ""}
                ${dots.join("")}
              </svg>
              <div id="cmpPop" class="cmp-pop hidden"></div>
            </div>
          </div>
          <div class="tbl-wrap" style="max-height:260px;">
            <table class="stbl">
              <thead><tr><th>${tr("Datum", "Date")}</th><th>${tr("Naziv", "Name")}</th><th>${distUnit()}</th><th>${tr("Trajanje", "Duration")}</th><th>${tr("Brzina", "Speed")}</th><th>${tr("vs PR", "vs PR")}</th><th>${tr("Puls", "HR")}</th><th>${tr("Vrijeme", "Weather")}</th><th>${tr("Karta", "Map")}</th></tr></thead>
              <tbody>
                ${[...sorted].reverse().map(x => {
                  const isCur = x.id === selectedId;
                  const diff = (bestSpdT && bestSpdT.spd && x.spd) ? (x.spd - bestSpdT.spd) : null;
                  const diffTxt = diff === null ? "–" : (Math.abs(diff) < 0.05 ? `${ic("star")} PR` : `${diff > 0 ? "+" : ""}${spdVal(diff).toFixed(1)} ${spdUnit()}`);
                  const dirBadge = includeReverse ? `<span class="cmp-dir-badge ${sameIds.has(x.id) ? "" : "rev"}">${sameIds.has(x.id) ? "A→B" : "B→A"}</span>` : "";
                  return `<tr class="yr-row ${isCur ? "active" : ""}" data-cmppick="${esc(x.id)}"><td><b>${esc(x.d)}</b></td><td>${esc(x.n)}${dirBadge}</td><td>${distVal(x.km || 0).toFixed(2)}</td><td>${fmtDur(x.dur)}</td><td><b>${x.spd ? fmtSpd(x.spd, 1) : "–"}</b></td><td style="color:${Math.abs(diff||0)<0.05?"#86efac":"#cbd5e1"};">${diffTxt}</td><td>${x.hr ? `${Number(x.hr)}/${Number(x.maxhr)}` : "–"}</td><td>${fmtCmpWx(x.wx)}</td><td><button type="button" class="cmp-map-btn" data-cmpjump="${esc(x.id)}" title="${tr("Otvori na karti", "Open on map")}">↗</button></td></tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>`;

        const pop = document.getElementById("cmpPop");
        if (pop) {
          pop.onclick = (e) => e.stopPropagation();
          if (popOpen && selCoord && selItem) {
            const leftPct = Math.max(18, Math.min(82, (selCoord.px / W) * 100));
            const topPct = (selCoord.py / H) * 100;
            const placeBelow = selCoord.py < 82;
            const diff = (bestSpdT && bestSpdT.spd && selItem.spd) ? (selItem.spd - bestSpdT.spd) : null;
            const diffTxt = diff === null ? "–" : (Math.abs(diff) < 0.05 ? "PR" : `${diff > 0 ? "+" : ""}${spdVal(diff).toFixed(1)} ${spdUnit()}`);
            const dirLabel = includeReverse ? (sameIds.has(selItem.id) ? "A→B" : "B→A") : "";
            const metaParts = [dirLabel, selItem.wx ? fmtCmpWx(selItem.wx) : ""].filter(Boolean).join(" · ");
            pop.className = "cmp-pop" + (placeBelow ? " below" : "");
            pop.style.left = `${leftPct}%`;
            pop.style.top = `calc(${topPct}% ${placeBelow ? "+ 4px" : "- 12px"})`;
            pop.innerHTML = `
              <div class="cmp-pop-top">
                <b style="color:#facc15;">${esc(selItem.d)}</b>
                ${metaParts ? `<span style="font-size:11px;color:#94a3b8;">${metaParts}</span>` : ""}
              </div>
              <div class="cmp-pop-grid">
                <span>${tr("Brzina", "Speed")}: <b>${selItem.spd ? fmtSpd(selItem.spd, 1) : "–"}</b></span>
                <span>${tr("Trajanje", "Duration")}: <b>${fmtDur(selItem.dur)}</b></span>
                <span>${tr("Puls", "HR")}: <b>${selItem.hr ? `${Number(selItem.hr)}/${Number(selItem.maxhr)}` : "–"}</b></span>
                <span>${tr("vs PR", "vs PR")}: <b>${diffTxt}</b></span>
              </div>
              <div class="cmp-pop-act">
                <span style="color:#94a3b8;font-size:11px;">${fmtDist(selItem.km || 0, 2)}</span>
                <button type="button" class="cmp-map-btn" data-cmpjump="${esc(selItem.id)}">${tr("Otvori na karti", "Open on map")} ↗</button>
              </div>
            `;
          } else {
            pop.className = "cmp-pop hidden";
          }
        }

        body.querySelectorAll("[data-cmppick]").forEach(el => {
          el.onclick = (e) => {
            e.stopPropagation();
            selectedId = el.dataset.cmppick;
            popOpen = true;
            renderCompareBody();
          };
        });
        body.querySelectorAll("[data-cmpjump]").forEach(btn => {
          btn.onclick = (e) => {
            e.stopPropagation();
            const target = trackById.get(btn.dataset.cmpjump);
            closeCompareModal();
            if (target) selectTrack(target, true);
          };
        });
      };

      if (cmpDocClick) document.removeEventListener("click", cmpDocClick);
      if (cmpKeyDown) document.removeEventListener("keydown", cmpKeyDown);
      cmpDocClick = () => {
        if (!popOpen) return;
        popOpen = false;
        const pop = document.getElementById("cmpPop");
        if (pop) pop.classList.add("hidden");
      };
      cmpKeyDown = (e) => {
        if (e.key !== "Escape") return;
        if (popOpen) {
          popOpen = false;
          const pop = document.getElementById("cmpPop");
          if (pop) pop.classList.add("hidden");
        } else {
          closeCompareModal();
        }
      };
      document.addEventListener("click", cmpDocClick);
      document.addEventListener("keydown", cmpKeyDown);

      renderDirSeg();
      renderCompareBody();
      document.getElementById("compareModal").classList.add("open");
    }
    document.getElementById("closeCompareBtn").onclick = () => closeCompareModal();

    // Offline cache pločica karte duž odabrane rute
    function getBasemapTileUrls(bmKey, z, x, y) {
      const s4 = "0123"[Math.abs(x + y) % 4];
      const s3 = "abc"[Math.abs(x + y) % 3];
      switch (bmKey) {
        case "gmap": return [googleTileUrl("m", { s: s4, x, y, z })];
        case "ghyb": return [googleTileUrl("y", { s: s4, x, y, z })];
        case "gter": return [googleTileUrl("p", { s: s4, x, y, z })];
        case "dark": return [
          `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${y}/${x}`,
          `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/${z}/${y}/${x}`
        ];
        case "topo": return [`https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`];
        case "otm":  return [`https://${s3}.tile.opentopomap.org/${z}/${x}/${y}.png`];
        case "sat":  return [
          `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
          `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`
        ];
        default: return [googleTileUrl("m", { s: s4, x, y, z })];
      }
    }

    function collectRouteTiles(coords, maxTiles = 220) {
      if (!coords || !coords.length) return [];
      const sampled = [];
      let last = null;
      for (let i = 0; i < coords.length; i++) {
        if (!last || havM(last, coords[i]) >= 220) {
          sampled.push(coords[i]);
          last = coords[i];
        }
      }
      if (last !== coords[coords.length - 1]) sampled.push(coords[coords.length - 1]);

      const buildSet = (zooms) => {
        const keys = new Set();
        const out = [];
        for (const z of zooms) {
          const numT = Math.pow(2, z);
          const rad = z <= 13 ? 1 : 0;
          for (const [lat, lon] of sampled) {
            const cx = Math.floor(lonToMercX(lon) * numT);
            const cy = Math.floor(latToMercY(lat) * numT);
            for (let dx = -rad; dx <= rad; dx++) {
              for (let dy = -rad; dy <= rad; dy++) {
                const tx = cx + dx, ty = cy + dy;
                if (tx < 0 || ty < 0 || tx >= numT || ty >= numT) continue;
                const k = `${z}/${tx}/${ty}`;
                if (!keys.has(k)) {
                  keys.add(k);
                  out.push([z, tx, ty]);
                }
              }
            }
          }
        }
        return out;
      };

      for (const zooms of [[12, 13, 14, 15], [11, 12, 13, 14], [11, 12, 13]]) {
        const res = buildSet(zooms);
        if (res.length <= maxTiles || zooms.length === 3) return res.slice(0, maxTiles);
      }
      return [];
    }

    document.getElementById("offlineCacheBtn").onclick = async () => {
      if (!selectedTrack) return;
      const btn = document.getElementById("offlineCacheBtn");
      if (!("caches" in window)) {
        btn.textContent = "Nedostupno (HTTP)";
        return;
      }
      const coords = getFlatCoords(selectedTrack);
      const tiles = collectRouteTiles(coords, 220);
      if (!tiles.length) return;
      const bmKey = document.getElementById("basemapSel").value || "gmap";
      const urls = [];
      tiles.forEach(([z, x, y]) => {
        getBasemapTileUrls(bmKey, z, x, y).forEach(u => urls.push(u));
        activeTrails.forEach(tk => urls.push(`https://tile.waymarkedtrails.org/${tk}/${z}/${x}/${y}.png`));
      });
      btn.disabled = true;
      btn.innerHTML = `${ic("loader", "spin")} 0/${urls.length}…`;
      try {
        const cache = await caches.open("moje-rute-tiles-v1");
        let done = 0, ok = 0, idx = 0;
        const worker = async () => {
          while (idx < urls.length) {
            const url = urls[idx++];
            try {
              const resp = await fetch(url, { mode: "no-cors" });
              if (resp && (resp.ok || resp.type === "opaque")) {
                await cache.put(url, resp);
                ok++;
              }
            } catch (_) {}
            done++;
            if (done % 8 === 0 || done === urls.length) {
              btn.innerHTML = `${ic("loader", "spin")} ${done}/${urls.length}…`;
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker));
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: "PRUNE_TILES" });
        }
        btn.innerHTML = `${ic("check")} ${tr(`Offline (${ok} pločica)`, `Offline (${ok} tiles)`)}`;
      } catch (_) {
        btn.innerHTML = `${ic("x")} ${tr("Greška cachea", "Cache error")}`;
      } finally {
        btn.disabled = false;
      }
    };

    // Reload tracks_data.js dynamically after Upload / Garmin Sync
    function reloadDataScript(selectId = null) {
      return new Promise((resolve, reject) => {
        document.querySelectorAll("script[data-reload-tracks]").forEach(el => el.remove());
        const s = document.createElement("script");
        s.dataset.reloadTracks = "1";
        s.src = `tracks_data.js?t=${Date.now()}`;
        s.onload = () => {
          BASE_DATA = window.GARMIN_MAP_DATA || BASE_DATA;
          applyMergedTracks();
          decodedCache.clear();
          lodCache.clear();
          osmCache.clear();
          surfaceCache.clear();
          hrZonesCache.clear();
          endpointCache = null;
          explorerStatsCache = null;
          if (explorerMode) { updateExplorerHud(); explorerLayer.redraw(); }
          refreshYearSelects();
    renderCatButtons();
          applyFilters(false);
          if (typeof renderCatButtons === "function") renderCatButtons();
      if (typeof renderHomeView === "function") renderHomeView();
          if (selectId) {
            const target = trackById.get(selectId);
            if (target) {
              if (target.c === "planned" && viewMode !== "planned") setViewMode("planned");
              else if (target.c !== "planned" && viewMode !== "completed") setViewMode("completed");
              selectTrack(target, true);
            }
          }
          resolve();
        };
        s.onerror = () => reject(new Error("Neuspješno ponovno učitavanje podataka"));
        document.body.appendChild(s);
      });
    }

    async function refreshFromLocalDb(selectId = null) {
      LOCAL_ROUTES = await MojeRuteDB.getAll();
      applyMergedTracks();
      decodedCache.clear();
      lodCache.clear();
      osmCache.clear();
      surfaceCache.clear();
      hrZonesCache.clear();
      endpointCache = null;
      explorerStatsCache = null;
      if (explorerMode) { updateExplorerHud(); explorerLayer.redraw(); }
      refreshYearSelects();
      renderCatButtons();
      applyFilters(false);
      if (typeof renderCatButtons === "function") renderCatButtons();
      if (typeof renderHomeView === "function") renderHomeView();
      if (selectId) {
        const target = trackById.get(selectId);
        if (target) {
          if (target.c === "planned" && viewMode !== "planned") setViewMode("planned");
          else if (target.c !== "planned" && viewMode !== "completed") setViewMode("completed");
          selectTrack(target, true);
        }
      }
    }

    // Upload GPX/KML/KMZ/TCX/FIT/ZIP (IndexedDB lokalno + Garmin poslužitelj)
    let uploadFiles = [];
    const uploadModal = document.getElementById("uploadModal");
    const uploadInput = document.getElementById("uploadFileInput");
    const uploadDrop = document.getElementById("uploadDrop");
    const uploadStatus = document.getElementById("uploadStatus");
    const uploadTargetSel = document.getElementById("uploadTargetSel");
    const uploadGarminRow = document.getElementById("uploadGarminRow");

    function syncUploadTargetUi() {
      const serverOpt = Array.from(uploadTargetSel.options || []).find(o => o.value === "server_planned");
      if (serverOpt) {
        // Bez vlastitog poslužitelja (cloud/GitHub Pages) opcija s Garmin Connectom se ne prikazuje.
        serverOpt.disabled = !serverApiAvailable;
        serverOpt.hidden = !serverApiAvailable;
      }
      if (!serverApiAvailable && uploadTargetSel.value === "server_planned") {
        uploadTargetSel.value = "idb_planned";
      }
      const isServer = serverApiAvailable && uploadTargetSel.value === "server_planned";
      uploadGarminRow.style.display = isServer ? "flex" : "none";
    }
    let uploadTargetUserChanged = false;
    // true dok je odredište "Planirana" postavila aplikacija (GPX/KML bez vremena), a ne korisnik.
    let uploadTargetAuto = false;
    // Pojedinačna datoteka bez vremenskih oznaka: za odrađenu aktivnost nudimo polje za datum.
    let uploadNeedsDate = false;
    function syncUploadDateRow() {
      const dRow = document.getElementById("uploadDateRow");
      if (dRow) dRow.style.display = (uploadNeedsDate && uploadTargetSel.value !== "idb_planned") ? "block" : "none";
    }
    uploadTargetSel.addEventListener("change", () => {
      uploadTargetUserChanged = true;
      uploadTargetAuto = false;
      syncUploadTargetUi();
      syncUploadDateRow();
    });
    syncUploadTargetUi();

    function detectUploadTypeFromXml(doc, ext) {
      if (!doc || typeof doc.querySelector !== "function") return null;
      const e = String(ext || "").toLowerCase();
      let rawType = "";
      if (e === ".gpx") {
        const tn = doc.querySelector("trk > type, rte > type, type, metadata > keywords");
        rawType = tn ? String(tn.textContent || "").trim().toLowerCase() : "";
      } else if (e === ".tcx") {
        const act = doc.querySelector("Activity");
        rawType = act && typeof act.getAttribute === "function" ? String(act.getAttribute("Sport") || "").trim().toLowerCase() : "";
      }
      if (rawType) {
        if (/road/.test(rawType)) return "road_biking";
        if (/gravel/.test(rawType)) return "gravel_cycling";
        if (/cycl|bike|biking|mtb/.test(rawType)) return "mountain_biking";
        if (/hik|trek/.test(rawType)) return "hiking";
        if (/walk/.test(rawType)) return "walking";
      }
      if (e === ".gpx") {
        const hasTime = !!doc.querySelector("trkpt > time, rtept > time");
        if (!hasTime) return "hiking";
      }
      return null;
    }

    let uploadTypeUserChanged = false;
    const uploadTypeEl = document.getElementById("uploadTypeSel");
    if (uploadTypeEl) uploadTypeEl.onchange = () => { uploadTypeUserChanged = true; };

    function openUploadModal(defaultTarget = null) {
      if (DEMO_ONLY) { showDemoOnlyNotice(); return; }
      uploadStatus.textContent = "";
      uploadTypeUserChanged = false;
      uploadTargetUserChanged = Boolean(defaultTarget);
      if (!defaultTarget && uploadTargetAuto) uploadTargetSel.value = "idb_completed";
      uploadTargetAuto = false;
      uploadNeedsDate = false;
      const dRow = document.getElementById("uploadDateRow");
      const dInp = document.getElementById("uploadDateInp");
      const sStrip = document.getElementById("uploadSamplesStrip");
      if (dRow) dRow.style.display = "none";
      if (dInp) dInp.value = "";
      if (sStrip) sStrip.style.display = "flex";
      const effTarget = (defaultTarget === "server_planned" && !serverApiAvailable) ? "idb_planned" : defaultTarget;
      if (effTarget) uploadTargetSel.value = effTarget;
      else if (!serverApiAvailable && uploadTargetSel.value === "server_planned") uploadTargetSel.value = "idb_completed";
      syncUploadTargetUi();
      uploadModal.classList.add("open");
    }

    function setUploadFiles(fileList) {
      uploadFiles = Array.from(fileList || []);
      const nameInp = document.getElementById("uploadNameInput");
      const dRow = document.getElementById("uploadDateRow");
      const sStrip = document.getElementById("uploadSamplesStrip");
      if (dRow) dRow.style.display = "none";
      uploadNeedsDate = false;
      // Novi odabir datoteka: automatski prijedlog iz prethodnog odabira više ne vrijedi.
      if (uploadTargetAuto) {
        uploadTargetSel.value = "idb_completed";
        uploadTargetAuto = false;
        syncUploadTargetUi();
      }
      if (sStrip) sStrip.style.display = uploadFiles.length ? "none" : "flex";
      if (!uploadFiles.length) {
        document.getElementById("uploadFileName").textContent = tr("Podržano: .gpx, .tcx, .kml, .kmz, .fit, .zip, .json", "Supported: .gpx, .tcx, .kml, .kmz, .fit, .zip, .json");
        if (nameInp) nameInp.placeholder = tr("Naziv rute (opcionalno)", "Route name (optional)");
        return;
      }
      const totalKb = uploadFiles.reduce((s, f) => s + f.size, 0) / 1024;
      document.getElementById("uploadFileName").textContent = uploadFiles.length === 1
        ? `${tr("Odabrano:", "Selected:")} ${uploadFiles[0].name} (${totalKb.toFixed(1)} KB)`
        : `${tr("Odabrano", "Selected")} ${uploadFiles.length} ${tr("datoteka", "files")} (${totalKb.toFixed(1)} KB)`;
      if (uploadFiles.length === 1 && nameInp) {
        const f0 = uploadFiles[0];
        const stem = f0.name.replace(/\.(gpx|kml|kmz|tcx|fit|zip|json)$/i, "");
        nameInp.placeholder = `${tr("Predloženo:", "Suggested:")} ${stem}`;
        if (/\.kmz$/i.test(f0.name)) { uploadNeedsDate = true; syncUploadDateRow(); }
        if (/\.(gpx|tcx|kml)$/i.test(f0.name) && typeof f0.slice === "function") {
          f0.slice(0, 65536).text().then((txt) => {
            if (uploadFiles[0] !== f0) return;
            try {
              const doc = new DOMParser().parseFromString(txt, "application/xml");
              let suggested = "";
              if (/\.gpx$/i.test(f0.name)) {
                const cr = doc.documentElement ? (doc.documentElement.getAttribute("creator") || "") : "";
                const tn = doc.querySelector("trk > name, rte > name");
                const mn = doc.querySelector("metadata > name");
                suggested = (tn && tn.textContent.trim()) || ((mn && !isGenericRouteName(mn.textContent.trim(), cr)) ? mn.textContent.trim() : "");
              } else if (/\.tcx$/i.test(f0.name)) {
                const cn = doc.querySelector("Course > Name, Activity > Notes");
                suggested = cn ? cn.textContent.trim() : "";
              } else if (/\.kml$/i.test(f0.name)) {
                const pn = doc.querySelector("Placemark > name");
                const dn = doc.querySelector("Document > name");
                suggested = ((pn && pn.textContent.trim()) || (dn && dn.textContent.trim()) || "").replace(/\.(kml|kmz)$/i, "");
              }
              if (suggested) nameInp.placeholder = `${tr("Predloženo:", "Suggested:")} ${suggested}`;
              const extMatch = f0.name.match(/\.(gpx|tcx|kml)$/i);
              const ext = extMatch ? extMatch[0].toLowerCase() : "";
              if (!uploadTypeUserChanged && uploadTypeEl) {
                const detected = detectUploadTypeFromXml(doc, ext);
                if (detected) uploadTypeEl.value = detected;
              }
              if (ext === ".gpx" || ext === ".kml") {
                const hasTime = !!doc.querySelector("trkpt > time, rtept > time, when, TimeStamp > when");
                if (!hasTime && !uploadTargetUserChanged && uploadTargetSel.value === "idb_completed") {
                  uploadTargetSel.value = "idb_planned";
                  uploadTargetAuto = true;
                  syncUploadTargetUi();
                }
                uploadNeedsDate = !hasTime;
                syncUploadDateRow();
              }
            } catch (_) {}
          }).catch(() => {});
        }
      } else if (nameInp) {
        nameInp.placeholder = tr("Naziv rute (opcionalno)", "Route name (optional)");
      }
    }

    function isSampleRoute(r) {
      return !!(r && (r.sample === true || String(r.id || "").startsWith("sample-")));
    }

    async function loadSampleZipPack(useFullDemo = false) {
      if (DEMO_ONLY) { showDemoOnlyNotice(); return; }
      const nowIso = new Date().toISOString();
      let added = [];
      if (useFullDemo && window.GARMIN_MAP_DEMO_DATA) {
        const d = window.GARMIN_MAP_DEMO_DATA;
        const srcAll = [
          ...(Array.isArray(d.tracks) ? d.tracks : []),
          ...(Array.isArray(d.planned) ? d.planned.map(p => ({ ...p, c: "planned" })) : [])
        ];
        added = srcAll.map((r) => ({
          ...r,
          id: String(r.id || "").startsWith("sample-") ? String(r.id) : `sample-${r.id}`,
          sample: true,
          local: true,
          updated_at: nowIso
        }));
      } else {
        const resp = await fetch("./primjeri.zip", { cache: "no-cache" });
        if (!resp.ok) throw new Error(tr(`Ne mogu preuzeti ogledni paket (HTTP ${resp.status}).`, `Cannot download sample pack (HTTP ${resp.status}).`));
        const buf = await resp.arrayBuffer();
        const stats = { skipped: 0 };
        added = await parseAnyRouteFile("primjeri.zip", buf, "", "", "completed", { forceSportOverride: false, stats });
        for (const it of added) {
          it.id = String(it.id || "").startsWith("sample-") ? String(it.id) : `sample-${it.id}`;
          it.sample = true;
          it.local = true;
          if (!it.updated_at) it.updated_at = nowIso;
        }
      }
      await MojeRuteDB.putMany(added);
      await refreshFromLocalDb(added.length ? added[0].id : null);
      maybeAutoHideDemoRoutes();
      const totalKm = added.reduce((s, r) => s + (r.km || 0), 0);
      showSyncToast(tr(`Učitano oglednih ruta: ${added.length} (${fmtDist(totalKm, 1)}). Ne šalju se na Google Drive.`, `Loaded sample routes: ${added.length} (${fmtDist(totalKm, 1)}). Not synced to Google Drive.`), "ok", 5000);
      if (uploadModal) uploadModal.classList.remove("open");
    }
    // Web Share Target (Android, instalirana app): service worker sprema dijeljene datoteke
    // u SHARE_CACHE i otvara ?app=1&share=1. Ovdje ih preuzimamo, brišemo iz cachea i
    // predajemo u prozor Učitaj; uvoz pokreće korisnik. Poveznice se nikad ne dohvaćaju.
    async function consumeSharedFiles() {
      const params = new URLSearchParams(location.search);
      const shareFlag = params.get("share");
      if (!shareFlag || DEMO_ONLY) return;
      params.delete("share");
      const qs = params.toString();
      try { history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash); } catch (_) {}
      const files = [];
      let meta = null;
      if (typeof caches !== "undefined") {
        try {
          const cache = await caches.open("moje-rute-share-v1");
          const metaResp = await cache.match(new URL("__share/meta", location.href).href, { ignoreSearch: true });
          meta = metaResp ? await metaResp.json() : null;
          const count = Math.min(Number(meta && meta.count) || 0, 20);
          for (let i = 0; i < count; i++) {
            const r = await cache.match(new URL(`__share/${i}`, location.href).href, { ignoreSearch: true });
            if (!r) continue;
            let name = `shared-${i + 1}`;
            try { name = decodeURIComponent(r.headers.get("X-File-Name") || name); } catch (_) {}
            name = name.replace(/[\\/]/g, "_");
            files.push(new File([await r.blob()], name, { lastModified: Number(r.headers.get("X-File-Modified")) || Date.now() }));
          }
        } catch (_) {}
        try { await caches.delete("moje-rute-share-v1"); } catch (_) {}
      }
      openUploadModal();
      if (files.length) {
        setUploadFiles(files);
        uploadStatus.style.color = "var(--accent)";
        uploadStatus.textContent = tr("Datoteke su podijeljene iz druge aplikacije. Provjeri odredište i klikni Učitaj u aplikaciju.", "Files were shared from another app. Check the destination and click Import into app.");
        return;
      }
      uploadStatus.style.color = "var(--amber)";
      uploadStatus.textContent = (shareFlag === "error")
        ? tr("Dijeljenje nije uspjelo. Odaberi datoteku ovdje.", "Sharing failed. Choose the file here.")
        : tr("Primljena je samo poveznica, bez datoteke. Strava i Garmin Connect iz mobilne aplikacije dijele samo poveznicu: na webu (strava.com ili connect.garmin.com) izvezi GPX, pa ga podijeli u Moje rute ili odaberi ovdje.",
             "Only a link was received, no file. Strava and Garmin Connect mobile apps share links only: export the GPX on the web (strava.com or connect.garmin.com), then share it to Moje Rute or choose it here.");
    }

    const loadSamplesModalBtn = document.getElementById("loadSamplesModalBtn");
    if (loadSamplesModalBtn) {
      loadSamplesModalBtn.onclick = () => loadSampleZipPack(false).catch(e => showSyncToast(e.message, "err"));
    }
    const loadDemoSamplesBtn = document.getElementById("loadDemoSamplesBtn");
    if (loadDemoSamplesBtn) {
      loadDemoSamplesBtn.onclick = () => loadSampleZipPack(true).catch(e => showSyncToast(e.message, "err"));
    }
    document.getElementById("openUploadBtn").onclick = () => openUploadModal("server_planned");
    document.getElementById("openUploadQuickBtn").onclick = () => openUploadModal();
    document.getElementById("homeUploadBtn").onclick = () => openUploadModal();
    document.getElementById("closeUploadBtn").onclick = () => uploadModal.classList.remove("open");
    uploadDrop.onclick = () => uploadInput.click();
    uploadInput.onchange = (e) => { if (e.target.files.length) setUploadFiles(e.target.files); };
    uploadDrop.addEventListener("dragover", (e) => { e.preventDefault(); uploadDrop.classList.add("drag"); });
    uploadDrop.addEventListener("dragleave", () => uploadDrop.classList.remove("drag"));
    uploadDrop.addEventListener("drop", (e) => {
      e.preventDefault(); uploadDrop.classList.remove("drag");
      if (e.dataTransfer.files.length) setUploadFiles(e.dataTransfer.files);
    });

    function readBase64(file) {
      return new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(",")[1] || "");
        fr.onerror = () => reject(new Error("Greška čitanja datoteke"));
        fr.readAsDataURL(file);
      });
    }

    function isStaticHostedRuntime() {
      return /(?:^|\.)(github\.io|pages\.dev|mojerute\.app)$/i.test(location.hostname) || location.protocol === "file:" || GoogleDriveSync.hasEmbeddedClientId();
    }
    function isSelfHostedRuntime() {
      return !isStaticHostedRuntime() && !DEMO_ONLY;
    }
    function getStoredApiToken() {
      if (!isSelfHostedRuntime()) return "";
      try {
        const ls = localStorage.getItem("moje_rute_api_token") || "";
        if (ls) return ls;
        const ss = sessionStorage.getItem("moje_rute_api_token") || "";
        if (ss) {
          try { localStorage.setItem("moje_rute_api_token", ss); } catch (_) {}
          try { sessionStorage.removeItem("moje_rute_api_token"); } catch (_) {}
          return ss;
        }
      } catch (_) {}
      return "";
    }
    function setStoredApiToken(tok) {
      if (!isSelfHostedRuntime()) return;
      const val = String(tok || "").trim();
      try {
        if (val) localStorage.setItem("moje_rute_api_token", val);
        else localStorage.removeItem("moje_rute_api_token");
      } catch (_) {}
      try { sessionStorage.removeItem("moje_rute_api_token"); } catch (_) {}
    }

    async function apiFetch(url, options = {}) {
      const { silent = false, ...fetchOpts } = options;
      const makeHeaders = (tok) => {
        const h = new Headers(fetchOpts.headers || {});
        if (tok) h.set("X-API-Token", tok);
        return h;
      };
      let tok = getStoredApiToken();
      let resp = await fetch(url, { ...fetchOpts, headers: makeHeaders(tok) });
      if (resp.status === 401 && !silent) {
        const entered = prompt(tr("API zahtijeva token (MOJE_RUTE_API_TOKEN):", "API requires token (MOJE_RUTE_API_TOKEN):"), "");
        if (entered && entered.trim()) {
          tok = entered.trim();
          resp = await fetch(url, { ...fetchOpts, headers: makeHeaders(tok) });
          if (resp.ok) {
            setStoredApiToken(tok);
            serverAuthRequired = false;
            serverTokenValid = true;
            renderHomeSourceCard();
          } else if (resp.status === 401) {
            setStoredApiToken("");
          }
        } else if (tok) {
          setStoredApiToken("");
        }
      }
      return resp;
    }

    async function readJsonSafe(resp) {
      const ct = String((resp && resp.headers && typeof resp.headers.get === "function") ? (resp.headers.get("content-type") || "") : "").toLowerCase();
      const raw = typeof resp.text === "function" ? await resp.text() : "";
      const isJsonCt = ct.includes("application/json") || ct.includes("+json");
      const isEn = typeof APP_LANG !== "undefined" && APP_LANG === "en";
      if (!isJsonCt) {
        if (resp.status === 404 || resp.status === 405) {
          throw new Error(isEn ? "This action requires a self-hosted server." : "Ova radnja treba vlastiti poslužitelj (self-hosted).");
        }
        throw new Error(isEn ? `Server returned an unexpected response (HTTP ${resp.status}).` : `Poslužitelj je vratio neočekivan odgovor (HTTP ${resp.status}).`);
      }
      try {
        return raw ? JSON.parse(raw) : {};
      } catch (_) {
        if (resp.status === 404 || resp.status === 405) {
          throw new Error(isEn ? "This action requires a self-hosted server." : "Ova radnja treba vlastiti poslužitelj (self-hosted).");
        }
        throw new Error(isEn ? `Server returned invalid JSON (HTTP ${resp.status}).` : `Poslužitelj je vratio neispravan JSON (HTTP ${resp.status}).`);
      }
    }

    function presentServerUploadOutcome(res, wantedGarmin, statusEl) {
      const _tr = typeof tr === "function" ? tr : (h) => h;
      const _fd = typeof fmtDist === "function" ? fmtDist : (k, d = 2) => `${Number(k || 0).toFixed(d)} km`;
      if ((wantedGarmin && res && res.garmin_error) || (res && res.warning)) {
        const msg = (res && res.warning)
          ? String(res.warning)
          : _tr(`Spremljeno samo na poslužitelj (${_fd(res.km, 2)}) · ${res.garmin_error}`, `Saved to server only (${_fd(res.km, 2)}) · ${res.garmin_error}`);
        statusEl.style.color = "var(--amber)";
        statusEl.textContent = msg;
        showSyncToast(msg, "err", 6500);
        return { shouldAutoClose: false };
      }
      statusEl.style.color = "var(--m-dist)";
      statusEl.textContent = res.garmin_synced
        ? _tr(`Dodano (${_fd(res.km, 2)}) i spremljeno na Garmin Connect (Course #${res.garmin_course_id}).`, `Added (${_fd(res.km, 2)}) and saved to Garmin Connect (Course #${res.garmin_course_id}).`)
        : _tr(`Dodano na poslužitelj (${_fd(res.km, 2)}).`, `Added to server (${_fd(res.km, 2)}).`);
      return { shouldAutoClose: true };
    }

    let uploadAutoCloseTimer = null;
    document.getElementById("uploadSubmitBtn").onclick = async () => {
      clearTimeout(uploadAutoCloseTimer);
      if (!uploadFiles.length) { uploadStatus.textContent = tr("Najprije odaberi barem jednu datoteku.", "Please select at least one file first."); return; }
      const btn = document.getElementById("uploadSubmitBtn");
      const mode = uploadTargetSel.value;
      const customName = uploadFiles.length === 1 ? document.getElementById("uploadNameInput").value.trim() : "";
      const sportType = document.getElementById("uploadTypeSel").value;
      btn.disabled = true;
      uploadStatus.style.color = "var(--accent)";
      uploadStatus.textContent = tr("Obrađujem datoteke...", "Processing files...");
      let shouldClose = true;
      try {
        if (mode === "server_planned") {
          const fileObj = uploadFiles[0];
          const data_b64 = await readBase64(fileObj);
          const wantedGarmin = document.getElementById("uploadGarminChk").checked;
          const resp = await apiFetch("/api/upload-planned", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              filename: fileObj.name,
              data_b64,
              name: customName,
              activity_type: sportType,
              sync_garmin: wantedGarmin,
            })
          });
          if (!resp.ok) {
            let errTxt = `HTTP ${resp.status}`;
            try { const j = await readJsonSafe(resp); if (j.error) errTxt = j.error; } catch (e) { if (e && e.message) errTxt = e.message; }
            if (resp.status === 409) {
              uploadStatus.style.color = "var(--amber)";
              uploadStatus.textContent = errTxt;
              showSyncToast(errTxt, "err", 6000);
              return;
            }
            throw new Error(errTxt);
          }
          const res = await readJsonSafe(resp);
          await reloadDataScript(res.id);
          shouldClose = presentServerUploadOutcome(res, wantedGarmin, uploadStatus).shouldAutoClose;
        } else {
          const targetMode = mode === "idb_planned" ? "planned" : "completed";
          const customDate = document.getElementById("uploadDateInp")?.value || "";
          const nowIso = new Date().toISOString();
          const added = [];
          const stats = { skipped: 0, oversized: 0, duplicates: 0, unsupported: 0, noGps: 0 };
          const budget = { inflated: 0, entries: 0 };
          const partialResults = [];
          const onProgress = (done, total, found) => {
            uploadStatus.textContent = tr(
              `Obrađujem datoteke: ${done}/${total} (${found} ${fmtRuteWord(found)})...`,
              `Processing files: ${done}/${total} (${found} ${fmtRuteWord(found)})...`
            );
          };
          let importErr = null;
          try {
            for (const f of uploadFiles) {
              if (f.size > 1.8 * 1024 * 1024 * 1024) {
                throw new Error(tr(
                  "Arhiva je u ZIP64 formatu (veća od 4 GB). Raspakiraj je i učitaj datoteke DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip (možeš ih označiti sve odjednom).",
                  "Archive uses ZIP64 format (larger than 4 GB). Extract it and upload DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip files (you can select all of them at once)."
                ));
              }
              const buf = await f.arrayBuffer();
              const items = await parseAnyRouteFile(f.name, buf, customName, sportType, targetMode, { forceSportOverride: uploadTypeUserChanged, stats, budget, partialResults, onProgress });
              for (const it of items) {
                if (customDate && !it.dur && /^\d{4}-\d{2}-\d{2}$/.test(customDate)) {
                  it.d = customDate;
                  it.y = parseInt(customDate.slice(0, 4), 10);
                  it.m = parseInt(customDate.slice(5, 7), 10);
                }
                if (!it.updated_at) it.updated_at = nowIso;
                added.push(it);
              }
            }
          } catch (e) {
            importErr = e;
            if (!added.length && partialResults.length) {
              for (const it of partialResults) {
                if (!it.updated_at) it.updated_at = nowIso;
                added.push(it);
              }
            }
          }
          const dedup = filterDuplicateImportedRoutes(added, LOCAL_ROUTES);
          stats.duplicates = dedup.duplicates;
          const uniqueAdded = dedup.unique;
          if (uniqueAdded.length) {
            clearDriveTombstonesFor(uniqueAdded.map(r => r.id));
            await MojeRuteDB.putMany(uniqueAdded);
            const firstExt = ((uploadFiles[0] && uploadFiles[0].name) || "").split(".").pop().toLowerCase();
            const fmtTag = /^(gpx|fit|tcx|kml|kmz|zip|json|gz)$/.test(firstExt) ? firstExt : "other";
            sendAppMetric(uploadFiles.some(f => /\.zip$/i.test(f.name || "")) ? "app_import_zip" : "app_import_file", fmtTag);
            await refreshFromLocalDb(uniqueAdded.length === 1 ? uniqueAdded[0].id : null);
            maybeAutoHideDemoRoutes(uniqueAdded.length);
            await syncCloudIfSignedIn();
          }
          if (importErr) throw importErr;
          uploadStatus.style.color = "var(--m-dist)";
          const totalKm = uniqueAdded.reduce((s, r) => s + (r.km || 0), 0);
          const skipNote = stats.skipped > 0
            ? ` · ${stats.skipped} ${fmtCount(stats.skipped, ["neispravna datoteka preskočena", "neispravne datoteke preskočene", "neispravnih datoteka preskočeno"], ["invalid file skipped", "invalid files skipped"])}`
            : "";
          const overNote = stats.oversized > 0
            ? ` · ${stats.oversized} ${fmtCount(stats.oversized, ["prevelika datoteka preskočena", "prevelike datoteke preskočene", "prevelikih datoteka preskočeno"], ["oversized file skipped", "oversized files skipped"])} (${tr("više od 25 MB", "over 25 MB")})`
            : "";
          const noGpsNote = stats.noGps > 0
            ? ` · ${stats.noGps} ${fmtCount(stats.noGps, ["aktivnost bez GPS-a", "aktivnosti bez GPS-a", "aktivnosti bez GPS-a"], ["activity without GPS", "activities without GPS"])}`
            : "";
          const unsupNote = stats.unsupported > 0
            ? ` · ${stats.unsupported} ${fmtCount(stats.unsupported, ["aktivnost nepodržanog tipa preskočena", "aktivnosti nepodržanog tipa preskočene", "aktivnosti nepodržanog tipa preskočeno"], ["unsupported activity skipped", "unsupported activities skipped"])} (${tr("trčanje, plivanje…", "running, swimming…")})`
            : "";
          const dupNote = stats.duplicates > 0
            ? ` · ${stats.duplicates} ${fmtCount(stats.duplicates, ["duplikat preskočen", "duplikata preskočena", "duplikata preskočeno"], ["duplicate skipped", "duplicates skipped"])}`
            : "";
          uploadStatus.textContent = uniqueAdded.length
            ? tr(
                `Spremljeno u IndexedDB: ${uniqueAdded.length} ${fmtRuteWord(uniqueAdded.length)} (${fmtDist(totalKm, 1)})${skipNote}${overNote}${noGpsNote}${unsupNote}${dupNote}.`,
                `Saved to IndexedDB: ${uniqueAdded.length} ${fmtRuteWord(uniqueAdded.length)} (${fmtDist(totalKm, 1)})${skipNote}${overNote}${noGpsNote}${unsupNote}${dupNote}.`
              )
            : tr(
                `Nema novih ruta za spremanje${overNote}${noGpsNote}${unsupNote}${dupNote}${skipNote}.`,
                `No new routes to save${overNote}${noGpsNote}${unsupNote}${dupNote}${skipNote}.`
              );
        }
        uploadFiles = [];
        document.getElementById("uploadNameInput").value = "";
        uploadInput.value = "";
        if (shouldClose) {
          uploadAutoCloseTimer = setTimeout(() => uploadModal.classList.remove("open"), 1100);
        }
      } catch (err) {
        uploadStatus.style.color = "var(--m-hr)";
        uploadStatus.textContent = `${tr("Greška:", "Error:")} ${err.message}`;
      } finally {
        btn.disabled = false;
      }
    };

    let syncToastTimer = null;
    function _setSyncToastState(variant = "", durationMs = 4500) {
      const el = document.getElementById("syncToast");
      if (!el) return null;
      clearTimeout(syncToastTimer);
      el.className = variant ? `show ${variant}` : "show";
      if (durationMs > 0) {
        syncToastTimer = setTimeout(() => { el.className = ""; }, durationMs);
      }
      return el;
    }
    function showSyncToast(text, variant = "", durationMs = 4500) {
      const el = _setSyncToastState(variant, durationMs);
      if (el) el.textContent = String(text ?? "");
    }
    function showSyncToastHtml(html, variant = "", durationMs = 4500) {
      const el = _setSyncToastState(variant, durationMs);
      if (el) el.innerHTML = html;
    }

    document.getElementById("syncLatestBtn").onclick = async () => {
      const btn = document.getElementById("syncLatestBtn");
      const oldHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `${ic("loader", "spin")} <span class="hide-sm">Sync…</span>`;
      showSyncToastHtml(`${ic("loader", "spin")} Provjeravam Garmin Connect…`, "", 0);
      try {
        const resp = await apiFetch("/api/sync-latest", { method: "POST" });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
        if (res.garmin === "not_connected") {
          serverHealth = { ...(serverHealth || {}), garmin_connected: false };
          renderHomeSourceCard();
          await reloadDataScript(null);
          showSyncToast(res.message || "Garmin nije povezan, pokreni --login", "err", 6000);
          return;
        }
        const sum = res.summary || {};
        const addedCnt = Number(sum.added_count || 0);
        const newest = (Array.isArray(sum.added) && sum.added[0]) || sum.latest || null;
        if (addedCnt > 0) {
          await reloadDataScript(newest ? newest.id : null);
          const msg = addedCnt === 1 && newest
            ? `${ic("check")} Dodano: <b>${esc(newest.n)}</b> (${Number(newest.km || 0).toFixed(1)} km)`
            : `${ic("check")} Dodano ${addedCnt} novih aktivnosti${newest ? ` · zadnja: <b>${esc(newest.n)}</b>` : ""}`;
          showSyncToastHtml(msg, "ok", 5500);
        } else {
          const tail = sum.latest ? ` (zadnja: ${esc(sum.latest.d)} · ${esc(sum.latest.n)})` : "";
          showSyncToastHtml(`${ic("check")} Nema novih aktivnosti${tail}`, "", 4000);
        }
      } catch (err) {
        showSyncToastHtml(`${ic("alert")} Sync nije uspio: ${esc(err.message)}`, "err", 6000);
      } finally {
        btn.innerHTML = oldHtml;
        btn.disabled = false;
      }
    };

    function formatSyncDoneToast(summary) {
      const tot = Number((summary && summary.total) || 0);
      const pl = Number((summary && summary.planned_count) || 0);
      const isEn = typeof APP_LANG !== "undefined" && APP_LANG === "en";
      const loc = isEn ? "en-US" : "hr-HR";
      if (isEn) {
        return `Synced: ${tot.toLocaleString(loc)} ${tot === 1 ? "route" : "routes"}, ${pl.toLocaleString(loc)} planned`;
      }
      const rWord = (tot % 10 >= 2 && tot % 10 <= 4 && (tot % 100 < 12 || tot % 100 > 14)) ? "rute" : "ruta";
      return `Sinkronizirano: ${tot.toLocaleString(loc)} ${rWord}, ${pl.toLocaleString(loc)} planiranih`;
    }

    async function pollSyncStatusUntilDone(fetchStatusFn, waitFn, onProgress, maxWaitMs = 960000, expectedJobId = "") {
      const startedAt = Date.now();
      let intervalMs = 3000;
      const transientCodes = new Set([429, 502, 503, 504]);
      while (true) {
        if (Date.now() - startedAt > maxWaitMs) {
          throw new Error("Sinkronizacija još traje na poslužitelju — provjeri uskoro.");
        }
        await waitFn(intervalMs);
        intervalMs = Math.min(10000, Math.round(intervalMs * 1.4));
        let stResp;
        try {
          stResp = await fetchStatusFn();
        } catch (_) {
          continue;
        }
        if (transientCodes.has(stResp.status)) continue;
        let st = null;
        try {
          st = await stResp.json();
        } catch (_) {
          continue;
        }
        if (!stResp.ok || !st || !st.ok) {
          throw new Error((st && st.error) || `HTTP ${stResp.status}`);
        }
        if (st.status === "idle" || (expectedJobId && st.job_id && st.job_id !== expectedJobId)) {
          throw new Error("Status sinkronizacije nije poznat (poslužitelj je možda restartan). Osvježi stranicu za provjeru.");
        }
        if (st.status === "running") {
          if (onProgress) onProgress(st.progress || {});
          continue;
        }
        if (st.status === "error") {
          throw new Error(st.error || "Sinkronizacija nije uspjela");
        }
        return st.summary || {};
      }
    }

    document.getElementById("syncGarminBtn").onclick = async () => {
      const btn = document.getElementById("syncGarminBtn");
      const oldHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `${ic("loader", "spin")} Sinkroniziram...`;
      showSyncToastHtml(`${ic("loader", "spin")} Pokrećem sinkronizaciju s Garmin Connectom…`, "", 0);
      try {
        const resp = await apiFetch("/api/sync-garmin", { method: "POST" });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
        if (res.garmin === "not_connected") {
          serverHealth = { ...(serverHealth || {}), garmin_connected: false };
          renderHomeSourceCard();
          await reloadDataScript(null);
          showSyncToast(res.message || "Garmin nije povezan, pokreni --login", "err", 6000);
          btn.innerHTML = oldHtml;
          return;
        }
        let finalSummary = res.summary || null;
        if (resp.status === 202 || res.status === "running") {
          const jobQs = res.job_id ? `?job_id=${encodeURIComponent(res.job_id)}` : "";
          finalSummary = await pollSyncStatusUntilDone(
            () => apiFetch(`/api/sync-status${jobQs}`),
            (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            (pr) => {
              const detail = pr.total > 0 ? ` (${Number(pr.done || 0)}/${Number(pr.total)})` : "";
              const stage = pr.stage ? esc(pr.stage) : "Sinkronizacija u tijeku";
              showSyncToastHtml(`${ic("loader", "spin")} ${stage}${detail}…`, "", 0);
            },
            960000,
            res.job_id || ""
          );
        }
        await reloadDataScript(null);
        apiFetch("/api/health").then(r => r.ok ? r.json() : null).then(h => {
          if (h) { serverHealth = h; renderHomeSourceCard(); }
        }).catch(() => {});
        const plannedCnt = Number((finalSummary && finalSummary.planned_count) || 0);
        showSyncToastHtml(`${ic("check")} ${esc(formatSyncDoneToast(finalSummary))}`, "ok", 5500);
        btn.innerHTML = `${ic("check")} (${plannedCnt} ${tr("pl.", "plan.")})`;
        setTimeout(() => { btn.innerHTML = oldHtml; }, 2500);
      } catch (err) {
        showSyncToast(`${tr("Sync nije uspio:", "Sync failed:")} ${err.message}`, "err", 8000);
        btn.innerHTML = oldHtml;
      } finally {
        btn.disabled = false;
      }
    };

    document.getElementById("delPlanBtn").onclick = async () => {
      if (!selectedTrack) return;
      if (selectedTrack.local) {
        if (!confirm(tr(`Obrisati lokalnu rutu "${selectedTrack.n}" iz preglednika?`, `Delete local route "${selectedTrack.n}" from browser?`))) return;
        const delId = selectedTrack.id;
        recordDriveTombstone(delId);
        await MojeRuteDB.remove(delId);
        closeDetailCard();
        await refreshFromLocalDb(null);
        await syncCloudIfSignedIn();
        return;
      }
      if (!selectedTrack.id.startsWith("plan_")) return;
      if (!confirm(tr(`Obrisati lokalnu planiranu rutu "${selectedTrack.n}"?`, `Delete local planned route "${selectedTrack.n}"?`))) return;
      try {
        const resp = await apiFetch("/api/delete-planned", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: selectedTrack.id })
        });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
        closeDetailCard();
        await reloadDataScript(null);
      } catch (err) {
        alert(`${tr("Brisanje nije uspjelo:", "Delete failed:")} ${err.message}`);
      }
    };

    // Modal za uređivanje rute (naziv, kategorija, oprema; Garmin sync samo na self-hostedu)
    const editTrackModal = document.getElementById("editTrackModal");
    const editNameInput = document.getElementById("editNameInput");
    const editTypeWrap = document.getElementById("editTypeWrap");
    const editTypeSel = document.getElementById("editTypeSel");
    const editGarminWrap = document.getElementById("editGarminWrap");
    const editGarminChk = document.getElementById("editGarminChk");
    const editStatus = document.getElementById("editStatus");
    const editSaveBtn = document.getElementById("editSaveBtn");

    function defaultTypeForTrack(t) {
      if (t.ty && ["mountain_biking","gravel_cycling","road_biking","cycling","hiking","walking"].includes(t.ty)) {
        return t.ty;
      }
      if (t.c === "hike") return "hiking";
      if (t.c === "walk") return "walking";
      if (t.c === "bike_mtb") return "mountain_biking";
      if (t.c === "bike_gravel") return "gravel_cycling";
      if (t.c === "bike_road") return "road_biking";
      return "cycling";
    }
    const editCommuteWrap = document.getElementById("editCommuteWrap");
    const editCommuteChk = document.getElementById("editCommuteChk");

    function isDemoTrack(t) {
      if (!t || t.local) return false;
      const id = String(t.id || "");
      if (id.startsWith("demo_")) return true;
      return !HAS_LIVE && IS_DEMO_MODE;
    }

    function buildEditedLocalTrack(rec, { name, activityType = "", cm = undefined } = {}) {
      const out = { ...rec, n: String(name || rec.n || "").trim(), updated_at: new Date().toISOString(), local: true };
      const targetType = String(activityType || "").trim();
      if (targetType === "planned" || (!targetType && rec.c === "planned")) {
        out.c = "planned";
        out.ty = "planned";
        out.cm = 0;
        out.cm_src = "manual";
      } else {
        const fallbackTy = rec.c === "planned" ? "cycling" : (rec.ty || "");
        const mapped = mapSportToCat(targetType || fallbackTy, Number(rec.km || 0), Number(rec.spd || 0), "completed");
        const norm = normalizeCategory(mapped.c, mapped.ty, cm, "manual");
        out.ty = mapped.ty;
        out.c = norm.c;
        if (cm !== undefined && cm !== null) {
          out.cm = cm ? 1 : 0;
          out.cm_src = "manual";
        }
      }
      return out;
    }

    const isBikeEditType = (ty) => ["cycling", "road_biking", "gravel_cycling", "mountain_biking", "e_bike_mountain"].includes(String(ty || "").toLowerCase());

    // Ruta se uređuje lokalno (preglednik/Drive) kad nema vlastitog poslužitelja ili je lokalna.
    const isLocalEditTarget = (t) => Boolean(t.local || String(t.id || "").startsWith("idb_") || String(t.id || "").startsWith("plan_idb_") || !serverApiAvailable);
    // Garmin Connect sync postoji samo na self-hosted poslužitelju, za Garmin aktivnost (numerički ID).
    const canSyncEditToGarmin = (t) => !isLocalEditTarget(t) && t.c !== "planned" && /^\d+$/.test(t.id);

    document.getElementById("editTrackBtn").onclick = () => {
      if (!selectedTrack || isDemoTrack(selectedTrack)) return;
      const t = selectedTrack;
      const isPlan = t.c === "planned";
      const isLocalTarget = isLocalEditTarget(t);
      const isGarminAct = canSyncEditToGarmin(t);
      document.getElementById("editTrackSub").textContent = isPlan
        ? `${tr("Planirana ruta", "Planned route")} · ${fmtDist(t.km, 1)}`
        : `${t.d} ${tr("u", "at")} ${t.t} · ${fmtDist(t.km, 1)} · ID ${t.id}`;
      editNameInput.value = t.n || "";
      const planOpt = Array.from(editTypeSel.options || []).find(o => o.value === "planned");
      if (planOpt) {
        planOpt.disabled = !isLocalTarget;
        planOpt.hidden = !isLocalTarget;
      }
      editTypeWrap.style.display = (isPlan && !isLocalTarget) ? "none" : "";
      if (!isPlan || isLocalTarget) editTypeSel.value = isPlan ? "planned" : defaultTypeForTrack(t);
      if (editCommuteWrap && editCommuteChk) {
        const showCommute = () => isBikeEditType(editTypeSel.value) && editTypeSel.value !== "planned";
        const showCm = (!isPlan || isLocalTarget) && showCommute();
        editCommuteWrap.style.display = showCm ? "flex" : "none";
        editCommuteChk.checked = showCm && Boolean(t.cm);
        if (editTypeSel) {
          editTypeSel.onchange = () => {
            editCommuteWrap.style.display = showCommute() ? "flex" : "none";
          };
        }
      }
      editGarminWrap.style.display = isGarminAct ? "flex" : "none";
      editGarminChk.checked = isGarminAct;
      editStatus.textContent = "";
      editTrackModal.classList.add("open");
      setTimeout(() => editNameInput.focus(), 40);
    };
    document.getElementById("closeEditTrackBtn").onclick = () => editTrackModal.classList.remove("open");

    let editAutoCloseTimer = null;
    editSaveBtn.onclick = async () => {
      clearTimeout(editAutoCloseTimer);
      if (!selectedTrack) return;
      const t = selectedTrack;
      if (isDemoTrack(t)) {
        editStatus.style.color = "#fca5a5";
        editStatus.textContent = tr("Demo rute se ne mogu uređivati.", "Demo routes cannot be edited.");
        return;
      }
      const isPlan = t.c === "planned";
      const isLocalTarget = isLocalEditTarget(t);
      const isGarminAct = canSyncEditToGarmin(t);
      const newName = editNameInput.value.trim();
      if (!newName) {
        editStatus.style.color = "#fca5a5";
        editStatus.textContent = tr("Unesi naziv rute.", "Enter a route name.");
        return;
      }
      editSaveBtn.disabled = true;
      editStatus.style.color = "#38bdf8";
      editStatus.textContent = (isGarminAct && editGarminChk.checked)
        ? tr("Spremam i sinkroniziram s Garmin Connectom...", "Saving and syncing to Garmin Connect...")
        : tr("Spremam promjene...", "Saving changes...");
      try {
        if (isLocalTarget) {
          const allLocal = await MojeRuteDB.getAll();
          const existing = allLocal.find(r => r && r.id === t.id) || { ...t, local: true };
          const selType = editTypeSel.value;
          const updated = buildEditedLocalTrack(existing, {
            name: newName,
            activityType: selType,
            cm: (selType === "planned" || !editCommuteChk || !isBikeEditType(selType)) ? 0 : (editCommuteChk.checked ? 1 : 0)
          });
          if (updated.c && updated.c !== "planned" && typeof activeCats !== "undefined" && !activeCats.has(updated.c)) {
            activeCats.add(updated.c);
          }
          await MojeRuteDB.putMany([updated]);
          await refreshFromLocalDb(updated.id);
          await syncCloudIfSignedIn();
          editStatus.style.color = "#86efac";
          editStatus.textContent = GoogleDriveSync.isSignedIn()
            ? tr("Spremljeno i sinkronizirano s Google Driveom.", "Saved and synced to Google Drive.")
            : tr("Spremljeno lokalno.", "Saved locally.");
          editAutoCloseTimer = setTimeout(() => editTrackModal.classList.remove("open"), 750);
          return;
        }
        const resp = await apiFetch("/api/update-activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: t.id,
            name: newName,
            activity_type: isPlan ? "" : editTypeSel.value,
            cm: (isPlan || !editCommuteChk || !isBikeEditType(editTypeSel.value)) ? 0 : (editCommuteChk.checked ? 1 : 0),
            sync_garmin: isGarminAct && editGarminChk.checked
          })
        });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
        if (res.c && res.c !== "planned" && !activeCats.has(res.c)) {
          activeCats.add(res.c);
        }
        await reloadDataScript(t.id);
        editStatus.style.color = "#86efac";
        editStatus.textContent = res.garmin_synced
          ? tr("Spremljeno i sinkronizirano s Garmin Connectom!", "Saved and synced to Garmin Connect!")
          : tr("Spremljeno lokalno.", "Saved locally.");
        editAutoCloseTimer = setTimeout(() => editTrackModal.classList.remove("open"), 750);
      } catch (err) {
        editStatus.style.color = "#fca5a5";
        editStatus.textContent = `${tr("Greška:", "Error:")} ${err.message}`;
      } finally {
        editSaveBtn.disabled = false;
      }
    };

    // --- Flyover rute (MapLibre GL JS + AWS Terrarium DEM) ---
    (function init3DViewer() {
      const modal3d = document.getElementById("modal3d");
      const open3dBtn = document.getElementById("openFlyBtn");
      const close3dBtn = document.getElementById("close3dBtn");
      const m3dTitle = document.getElementById("m3dTitle");
      const m3dSub = document.getElementById("m3dSub");
      const m3dErr = document.getElementById("m3dErr");
      const layerSel = document.getElementById("m3dLayer");
      const exagBtn = document.getElementById("m3dExag");
      const shadeBtn = document.getElementById("m3dShade");
      const pitchBtn = document.getElementById("m3dPitch");
      const resetBtn = document.getElementById("m3dReset");
      const playBtn = document.getElementById("m3dPlay");
      const speedBtn = document.getElementById("m3dSpeed");
      const followCb = document.getElementById("m3dFollow");
      const scrubEl = document.getElementById("m3dScrub");
      const kmStatEl = document.getElementById("m3dKmStat");
      const spdStatEl = document.getElementById("m3dSpdStat");
      const grdStatEl = document.getElementById("m3dGradeStat");
      const eleBoxEl = document.getElementById("m3dEleBox");
      const eleRangeEl = document.getElementById("m3dEleRange");
      const eleClipRect = document.getElementById("m3dEleClipRect");
      const eleAllPoly = document.getElementById("m3dEleAllPoly");
      const eleAllLine = document.getElementById("m3dEleAllLine");
      const eleDonePoly = document.getElementById("m3dEleDonePoly");
      const eleDoneLine = document.getElementById("m3dEleDoneLine");
      const eleCurLine = document.getElementById("m3dEleCurLine");
      const eleCurDot = document.getElementById("m3dEleCurDot");
      const eleMaxTri = document.getElementById("m3dEleMaxTri");
      const spdMaxDot = document.getElementById("m3dSpdMaxDot");
      const peakRowEl = document.getElementById("m3dPeakRow");
      const peakEleBtn = document.getElementById("m3dPeakEleBtn");
      const peakSpdBtn = document.getElementById("m3dPeakSpdBtn");

      const RASTER_SOURCES = {
        gsat_places: { tiles: ["https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}", "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}"], maxzoom: 20, attribution: "© Google" },
        gsat: { tiles: ["https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}", "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}"], maxzoom: 20, attribution: "© Google" },
        sat:  { tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"], maxzoom: 19, attribution: "© Esri" },
        etopo: { tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}"], maxzoom: 19, attribution: "© Esri" },
        otm:  { tiles: ["https://a.tile.opentopomap.org/{z}/{x}/{y}.png", "https://b.tile.opentopomap.org/{z}/{x}/{y}.png"], maxzoom: 17, attribution: "© OpenTopoMap" },
        get ghyb() { return { tiles: [googleTileUrl("y", { s: 0 }), googleTileUrl("y", { s: 1 })], maxzoom: 20, attribution: "© Google" }; }
      };
      const PLACES_OVERLAY_URL = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
      const EXAG_STEPS = [1.0, 1.4, 2.0];
      const SPEED_STEPS = [0.25, 0.5, 1, 2, 4, 8];

      let map3d = null;
      let flyMarker = null;
      let peakEleMarker = null;
      let peakSpdMarker = null;
      let exagIdx = 1;
      let speedIdx = 2; // 1x default
      let shadeOn = false;
      let targetPitch = 60;
      let activeLayer = "gsat_places";
      let flatPts = [];      // [{ lon, lat, km, ele }]
      let totalKm3d = 0;
      let trackBounds = null;
      let animId = null;
      let playing = false;
      let progress = 0;      // 0..1
      let lastTs = 0;
      let lastGradFrac = -1;
      let lastGradTs = 0;
      let smoothBearing = 0;
      let styleReady = false;
      let internalCamMove = false;
      let userZooming = false;
      let camInitialized = false;
      let camLon = 0;
      let camLat = 0;
      let camPitch = 60;
      let needInitialZoom = false;
      let initialZoomTarget = 13.4;
      let activeTrack3d = null;
      let flySpeeds = null;
      let flyEleState = null;
      let maxEleInfo = null;
      let maxSpdInfo = null;
      let telAbortCtrl = null;

      function calcBearing(a, b) {
        const toRad = Math.PI / 180;
        const lat1 = a.lat * toRad, lat2 = b.lat * toRad;
        const dLon = (b.lon - a.lon) * toRad;
        const y = Math.sin(dLon) * Math.cos(lat2);
        const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
        return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
      }

      function lerpAngle(cur, next, t) {
        const diff = ((next - cur + 540) % 360) - 180;
        return (cur + diff * t + 360) % 360;
      }

      function extractElevations(track, count) {
        if (!track || !Array.isArray(track.ep) || track.ep.length < 2) return null;
        const raw = track.ep.map(v => typeof v === "number" ? v : (Array.isArray(v) && typeof v[1] === "number" ? v[1] : null));
        if (raw.every(v => v === null)) return null;
        if (isReversed) raw.reverse();
        const out = new Array(count);
        for (let i = 0; i < count; i++) {
          const pos = (i / Math.max(1, count - 1)) * (raw.length - 1);
          const i0 = Math.floor(pos), i1 = Math.min(raw.length - 1, i0 + 1);
          const f = pos - i0;
          const v0 = raw[i0], v1 = raw[i1];
          out[i] = (v0 !== null && v1 !== null) ? (v0 + (v1 - v0) * f) : (v0 !== null ? v0 : v1);
        }
        return out;
      }

      function buildTrackData(track) {
        let segs = getSegments(track).map(s => s.slice()).filter(s => s.length >= 2);
        if (isReversed) {
          segs = segs.reverse().map(s => s.slice().reverse());
        }
        const lonLatSegs = segs.map(s => s.map(p => [p[1], p[0]]));
        const rawFlat = [];
        segs.forEach(s => s.forEach(p => rawFlat.push(p)));
        const eles = extractElevations(track, rawFlat.length);
        flatPts = [];
        let accKm = 0;
        let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
        for (let i = 0; i < rawFlat.length; i++) {
          const [lat, lon] = rawFlat[i];
          if (i > 0) accKm += havM(rawFlat[i - 1], rawFlat[i]) / 1000;
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
          flatPts.push({ lon, lat, km: accKm, ele: eles ? eles[i] : null });
        }
        totalKm3d = accKm || track.km || 0;
        trackBounds = [[minLon, minLat], [maxLon, maxLat]];
        return { lonLatSegs };
      }

      function samplePointAtKm(targetKm) {
        if (flatPts.length < 2) return null;
        const clampedKm = Math.max(0, Math.min(totalKm3d, targetKm));
        let lo = 0, hi = flatPts.length - 1;
        while (lo < hi - 1) {
          const mid = (lo + hi) >> 1;
          if (flatPts[mid].km <= clampedKm) lo = mid; else hi = mid;
        }
        const a = flatPts[lo], b = flatPts[hi];
        const span = b.km - a.km;
        const f = span > 1e-6 ? Math.max(0, Math.min(1, (clampedKm - a.km) / span)) : 0;
        return {
          lon: a.lon + (b.lon - a.lon) * f,
          lat: a.lat + (b.lat - a.lat) * f,
          km: clampedKm,
          ele: (a.ele !== null && b.ele !== null) ? (a.ele + (b.ele - a.ele) * f) : a.ele
        };
      }

      function sampleProgress(frac) {
        if (flatPts.length < 2) return null;
        const clamped = Math.max(0, Math.min(1, frac));
        const targetKm = clamped * totalKm3d;
        const cur = samplePointAtKm(targetKm);
        if (!cur) return null;
        const lookAheadKm = Math.max(0.08, Math.min(0.45, totalKm3d * 0.015));
        let bearing;
        if (totalKm3d - targetKm < 0.02 && totalKm3d > 0.02) {
          const prev = samplePointAtKm(Math.max(0, totalKm3d - lookAheadKm));
          bearing = prev ? calcBearing(prev, cur) : 0;
        } else {
          const ahead = samplePointAtKm(Math.min(totalKm3d, targetKm + lookAheadKm));
          bearing = ahead ? calcBearing(cur, ahead) : 0;
        }
        const winKm = Math.max(0.05, Math.min(0.18, totalKm3d * 0.02));
        const pPrev = samplePointAtKm(Math.max(0, cur.km - winKm));
        const pNext = samplePointAtKm(Math.min(totalKm3d, cur.km + winKm));
        let gradePct = null;
        if (pPrev && pNext && pPrev.ele !== null && pNext.ele !== null && (pNext.km - pPrev.km) > 0.015) {
          gradePct = ((pNext.ele - pPrev.ele) / ((pNext.km - pPrev.km) * 1000)) * 100;
          gradePct = Math.max(-35, Math.min(35, gradePct));
        }
        return { lon: cur.lon, lat: cur.lat, km: cur.km, ele: cur.ele, bearing, gradePct };
      }

      function speedAtProgress(frac, gradePct) {
        if (Array.isArray(flySpeeds) && flySpeeds.length >= 2) {
          const pos = Math.max(0, Math.min(1, frac)) * (flySpeeds.length - 1);
          const i0 = Math.floor(pos), i1 = Math.min(flySpeeds.length - 1, i0 + 1);
          const v = flySpeeds[i0] + (flySpeeds[i1] - flySpeeds[i0]) * (pos - i0);
          return { val: v, exact: true };
        }
        if (activeTrack3d && activeTrack3d.spd > 0) {
          const g = gradePct || 0;
          const factor = Math.max(0.35, Math.min(1.55, 1 - g * 0.045));
          return { val: activeTrack3d.spd * factor, exact: false };
        }
        return null;
      }

      function syncPeakMarkersAndSvg() {
        if (eleMaxTri && flyEleState && maxEleInfo) {
          const { mn, span, W, H } = flyEleState;
          const x = Math.max(6, Math.min(W - 6, maxEleInfo.frac * W));
          const y = H - 5 - ((maxEleInfo.ele - mn) / span) * (H - 19);
          eleMaxTri.setAttribute("points", `${x.toFixed(1)},${Math.max(2, y - 9).toFixed(1)} ${(x - 4.5).toFixed(1)},${(y - 1).toFixed(1)} ${(x + 4.5).toFixed(1)},${(y - 1).toFixed(1)}`);
          eleMaxTri.style.display = "block";
        } else if (eleMaxTri) {
          eleMaxTri.style.display = "none";
        }
        if (spdMaxDot && flyEleState && maxSpdInfo) {
          const { mn, span, W, H } = flyEleState;
          const x = Math.max(5, Math.min(W - 5, maxSpdInfo.frac * W));
          const pt = samplePointAtKm(maxSpdInfo.frac * totalKm3d);
          const eVal = pt && pt.ele !== null ? pt.ele : mn;
          const y = H - 5 - ((eVal - mn) / span) * (H - 19);
          spdMaxDot.setAttribute("cx", x.toFixed(1));
          spdMaxDot.setAttribute("cy", y.toFixed(1));
          spdMaxDot.style.display = "block";
        } else if (spdMaxDot) {
          spdMaxDot.style.display = "none";
        }
        if (peakEleBtn) {
          if (maxEleInfo) {
            peakEleBtn.style.display = "inline-flex";
            peakEleBtn.textContent = `▲ ${tr("Vrh", "Summit")}: ${fmtEle(Math.round(maxEleInfo.ele))} (${fmtDist(maxEleInfo.km, 1)})`;
            peakEleBtn.onclick = () => renderProgress(maxEleInfo.frac, followCb.checked, 0.016, true);
          } else {
            peakEleBtn.style.display = "none";
          }
        }
        if (peakSpdBtn) {
          if (maxSpdInfo) {
            peakSpdBtn.style.display = "inline-flex";
            peakSpdBtn.innerHTML = ic("gauge");
            peakSpdBtn.appendChild(document.createTextNode(` ${tr("Maks", "Max")}: ${fmtSpd(maxSpdInfo.kmh)} (${fmtDist(maxSpdInfo.km, 1)})`));
            peakSpdBtn.onclick = () => renderProgress(maxSpdInfo.frac, followCb.checked, 0.016, true);
          } else {
            peakSpdBtn.style.display = "none";
          }
        }
        if (peakRowEl) {
          peakRowEl.style.display = (maxEleInfo || maxSpdInfo) ? "flex" : "none";
        }
        if (map3d && styleReady) {
          if (peakEleMarker) { try { peakEleMarker.remove(); } catch (_) {} peakEleMarker = null; }
          if (maxEleInfo) {
            const el = document.createElement("div");
            el.className = "m3d-pin ele";
            el.textContent = `▲ ${fmtEle(Math.round(maxEleInfo.ele))}`;
            el.title = tr("Najviša točka — klikni za skok", "Highest point — click to jump");
            el.onclick = (ev) => { ev.stopPropagation(); renderProgress(maxEleInfo.frac, followCb.checked, 0.016, true); };
            peakEleMarker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([maxEleInfo.lon, maxEleInfo.lat]).addTo(map3d);
          }
          if (peakSpdMarker) { try { peakSpdMarker.remove(); } catch (_) {} peakSpdMarker = null; }
          if (maxSpdInfo) {
            const el = document.createElement("div");
            el.className = "m3d-pin spd";
            el.innerHTML = ic("gauge");
            el.appendChild(document.createTextNode(` ${maxSpdInfo.kmh.toFixed(1)} km/h`));
            el.title = tr("Najveća brzina — klikni za skok", "Top speed — click to jump");
            el.onclick = (ev) => { ev.stopPropagation(); renderProgress(maxSpdInfo.frac, followCb.checked, 0.016, true); };
            peakSpdMarker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([maxSpdInfo.lon, maxSpdInfo.lat]).addTo(map3d);
          }
        }
      }

      function setupEleChart(track) {
        flyEleState = null;
        maxEleInfo = null;
        if (!eleBoxEl) return;
        const ptsWithEle = flatPts.filter(p => p.ele !== null && Number.isFinite(p.ele));
        if (ptsWithEle.length < 2) {
          eleBoxEl.style.display = "none";
          syncPeakMarkersAndSvg();
          return;
        }
        let bestPt = ptsWithEle[0];
        for (let i = 1; i < ptsWithEle.length; i++) {
          if (ptsWithEle[i].ele > bestPt.ele) bestPt = ptsWithEle[i];
        }
        maxEleInfo = {
          ele: bestPt.ele,
          km: bestPt.km,
          lon: bestPt.lon,
          lat: bestPt.lat,
          frac: totalKm3d > 0 ? Math.max(0, Math.min(1, bestPt.km / totalKm3d)) : 0
        };
        const W = 600, H = 60, N = 64;
        const sampled = [];
        for (let i = 0; i < N; i++) {
          const pt = samplePointAtKm((i / (N - 1)) * totalKm3d);
          sampled.push(pt && pt.ele !== null ? pt.ele : ptsWithEle[0].ele);
        }
        const mn = Math.min(...sampled), mx = Math.max(...sampled), span = Math.max(5, mx - mn);
        const linePts = sampled.map((v, i) => `${((i / (N - 1)) * W).toFixed(1)},${(H - 5 - ((v - mn) / span) * (H - 19)).toFixed(1)}`).join(" ");
        const polyPts = `0,${H} ${linePts} ${W},${H}`;
        eleAllLine.setAttribute("points", linePts);
        eleAllPoly.setAttribute("points", polyPts);
        eleDoneLine.setAttribute("points", linePts);
        eleDonePoly.setAttribute("points", polyPts);
        eleRangeEl.textContent = `${Math.round(mn)}–${Math.round(mx)} ${tr("m n.v.", "m a.s.l.")}`;
        eleBoxEl.style.display = "block";
        flyEleState = { mn, span, W, H };
        syncPeakMarkersAndSvg();
      }

      async function loadTrackTelemetry(track, reversedFlag) {
        if (telAbortCtrl) { telAbortCtrl.abort(); telAbortCtrl = null; }
        flySpeeds = null;
        maxSpdInfo = null;
        if (!track) return;
        const applySpeedArray = (arr, peakObj) => {
          flySpeeds = reversedFlag ? [...arr].reverse() : arr;
          let peakFrac = 0, peakKmh = 0;
          if (peakObj && typeof peakObj.kmh === "number" && Number.isFinite(peakObj.kmh)) {
            peakKmh = peakObj.kmh;
            peakFrac = reversedFlag ? (1 - peakObj.frac) : peakObj.frac;
          } else {
            let bestI = 0;
            for (let i = 1; i < flySpeeds.length; i++) {
              if (flySpeeds[i] > flySpeeds[bestI]) bestI = i;
            }
            peakKmh = flySpeeds[bestI];
            peakFrac = flySpeeds.length > 1 ? bestI / (flySpeeds.length - 1) : 0;
          }
          peakFrac = Math.max(0, Math.min(1, peakFrac));
          const pt = samplePointAtKm(peakFrac * totalKm3d);
          if (pt && peakKmh > 0) {
            maxSpdInfo = { kmh: peakKmh, km: pt.km, lon: pt.lon, lat: pt.lat, frac: peakFrac };
          }
          syncPeakMarkersAndSvg();
          renderProgress(progress, false, 0.016);
        };
        if (Array.isArray(track.sp) && track.sp.length >= 2) {
          applySpeedArray(track.sp, null);
          return;
        }
        if (!serverApiAvailable || track.local || track.c === "planned" || String(track.id || "").startsWith("demo_")) return;
        telAbortCtrl = new AbortController();
        const myTrackId = track.id;
        try {
          const r = await apiFetch(`/api/track-telemetry?id=${encodeURIComponent(myTrackId)}`, { signal: telAbortCtrl.signal, silent: true });
          if (!r.ok) return;
          const j = await r.json();
          if (!activeTrack3d || activeTrack3d.id !== myTrackId) return;
          if (j.ok && j.has_time && Array.isArray(j.speeds) && j.speeds.length >= 2) {
            applySpeedArray(j.speeds, j.peak_speed || null);
          }
        } catch (_) {}
      }

      function applyProgressGradient(frac) {
        if (!map3d || !map3d.getLayer("route-prog-line")) return;
        if (frac <= 0.0005) {
          map3d.setPaintProperty("route-prog-line", "line-gradient", ["interpolate", ["linear"], ["line-progress"], 0, "rgba(251,146,60,0)", 1, "rgba(251,146,60,0)"]);
          return;
        }
        if (frac >= 0.9995) {
          map3d.setPaintProperty("route-prog-line", "line-gradient", ["interpolate", ["linear"], ["line-progress"], 0, "#fb923c", 1, "#fb923c"]);
          return;
        }
        const p1 = Math.max(0.0002, Math.min(0.9994, frac));
        const p2 = Math.min(0.9998, p1 + 0.0002);
        map3d.setPaintProperty("route-prog-line", "line-gradient", [
          "interpolate", ["linear"], ["line-progress"],
          0, "#fb923c",
          p1, "#fb923c",
          p2, "rgba(251,146,60,0)",
          1, "rgba(251,146,60,0)"
        ]);
      }

      function renderProgress(frac, moveCamera, dtSec, snapCamera = false) {
        progress = Math.max(0, Math.min(1, frac));
        scrubEl.value = Math.round(progress * 1000);
        const s = sampleProgress(progress);
        if (!s) return;
        kmStatEl.textContent = s.km.toFixed(1) + " / " + totalKm3d.toFixed(1) + " km" + (s.ele !== null ? (" · " + Math.round(s.ele) + " m") : "");
        const spdInfo = speedAtProgress(progress, s.gradePct);
        if (spdInfo) {
          spdStatEl.textContent = (spdInfo.exact ? "" : "~") + spdInfo.val.toFixed(1) + " km/h";
          spdStatEl.title = spdInfo.exact ? "Stvarna brzina iz GPX zapisa" : "Procijenjena brzina iz prosjeka i nagiba";
        } else {
          spdStatEl.textContent = "– km/h";
          spdStatEl.title = "";
        }
        grdStatEl.textContent = s.gradePct !== null ? `${s.gradePct >= 0 ? "+" : ""}${s.gradePct.toFixed(1)}%` : "";
        if (flyEleState && s.ele !== null) {
          const { mn, span, W, H } = flyEleState;
          const cx = progress * W;
          const cy = H - 5 - ((s.ele - mn) / span) * (H - 19);
          eleClipRect.setAttribute("width", cx.toFixed(1));
          eleCurLine.setAttribute("x1", cx.toFixed(1));
          eleCurLine.setAttribute("x2", cx.toFixed(1));
          eleCurDot.setAttribute("cx", cx.toFixed(1));
          eleCurDot.setAttribute("cy", cy.toFixed(1));
        }
        if (!map3d || !styleReady) return;

        if (flyMarker) flyMarker.setLngLat([s.lon, s.lat]);
        if (peakEleMarker && maxEleInfo) {
          peakEleMarker.getElement().classList.toggle("near", Math.abs(progress - maxEleInfo.frac) <= 0.035);
        }
        if (peakSpdMarker && maxSpdInfo) {
          peakSpdMarker.getElement().classList.toggle("near", Math.abs(progress - maxSpdInfo.frac) <= 0.035);
        }
        const nowTs = performance.now();
        if (
          lastGradFrac < 0 ||
          progress <= 0.0005 ||
          progress >= 0.9995 ||
          ((nowTs - lastGradTs) >= 120 && Math.abs(progress - lastGradFrac) >= 0.006)
        ) {
          lastGradFrac = progress;
          lastGradTs = nowTs;
          applyProgressGradient(progress);
        }
        if (moveCamera && followCb.checked && !userZooming) {
          const dt = Math.max(0.005, Math.min(0.1, dtSec || 0.016));
          if (!camInitialized || snapCamera) {
            camLon = s.lon;
            camLat = s.lat;
            smoothBearing = s.bearing;
            camPitch = targetPitch;
            camInitialized = true;
          } else {
            const posBlend = 1 - Math.exp(-6.5 * dt);
            const rotBlend = 1 - Math.exp(-3.2 * dt);
            const pitchBlend = 1 - Math.exp(-6.0 * dt);
            camLon += (s.lon - camLon) * posBlend;
            camLat += (s.lat - camLat) * posBlend;
            smoothBearing = lerpAngle(smoothBearing, s.bearing, rotBlend);
            camPitch += (targetPitch - camPitch) * pitchBlend;
          }
          const camOpts = {
            center: [camLon, camLat],
            bearing: smoothBearing,
            pitch: camPitch
          };
          if (needInitialZoom) {
            const curZ = map3d.getZoom();
            if (Math.abs(initialZoomTarget - curZ) <= 0.02 || snapCamera) {
              camOpts.zoom = initialZoomTarget;
              needInitialZoom = false;
            } else {
              camOpts.zoom = curZ + (initialZoomTarget - curZ) * (1 - Math.exp(-4.5 * dt));
            }
          }
          internalCamMove = true;
          try {
            map3d.jumpTo(camOpts);
          } finally {
            internalCamMove = false;
          }
        }
      }

      function ensureBaseLayer(key) {
        if (!map3d) return;
        const srcId = "base-" + key;
        const layerId = "layer-" + key;
        if (!map3d.getSource(srcId)) {
          const src = RASTER_SOURCES[key];
          map3d.addSource(srcId, { type: "raster", tiles: src.tiles, tileSize: 256, maxzoom: src.maxzoom, attribution: src.attribution });
        }
        if (!map3d.getLayer(layerId)) {
          const beforeId = map3d.getLayer("layer-places-overlay") ? "layer-places-overlay" : (map3d.getLayer("hillshade-layer") ? "hillshade-layer" : undefined);
          map3d.addLayer({ id: layerId, type: "raster", source: srcId, layout: { visibility: "visible" } }, beforeId);
        }
      }

      function setPlaying(next) {
        playing = next;
        playBtn.innerHTML = playing ? `${ic("pause")} ${tr("Pauza", "Pause")}` : `${ic("play")} Flyover`;
        playBtn.classList.toggle("active", !playing);
        if (animId) { cancelAnimationFrame(animId); animId = null; }
        if (!playing) return;
        if (progress >= 0.999) progress = 0;
        if (map3d && styleReady) {
          const curCenter = map3d.getCenter();
          camLon = curCenter.lng;
          camLat = curCenter.lat;
          smoothBearing = map3d.getBearing();
          camPitch = map3d.getPitch();
          camInitialized = true;
          needInitialZoom = followCb.checked && map3d.getZoom() < 13.4;
          initialZoomTarget = 13.4;
        }
        lastTs = performance.now();
        const tick = (now) => {
          if (!playing || !map3d) return;
          const dt = Math.min(0.1, (now - lastTs) / 1000);
          lastTs = now;
          const baseDurationSec = Math.max(60, Math.min(360, totalKm3d * 4.5));
          const step = (dt * SPEED_STEPS[speedIdx]) / baseDurationSec;
          const nextProg = progress + step;
          if (nextProg >= 1) {
            renderProgress(1, true, dt);
            setPlaying(false);
            return;
          }
          renderProgress(nextProg, true, dt);
          animId = requestAnimationFrame(tick);
        };
        animId = requestAnimationFrame(tick);
      }

      function close3D() {
        setPlaying(false);
        if (telAbortCtrl) { telAbortCtrl.abort(); telAbortCtrl = null; }
        activeTrack3d = null;
        flySpeeds = null;
        flyEleState = null;
        maxEleInfo = null;
        maxSpdInfo = null;
        modal3d.classList.remove("open");
        styleReady = false;
        userZooming = false;
        internalCamMove = false;
        camInitialized = false;
        needInitialZoom = false;
        if (flyMarker) { try { flyMarker.remove(); } catch (_) {} flyMarker = null; }
        if (peakEleMarker) { try { peakEleMarker.remove(); } catch (_) {} peakEleMarker = null; }
        if (peakSpdMarker) { try { peakSpdMarker.remove(); } catch (_) {} peakSpdMarker = null; }
        if (map3d) {
          try { map3d.remove(); } catch (_) {}
          map3d = null;
        }
        lastGradFrac = -1;
        lastGradTs = 0;
        m3dErr.style.display = "none";
      }

      function open3D() {
        if (!selectedTrack) return;
        if (typeof maplibregl === "undefined") {
          modal3d.classList.add("open");
          m3dErr.textContent = tr("MapLibre GL JS nije učitan. Provjeri internet vezu i osvježi stranicu.", "MapLibre GL JS failed to load. Check your internet connection and refresh the page.");
          m3dErr.style.display = "flex";
          return;
        }
        m3dErr.style.display = "none";
        m3dTitle.textContent = selectedTrack.n || tr("3D Teren", "3D Terrain");
        m3dSub.textContent = (selectedTrack.km ? selectedTrack.km + " km" : "") + (selectedTrack.ele ? (" · +" + selectedTrack.ele + " m") : "") + " · " + tr("Povuci za rotaciju / nagib", "Drag to rotate / tilt");
        modal3d.classList.add("open");
        sendAppMetric("app_3d_flyover");

        const { lonLatSegs } = buildTrackData(selectedTrack);
        if (flatPts.length < 2) {
          m3dErr.textContent = tr("Ruta nema dovoljno GPS točaka za 3D prikaz.", "Route does not have enough GPS points for 3D view.");
          m3dErr.style.display = "flex";
          return;
        }
        activeTrack3d = selectedTrack;
        maxSpdInfo = null;
        setupEleChart(selectedTrack);
        loadTrackTelemetry(selectedTrack, isReversed);
        styleReady = false;
        userZooming = false;
        internalCamMove = false;
        camInitialized = false;
        needInitialZoom = false;
        if (flyMarker) { try { flyMarker.remove(); } catch (_) {} flyMarker = null; }
        if (peakEleMarker) { try { peakEleMarker.remove(); } catch (_) {} peakEleMarker = null; }
        if (peakSpdMarker) { try { peakSpdMarker.remove(); } catch (_) {} peakSpdMarker = null; }
        if (map3d) { try { map3d.remove(); } catch (_) {} map3d = null; }
        lastGradFrac = -1;
        lastGradTs = 0;

        const initSrc = RASTER_SOURCES[activeLayer] || RASTER_SOURCES.gsat_places;
        const sources = {
          "terrarium-dem": {
            type: "raster-dem",
            tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
            tileSize: 256,
            maxzoom: 14,
            encoding: "terrarium"
          },
          "ref-places": {
            type: "raster",
            tiles: [PLACES_OVERLAY_URL],
            tileSize: 256,
            maxzoom: 16
          }
        };
        sources["base-" + activeLayer] = { type: "raster", tiles: initSrc.tiles, tileSize: 256, maxzoom: initSrc.maxzoom, attribution: initSrc.attribution };
        const layers = [
          { id: "layer-" + activeLayer, type: "raster", source: "base-" + activeLayer, layout: { visibility: "visible" } },
          { id: "layer-places-overlay", type: "raster", source: "ref-places", layout: { visibility: activeLayer === "gsat_places" ? "visible" : "none" } },
          {
            id: "hillshade-layer",
            type: "hillshade",
            source: "terrarium-dem",
            layout: { visibility: shadeOn ? "visible" : "none" },
            paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#18181b", "hillshade-highlight-color": "#f4f4f5" }
          }
        ];

        const maxPr = window.innerWidth <= 720 ? 1.25 : 1.5;
        try {
          map3d = new maplibregl.Map({
            container: "map3d",
            antialias: false,
            fadeDuration: 0,
            maxTileCacheSize: 64,
            pixelRatio: Math.min(window.devicePixelRatio || 1, maxPr),
            maxPitch: 85,
            pitch: targetPitch,
            style: {
              version: 8,
              sources,
              layers,
              terrain: { source: "terrarium-dem", exaggeration: EXAG_STEPS[exagIdx] }
            },
            bounds: trackBounds,
            fitBoundsOptions: { padding: { top: 64, bottom: 110, left: 36, right: 36 }, pitch: targetPitch, maxZoom: 15 }
          });
        } catch (err) {
          sendAppMetric("app_error_cat", "webgl_flyover");
          m3dErr.textContent = tr("WebGL 3D prikaz nije podržan u ovom pregledniku: ", "WebGL 3D view is not supported in this browser: ") + err.message;
          m3dErr.style.display = "flex";
          return;
        }

        map3d.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

        map3d.on("dragstart", (e) => {
          if (!internalCamMove && e && e.originalEvent && !userZooming && playing && followCb.checked) {
            followCb.checked = false;
          }
        });
        map3d.on("zoomstart", () => {
          if (!internalCamMove) {
            userZooming = true;
            needInitialZoom = false;
          }
        });
        map3d.on("zoomend", () => {
          if (userZooming) {
            userZooming = false;
            if (map3d) {
              const c = map3d.getCenter();
              camLon = c.lng;
              camLat = c.lat;
              camPitch = map3d.getPitch();
              smoothBearing = map3d.getBearing();
              camInitialized = true;
            }
          }
        });
        map3d.on("pitchend", (e) => {
          if (!internalCamMove && e && e.originalEvent && map3d) {
            targetPitch = Math.max(0, Math.min(80, Math.round(map3d.getPitch())));
            camPitch = targetPitch;
            pitchBtn.innerHTML = ic("angle") + " " + targetPitch + "°";
          }
        });

        const canvas3d = map3d.getCanvas();
        if (canvas3d) {
          canvas3d.addEventListener("touchstart", (e) => {
            if (e.touches && e.touches.length >= 2) {
              userZooming = true;
              needInitialZoom = false;
            }
          }, { passive: true });
          const endPinch = (e) => {
            if (userZooming && (!e.touches || e.touches.length === 0)) {
              userZooming = false;
              if (map3d) {
                const c = map3d.getCenter();
                camLon = c.lng;
                camLat = c.lat;
                camPitch = map3d.getPitch();
                smoothBearing = map3d.getBearing();
                camInitialized = true;
              }
            }
          };
          canvas3d.addEventListener("touchend", endPinch, { passive: true });
          canvas3d.addEventListener("touchcancel", endPinch, { passive: true });
        }

        map3d.on("load", () => {
          const startPt = flatPts[0], endPt = flatPts[flatPts.length - 1];
          const fullFlatCoords = flatPts.map(p => [p.lon, p.lat]);
          map3d.addSource("route-full", {
            type: "geojson",
            data: { type: "Feature", geometry: { type: "MultiLineString", coordinates: lonLatSegs } }
          });
          map3d.addSource("route-prog", {
            type: "geojson",
            lineMetrics: true,
            data: { type: "Feature", geometry: { type: "LineString", coordinates: fullFlatCoords } }
          });
          map3d.addSource("route-endpoints", {
            type: "geojson",
            data: {
              type: "FeatureCollection",
              features: [
                { type: "Feature", properties: { color: "#22c55e" }, geometry: { type: "Point", coordinates: [startPt.lon, startPt.lat] } },
                { type: "Feature", properties: { color: "#ef4444" }, geometry: { type: "Point", coordinates: [endPt.lon, endPt.lat] } }
              ]
            }
          });

          map3d.addLayer({ id: "route-casing", type: "line", source: "route-full", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#020617", "line-width": 4.5, "line-opacity": 0.72 } });
          map3d.addLayer({ id: "route-line", type: "line", source: "route-full", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#38bdf8", "line-width": 2.5, "line-opacity": 0.94 } });
          map3d.addLayer({
            id: "route-prog-line",
            type: "line",
            source: "route-prog",
            layout: { "line-cap": "round", "line-join": "round" },
            paint: {
              "line-width": 3.0,
              "line-gradient": ["interpolate", ["linear"], ["line-progress"], 0, "rgba(251,146,60,0)", 1, "rgba(251,146,60,0)"]
            }
          });
          map3d.addLayer({ id: "route-endpoints-layer", type: "circle", source: "route-endpoints", paint: { "circle-radius": 5, "circle-color": ["get", "color"], "circle-stroke-color": "#0f172a", "circle-stroke-width": 1.6 } });

          const curEl = document.createElement("div");
          curEl.className = "m3d-cursor";
          curEl.innerHTML = activityCursorSvg(activeTrack3d);
          flyMarker = new maplibregl.Marker({ element: curEl }).setLngLat([startPt.lon, startPt.lat]).addTo(map3d);

          styleReady = true;
          syncPeakMarkersAndSvg();
          renderProgress(0, false, 0.016, true);
        });
      }

      open3dBtn.addEventListener("click", open3D);
      close3dBtn.addEventListener("click", close3D);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal3d.classList.contains("open")) close3D(); });

      layerSel.addEventListener("change", () => {
        activeLayer = layerSel.value;
        if (!map3d) return;
        ensureBaseLayer(activeLayer);
        Object.keys(RASTER_SOURCES).forEach(k => {
          if (map3d.getLayer("layer-" + k)) map3d.setLayoutProperty("layer-" + k, "visibility", k === activeLayer ? "visible" : "none");
        });
        if (map3d.getLayer("layer-places-overlay")) {
          map3d.setLayoutProperty("layer-places-overlay", "visibility", activeLayer === "gsat_places" ? "visible" : "none");
        }
      });

      exagBtn.addEventListener("click", () => {
        exagIdx = (exagIdx + 1) % EXAG_STEPS.length;
        const val = EXAG_STEPS[exagIdx];
        setReliefLabel(exagBtn, val);
        if (map3d && styleReady) {
          internalCamMove = true;
          try {
            map3d.setTerrain({ source: "terrarium-dem", exaggeration: val });
          } finally {
            internalCamMove = false;
          }
        }
      });

      shadeBtn.addEventListener("click", () => {
        shadeOn = !shadeOn;
        shadeBtn.classList.toggle("active", shadeOn);
        if (map3d && map3d.getLayer("hillshade-layer")) {
          map3d.setLayoutProperty("hillshade-layer", "visibility", shadeOn ? "visible" : "none");
        }
      });

      pitchBtn.addEventListener("click", () => {
        targetPitch = targetPitch === 60 ? 35 : 60;
        pitchBtn.innerHTML = ic("angle") + " " + targetPitch + "°";
        if (map3d && !(playing && followCb.checked)) {
          camPitch = targetPitch;
          internalCamMove = true;
          map3d.once("moveend", () => { internalCamMove = false; });
          map3d.easeTo({ pitch: targetPitch, duration: 350 });
        }
      });

      followCb.addEventListener("change", () => {
        if (followCb.checked && map3d && styleReady) {
          const c = map3d.getCenter();
          camLon = c.lng;
          camLat = c.lat;
          smoothBearing = map3d.getBearing();
          camPitch = map3d.getPitch();
          camInitialized = true;
        }
      });

      resetBtn.addEventListener("click", () => {
        if (!map3d || !trackBounds) return;
        setPlaying(false);
        needInitialZoom = false;
        camInitialized = false;
        internalCamMove = true;
        map3d.once("moveend", () => { internalCamMove = false; });
        map3d.fitBounds(trackBounds, { padding: { top: 64, bottom: 110, left: 36, right: 36 }, pitch: targetPitch, bearing: 0, duration: 600 });
      });

      playBtn.addEventListener("click", () => setPlaying(!playing));

      speedBtn.addEventListener("click", () => {
        speedIdx = (speedIdx + 1) % SPEED_STEPS.length;
        speedBtn.textContent = SPEED_STEPS[speedIdx] + "×";
      });

      scrubEl.addEventListener("input", () => {
        renderProgress(Number(scrubEl.value) / 1000, followCb.checked, 0.016, true);
      });
      if (eleBoxEl) {
        let eleDragging = false;
        const scrubFromElePointer = (clientX) => {
          const rect = eleBoxEl.getBoundingClientRect();
          const frac = (clientX - rect.left) / Math.max(1, rect.width);
          renderProgress(frac, followCb.checked, 0.016, true);
        };
        eleBoxEl.addEventListener("pointerdown", (e) => {
          eleDragging = true;
          try { eleBoxEl.setPointerCapture(e.pointerId); } catch (_) {}
          scrubFromElePointer(e.clientX);
        });
        eleBoxEl.addEventListener("pointermove", (e) => {
          if (eleDragging) scrubFromElePointer(e.clientX);
        });
        eleBoxEl.addEventListener("pointerup", () => { eleDragging = false; });
        eleBoxEl.addEventListener("pointercancel", () => { eleDragging = false; });
      }
    })();

    // --- CubeTrek 3D Kocka (Three.js + AWS Terrarium DEM Diorama u pop-up prozoru) ---
    (function initCube3DViewer() {
      const bgEl = document.getElementById("modalCubeBg");
      const boxEl = document.getElementById("modalCubeBox");
      const wrapEl = document.getElementById("cubeCanvasWrap");
      const openBtn = document.getElementById("openCubeBtn");
      const closeBtn = document.getElementById("closeCubeBtn");
      const expandBtn = document.getElementById("cubeExpandBtn");
      const titleEl = document.getElementById("cubeTitle");
      const subEl = document.getElementById("cubeSub");
      const loadEl = document.getElementById("cubeLoad");
      const errEl = document.getElementById("cubeErr");
      const layerSel = document.getElementById("cubeLayer");
      const exagBtn = document.getElementById("cubeExagBtn");
      const slopeBtn = document.getElementById("cubeSlopeBtn");
      const slopeLeg = document.getElementById("cubeSlopeLeg");
      const autoBtn = document.getElementById("cubeAutoBtn");
      const panBtn = document.getElementById("cubePanBtn");
      const resetBtn = document.getElementById("cubeResetBtn");

      const EXAG_LIST = [1.0, 1.5, 2.2, 3.0];
      const SEG = 192;
      const TEX_RES = 2048;
      const BASE_H = 6.0;

      let renderer = null, scene = null, camera = null, controls = null, rafId = null;
      let hemiLight = null, sunLight = null, rimLight = null;
      function applyCubeLighting(kind) {
        const isLightMap = kind === "etopo" || kind === "otm";
        if (hemiLight) hemiLight.intensity = isLightMap ? 0.55 : 0.85;
        if (sunLight) sunLight.intensity = isLightMap ? 0.48 : 0.85;
        if (rimLight) rimLight.intensity = isLightMap ? 0.10 : 0.25;
        if (!renderer) return;
        renderer.toneMappingExposure = isLightMap ? 0.92 : 1.0;
        // ACES samo za svijetle podloge; satelit ostaje bez tone mappinga (inače ispran i blijeđi).
        const tm = isLightMap && THREE.ACESFilmicToneMapping !== undefined ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
        if (renderer.toneMapping !== tm) {
          renderer.toneMapping = tm;
          if (scene) scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
        }
      }
      let resizeObs = null;
      let exagIdx = 1; // 1.5x (CubeTrek default)
      let slopeOn = false;
      let autoRotOn = true;
      let panModeOn = false;
      let activeTex = "gsat_places";
      let openGen = 0;
      let fetchAbortCtrl = null;
      let dampFrames = 0;
      let inRender = false;
      let renderLoopFn = null;
      function kickCubeRender(frames = 45) {
        if (frames > dampFrames) dampFrames = frames;
        if (!inRender && !rafId && renderLoopFn && renderer && scene && camera) {
          rafId = requestAnimationFrame(renderLoopFn);
        }
      }

      // Active terrain state
      let state = null;

      const CUBE_PLACES_URL = (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`;
      function tileUrl(kind, z, x, y) {
        if (kind === "gsat_places" || kind === "gsat") return `https://mt${(x + y) & 1}.google.com/vt/lyrs=s&x=${x}&y=${y}&z=${z}`;
        if (kind === "ghyb") return googleTileUrl("y", { s: (x + y) & 1, x, y, z });
        if (kind === "etopo") return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
        if (kind === "otm")  return `https://${"abc"[(x + y) % 3]}.tile.opentopomap.org/${z}/${x}/${y}.png`;
        return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
      }

      function lonToTileX(lon, z) { return ((lon + 180) / 360) * (1 << z); }
      function latToTileY(lat, z) {
        const r = lat * Math.PI / 180;
        return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (1 << z);
      }

      function loadCorsImg(url, signal) {
        return new Promise((resolve) => {
          if (signal && signal.aborted) { resolve(null); return; }
          const img = new Image();
          img.crossOrigin = "anonymous";
          const onAbort = () => {
            img.onload = null; img.onerror = null;
            img.src = "";
            resolve(null);
          };
          if (signal) signal.addEventListener("abort", onAbort, { once: true });
          img.onload = () => {
            if (signal) signal.removeEventListener("abort", onAbort);
            resolve(img);
          };
          img.onerror = () => {
            if (signal) signal.removeEventListener("abort", onAbort);
            resolve(null);
          };
          img.src = url;
        });
      }

      function sampleElevUV(u, v) {
        if (!state) return 0;
        const { elevGrid } = state;
        const cu = Math.max(0, Math.min(1, u)) * SEG;
        const cv = Math.max(0, Math.min(1, v)) * SEG;
        const c0 = Math.floor(cu), c1 = Math.min(SEG, c0 + 1);
        const r0 = Math.floor(cv), r1 = Math.min(SEG, r0 + 1);
        const fc = cu - c0, fr = cv - r0;
        const stride = SEG + 1;
        const h00 = elevGrid[r0 * stride + c0], h10 = elevGrid[r0 * stride + c1];
        const h01 = elevGrid[r1 * stride + c0], h11 = elevGrid[r1 * stride + c1];
        return (h00 * (1 - fc) + h10 * fc) * (1 - fr) + (h01 * (1 - fc) + h11 * fc) * fr;
      }

      function buildSlopeCanvas() {
        const { elevGrid, metersX, metersZ } = state;
        const c = document.createElement("canvas");
        c.width = SEG; c.height = SEG;
        const ctx = c.getContext("2d");
        const img = ctx.createImageData(SEG, SEG);
        const dx = metersX / SEG, dz = metersZ / SEG;
        const stride = SEG + 1;
        for (let r = 0; r < SEG; r++) {
          for (let col = 0; col < SEG; col++) {
            const hL = elevGrid[r * stride + col];
            const hR = elevGrid[r * stride + col + 1];
            const hD = elevGrid[(r + 1) * stride + col];
            const dzdx = (hR - hL) / dx;
            const dzdz = (hD - hL) / dz;
            const deg = Math.atan(Math.sqrt(dzdx * dzdx + dzdz * dzdz)) * 180 / Math.PI;
            if (deg < 30) continue;
            let rgb = [242, 229, 10];
            if (deg >= 50) rgb = [75, 75, 75];
            else if (deg >= 45) rgb = [200, 137, 187];
            else if (deg >= 40) rgb = [222, 5, 91];
            else if (deg >= 35) rgb = [244, 111, 36];
            const idx = (r * SEG + col) * 4;
            img.data[idx] = rgb[0];
            img.data[idx + 1] = rgb[1];
            img.data[idx + 2] = rgb[2];
            img.data[idx + 3] = 195;
          }
        }
        ctx.putImageData(img, 0, 0);
        return c;
      }

      function refreshDisplayedTexture() {
        if (!state || !state.baseTexCanvas || !state.topTex) return;
        const ctx = state.dispTexCanvas.getContext("2d");
        ctx.clearRect(0, 0, TEX_RES, TEX_RES);
        ctx.drawImage(state.baseTexCanvas, 0, 0, TEX_RES, TEX_RES);
        if (slopeOn) {
          if (!state.slopeCanvas) state.slopeCanvas = buildSlopeCanvas();
          ctx.drawImage(state.slopeCanvas, 0, 0, TEX_RES, TEX_RES);
        }
        state.topTex.needsUpdate = true;
        kickCubeRender(10);
      }

      async function fetchTextureCanvas(kind, signal) {
        const { z, ix0, ix1, iy0, iy1, txMin, txMax, tyMin, tyMax } = state;
        const tilesW = ix1 - ix0 + 1, tilesH = iy1 - iy0 + 1;
        const withPlaces = (kind === "gsat_places");
        const jobs = [];
        for (let ty = iy0; ty <= iy1; ty++) {
          for (let tx = ix0; tx <= ix1; tx++) {
            const basePromise = loadCorsImg(tileUrl(kind, z, tx, ty), signal);
            const ovPromise = withPlaces ? loadCorsImg(CUBE_PLACES_URL(z, tx, ty), signal) : Promise.resolve(null);
            jobs.push(Promise.all([basePromise, ovPromise]).then(([img, ovImg]) => ({ tx, ty, img, ovImg })));
          }
        }
        const res = await Promise.all(jobs);
        const stitch = document.createElement("canvas");
        stitch.width = tilesW * 256;
        stitch.height = tilesH * 256;
        const sctx = stitch.getContext("2d");
        sctx.fillStyle = "#1e293b";
        sctx.fillRect(0, 0, stitch.width, stitch.height);
        res.forEach(({ tx, ty, img, ovImg }) => {
          const dx = (tx - ix0) * 256, dy = (ty - iy0) * 256;
          if (img) sctx.drawImage(img, dx, dy, 256, 256);
          if (ovImg) sctx.drawImage(ovImg, dx, dy, 256, 256);
        });
        const sx = (txMin - ix0) * 256;
        const sy = (tyMin - iy0) * 256;
        const sw = (txMax - txMin) * 256;
        const sh = (tyMax - tyMin) * 256;
        const out = document.createElement("canvas");
        out.width = TEX_RES; out.height = TEX_RES;
        out.getContext("2d").drawImage(stitch, sx, sy, sw, sh, 0, 0, TEX_RES, TEX_RES);
        return out;
      }

      function rebuildTrackGroup() {
        if (!state || !scene) return;
        if (state.trackGroup) {
          state.trackGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
          scene.remove(state.trackGroup);
        }
        const grp = new THREE.Group();
        const exag = EXAG_LIST[exagIdx];
        const { worldScale, minElev, widthW, depthD, uvSegs } = state;
        const yAt = (u, v) => (sampleElevUV(u, v) - minElev) * worldScale * exag + 0.22;

        const matTube = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0369a1, emissiveIntensity: 0.45, roughness: 0.35, toneMapped: false });
        // Ruta ostaje jednako jarka na svakoj podlozi.
        const matBorder = new THREE.MeshBasicMaterial({ color: 0x020617 });

        let firstPt = null, lastPt = null;
        uvSegs.forEach(seg => {
          const decStep = Math.max(1, Math.floor(seg.length / 1400));
          const pts = [];
          for (let i = 0; i < seg.length; i += decStep) {
            const [u, v] = seg[i];
            pts.push(new THREE.Vector3((u - 0.5) * widthW, yAt(u, v), (v - 0.5) * depthD));
          }
          if ((seg.length - 1) % decStep !== 0) {
            const [u, v] = seg[seg.length - 1];
            pts.push(new THREE.Vector3((u - 0.5) * widthW, yAt(u, v), (v - 0.5) * depthD));
          }
          if (pts.length < 2) return;
          if (!firstPt) firstPt = pts[0];
          lastPt = pts[pts.length - 1];
          const curve = new THREE.CatmullRomCurve3(pts);
          const tSegs = Math.min(2000, Math.max(80, pts.length * 2));
          grp.add(new THREE.Mesh(new THREE.TubeGeometry(curve, tSegs, 0.14, 10, false), matTube));
          grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p.x, p.y - 0.11, p.z))), matBorder));
        });

        const addPin = (pt, hex) => {
          if (!pt) return;
          const pin = new THREE.Group();
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.2, 8), new THREE.MeshBasicMaterial({ color: 0xf8fafc }));
          stem.position.y = 1.1;
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.65, 14, 14), new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.25, roughness: 0.3 }));
          head.position.y = 2.4;
          pin.add(stem, head);
          pin.position.copy(pt);
          grp.add(pin);
        };
        addPin(firstPt, 0x22c55e);
        addPin(lastPt, 0xef4444);

        state.trackGroup = grp;
        scene.add(grp);
      }

      function applyExaggeration() {
        if (!state) return;
        const exag = EXAG_LIST[exagIdx];
        const { elevGrid, minElev, worldScale, topGeo, skirtGeo, widthW, depthD } = state;
        const pos = topGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          pos.setY(i, (elevGrid[i] - minElev) * worldScale * exag);
        }
        pos.needsUpdate = true;
        topGeo.computeVertexNormals();

        // Update 4 skirt wall top vertices in skirtGeo
        const spos = skirtGeo.attributes.position;
        const stride = SEG + 1;
        const hx = widthW / 2, hz = depthD / 2;
        const yFor = (r, c) => (elevGrid[r * stride + c] - minElev) * worldScale * exag;
        let ptr = 0;
        const writeEdge = (len, getRC) => {
          for (let i = 0; i < len; i++) {
            const [r0, c0] = getRC(i), [r1, c1] = getRC(i + 1);
            const x0 = (c0 / SEG - 0.5) * widthW, z0 = (r0 / SEG - 0.5) * depthD, y0 = yFor(r0, c0);
            const x1 = (c1 / SEG - 0.5) * widthW, z1 = (r1 / SEG - 0.5) * depthD, y1 = yFor(r1, c1);
            spos.setXYZ(ptr++, x0, y0, z0);
            spos.setXYZ(ptr++, x0, -BASE_H, z0);
            spos.setXYZ(ptr++, x1, y1, z1);
            spos.setXYZ(ptr++, x1, y1, z1);
            spos.setXYZ(ptr++, x0, -BASE_H, z0);
            spos.setXYZ(ptr++, x1, -BASE_H, z1);
          }
        };
        writeEdge(SEG, (i) => [0, SEG - i]);         // North edge
        writeEdge(SEG, (i) => [SEG - i, 0]);         // West edge
        writeEdge(SEG, (i) => [SEG, i]);             // South edge
        writeEdge(SEG, (i) => [i, SEG]);             // East edge
        // Bottom cap (2 tris at y = -BASE_H)
        spos.setXYZ(ptr++, -hx, -BASE_H, -hz); spos.setXYZ(ptr++, hx, -BASE_H, -hz); spos.setXYZ(ptr++, -hx, -BASE_H, hz);
        spos.setXYZ(ptr++, hx, -BASE_H, -hz);  spos.setXYZ(ptr++, hx, -BASE_H, hz);  spos.setXYZ(ptr++, -hx, -BASE_H, hz);
        spos.needsUpdate = true;
        skirtGeo.computeVertexNormals();

        rebuildTrackGroup();
      }

      function resetCamera() {
        if (!camera || !controls || !state) return;
        const midY = ((state.maxElev - state.minElev) * state.worldScale * EXAG_LIST[exagIdx]) * 0.35;
        controls.target.set(0, midY, 0);
        camera.position.set(78, 66 + midY, 84);
        controls.update();
        kickCubeRender(25);
      }

      function closeCube3D() {
        openGen++;
        dampFrames = 0;
        inRender = false;
        renderLoopFn = null;
        if (fetchAbortCtrl) { fetchAbortCtrl.abort(); fetchAbortCtrl = null; }
        bgEl.classList.remove("open", "expanded-bg");
        boxEl.classList.remove("expanded");
        panModeOn = false;
        if (panBtn) panBtn.classList.remove("active");
        expandBtn.innerHTML = ic("expand");
        if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
        if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
        if (controls) { controls.dispose(); controls = null; }
        if (scene) {
          scene.traverse(o => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) {
              if (o.material.map) o.material.map.dispose();
              o.material.dispose();
            }
          });
          scene = null;
        }
        if (state && state.topTex) {
          try { state.topTex.dispose(); } catch (_) {}
        }
        if (renderer) {
          try { renderer.forceContextLoss(); } catch (_) {}
          renderer.dispose();
          if (renderer.domElement && renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
          renderer = null;
        }
        hemiLight = null; sunLight = null; rimLight = null;
        state = null;
        errEl.style.display = "none";
        loadEl.style.display = "none";
      }

      let cubeTrackId = "";
      async function openCube3D() {
        if (!selectedTrack) return;
        if (typeof THREE === "undefined" || typeof THREE.OrbitControls === "undefined") {
          bgEl.classList.add("open");
          errEl.textContent = tr("Three.js nije učitan. Osvježi stranicu (Ctrl+F5).", "Three.js failed to load. Refresh the page (Ctrl+F5).");
          errEl.style.display = "flex";
          return;
        }
        closeCube3D();
        const myGen = ++openGen;
        fetchAbortCtrl = new AbortController();
        const sig = fetchAbortCtrl.signal;

        // 3D kadar može završiti u Share PNG-u, pa početak/kraj u privacy zoni ne smije biti nacrtan.
        const cubeZones = !isDemoTrack(selectedTrack) ? getEffectiveBrowserPrivacyZones() : [];
        let segs = getSegments(selectedTrack).map(s => cubeZones.length ? trimPointsWithPrivacyZones(s.slice(), cubeZones) : s.slice()).filter(s => s.length >= 2);
        cubeTrackId = selectedTrack.id || "";
        if (isReversed) segs = segs.reverse().map(s => s.slice().reverse());
        if (!segs.length) {
          bgEl.classList.add("open");
          errEl.textContent = "Ruta nema dovoljno točaka za 3D kocku.";
          errEl.style.display = "flex";
          return;
        }

        titleEl.innerHTML = ic("cube") + " " + esc(selectedTrack.n || tr("3D Teren", "3D Terrain"));
        sendAppMetric("app_3d_cube");
        if (layerSel) layerSel.value = activeTex;
        subEl.textContent = (selectedTrack.km ? selectedTrack.km + " km" : "") + (selectedTrack.ele ? (" · +" + selectedTrack.ele + " m") : "") + " · CubeTrek 3D blok terena";
        loadEl.textContent = "Učitavam AWS Terrarium DEM i kartu terena...";
        loadEl.style.display = "flex";
        errEl.style.display = "none";
        bgEl.classList.add("open");

        let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
        segs.forEach(seg => seg.forEach(([lat, lon]) => {
          if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
          if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
        }));
        const spanLat = Math.max(0.012, (maxLat - minLat) * 0.25);
        const spanLon = Math.max(0.016, (maxLon - minLon) * 0.25);
        minLat = Math.max(-84, minLat - spanLat); maxLat = Math.min(84, maxLat + spanLat);
        minLon -= spanLon; maxLon += spanLon;
        const centerLat = (minLat + maxLat) / 2;

        let z = 14;
        let txMin, txMax, tyMin, tyMax, ix0, ix1, iy0, iy1;
        while (z >= 7) {
          txMin = lonToTileX(minLon, z); txMax = lonToTileX(maxLon, z);
          tyMin = latToTileY(maxLat, z); tyMax = latToTileY(minLat, z);
          ix0 = Math.floor(txMin); ix1 = Math.floor(txMax);
          iy0 = Math.floor(tyMin); iy1 = Math.floor(tyMax);
          if ((ix1 - ix0 + 1) <= 6 && (iy1 - iy0 + 1) <= 6) break;
          z--;
        }

        const tilesW = ix1 - ix0 + 1, tilesH = iy1 - iy0 + 1;
        const maxTile = (1 << z) - 1;
        const demJobs = [];
        for (let ty = iy0; ty <= iy1; ty++) {
          for (let tx = ix0; tx <= ix1; tx++) {
            const cx = ((tx % (1 << z)) + (1 << z)) % (1 << z);
            const cy = Math.max(0, Math.min(maxTile, ty));
            demJobs.push(loadCorsImg(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${cx}/${cy}.png`, sig).then(img => ({ tx, ty, img })));
          }
        }

        const metersPerTile = 40075016.686 * Math.cos(centerLat * Math.PI / 180) / (1 << z);
        const metersX = (txMax - txMin) * metersPerTile;
        const metersZ = (tyMax - tyMin) * metersPerTile;
        const worldScale = 100 / Math.max(metersX, metersZ);
        const widthW = metersX * worldScale;
        const depthD = metersZ * worldScale;

        const uvSegs = segs.map(seg => seg.map(([lat, lon]) => [
          (lonToTileX(lon, z) - txMin) / (txMax - txMin),
          (latToTileY(lat, z) - tyMin) / (tyMax - tyMin)
        ]));

        state = { z, ix0, ix1, iy0, iy1, txMin, txMax, tyMin, tyMax, metersX, metersZ, worldScale, widthW, depthD, uvSegs };

        const [demRes, texCanvas] = await Promise.all([
          Promise.all(demJobs),
          fetchTextureCanvas(activeTex, sig)
        ]);
        if (myGen !== openGen) return;

        // Decode Terrarium heightmap onto (SEG+1) x (SEG+1) grid
        const demStitch = document.createElement("canvas");
        demStitch.width = tilesW * 256;
        demStitch.height = tilesH * 256;
        const dctx = demStitch.getContext("2d");
        demRes.forEach(({ tx, ty, img }) => {
          if (img) dctx.drawImage(img, (tx - ix0) * 256, (ty - iy0) * 256, 256, 256);
        });
        const demData = dctx.getImageData(0, 0, demStitch.width, demStitch.height).data;
        const elevGrid = new Float32Array((SEG + 1) * (SEG + 1));
        let minElev = Infinity, maxElev = -Infinity;
        const sx = (txMin - ix0) * 256, sy = (tyMin - iy0) * 256;
        const sw = (txMax - txMin) * 256, sh = (tyMax - tyMin) * 256;

        for (let r = 0; r <= SEG; r++) {
          const py = Math.min(demStitch.height - 1, Math.max(0, Math.round(sy + (r / SEG) * sh)));
          for (let c = 0; c <= SEG; c++) {
            const px = Math.min(demStitch.width - 1, Math.max(0, Math.round(sx + (c / SEG) * sw)));
            const idx = (py * demStitch.width + px) * 4;
            const h = (demData[idx] * 256 + demData[idx + 1] + demData[idx + 2] / 256) - 32768;
            const val = (h > -500 && h < 9000) ? h : 0;
            elevGrid[r * (SEG + 1) + c] = val;
            if (val < minElev) minElev = val;
            if (val > maxElev) maxElev = val;
          }
        }
        if (!Number.isFinite(minElev)) { minElev = 0; maxElev = 100; }

        subEl.textContent = (selectedTrack.km ? selectedTrack.km + " km" : "") + (selectedTrack.ele ? (" · +" + selectedTrack.ele + " m") : "") + ` · ${tr("Reljef", "Relief")} ${Math.round(minElev)}–${Math.round(maxElev)} ${tr("m n.v.", "m a.s.l.")}`;

        const dispTexCanvas = document.createElement("canvas");
        dispTexCanvas.width = TEX_RES; dispTexCanvas.height = TEX_RES;
        const topTex = new THREE.CanvasTexture(dispTexCanvas);
        topTex.anisotropy = 4;

        Object.assign(state, { elevGrid, minElev, maxElev, baseTexCanvas: texCanvas, dispTexCanvas, topTex, slopeCanvas: null });
        refreshDisplayedTexture();

        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
          window.captureCubeShareSnapshot = () => {
            if (!renderer || !scene || !camera) return null;
            renderer.render(scene, camera);
            return { trackId: cubeTrackId, dataUrl: renderer.domElement.toDataURL("image/png") };
          };
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
          topTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
          topTex.needsUpdate = true;
          renderer.setSize(wrapEl.clientWidth, wrapEl.clientHeight);
          wrapEl.appendChild(renderer.domElement);

          scene = new THREE.Scene();
          camera = new THREE.PerspectiveCamera(42, wrapEl.clientWidth / Math.max(1, wrapEl.clientHeight), 0.5, 1200);
          controls = new THREE.OrbitControls(camera, renderer.domElement);
          controls.enableDamping = true;
          controls.dampingFactor = 0.08;
          controls.screenSpacePanning = false;
          controls.panSpeed = 0.85;
          controls.maxPolarAngle = Math.PI * 0.495;
          controls.minDistance = 24;
          controls.maxDistance = 320;
          controls.autoRotate = autoRotOn;
          controls.autoRotateSpeed = 0.65;
          applyCubePanMode();

          const isLightCube = document.documentElement.classList.contains("light");
          hemiLight = new THREE.HemisphereLight(0xf8fafc, isLightCube ? 0x78716c : 0x27272a, 0.85);
          scene.add(hemiLight);
          sunLight = new THREE.DirectionalLight(0xffffff, 0.85);
          sunLight.position.set(75, 130, 55);
          scene.add(sunLight);
          rimLight = new THREE.DirectionalLight(0x5dcaa5, 0.25);
          rimLight.position.set(-70, 55, -80);
          scene.add(rimLight);
          applyCubeLighting(activeTex);

          const topGeo = new THREE.PlaneGeometry(widthW, depthD, SEG, SEG);
          topGeo.rotateX(-Math.PI / 2);
          const topMesh = new THREE.Mesh(topGeo, new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.88, metalness: 0.04 }));
          scene.add(topMesh);

          const skirtVertCount = SEG * 4 * 6 + 6;
          const skirtGeo = new THREE.BufferGeometry();
          skirtGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(skirtVertCount * 3), 3));
          const skirtMesh = new THREE.Mesh(skirtGeo, new THREE.MeshStandardMaterial({ color: isLightCube ? 0xd6d3cb : 0x27272a, roughness: 0.92, metalness: 0.06 }));
          scene.add(skirtMesh);

          state.topGeo = topGeo;
          state.skirtGeo = skirtGeo;
          applyExaggeration();
          resetCamera();

          resizeObs = new ResizeObserver(() => {
            if (!renderer || !camera) return;
            const w = wrapEl.clientWidth, h = Math.max(1, wrapEl.clientHeight);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h);
            kickCubeRender(10);
          });
          resizeObs.observe(wrapEl);

          controls.addEventListener("start", () => kickCubeRender(60));
          controls.addEventListener("change", () => {
            if (state) {
              const limX = state.widthW * 0.55;
              const limZ = state.depthD * 0.55;
              const maxY = Math.max(20, (state.maxElev - state.minElev) * state.worldScale * EXAG_LIST[exagIdx] * 1.2);
              const tg = controls.target;
              const cx = Math.max(-limX, Math.min(limX, tg.x)) - tg.x;
              const cy = Math.max(0, Math.min(maxY, tg.y)) - tg.y;
              const cz = Math.max(-limZ, Math.min(limZ, tg.z)) - tg.z;
              // Kamera se pomiče zajedno s ograničenim ciljem, da se kut ne mijenja na rubu kocke.
              if (cx || cy || cz) { tg.x += cx; tg.y += cy; tg.z += cz; camera.position.x += cx; camera.position.y += cy; camera.position.z += cz; }
            }
            kickCubeRender(45);
          });

          loadEl.style.display = "none";
          renderLoopFn = () => {
            rafId = null;
            if (myGen !== openGen || !renderer || !scene || !camera) return;
            inRender = true;
            try {
              if (controls) controls.update();
              renderer.render(scene, camera);
            } finally {
              inRender = false;
            }
            if (autoRotOn || dampFrames > 0) {
              if (dampFrames > 0) dampFrames--;
              if (!rafId) rafId = requestAnimationFrame(renderLoopFn);
            }
          };
          kickCubeRender(30);
        } catch (err) {
          if (topTex) { try { topTex.dispose(); } catch (_) {} }
          loadEl.style.display = "none";
          errEl.textContent = "WebGL 3D Kocka greška: " + err.message;
          sendAppMetric("app_error_cat", "webgl_cube");
          errEl.style.display = "flex";
        }
      }

      openBtn.addEventListener("click", openCube3D);
      closeBtn.addEventListener("click", closeCube3D);
      bgEl.addEventListener("click", (e) => { if (e.target === bgEl) closeCube3D(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && bgEl.classList.contains("open")) closeCube3D(); });

      expandBtn.addEventListener("click", () => {
        const exp = !boxEl.classList.contains("expanded");
        boxEl.classList.toggle("expanded", exp);
        bgEl.classList.toggle("expanded-bg", exp);
        expandBtn.innerHTML = ic(exp ? "shrink" : "expand");
      });

      layerSel.addEventListener("change", async () => {
        activeTex = layerSel.value;
        if (!state) return;
        loadEl.textContent = "Mijenjam podlogu karte...";
        loadEl.style.display = "flex";
        const myGen = openGen;
        const c = await fetchTextureCanvas(activeTex, fetchAbortCtrl?.signal);
        if (myGen !== openGen || !state) return;
        state.baseTexCanvas = c;
        applyCubeLighting(activeTex);
        refreshDisplayedTexture();
        loadEl.style.display = "none";
      });

      exagBtn.addEventListener("click", () => {
        exagIdx = (exagIdx + 1) % EXAG_LIST.length;
        setReliefLabel(exagBtn, EXAG_LIST[exagIdx]);
        applyExaggeration();
        kickCubeRender(20);
      });

      slopeBtn.addEventListener("click", () => {
        slopeOn = !slopeOn;
        slopeBtn.classList.toggle("active", slopeOn);
        slopeLeg.classList.toggle("show", slopeOn);
        refreshDisplayedTexture();
      });

      function applyCubePanMode() {
        if (panBtn) panBtn.classList.toggle("active", panModeOn);
        if (!controls || typeof THREE === "undefined") return;
        if (THREE.MOUSE) controls.mouseButtons.LEFT = panModeOn ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        if (THREE.TOUCH) controls.touches.ONE = panModeOn ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
      }
      if (panBtn) {
        panBtn.addEventListener("click", () => {
          panModeOn = !panModeOn;
          applyCubePanMode();
        });
      }

      autoBtn.addEventListener("click", () => {
        autoRotOn = !autoRotOn;
        autoBtn.classList.toggle("active", autoRotOn);
        if (controls) controls.autoRotate = autoRotOn;
        if (autoRotOn) kickCubeRender(30);
      });

      resetBtn.addEventListener("click", resetCamera);
    })();

    // --- Tema, View Router (Pregled / Karta / Planirano / Statistika) i Home Dashboard ---
    let appView = "home"; // Početni ekran je Pregled
    let homeStatMetric = "dist";
    let homeFeedFilter = "all";
    const HOME_FEED_PER_PAGE = 6;
    let homeFeedPage = 1;

    function applyTheme(theme) {
      const isLight = theme === "light";
      document.documentElement.classList.toggle("light", isLight);
      try { localStorage.setItem("moje_rute_theme", isLight ? "light" : "dark"); } catch (_) {}
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", isLight ? "#f1efe8" : "#18181b");
      const btn = document.getElementById("themeToggleBtn");
      if (btn) btn.innerHTML = ic(isLight ? "moon" : "sun");
    }
    (() => {
      let saved = "dark";
      try { saved = localStorage.getItem("moje_rute_theme") || "dark"; } catch (_) {}
      applyTheme(saved);
    })();
    document.getElementById("themeToggleBtn").onclick = () => {
      applyTheme(document.documentElement.classList.contains("light") ? "dark" : "light");
    };

    function applyUnitMode(mode, rerender = true) {
      UNIT_MODE = mode === "imperial" ? "imperial" : "metric";
      try { localStorage.setItem("moje_rute_units", UNIT_MODE); } catch (_) {}
      const btn = document.getElementById("unitsToggleBtn");
      if (btn) btn.textContent = UNIT_MODE === "imperial" ? "mi" : "km";
      const placeRadiusTxt = isImperial()
        ? tr("Mjesto (6 mi)", "Place (6 mi)")
        : tr("Mjesto (10 km)", "Place (10 km)");
      for (const id of ["homePlaceSearchBtn", "mapPlaceBtn"]) {
        const sp = document.querySelector(`#${id} span`);
        if (sp) sp.textContent = placeRadiusTxt;
      }
      if (!rerender) return;
      if (typeof applyMergedTracks === "function") applyMergedTracks();
      if (typeof renderCatButtons === "function") renderCatButtons();
      if (typeof renderHomeView === "function") renderHomeView();
      if (typeof applyFilters === "function") applyFilters(false);
      if (selectedTrack && typeof selectTrack === "function") selectTrack(selectedTrack, false);
      if (typeof appView !== "undefined" && appView === "stats" && typeof renderStatsBody === "function") renderStatsBody();
    }
    const unitsToggleBtn = document.getElementById("unitsToggleBtn");
    if (unitsToggleBtn) {
      unitsToggleBtn.onclick = () => applyUnitMode(UNIT_MODE === "imperial" ? "metric" : "imperial", true);
    }
    applyUnitMode(UNIT_MODE, false);

    const CAT_LABELS_HR = {
      bike_road: "Cesta", bike_gravel: "Gravel", bike_mtb: "MTB",
      bike_ride: "Biciklizam", hike: "Planinarenje", walk: "Hodanje", planned: "Planirano"
    };
    const CAT_LABELS_EN = {
      bike_road: "Road", bike_gravel: "Gravel", bike_mtb: "MTB",
      bike_ride: "Cycling", hike: "Hiking", walk: "Walking", planned: "Planned"
    };
    const I18N_UI_EN = {
      "#navHomeBtn span": "Overview",
      "#navMapBtn span": "Route Map",
      "#navPlannedBtn span": "Planned",
      "#statsBtn span": "Stats",
      "#heatBtn .hide-sm": "Heatmap",
      "#explorerBtn .hide-sm": "Squares",
      "#openUploadQuickBtn .hide-sm": "Upload",
      "#installBtn .hide-sm": "Install",
      "#homeUploadBtn": "Upload GPX / FIT / TCX / ZIP",
      "#homeSyncBtn": "Sync Garmin Connect",
      "#exportLocalBtn": "Export JSON",
      "#clearLocalBtn": "Clear local",
      "#applyPrivacyLocalBtn": "Apply privacy zones",
      "#openPrivacyModalBtn": "Privacy zones & Work",
      "#homeStatsMoreBtn": "Details",
      "#homeMapAllBtn": "All",
      "#homeMapMtbHikeBtn": "No commute",
      "#homeExpandMapBtn": "Full map",
      "#homePlaceSearchBtn": "Place (10 km)",
      "#homeSyncMapBtn": "To map",
      "#modeCompletedBtn": "Completed",
      "#modePlannedBtn": "Planned",
      "#catAllBtn": "All",
      "#catBikeBtn": "Bike only",
      "#catFootBtn": "Foot only",
      "#togglePlannedOverlayBtn": "Show planned on map",
      "#trailMtbBtn": "MTB trails",
      "#trailHikeBtn": "Hiking",
      "#trailCycBtn": "Cycle",
      "#trailOsmGpsBtn": "Public GPS",
      "#openUploadBtn": "Upload GPX/FIT",
      "#gdriveSignInLabel": "Sign in with Google",
      "#gdriveSyncNowBtn": "Sync now",
      "#gdriveSignOutBtn": "Sign out",
      "#gdriveDeleteVaultBtn": "Delete all routes from Google Drive",
      "#gdriveCfgToggle": "Advanced: custom Google Client ID",
      "#uploadSubmitBtn": "Import into app",
      "#editSaveBtn": "Save changes",
      "#privUseMapCenterBtn": "Use map center",
      "#privAddBtn": "Add location",
      "#homeFeedPills [data-feed='long']": "No commute",
      "#homeFeedPills [data-feed='all']": "All",
      "#homeFeedPills [data-feed='bike_road']": "Road",
      "#homeFeedPills [data-feed='bike_gravel']": "Gravel",
      "#homeFeedPills [data-feed='bike_mtb']": "MTB",
      "#homeFeedPills [data-feed='bike_ride']": "Cycling",
      "#homeFeedPills [data-feed='hike']": "Hiking",
      "#homeFeedPills [data-feed='walk']": "Walking",
      "#homeFeedPills [data-feed='planned']": "Planned",
      "#homeStatTabs [data-metric='dist']": "Distance",
      "#homeStatTabs [data-metric='time']": "Time",
      "#homeStatTabs [data-metric='cal']": "Calories",
      "#tabBar [data-tab='summary']": "Summary",
      "#tabBar [data-tab='years']": "Years & Months",
      "#tabBar [data-tab='calendar']": "Calendar",
      "#tabBar [data-tab='records']": "Records & YTD",
      "#tabBar [data-tab='analysis']": "Analysis & Trends",
      "#tabBar [data-tab='training']": "Training & HR",
      "#tabBar [data-tab='gear']": "Gear",
      "#helpModalTitle": "Help & User Guide",
      "#helpModalSub": "Quick guide to key features"
    };

    function applyAppLanguage(lang, rerender = true, persist = false) {
      APP_LANG = lang === "en" ? "en" : "hr";
      try {
        if (persist) localStorage.setItem("moje_rute_lang", APP_LANG);
        document.documentElement.lang = APP_LANG;
      } catch (_) {}
      const lbtn = document.getElementById("langToggleBtn");
      if (lbtn) lbtn.textContent = APP_LANG.toUpperCase();
      const mapCats = APP_LANG === "en" ? CAT_LABELS_EN : CAT_LABELS_HR;
      for (const k of Object.keys(mapCats)) {
        if (CATS[k]) CATS[k].label = mapCats[k];
      }
      if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
        document.querySelectorAll("[data-en]").forEach((el) => {
          if (el.dataset.hrText === undefined) el.dataset.hrText = el.textContent;
          el.textContent = APP_LANG === "en" ? el.dataset.en : el.dataset.hrText;
        });
        document.querySelectorAll("[data-en-title]").forEach((el) => {
          if (el.dataset.hrTitle === undefined) el.dataset.hrTitle = el.getAttribute("title") || "";
          el.setAttribute("title", APP_LANG === "en" ? el.dataset.enTitle : el.dataset.hrTitle);
        });
        document.querySelectorAll("[data-en-ph]").forEach((el) => {
          if (el.dataset.hrPh === undefined) el.dataset.hrPh = el.getAttribute("placeholder") || "";
          el.setAttribute("placeholder", APP_LANG === "en" ? el.dataset.enPh : el.dataset.hrPh);
        });
        document.querySelectorAll("[data-en-aria]").forEach((el) => {
          if (el.dataset.hrAria === undefined) el.dataset.hrAria = el.getAttribute("aria-label") || "";
          el.setAttribute("aria-label", APP_LANG === "en" ? el.dataset.enAria : el.dataset.hrAria);
        });
        const privLink = document.getElementById("cloudOnboardPrivLink");
        if (privLink) {
          privLink.href = APP_LANG === "en" ? "../docs/en/privacy-and-google-drive/" : "../docs/privatni-podaci-i-google-drive/";
        }
        const placeRadiusTxt = isImperial()
          ? tr("Mjesto (6 mi)", "Place (6 mi)")
          : tr("Mjesto (10 km)", "Place (10 km)");
        for (const id of ["homePlaceSearchBtn", "mapPlaceBtn"]) {
          const sp = document.querySelector(`#${id} span`);
          if (sp) sp.textContent = placeRadiusTxt;
        }
      }
      if (typeof syncGoogleTileLang === "function") syncGoogleTileLang();
      if (typeof syncDemoBanner === "function") syncDemoBanner();
      if (typeof syncUploadTargetUi === "function") syncUploadTargetUi();
      if (typeof updateSidebarModeCounts === "function") updateSidebarModeCounts();
      if (!rerender) return;
      if (typeof applyMergedTracks === "function") applyMergedTracks();
      if (typeof renderCatButtons === "function") renderCatButtons();
      if (typeof renderHomeView === "function") renderHomeView();
      if (typeof applyFilters === "function") applyFilters(false);
      if (selectedTrack && typeof selectTrack === "function") selectTrack(selectedTrack, false);
      if (typeof appView !== "undefined" && appView === "stats" && typeof renderStatsBody === "function") renderStatsBody();
      const hm = document.getElementById("helpModal");
      if (hm && hm.classList.contains("open")) renderHelpModal();
    }

    function renderHelpModal() {
      const body = document.getElementById("helpModalBody");
      if (!body) return;
      const docsUrl = APP_LANG === "en" ? "../docs/en/" : "../docs/";
      const items = APP_LANG === "en" ? [
        ["1. Where is my data stored?", "Without a server, routes are saved locally in your browser (IndexedDB). Signing in with Google syncs them via your personal hidden Google Drive app folder — we have no server that sees your routes."],
        ["2. Importing routes (GPX / FIT / TCX / KML / ZIP)", "Click Upload (or drag & drop files). Supports individual files, Strava bulk exports (.zip with activities.csv and .fit.gz/.gpx.gz), and Garmin bulk exports (.zip with nested UploadedFiles_*.zip; if over 4 GB / ZIP64, extract and select UploadedFiles_*_Part*.zip directly). On Android, the installed app also receives files from other apps' Share menu (Strava and Garmin Connect mobile apps share links only: export the GPX on their website). Duplicates and unsupported sports (running, swimming) are skipped automatically. Demo routes are never saved and never shown next to yours: they hide after your first import. Demo view (?demo=1) is for browsing only: it does not show your routes, accept uploads or connect to Google Drive."],
        ["3. Privacy zones & Work places", "In the Route database card open 'Privacy zones & Work'. Click 'Use map center' to mark your home or office and set a radius (default 300 m). New imports are trimmed automatically; click 'Apply privacy zones' to trim existing routes. Work places also auto-tag commute rides."],
        ["4. Map, Heatmap, Public GPS, Squares & 3D", "Heatmap shows the density of your own routes; Public GPS shows anonymous OpenStreetMap tracks to discover new trails. Squares highlights your Explorer Tiles Z14 and Max Square. Click any route for ClimbPro climb grading, surface breakdown, 3D Cube and 3D Flyover."],
        ["5. Units & Language", "Use the top-bar toggles (km / mi and HR / EN) at any time. All stored values remain metric; conversion applies on display only."]
      ] : [
        ["1. Gdje su spremljeni moji podaci?", "Bez poslužitelja rute se spremaju lokalno u tvom pregledniku (IndexedDB). Prijava s Googleom sinkronizira ih preko skrivene mape tvog osobnog Google Drivea — nemamo poslužitelj koji vidi tvoje rute."],
        ["2. Kako uvesti rute (GPX / FIT / TCX / KML / ZIP)", "Klikni Učitaj (ili povuci datoteke). Podržane su pojedinačne datoteke, cijeli Strava export (.zip s activities.csv i .fit.gz/.gpx.gz) te Garmin bulk export (.zip s ugniježđenim UploadedFiles_*.zip; ako je arhiva veća od 4 GB / ZIP64, raspakiraj je i odaberi sve UploadedFiles_*_Part*.zip datoteke odjednom). Na Androidu instalirana aplikacija prima datoteke i iz izbornika Dijeli drugih aplikacija (Strava i Garmin Connect iz mobilne aplikacije dijele samo poveznicu: GPX izvezi na njihovom webu). Duplikati i nepodržani sportovi (trčanje, plivanje) automatski se preskaču. Demo rute se ne spremaju i nikad se ne prikazuju uz tvoje: nakon prvog uvoza sakriju se same. Demo prikaz (?demo=1) je samo za razgledavanje: ne prikazuje tvoje rute, ne prima uvoz i ne spaja se na Google Drive."],
        ["3. Privacy zone & Mjesta za posao", "U kartici Baza ruta otvori 'Privacy zone & Posao'. Klikni 'Uzmi centar karte' da označiš kuću ili posao i postavi radijus (zadano 300 m). Novi uvozi režu se automatski, a za postojeće rute klikni 'Primijeni privacy zone'. Mjesta za posao automatski označavaju i vožnje na posao."],
        ["4. Karta, Heatmapa, Javni GPS, Kvadrati & 3D", "Heatmapa prikazuje gustoću tvojih prolazaka; Javni GPS prikazuje anonimne javne OpenStreetMap tragove za otkrivanje novih staza. Kvadrati ističu osvojene Explorer kvadrate Z14 i Max Kvadrat. Klikom na rutu dobivaš ClimbPro analizu uspona, udio podloge, 3D Kocku i 3D Flyover."],
        ["5. Mjerne jedinice & Jezik", "U gornjoj traci možeš u svakom trenutku prebaciti km / mi i HR / EN. Sve spremljene vrijednosti ostaju metričke; pretvorba se primjenjuje samo na prikazu."]
      ];
      body.innerHTML = items.map(([title, desc]) =>
        `<div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-soft);">
          <strong style="display:block;font-size:13px;color:var(--text);margin-bottom:3px;">${esc(title)}</strong>
          <span style="font-size:12.5px;color:var(--muted);line-height:1.45;">${esc(desc)}</span>
        </div>`
      ).join("") +
      `<div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;flex-wrap:wrap;padding-top:4px;">
        <a href="https://github.com/moje-rute-app/moje-rute/releases/tag/${APP_VERSION}" target="_blank" rel="noopener noreferrer" style="margin-right:auto;font-size:11.5px;color:var(--muted);text-decoration:underline;text-underline-offset:2px;">${tr("Verzija", "Version")} ${APP_VERSION}</a>
        <a class="pill-btn" href="https://github.com/moje-rute-app/moje-rute/issues" target="_blank" rel="noopener noreferrer">${tr("Prijavi grešku ili prijedlog", "Report a bug or idea")}</a>
        <a class="pill-btn" href="https://revolut.me/igorzzvc" target="_blank" rel="noopener noreferrer">${tr("Podrži projekt (Revolut)", "Support the project (Revolut)")}</a>
        <a class="pill-btn brand" href="${docsUrl}" target="_blank" rel="noopener">${tr("Otvori punu dokumentaciju", "Open full documentation")}</a>
      </div>`;
    }
    const appVersionLinkEl = document.getElementById("appVersionLink");
    if (appVersionLinkEl) {
      appVersionLinkEl.textContent = APP_VERSION;
      appVersionLinkEl.href = `https://github.com/moje-rute-app/moje-rute/releases/tag/${APP_VERSION}`;
    }

    const langToggleBtn = document.getElementById("langToggleBtn");
    if (langToggleBtn) {
      langToggleBtn.onclick = () => applyAppLanguage(APP_LANG === "en" ? "hr" : "en", true, true);
    }
    const helpBtn = document.getElementById("helpBtn");
    const helpModalEl = document.getElementById("helpModal");
    const closeHelpBtn = document.getElementById("closeHelpModalBtn");
    if (helpBtn && helpModalEl) {
      helpBtn.onclick = () => {
        renderHelpModal();
        helpModalEl.classList.add("open");
      };
    }
    if (closeHelpBtn && helpModalEl) {
      closeHelpBtn.onclick = () => helpModalEl.classList.remove("open");
    }
    applyAppLanguage(APP_LANG, false, false);

    function openTrackAction(t, mode) {
      if (mode === "map") {
        setAppView("map", { mode: t.c === "planned" ? "planned" : "completed", skipViewportRestore: true });
        selectTrack(t, true);
        return;
      }
      selectedTrack = t;
      sendAppMetric("app_route_open", t && t.c === "planned" ? "planned" : "completed");
      isReversed = false;
      if (mode === "cube") document.getElementById("openCubeBtn").click();
      else if (mode === "fly") document.getElementById("openFlyBtn").click();
      else if (mode === "share") document.getElementById("shareCardBtn")?.click();
    }

    function computeEddingtonNum() {
      const byDay = new Map();
      for (let i = 0; i < TRACKS.length; i++) {
        const t = TRACKS[i];
        if (!t.d || CATS[t.c]?.group !== "bike") continue;
        byDay.set(t.d, (byDay.get(t.d) || 0) + distVal(t.km || 0));
      }
      const vals = Array.from(byDay.values()).sort((a, b) => b - a);
      let edd = 0;
      for (let i = 0; i < vals.length; i++) {
        if (vals[i] >= i + 1) edd = i + 1; else break;
      }
      return edd;
    }

    function renderHomeSourceCard() {
      const badge = document.getElementById("homeDbBadge");
      const meta = document.getElementById("homeDbMeta");
      const syncBtn = document.getElementById("homeSyncBtn");
      const tokBtn = document.getElementById("homeApiTokenBtn");
      const localTools = document.getElementById("homeLocalTools");
      const demoToggleBtn = document.getElementById("toggleDemoHideBtn");
      const localCnt = LOCAL_ROUTES.length;
      const sampleCnt = LOCAL_ROUTES.filter(isSampleRoute).length;
      const sampleNote = sampleCnt > 0 ? tr(` (Ogledne rute: ${sampleCnt})`, ` (Sample routes: ${sampleCnt})`) : "";
      const tokenNote = (serverApiAvailable && serverAuthRequired && !serverTokenValid)
        ? tr(" (Server aktivan — potreban API token.)", " (Server active — API token required.)")
        : "";
      badge.classList.remove("ok", "warn", "neutral");
      badge.removeAttribute("title");
      if (HAS_LIVE && !WANT_DEMO) {
        let badgeState = "";
        let badgeTitle = tr("Garmin Live (status poslužitelja nije provjeren)", "Garmin Live (server status unchecked)");
        if (serverApiAvailable && serverAuthRequired && !serverTokenValid) {
          badgeState = "warn";
          badgeTitle = tr("Potreban API token za provjeru Garmin Connect veze", "API token required to check Garmin Connect status");
        } else if (serverHealth && typeof serverHealth.garmin_connected === "boolean") {
          const lastIso = typeof serverHealth.last_sync_at === "string" ? serverHealth.last_sync_at : "";
          const lastTxt = lastIso ? (() => { const d = new Date(lastIso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(APP_LANG === "en" ? "en-GB" : "hr-HR", { dateStyle: "short", timeStyle: "short" }); })() : "";
          if (serverHealth.garmin_connected) {
            badgeState = "ok";
            badgeTitle = lastTxt
              ? tr(`Garmin Connect povezan · zadnji sync: ${lastTxt}`, `Garmin Connect connected · last sync: ${lastTxt}`)
              : tr("Garmin Connect povezan", "Garmin Connect connected");
          } else {
            badgeState = "warn";
            badgeTitle = tr("Garmin Connect nije povezan (potrebna prijava na poslužitelju)", "Garmin Connect not connected (sign-in required on server)");
          }
        }
        if (badgeState) badge.classList.add(badgeState);
        badge.title = badgeTitle;
        badge.innerHTML = '<span class="src-pill-dot" aria-hidden="true"></span><span>Garmin Live</span>';
        meta.textContent = tr(
          `Učitano ${TRACKS.length} aktivnosti i ${PLANNED.length} planiranih ruta.${localCnt ? ` (+${localCnt} lokalno u IndexedDB)` : ""}${tokenNote}`,
          `Loaded ${TRACKS.length} activities and ${PLANNED.length} planned routes.${localCnt ? ` (+${localCnt} locally in IndexedDB)` : ""}${tokenNote}`
        );
      } else if (DEMO_ONLY) {
        badge.textContent = tr("Demo način", "Demo mode");
        meta.textContent = tr(
          "Prikazane su samo ugrađene demo rute. Ovdje se ne prikazuju i ne spremaju tvoje rute; za njih otvori aplikaciju.",
          "Showing built-in demo routes only. Your own routes are not shown or saved here; open the app for them."
        );
      } else if (localCnt > 0) {
        badge.textContent = `IndexedDB (${localCnt})`;
        meta.textContent = tr(
          `Koristiš lokalne podatke spremljene privatno u pregledniku (${TRACKS.length} aktivnosti, ${PLANNED.length} planiranih).${sampleNote}${tokenNote}`,
          `Using local data stored privately in your browser (${TRACKS.length} activities, ${PLANNED.length} planned).${sampleNote}${tokenNote}`
        );
      } else {
        badge.textContent = serverApiAvailable ? tr("Server spreman", "Server ready") : (IS_DEMO_MODE ? tr("Demo način", "Demo mode") : tr("Spreman za rute", "Ready for routes"));
        meta.textContent = serverApiAvailable
          ? `${tr("Backend poslužitelj je aktivan.", "Backend server is active.")}${tokenNote} ${tr("Učitaj rute na poslužitelj ili u svoj preglednik.", "Upload routes to the server or into your browser.")}`
          : (IS_DEMO_MODE
              ? tr("Prikazane su demo rute. Učitaj vlastite GPX, FIT, TCX, KML ili Garmin/Strava ZIP datoteke u svoj preglednik (bez servera).", "Showing demo routes. Upload your own GPX, FIT, TCX, KML or Garmin/Strava ZIP files into your browser (no server).")
              : tr("Učitaj vlastite GPX, FIT, TCX, KML ili Garmin/Strava ZIP datoteke u svoj preglednik ili se prijavi s Googleom.", "Upload your own GPX, FIT, TCX, KML or Garmin/Strava ZIP files into your browser or sign in with Google."));
      }
      syncBtn.style.display = serverApiAvailable ? "inline-flex" : "none";
      const sgBtn = document.getElementById("syncGarminBtn");
      if (sgBtn) sgBtn.style.display = serverApiAvailable ? "" : "none";
      const slBtn = document.getElementById("syncLatestBtn");
      if (slBtn) slBtn.style.display = serverApiAvailable ? "" : "none";
      if (typeof syncUploadTargetUi === "function") syncUploadTargetUi();
      if (tokBtn) tokBtn.style.display = (serverApiAvailable && serverAuthRequired && !serverTokenValid) ? "inline-flex" : "none";
      localTools.style.display = localCnt > 0 ? "flex" : "none";
      const clrSampBtn = document.getElementById("clearSamplesBtn");
      if (clrSampBtn) {
        clrSampBtn.style.display = sampleCnt > 0 ? "inline-flex" : "none";
        clrSampBtn.textContent = `${tr("Ukloni ogledne rute", "Remove sample routes")} (${sampleCnt})`;
      }
      const loadDemoSampBtn = document.getElementById("loadDemoSamplesBtn");
      if (loadDemoSampBtn) loadDemoSampBtn.style.display = (!DEMO_ONLY && sampleCnt === 0) ? "inline-flex" : "none";
      const apBtn = document.getElementById("applyPrivacyLocalBtn");
      if (apBtn) apBtn.style.display = (localCnt > 0 && getEffectiveBrowserPrivacyZones().length > 0) ? "inline-flex" : "none";
      if (DEMO_ONLY) {
        demoToggleBtn.style.display = "block";
        demoToggleBtn.textContent = tr("Otvori aplikaciju", "Open app");
      } else {
        demoToggleBtn.style.display = "none";
      }
      const privBtn = document.getElementById("openPrivacyModalBtn");
      if (privBtn) privBtn.style.display = DEMO_ONLY ? "none" : "";
      if (typeof GoogleDriveSync !== "undefined") {
        GoogleDriveSync.renderUi();
      }
    }

    function renderHomeStats() {
      const box = document.getElementById("homeStatsBody");
      if (!box) return;
      const now = new Date();
      const dayOfWeek = (now.getDay() + 6) % 7;
      const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const yearStart = new Date(now.getFullYear(), 0, 1);

      const calcBucket = (sinceDate) => {
        const y0 = sinceDate.getFullYear(), m0 = String(sinceDate.getMonth() + 1).padStart(2, "0"), d0 = String(sinceDate.getDate()).padStart(2, "0");
        const iso = `${y0}-${m0}-${d0}`;
        const rows = {};
        for (const t of TRACKS) {
          if (!t.d || t.d < iso) continue;
          if (!rows[t.c]) rows[t.c] = { dist: 0, time: 0, cal: 0, cnt: 0 };
          rows[t.c].dist += t.km || 0;
          rows[t.c].time += t.dur || 0;
          rows[t.c].cal += t.cal || 0;
          rows[t.c].cnt++;
        }
        return rows;
      };
      const fmtVal = (r) => {
        if (homeStatMetric === "time") return fmtDur(r.time);
        if (homeStatMetric === "cal") return `${Math.round(r.cal).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")} kcal`;
        return fmtDist(r.dist, 1);
      };
      const renderBlock = (label, rows) => {
        const keys = COMPLETED_CAT_KEYS.filter(k => rows[k]);
        if (!keys.length) return `<div style="margin-bottom:10px;"><div class="e-cap" style="margin-bottom:4px;">${label}</div><div style="font-size:12px;color:var(--muted);">${tr("Nema zabilježenih aktivnosti", "No recorded activities")}</div></div>`;
        return `<div style="margin-bottom:10px;"><div class="e-cap" style="margin-bottom:5px;">${label}</div><div class="stat-list">${keys.map(k => `
          <div class="stat-row">
            <span class="stat-row-l"><span class="swatch" style="background:${CATS[k].color}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${CATS[k].label} (${rows[k].cnt})</span></span>
            <span class="stat-row-r">${fmtVal(rows[k])}</span>
          </div>`).join("")}</div></div>`;
      };
      const weekRows = calcBucket(weekStart);
      const weekKm = Object.values(weekRows).reduce((s, r) => s + (r.dist || 0), 0);
      const statsChip = document.getElementById("homeStatsChip");
      if (statsChip) statsChip.textContent = fmtDist(weekKm, 1);
      box.innerHTML = renderBlock(tr("Ovaj tjedan", "This week"), weekRows) + renderBlock(tr("Ovaj mjesec", "This month"), calcBucket(monthStart)) + renderBlock(`${tr("Godina", "Year")} ${now.getFullYear()}${APP_LANG === "en" ? "" : "."}`, calcBucket(yearStart));
    }

    function renderHomeGoals() {
      const box = document.getElementById("homeGoalsBody");
      if (!box) return;
      const curYear = new Date().getFullYear();
      let goalKm = 3000;
      try { const g = parseInt(localStorage.getItem("moje_rute_year_goal_km") || "3000", 10); if (g >= 100) goalKm = g; } catch (_) {}
      const ytdTracks = TRACKS.filter(t => t.y === curYear);
      const ytdKm = ytdTracks.reduce((s, t) => s + (t.km || 0), 0);
      const ytdEle = ytdTracks.reduce((s, t) => s + (t.ele || 0), 0);
      const pct = Math.min(100, Math.round((ytdKm / goalKm) * 100));
      const goalsChip = document.getElementById("homeGoalsChip");
      if (goalsChip) goalsChip.textContent = `${pct}%`;
      const edd = computeEddingtonNum();

      const activeGear = (GEAR && GEAR.length)
        ? GEAR.filter(g => g.status !== "retired").slice().sort((a, b) => (b.last_used || "").localeCompare(a.last_used || "") || (b.km || 0) - (a.km || 0)).slice(0, 4)
        : [];
      const gearHtml = activeGear.length
        ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border);"><div class="e-cap" style="margin-bottom:7px;">${tr("Aktivna oprema", "Active gear")}</div>${activeGear.map(g => `
          <div class="goal-item" style="padding:5px 0;">
            <div class="goal-top"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(g.name || g.n || tr("Oprema", "Gear"))}</span><span style="color:var(--m-dist);">${fmtDist(g.km || 0, 0)}</span></div>
            <div style="font-size:11px;color:var(--muted);">${g.activities ?? g.cnt ?? 0} ${tr("aktivnosti", "activities")}${g.last_used ? ` · ${tr("zadnje", "last")} ${esc(String(g.last_used).slice(0, 10))}` : ""}</div>
          </div>`).join("")}</div>`
        : "";

      box.innerHTML = `
        <div class="goal-item">
          <div class="goal-top"><span>${tr("Godišnji cilj", "Annual goal")} (${APP_LANG === "en" ? curYear : `${curYear}.`})</span><span style="color:var(--m-dist);">${pct}%</span></div>
          <div class="goal-track"><div class="goal-fill" style="width:${pct}%"></div></div>
          <div style="font-size:11.5px;color:var(--muted);display:flex;justify-content:space-between;">
            <span>${Math.round(distVal(ytdKm)).toLocaleString(APP_LANG === "en" ? "en-US" : "hr-HR")} / ${fmtDist(goalKm, 0)}</span>
            <span>${fmtEle(ytdEle, true)}</span>
          </div>
        </div>
        <div class="goal-item">
          <div class="goal-top"><span>${tr("Bicikl Eddington broj", "Bike Eddington number")}</span><span style="color:var(--m-cal);">E${edd}</span></div>
          <div style="font-size:11.5px;color:var(--muted);">${edd} ${tr(`dana s najmanje ${edd} ${distUnit()} na biciklu`, `days with at least ${edd} ${distUnit()} by bike`)}</div>
        </div>
        ${gearHtml}
      `;
    }

    const feedTileCache = new Map();
    function getCachedTileImg(url) {
      let p = feedTileCache.get(url);
      if (p) return p;
      p = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });
      if (feedTileCache.size > 320) feedTileCache.clear();
      feedTileCache.set(url, p);
      return p;
    }

    async function renderFeedCardMap(canvas, track) {
      if (!canvas || !track) return;
      const lod = getLod(track);
      const mb = lod.mbox;
      if (!lod.segs.length || !mb || mb[0] >= mb[2]) return;
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(320, Math.round(rect.width || canvas.parentElement?.clientWidth || 580));
      const cssH = Math.max(180, Math.round(rect.height || 235));
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const dx = Math.max(1e-7, mb[2] - mb[0]);
      const dy = Math.max(1e-7, mb[3] - mb[1]);
      let z = 15;
      while (z > 6) {
        const sc = 256 * Math.pow(2, z);
        if (dx * sc <= cssW * 0.72 && dy * sc <= cssH * 0.72) break;
        z--;
      }
      const worldScale = 256 * Math.pow(2, z);
      const midMx = (mb[0] + mb[2]) / 2, midMy = (mb[1] + mb[3]) / 2;
      const ox = midMx * worldScale - cssW / 2;
      const oy = midMy * worldScale - cssH / 2;

      const drawRouteOverlay = () => {
        ctx.save();
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(255,255,255,0.65)";
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        lod.segs.forEach(arr => {
          for (let i = 0; i < arr.length; i += 2) {
            const x = arr[i] * worldScale - ox, y = arr[i + 1] * worldScale - oy;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
        });
        ctx.stroke();

        ctx.strokeStyle = track.cm ? "#a855f7" : "#007cc3";
        ctx.lineWidth = 4;
        ctx.beginPath();
        lod.segs.forEach(arr => {
          for (let i = 0; i < arr.length; i += 2) {
            const x = arr[i] * worldScale - ox, y = arr[i + 1] * worldScale - oy;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
        });
        ctx.stroke();

        const fSeg = lod.segs[0], lSeg = lod.segs[lod.segs.length - 1];
        const drawPin = (mx, my, col) => {
          const px = mx * worldScale - ox, py = my * worldScale - oy;
          ctx.beginPath(); ctx.arc(px, py, 6, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff"; ctx.fill();
          ctx.beginPath(); ctx.arc(px, py, 4, 0, Math.PI * 2);
          ctx.fillStyle = col; ctx.fill();
        };
        drawPin(fSeg[0], fSeg[1], "#639922");
        drawPin(lSeg[lSeg.length - 2], lSeg[lSeg.length - 1], "#e24b4a");
        ctx.restore();
      };

      ctx.fillStyle = "#d9e4d1";
      ctx.fillRect(0, 0, cssW, cssH);
      drawRouteOverlay();

      const maxTile = (1 << z) - 1;
      const tx0 = Math.floor(ox / 256), tx1 = Math.floor((ox + cssW) / 256);
      const ty0 = Math.max(0, Math.floor(oy / 256)), ty1 = Math.min(maxTile, Math.floor((oy + cssH) / 256));
      const bmKey = document.getElementById("basemapSel")?.value || "gmap";
      const jobs = [];
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
          const wrapX = ((tx % (1 << z)) + (1 << z)) % (1 << z);
          const urls = getBasemapTileUrls(bmKey, z, wrapX, ty);
          urls.forEach(u => jobs.push(getCachedTileImg(u).then(img => ({ tx, ty, img }))));
        }
      }
      const loaded = await Promise.all(jobs);
      if (!canvas.isConnected) return;
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.fillStyle = "#d9e4d1";
      ctx.fillRect(0, 0, cssW, cssH);
      loaded.forEach(({ tx, ty, img }) => {
        if (img) ctx.drawImage(img, tx * 256 - ox, ty * 256 - oy, 256, 256);
      });
      drawRouteOverlay();
    }

    let feedMapObs = null;
    function observeFeedMaps(container) {
      if (feedMapObs) feedMapObs.disconnect();
      const canvases = Array.from(container.querySelectorAll("canvas.feed-map-canvas"));
      if (!canvases.length) return;
      if (typeof IntersectionObserver === "undefined") {
        canvases.forEach(c => {
          const t = trackById.get(c.dataset.tid);
          if (t) renderFeedCardMap(c, t);
        });
        return;
      }
      feedMapObs = new IntersectionObserver((entries) => {
        entries.forEach(ent => {
          if (!ent.isIntersecting) return;
          const c = ent.target;
          feedMapObs.unobserve(c);
          if (c.dataset.drawn === "1") return;
          c.dataset.drawn = "1";
          const t = trackById.get(c.dataset.tid);
          if (t) renderFeedCardMap(c, t);
        });
      }, { root: document.getElementById("homeView"), rootMargin: "160px 0px" });
      canvases.forEach(c => feedMapObs.observe(c));
    }

    function buildFeedEleSvg(t) {
      if (!Array.isArray(t.ep) || t.ep.length < 2) return "";
      const mn = Math.min(...t.ep), mx = Math.max(...t.ep), span = Math.max(5, mx - mn);
      const pts = t.ep.map((v, i) => `${((i / (t.ep.length - 1)) * 400).toFixed(1)},${(112 - ((v - mn) / span) * 96).toFixed(1)}`);
      const mnVal = eleVal(Number.isFinite(t.mine) ? t.mine : mn);
      const mxVal = eleVal(Number.isFinite(t.maxe) ? t.maxe : mx);
      return `
        <div class="e-cap" style="display:flex;justify-content:space-between;"><span>${tr("Visinski profil", "Elevation profile")}</span><span>${mnVal}–${mxVal} ${isImperial() ? "ft" : "m n.v."}</span></div>
        <svg viewBox="0 0 400 120" width="100%" height="128" preserveAspectRatio="none">
          <polygon points="0,120 ${pts.join(" ")} 400,120" fill="rgba(0, 124, 195, 0.24)"/>
          <polyline points="${pts.join(" ")}" fill="none" stroke="#29a9f8" stroke-width="2.5"/>
        </svg>`;
    }

    function renderHomeFeed() {
      const listEl = document.getElementById("homeFeedList");
      const moreWrap = document.getElementById("homeFeedMoreWrap");
      const countEl = document.getElementById("homeFeedCount");
      const clearBtn = document.getElementById("homeClearSearchBtn");
      const actRow = document.getElementById("homeActiveFilterRow");
      if (!listEl) return;
      const rawQ = (document.getElementById("homeSearchInput")?.value || "").trim();
      const dFrom = document.getElementById("homeDateFrom")?.value || "";
      const dTo = document.getElementById("homeDateTo")?.value || "";
      const effQ = (activePlaceFilter && normSearchStr(rawQ) === normSearchStr(activePlaceFilter.query)) ? "" : rawQ;
      const hasFilters = !!(rawQ || dFrom || dTo || activePlaceFilter);
      if (clearBtn) clearBtn.style.display = hasFilters ? "" : "none";

      if (actRow) {
        const chips = [];
        if (activePlaceFilter) {
          const pRad = isImperial() ? `${(activePlaceFilter.radiusKm * 0.621371).toFixed(0)} mi` : `${activePlaceFilter.radiusKm} km`;
          chips.push(`<button type="button" class="feed-filter-chip" data-clear="place">${ic("locate")} ${tr("Lokacija:", "Location:")} ${esc(activePlaceFilter.name)} (&le;${pRad}) ${ic("x")}</button>`);
        }
        if (dFrom || dTo) {
          chips.push(`<button type="button" class="feed-filter-chip" data-clear="dates">${ic("clock")} ${tr("Datum:", "Date:")} ${esc(dFrom || "…")} – ${esc(dTo || "…")} ${ic("x")}</button>`);
        }
        actRow.style.display = chips.length ? "flex" : "none";
        actRow.innerHTML = chips.join("");
        actRow.querySelectorAll("[data-clear]").forEach(btn => {
          btn.onclick = () => {
            if (btn.dataset.clear === "place") {
              activePlaceFilter = null;
              applyFilters(true);
            } else if (btn.dataset.clear === "dates") {
              const df1 = document.getElementById("homeDateFrom"), dt1 = document.getElementById("homeDateTo");
              const df2 = document.getElementById("dateFrom"), dt2 = document.getElementById("dateTo");
              if (df1) df1.value = ""; if (dt1) dt1.value = "";
              if (df2) df2.value = ""; if (dt2) dt2.value = "";
              applyFilters(false);
            }
            renderHomeFeed();
          };
        });
      }

      let pool = homeFeedFilter === "planned"
        ? PLANNED.slice()
        : TRACKS.filter(t => {
            if (homeFeedFilter === "long") return !t.cm;
            if (homeFeedFilter === "commute") return Boolean(t.cm);
            if (COMPLETED_CAT_KEYS.includes(homeFeedFilter)) return t.c === homeFeedFilter;
            return true;
          });
      if (dFrom || dTo) {
        pool = pool.filter(t => trackMatchesDates(t, dFrom, dTo));
      }
      if (effQ) {
        pool = pool.filter(t => trackMatchesQuery(t, effQ, CATS));
      }
      if (activePlaceFilter) {
        pool = pool.filter(t => trackWithinRadiusKm(t, activePlaceFilter.lat, activePlaceFilter.lng, activePlaceFilter.radiusKm));
      }
      if (countEl) {
        countEl.textContent = `${pool.length} ${fmtRuteWord(pool.length)}`;
      }
      const totalPages = Math.max(1, Math.ceil(pool.length / HOME_FEED_PER_PAGE));
      homeFeedPage = Math.min(Math.max(1, homeFeedPage), totalPages);
      const slice = pool.slice((homeFeedPage - 1) * HOME_FEED_PER_PAGE, homeFeedPage * HOME_FEED_PER_PAGE);
      if (!slice.length) {
        if (TRACKS.length === 0 && PLANNED.length === 0 && !rawQ && !dFrom && !dTo && !activePlaceFilter) {
          listEl.innerHTML = `<div class="e-card" style="padding:24px;text-align:center;color:var(--muted);font-size:13.5px;display:flex;flex-direction:column;align-items:center;gap:10px;">
            <strong style="color:var(--text);font-size:15px;">${tr("Još nemaš ruta — Učitaj GPX / FIT / TCX / ZIP", "No routes yet — Upload GPX / FIT / TCX / ZIP")}</strong>
            <span>${tr("Dodaj svoje rute s Garmin Connecta, Strave, Komoota ili uređaja izravno u preglednik.", "Add your routes from Garmin Connect, Strava, Komoot or your device directly in the browser.")}</span>
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
              <button type="button" id="emptyUploadBtn" class="pill-btn brand">${tr("Učitaj GPX / FIT / TCX / ZIP", "Upload GPX / FIT / TCX / ZIP")}</button>
              <a class="pill-btn" href="${APP_LANG === "en" ? "../docs/en/user-guide/" : "../docs/korisnicki-vodic/"}" target="_blank" rel="noopener">${tr("Kako izvesti GPX/FIT?", "How to export GPX/FIT?")}</a>
            </div>
            <div style="width:100%;border-top:1px dashed var(--border);padding-top:10px;margin-top:4px;display:flex;flex-direction:column;gap:6px;align-items:center;font-size:12px;">
              <span>${tr("Nemaš GPX datoteku pri ruci?", "Don't have a GPX file on hand?")}</span>
              <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;align-items:center;">
                <button type="button" id="loadSamplesHomeBtn" class="mini-btn" style="border-color:var(--accent);color:var(--accent);">${tr("Učitaj ogledni paket (3 rute)", "Load sample pack (3 routes)")}</button>
                <a href="./primjeri.zip" download="primjeri.zip" style="color:var(--accent);text-decoration:underline;text-underline-offset:2px;font-weight:600;">${tr("ili preuzmi primjeri.zip", "or download primjeri.zip")}</a>
              </div>
            </div>
          </div>`;
          const eub = document.getElementById("emptyUploadBtn");
          if (eub) eub.onclick = () => openUploadModal();
          const lsh = document.getElementById("loadSamplesHomeBtn");
          if (lsh) lsh.onclick = () => loadSampleZipPack().catch(e => showSyncToast(e.message, "err"));
          moreWrap.innerHTML = "";
          return;
        }
        const placeSuggest = (rawQ && !activePlaceFilter)
          ? `<div style="margin-top:10px;"><button type="button" id="emptyPlaceSearchBtn" class="pill-btn active">${ic("locate")} ${tr(`Traži rute u blizini mjesta "${esc(rawQ)}" (${isImperial() ? "6 mi" : "10 km"})`, `Find routes near "${esc(rawQ)}" (${isImperial() ? "6 mi" : "10 km"})`)}</button></div>`
          : "";
        listEl.innerHTML = `<div class="e-card" style="padding:20px;text-align:center;color:var(--muted);font-size:13px;">${tr("Nema ruta za odabrani filter.", "No routes match the selected filter.")}${placeSuggest}<div style="margin-top:8px;">${tr("Ili klikni <b>Učitaj GPX/FIT/ZIP</b> za dodavanje vlastitih ruta.", "Or click <b>Upload GPX/FIT/ZIP</b> to add your own routes.")}</div></div>`;
        const eps = document.getElementById("emptyPlaceSearchBtn");
        if (eps) eps.onclick = () => searchPlaceRoutes(rawQ, true);
        moreWrap.innerHTML = "";
        return;
      }
      listEl.innerHTML = slice.map(t => {
        const isPlan = t.c === "planned";
        const allow3d = t.c !== "walk";
        const sportIcon = (t.c === "hike" || t.c === "walk") ? "hike" : (isPlan ? "compass" : "bike");
        const hasEle = Array.isArray(t.ep) && t.ep.length >= 2;
        const authorTxt = t.g ? esc(t.g) : (t.local ? tr("Lokalni uvoz", "Local import") : "Garmin Connect");
        const dtTxt = isPlan ? esc(fmtSourceLabel(t.src || tr("Planirano", "Planned"))) : `${esc(t.d || "")}${t.t ? ` · ${esc(t.t)}` : ""}`;
        const wxTag = (t.wx && (CATS[t.c]?.group === "bike" || t.c === "hike")) ? `<span class="src-pill neutral">${wxIc(t.wx.ic)} ${fmtTemp(t.wx.t1)}</span>` : "";

        const spdValStr = isPlan
          ? `${Number(t.pts || 0) || "–"}`
          : (CATS[t.c]?.group === "foot" ? fmtPace(t.km, t.dur) : (t.spd ? `${spdVal(t.spd).toFixed(1)}` : "–"));
        const spdUnitStr = isPlan ? tr("točaka", "pts") : (CATS[t.c]?.group === "foot" ? "" : (t.spd ? spdUnit() : ""));
        const spdLbl = isPlan ? tr("GPS Točaka", "GPS Points") : (CATS[t.c]?.group === "foot" ? tr("Tempo", "Pace") : tr("Prosječna brzina", "Avg Speed"));

        const hrOrAltLbl = t.hr ? tr("Prosječni puls", "Avg HR") : tr("Maks. visina", "Max Elev.");
        const hrOrAltVal = t.hr ? `${Number(t.hr)}` : (Number.isFinite(t.maxe) ? `${eleVal(t.maxe)}` : "–");
        const hrOrAltUnit = t.hr ? "bpm" : (Number.isFinite(t.maxe) ? eleUnit() : "");
        const hrOrAltCls = t.hr ? "hr" : "ele";

        const calOrEleLbl = t.cal ? tr("Kalorije", "Calories") : (isPlan ? tr("Izvor", "Source") : tr("Min. visina", "Min Elev."));
        const calOrEleVal = t.cal ? `${Number(t.cal)}` : (isPlan ? esc((t.src || "GPX").slice(0, 12)) : (Number.isFinite(t.mine) ? `${eleVal(t.mine)}` : "–"));
        const calOrEleUnit = t.cal ? "kcal" : (isPlan ? "" : (Number.isFinite(t.mine) ? eleUnit() : ""));

        return `
          <article class="e-card feed-card" data-tid="${esc(t.id)}">
            <div class="feed-head">
              <div class="feed-author">
                <div class="feed-avatar">${ic("user")}</div>
                <div style="min-width:0;">
                  <div class="feed-author-name">${authorTxt}</div>
                  <div class="feed-badges">
                    <span class="sport-pill ${esc(t.c)}">${ic(sportIcon)} ${esc(CATS[t.c]?.label || t.c)}</span>
                    ${(CATS[t.c]?.group === "bike" && !isDemoTrack(t))
                      ? `<button type="button" class="src-pill${t.cm ? "" : " neutral"}" data-act="commute" title="${tr("Brza oznaka: Commuting", "Quick toggle: Commuting")}" style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;${t.cm ? "background:rgba(168,85,247,.16);border-color:rgba(168,85,247,.5);color:#c084fc;" : ""}"><input type="checkbox" ${t.cm ? "checked" : ""} tabindex="-1" aria-hidden="true" style="width:12px;height:12px;margin:0;pointer-events:none;accent-color:#a855f7;" />Commuting</button>`
                      : (t.cm ? `<span class="src-pill" style="background:rgba(168,85,247,.16);border-color:rgba(168,85,247,.5);color:#c084fc;">Commuting</span>` : "")}
                    <span class="src-pill">${t.local ? "IndexedDB" : "Garmin"}</span>
                    ${wxTag}
                  </div>
                  <div class="e-cap" style="margin-top:5px;">${dtTxt}</div>
                </div>
              </div>
              <div class="feed-head-acts">
                <button class="feed-icon-btn" data-act="map" title="${tr("Otvori na punoj karti", "Open on full map")}">${ic("map")}</button>
                ${allow3d ? `<button class="feed-icon-btn" data-act="cube" title="${tr("3D Kocka", "3D Cube")}">${ic("cube")}</button><button class="feed-icon-btn" data-act="fly" title="Flyover">${ic("film")}</button>` : ""}
                <button class="feed-icon-btn" data-act="share" title="${tr("Podijeli PNG karticu", "Share PNG card")}">${ic("share")}</button>
                ${t.local ? `<button class="feed-icon-btn" data-act="del" style="color:var(--m-hr);" title="${tr("Obriši lokalnu rutu", "Delete local route")}">${ic("trash")}</button>` : ""}
              </div>
            </div>
            <div class="feed-title" data-act="map">${esc(t.n)}</div>
            <div class="feed-metrics">
              <div class="fm-box"><div class="fm-lbl">${tr("Udaljenost", "Distance")}</div><div class="fm-val dist">${distVal(t.km || 0).toFixed(2)}<span class="fm-unit">${distUnit()}</span></div></div>
              <div class="fm-box"><div class="fm-lbl">${isPlan ? tr("Smjer", "Type") : tr("Trajanje", "Duration")}</div><div class="fm-val">${isPlan ? tr("Ruta", "Route") : fmtDur(t.dur)}</div></div>
              <div class="fm-box"><div class="fm-lbl">${tr("Uspon", "Ascent")}</div><div class="fm-val ele">${eleVal(t.ele || 0)}<span class="fm-unit">${eleUnit()}</span></div></div>
              <div class="fm-box"><div class="fm-lbl">${spdLbl}</div><div class="fm-val spd">${spdValStr}${spdUnitStr ? `<span class="fm-unit">${spdUnitStr}</span>` : ""}</div></div>
              <div class="fm-box"><div class="fm-lbl">${hrOrAltLbl}</div><div class="fm-val ${hrOrAltCls}">${hrOrAltVal}${hrOrAltUnit ? `<span class="fm-unit">${hrOrAltUnit}</span>` : ""}</div></div>
              <div class="fm-box"><div class="fm-lbl">${calOrEleLbl}</div><div class="fm-val cal">${calOrEleVal}${calOrEleUnit ? `<span class="fm-unit">${calOrEleUnit}</span>` : ""}</div></div>
            </div>
            <div class="feed-media-wrap" data-tid="${esc(t.id)}">
              <canvas class="feed-map-canvas" data-tid="${esc(t.id)}" data-act="map" title="${tr("Klikni za otvaranje rute na karti", "Click to open route on map")}"></canvas>
              ${hasEle ? `<div class="feed-ele-slide" data-act="map">${buildFeedEleSvg(t)}</div>
                <button class="feed-slide-btn prev" type="button" data-slide="prev" aria-label="${tr("Prethodni prikaz", "Previous view")}">${ic("chev-l")}</button>
                <button class="feed-slide-btn next" type="button" data-slide="next" aria-label="${tr("Sljedeći prikaz", "Next view")}">${ic("chev-r")}</button>
                <div class="feed-dots"><span class="feed-dot active"></span><span class="feed-dot"></span></div>` : ""}
            </div>
          </article>
        `;
      }).join("");

      listEl.querySelectorAll(".feed-card").forEach(card => {
        const tid = card.dataset.tid;
        const track = trackById.get(tid);
        if (!track) return;
        card.querySelectorAll("[data-act]").forEach(btn => {
          btn.onclick = async () => {
            const act = btn.dataset.act;
            if (act === "commute") {
              await toggleCommuteOnTrack(track, btn);
            } else if (act === "del") {
              if (!confirm(tr(`Obrisati lokalnu rutu "${track.n}"?`, `Delete local route "${track.n}"?`))) return;
              recordDriveTombstone(track.id);
              await MojeRuteDB.remove(track.id);
              await refreshFromLocalDb(null);
              await syncCloudIfSignedIn();
            } else {
              openTrackAction(track, act);
            }
          };
        });
        const mediaWrap = card.querySelector(".feed-media-wrap");
        if (mediaWrap) {
          mediaWrap.querySelectorAll("[data-slide]").forEach(sbtn => {
            sbtn.onclick = (e) => {
              e.stopPropagation();
              const isEle = mediaWrap.classList.toggle("show-ele");
              const dots = mediaWrap.querySelectorAll(".feed-dot");
              if (dots.length === 2) {
                dots[0].classList.toggle("active", !isEle);
                dots[1].classList.toggle("active", isEle);
              }
            };
          });
        }
      });

      observeFeedMaps(listEl);

      moreWrap.innerHTML = totalPages > 1
        ? `<div class="e-card feed-pager-card"><div class="pager-bar" style="border-top:none;margin-top:0;padding-top:0;">
            <div style="display:flex;gap:5px;">
              <button type="button" class="mini-btn pager-btn" data-fpg="1" ${homeFeedPage <= 1 ? "disabled" : ""} title="${tr("Prva stranica", "First page")}">«</button>
              <button type="button" class="mini-btn pager-btn" data-fpg="${homeFeedPage - 1}" ${homeFeedPage <= 1 ? "disabled" : ""}>${ic("chev-l")} <span>${tr("Prethodna", "Previous")}</span></button>
            </div>
            <span class="pager-info">${tr("Str.", "Pg.")} <b>${homeFeedPage}</b> / ${totalPages} <span class="hide-xs">(${pool.length} ${fmtRuteWord(pool.length)})</span></span>
            <div style="display:flex;gap:5px;">
              <button type="button" class="mini-btn pager-btn" data-fpg="${homeFeedPage + 1}" ${homeFeedPage >= totalPages ? "disabled" : ""}><span>${tr("Sljedeća", "Next")}</span> ${ic("chev-r")}</button>
              <button type="button" class="mini-btn pager-btn" data-fpg="${totalPages}" ${homeFeedPage >= totalPages ? "disabled" : ""} title="${tr("Zadnja stranica", "Last page")}">»</button>
            </div>
          </div></div>`
        : "";
      moreWrap.querySelectorAll("[data-fpg]").forEach(btn => {
        btn.onclick = () => {
          const pg = parseInt(btn.dataset.fpg, 10);
          if (!Number.isFinite(pg)) return;
          homeFeedPage = pg;
          renderHomeFeed();
          const sec = document.getElementById("homeFeedSection");
          if (sec) {
            if (window.innerWidth > 768) sec.scrollTop = 0;
            else sec.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        };
      });
    }

    function renderHomeOverview() {
      const box = document.getElementById("homeOverviewBody");
      if (!box) return;
      let totKm = 0, totEle = 0, totDur = 0;
      TRACKS.forEach(t => {
        totKm += t.km || 0;
        totEle += t.ele || 0;
        totDur += t.dur || 0;
      });
      const picks = [];
      const seen = new Set();
      const firstMatch = (fn) => TRACKS.find(t => !seen.has(t.id) && fn(t));
      const pHike = firstMatch(t => t.c === "hike");
      if (pHike) { picks.push(pHike); seen.add(pHike.id); }
      const pBike = firstMatch(t => t.c === "bike_mtb") || firstMatch(t => t.c === "bike_road") || firstMatch(t => t.c === "bike_gravel") || firstMatch(t => t.c === "bike_ride");
      if (pBike) { picks.push(pBike); seen.add(pBike.id); }
      const pWalk = firstMatch(t => t.c === "walk") || firstMatch(() => true);
      if (pWalk) { picks.push(pWalk); seen.add(pWalk.id); }
      while (picks.length < 3) {
        const extra = firstMatch(() => true);
        if (!extra) break;
        picks.push(extra);
        seen.add(extra.id);
      }

      const isDemoActive = DEMO_ONLY || (IS_DEMO_MODE && !LOCAL_ROUTES.length);
      const footTxt = LOCAL_ROUTES.length && !serverApiAvailable && !HAS_LIVE
        ? tr("Sve rute na jednoj karti · Lokalna baza", "All routes on one map · Local database")
        : (isDemoActive && !LOCAL_ROUTES.length
            ? tr("Sve rute na jednoj karti · Demo podaci", "All routes on one map · Demo data")
            : tr("Sve rute na jednoj karti · Garmin + Lokalna baza", "All routes on one map · Garmin + Local database"));

      box.innerHTML = `
        <div class="hov-hero">
          <div class="hov-big">${fmtNum(TRACKS.length)}</div>
          <div class="hov-sub">${tr("aktivnosti", "activities")}</div>
        </div>
        <div class="hov-metrics">
          <div class="hov-m"><b style="color:var(--m-dist);">${fmtNum(Math.round(distVal(totKm)))} ${distUnit()}</b><span>${tr("ukupno", "total")}</span></div>
          <div class="hov-m"><b style="color:var(--m-ele);">+${fmtNum(eleVal(totEle))} ${eleUnit()}</b><span>${tr("uspona", "elevation")}</span></div>
          <div class="hov-m"><b>${fmtNum(Math.round(totDur / 3600))} h</b><span>${tr("u pokretu", "moving")}</span></div>
        </div>
        ${picks.length ? `<div class="hov-list">${picks.map(t => {
          const cat = CATS[t.c] || { label: t.c, color: "var(--accent)", group: "bike" };
          const icoName = cat.group === "foot" ? "hike" : "bike";
          return `
            <button type="button" class="hov-item" data-hov-tid="${esc(t.id)}" title="${esc(t.n)} (${esc(t.d || "")})">
              <span class="hov-ico" style="color:${cat.color};">${ic(icoName)}</span>
              <span style="min-width:0;flex:1;">
                <span class="hov-name" style="display:block;">${esc(t.n)}</span>
                <span class="hov-meta" style="display:block;">(${esc(cat.label)}) · ${fmtDist(t.km || 0, 1)}</span>
              </span>
            </button>`;
        }).join("")}</div>` : `<div style="padding:10px 0;font-size:12px;color:var(--muted);text-align:center;">${tr("Učitaj GPS rute za prikaz.", "Upload GPS routes to view.")}</div>`}
        <div class="hov-foot">${ic("shield")}<span>${footTxt}</span></div>
      `;
      box.querySelectorAll("[data-hov-tid]").forEach(btn => {
        btn.onclick = () => {
          const t = TRACKS.find(x => x.id === btn.dataset.hovTid);
          if (t) openTrackAction(t, "map");
        };
      });
    }

    function renderHomeView() {
      if (appView !== "home") return;
      renderHomeSourceCard();
      renderHomeStats();
      renderHomeOverview();
      renderHomeGoals();
      renderHomeFeed();
      const mapBadge = document.getElementById("homeMapCountBadge");
      if (mapBadge) mapBadge.textContent = `${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)} ${tr("na karti", "on map")}`;
    }

    function setAppView(view, opts = {}) {
      const prevView = appView;
      if (prevView !== "stats") persistCurrentViewport();
      appView = (view === "map" || view === "stats") ? view : "home";
      document.body.classList.toggle("view-home", appView === "home");
      document.body.classList.toggle("view-map", appView === "map");
      document.body.classList.toggle("view-stats", appView === "stats");
      if (appView === "stats") sendAppMetric("app_stats_or_compare", "stats");

      const mapEl = document.getElementById("map");
      const targetSlot = appView === "home" ? document.getElementById("homeMapSlot") : document.getElementById("mapFullHost");
      if (mapEl && targetSlot && appView !== "stats" && mapEl.parentNode !== targetSlot) {
        targetSlot.appendChild(mapEl);
      }

      const toggleBtn = document.getElementById("toggleSidebarBtn");
      if (toggleBtn) toggleBtn.style.display = appView === "map" ? "inline-flex" : "none";

      if (appView === "map") {
        if (opts.mode === "planned" && viewMode !== "planned") setViewMode("planned", false);
        else if (opts.mode === "completed" && viewMode !== "completed") setViewMode("completed", false);
      } else if (selectedTrack) {
        closeDetailCard();
      }
      // Pregled prikazuje odrađene rute, osim kad je u feedu odabrano Planirano.
      if (appView === "home" && viewMode === "planned" && homeFeedFilter !== "planned") setViewMode("completed", false);

      const isPlanMode = appView === "map" && viewMode === "planned";
      document.getElementById("navHomeBtn")?.classList.toggle("active", appView === "home");
      document.getElementById("navMapBtn")?.classList.toggle("active", appView === "map" && !isPlanMode);
      document.getElementById("navPlannedBtn")?.classList.toggle("active", isPlanMode);
      document.getElementById("statsBtn")?.classList.toggle("active", appView === "stats");
      document.getElementById("mNavHome")?.classList.toggle("active", appView === "home");
      document.getElementById("mNavMap")?.classList.toggle("active", appView === "map" && !isPlanMode);
      document.getElementById("mNavPlanned")?.classList.toggle("active", isPlanMode);
      document.getElementById("mNavStats")?.classList.toggle("active", appView === "stats");

      if (appView !== "stats" && typeof closeStatsTrackPreview === "function") {
        closeStatsTrackPreview();
      }
      if (appView === "home") renderHomeView();
      else if (appView === "stats") renderStatsBody();
      if (appView !== "stats") {
        restoringViewport = true;
        try {
          map.invalidateSize({ animate: false, pan: false });
        } finally {
          restoringViewport = false;
        }
      }
      clearTimeout(viewportRestoreTimer);
      if (appView !== "stats") {
        viewportRestoreTimer = setTimeout(() => {
          restoringViewport = true;
          try {
            map.invalidateSize({ animate: false, pan: false });
            if (savedViewport && !opts.skipViewportRestore && !selectedTrack) {
              map.setView([savedViewport.lat, savedViewport.lng], savedViewport.z, { animate: false });
            }
          } finally {
            restoringViewport = false;
          }
          fastRoutesLayer.forceRedraw();
        }, 30);
      }
    }

    if (typeof ResizeObserver === "function") {
      const mapElObs = document.getElementById("map");
      let mapResizeRaf = 0;
      let lastMapW = 0, lastMapH = 0;
      const mapResizeObs = new ResizeObserver((entries) => {
        if (appView === "stats" || !mapElObs) return;
        const rect = entries[0]?.contentRect;
        const w = Math.round(rect ? rect.width : mapElObs.clientWidth);
        const h = Math.round(rect ? rect.height : mapElObs.clientHeight);
        if (w <= 0 || h <= 0 || (w === lastMapW && h === lastMapH)) return;
        lastMapW = w; lastMapH = h;
        if (mapResizeRaf) cancelAnimationFrame(mapResizeRaf);
        mapResizeRaf = requestAnimationFrame(() => {
          mapResizeRaf = 0;
          if (appView === "stats") return;
          restoringViewport = true;
          try {
            map.invalidateSize({ animate: false, pan: false });
          } finally {
            restoringViewport = false;
          }
          fastRoutesLayer.forceRedraw();
        });
      });
      if (mapElObs) mapResizeObs.observe(mapElObs);
    }

    // Spajanje navbar i home kontrola
    document.getElementById("navBrandBtn").onclick = () => setAppView("home");
    document.getElementById("navHomeBtn").onclick = () => setAppView("home");
    document.getElementById("navMapBtn").onclick = () => setAppView("map", { mode: "completed" });
    document.getElementById("navPlannedBtn").onclick = () => setAppView("map", { mode: "planned" });
    document.getElementById("mNavHome").onclick = () => setAppView("home");
    document.getElementById("mNavMap").onclick = () => setAppView("map", { mode: "completed" });
    document.getElementById("mNavPlanned").onclick = () => setAppView("map", { mode: "planned" });
    document.getElementById("mNavStats").onclick = () => document.getElementById("statsBtn").click();
    document.getElementById("homeExpandMapBtn").onclick = () => setAppView("map");
    document.getElementById("homeStatsMoreBtn").onclick = () => {
      activeTab = "summary";
      document.querySelectorAll("#tabBar .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === "summary"));
      document.getElementById("statsBtn").click();
    };
    document.getElementById("homeOverviewMoreBtn").onclick = () => {
      activeTab = "summary";
      sumViewType = "lifetime";
      sumBreakPage = 1;
      sumActPage = 1;
      document.querySelectorAll("#tabBar .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === "summary"));
      document.getElementById("statsBtn").click();
    };
    const homeMenuBtn = document.getElementById("homeMenuBtn");
    const homeDrawer = document.getElementById("mHomeDrawer");
    const homeDrawerBody = document.getElementById("mHomeDrawerBody");
    const closeHomeDrawerBtn = document.getElementById("closeHomeDrawerBtn");
    const homeColLeft = document.getElementById("homeColLeft");
    const homeColRight = document.getElementById("homeColRight");
    const mobileMq = window.matchMedia ? window.matchMedia("(max-width: 768px)") : null;
    function setHomeDrawerOpen(open) {
      if (!homeDrawer || !homeMenuBtn) return;
      homeDrawer.classList.toggle("collapsed", !open);
      homeMenuBtn.classList.toggle("active", open);
      homeMenuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    }
    function syncHomeDrawerPlacement() {
      if (!homeDrawerBody || !homeColLeft || !homeColRight) return;
      const srcCard = document.getElementById("homeSourceCard");
      const statsCard = document.getElementById("homeStatsCard");
      const goalsCard = document.getElementById("homeGoalsCard");
      const isMob = mobileMq ? mobileMq.matches : window.innerWidth <= 768;
      if (isMob) {
        [srcCard, statsCard, goalsCard].forEach(c => { if (c && c.parentElement !== homeDrawerBody) homeDrawerBody.appendChild(c); });
      } else {
        if (srcCard && srcCard.parentElement !== homeColLeft) homeColLeft.insertBefore(srcCard, homeColLeft.firstChild);
        if (statsCard && statsCard.parentElement !== homeColLeft) homeColLeft.appendChild(statsCard);
        if (goalsCard && goalsCard.parentElement !== homeColRight) homeColRight.appendChild(goalsCard);
        setHomeDrawerOpen(false);
      }
    }
    syncHomeDrawerPlacement();
    if (mobileMq && mobileMq.addEventListener) mobileMq.addEventListener("change", syncHomeDrawerPlacement);
    if (homeMenuBtn) homeMenuBtn.onclick = () => setHomeDrawerOpen(homeDrawer && homeDrawer.classList.contains("collapsed"));
    if (closeHomeDrawerBtn) closeHomeDrawerBtn.onclick = () => setHomeDrawerOpen(false);
    document.addEventListener("click", (ev) => {
      if (!homeDrawer || homeDrawer.classList.contains("collapsed")) return;
      if (ev.target && (ev.target.closest("#mHomeDrawer") || ev.target.closest("#homeMenuBtn"))) return;
      setHomeDrawerOpen(false);
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") setHomeDrawerOpen(false);
    });
    document.getElementById("homeSyncBtn").onclick = () => document.getElementById("syncLatestBtn").click();

    function syncHomeMapModeBtns() {
      const allBtn = document.getElementById("homeMapAllBtn");
      const noCmBtn = document.getElementById("homeMapMtbHikeBtn");
      const cmBtn = document.getElementById("homeMapCommuteBtn");
      if (allBtn) allBtn.classList.toggle("active", !excludeCommuteMap && !onlyCommuteMap);
      if (noCmBtn) noCmBtn.classList.toggle("active", excludeCommuteMap);
      if (cmBtn) cmBtn.classList.toggle("active", onlyCommuteMap);
    }
    syncHomeMapModeBtns();

    function setHomeFeedPill(feed) {
      homeFeedFilter = feed;
      homeFeedPage = 1;
      document.getElementById("homeFeedPills").querySelectorAll("[data-feed]").forEach(x => x.classList.toggle("active", x.dataset.feed === feed));
    }

    async function toggleCommuteOnTrack(track, btn) {
      if (!track || isDemoTrack(track) || CATS[track.c]?.group !== "bike") return;
      const nextCm = track.cm ? 0 : 1;
      if (btn) btn.disabled = true;
      try {
        if (isLocalEditTarget(track)) {
          const allLocal = await MojeRuteDB.getAll();
          const existing = allLocal.find(r => r && r.id === track.id) || { ...track, local: true };
          // Brza oznaka mijenja samo cm: vrsta (c/ty) ostaje kakva jest, i kad ty ne odgovara c (npr. Garmin "cycling" razvrstan u Gravel).
          const updated = { ...existing, cm: nextCm, cm_src: "manual", updated_at: new Date().toISOString(), local: true };
          await MojeRuteDB.putMany([updated]);
          await refreshFromLocalDb(null);
          await syncCloudIfSignedIn();
        } else {
          const resp = await apiFetch("/api/update-activity", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: track.id,
              name: track.n,
              cm: nextCm,
              sync_garmin: false
            })
          });
          const res = await readJsonSafe(resp);
          if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
          await reloadDataScript(null);
        }
        showSyncToast(nextCm ? tr("Označeno kao Commuting.", "Marked as Commuting.") : tr("Uklonjena oznaka Commuting.", "Removed Commuting mark."), "ok");
      } catch (err) {
        showSyncToast(`${tr("Greška:", "Error:")} ${err.message}`, "err");
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    document.getElementById("homeMapAllBtn").onclick = () => {
      excludeCommuteMap = false;
      onlyCommuteMap = false;
      activeCats.clear();
      COMPLETED_CAT_KEYS.forEach(k => activeCats.add(k));
      syncHomeMapModeBtns();
      setHomeFeedPill("all");
      if (viewMode !== "completed") setViewMode("completed", false); else { renderCatButtons(); applyFilters(false); }
      renderHomeView();
    };
    document.getElementById("homeMapMtbHikeBtn").onclick = () => {
      excludeCommuteMap = true;
      onlyCommuteMap = false;
      activeCats.clear();
      COMPLETED_CAT_KEYS.forEach(k => activeCats.add(k));
      syncHomeMapModeBtns();
      setHomeFeedPill("long");
      if (viewMode !== "completed") setViewMode("completed", false); else { renderCatButtons(); applyFilters(false); }
      renderHomeView();
    };
    const homeMapCommuteBtn = document.getElementById("homeMapCommuteBtn");
    if (homeMapCommuteBtn) {
      homeMapCommuteBtn.onclick = () => {
        excludeCommuteMap = false;
        onlyCommuteMap = true;
        activeCats.clear();
        COMPLETED_CAT_KEYS.forEach(k => activeCats.add(k));
        syncHomeMapModeBtns();
        setHomeFeedPill("commute");
        if (viewMode !== "completed") setViewMode("completed", false); else { renderCatButtons(); applyFilters(false); }
        renderHomeView();
      };
    }
    document.getElementById("homeStatTabs").querySelectorAll("[data-metric]").forEach(b => {
      b.onclick = () => {
        homeStatMetric = b.dataset.metric;
        document.getElementById("homeStatTabs").querySelectorAll("[data-metric]").forEach(x => x.classList.toggle("active", x === b));
        renderHomeStats();
      };
    });
    document.getElementById("homeFeedPills").querySelectorAll("[data-feed]").forEach(b => {
      b.onclick = () => {
        setHomeFeedPill(b.dataset.feed);
        syncHomeFiltersToMap(false);
        renderHomeFeed();
      };
    });
    function syncHomeFiltersToMap(doFit = true) {
      const hq = document.getElementById("homeSearchInput")?.value || "";
      const hdF = document.getElementById("homeDateFrom")?.value || "";
      const hdT = document.getElementById("homeDateTo")?.value || "";
      const ms = document.getElementById("searchInput");
      const mdF = document.getElementById("dateFrom");
      const mdT = document.getElementById("dateTo");
      if (ms) ms.value = hq;
      if (mdF) mdF.value = hdF;
      if (mdT) mdT.value = hdT;
      if (homeFeedFilter === "planned") {
        if (viewMode !== "planned") setViewMode("planned");
      } else {
        if (viewMode !== "completed") setViewMode("completed");
        activeCats.clear();
        if (homeFeedFilter === "long" || homeFeedFilter === "all" || homeFeedFilter === "commute") {
          COMPLETED_CAT_KEYS.forEach(k => activeCats.add(k));
          excludeCommuteMap = homeFeedFilter === "long";
          onlyCommuteMap = homeFeedFilter === "commute";
          syncHomeMapModeBtns();
        } else {
          activeCats.add(homeFeedFilter);
          // Pilula kategorije prikazuje sve rute te vrste, pa karta ne smije zadržati Commuting / Bez vožnji na posao.
          excludeCommuteMap = false;
          onlyCommuteMap = false;
          syncHomeMapModeBtns();
        }
        renderCatButtons();
      }
      applyFilters(doFit);
      renderHomeView();
    }

    function clearAllSearchFilters() {
      activePlaceFilter = null;
      ["homeSearchInput", "homeDateFrom", "homeDateTo", "searchInput", "dateFrom", "dateTo"].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      if (years.length) {
        yFrom.value = years[0];
        yTo.value = years[years.length - 1];
      }
      activeCats.clear();
      COMPLETED_CAT_KEYS.forEach(k => activeCats.add(k));
      if (viewMode !== "completed") setViewMode("completed", false);
      else { renderCatButtons(); applyFilters(false); }
      homeFeedPage = 1;
      renderHomeView();
    }

    let homeSearchTimer = null;
    document.getElementById("homeSearchInput").oninput = () => {
      clearTimeout(homeSearchTimer);
      homeSearchTimer = setTimeout(() => { homeFeedPage = 1; renderHomeFeed(); }, 180);
    };
    document.getElementById("homeSearchInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); syncHomeFiltersToMap(false); }
    });
    const onHomeDateChange = () => {
      const df = document.getElementById("homeDateFrom"), dt = document.getElementById("homeDateTo");
      if (df?.value && dt?.value && df.value > dt.value) dt.value = df.value;
      homeFeedPage = 1;
      renderHomeFeed();
      syncHomeFiltersToMap(false);
    };
    document.getElementById("homeDateFrom").onchange = onHomeDateChange;
    document.getElementById("homeDateTo").onchange = onHomeDateChange;
    document.getElementById("homePlaceSearchBtn").onclick = () => searchPlaceRoutes(document.getElementById("homeSearchInput")?.value || "", true);
    document.getElementById("homeSyncMapBtn").onclick = () => {
      syncHomeFiltersToMap(false);
      showSyncToast(tr(`Karta ažurirana (${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)}).`, `Map updated (${filteredTracks.length} ${fmtRuteWord(filteredTracks.length)}).`), "ok");
    };
    document.getElementById("homeClearSearchBtn").onclick = clearAllSearchFilters;
    document.getElementById("mapPlaceBtn").onclick = () => searchPlaceRoutes(document.getElementById("searchInput")?.value || "", true);
    document.getElementById("clearMapSearchBtn").onclick = clearAllSearchFilters;
    const onMapDateChange = () => {
      const df = document.getElementById("dateFrom"), dt = document.getElementById("dateTo");
      if (df?.value && dt?.value && df.value > dt.value) dt.value = df.value;
      applyFilters(false);
    };
    document.getElementById("dateFrom").onchange = onMapDateChange;
    document.getElementById("dateTo").onchange = onMapDateChange;
    document.getElementById("editGoalBtn").onclick = () => {
      let cur = 3000;
      try { cur = parseInt(localStorage.getItem("moje_rute_year_goal_km") || "3000", 10); } catch (_) {}
      const val = prompt(tr("Unesi godišnji cilj kilometara:", "Enter annual distance goal (km):"), String(cur));
      if (val !== null) {
        const num = parseInt(val, 10);
        if (num >= 100 && num <= 50000) {
          try { localStorage.setItem("moje_rute_year_goal_km", String(num)); } catch (_) {}
          renderHomeGoals();
        }
      }
    };
    document.getElementById("exportLocalBtn").onclick = () => {
      const ownOnly = LOCAL_ROUTES.filter(r => !isSampleRoute(r));
      if (!ownOnly.length) {
        showSyncToast(tr("Nema vlastitih lokalnih ruta za izvoz (ogledne rute se ne izvoze).", "No own local routes to export (sample routes are excluded)."), "");
        return;
      }
      const blob = new Blob([JSON.stringify({ tracks: ownOnly }, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `moje-rute-lokalno-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const DRIVE_TOMBSTONE_KEY = "moje_rute_drive_tombstones_v1";
    function loadDriveTombstones() {
      try {
        const raw = JSON.parse(localStorage.getItem(DRIVE_TOMBSTONE_KEY) || "[]");
        return Array.isArray(raw) ? raw.filter(t => t && t.deleted && t.id) : [];
      } catch (_) { return []; }
    }
    function saveDriveTombstones(list) {
      try { localStorage.setItem(DRIVE_TOMBSTONE_KEY, JSON.stringify((list || []).slice(-500))); } catch (_) {}
    }
    function recordDriveTombstone(id) {
      if (!id) return;
      const now = new Date().toISOString();
      const list = loadDriveTombstones().filter(t => t.id !== id);
      list.push({ id: String(id).slice(0, 80), deleted: true, updated_at: now });
      saveDriveTombstones(list);
    }
    function clearDriveTombstonesFor(ids) {
      const rm = new Set((ids || []).map(String));
      if (!rm.size) return;
      saveDriveTombstones(loadDriveTombstones().filter(t => !rm.has(String(t.id))));
    }

    // Google prijava (cloud korisnici). Logika tokena i vezanja računa je u cloud-account.js.
    const GoogleDriveSync = (() => {
      const CLIENT_KEY = "moje_rute_gdrive_client_id_v1";
      const ONBOARD_KEY = "moje_rute_cloud_onboarded_v1";
      const VAULT_NAME = "moje_rute_vault_v1.json";
      const Cloud = window.MojeRuteCloud;
      const owner = Cloud.createOwnerStore(localStorage);
      let session = null;
      let sessionCid = "";
      let account = null; // { permissionId, displayName } samo u memoriji
      let fileId = null;
      let syncing = false;
      const LAST_SYNC_KEY = "moje_rute_cloud_last_sync_v1";
      let lastSyncAt = 0;
      try { lastSyncAt = Number(localStorage.getItem(LAST_SYNC_KEY) || 0) || 0; } catch (_) {}
      let gsiPromise = null;

      function embeddedClientId() {
        return Cloud.getEmbeddedClientId(window.MOJE_RUTE_CLOUD_CONFIG);
      }
      function getClientId() {
        const preset = embeddedClientId();
        if (preset) return preset;
        try { return (localStorage.getItem(CLIENT_KEY) || "").trim(); } catch (_) { return ""; }
      }
      function gisReady() {
        return !!(window.google && window.google.accounts && window.google.accounts.oauth2);
      }
      function loadGsi() {
        if (gisReady()) return Promise.resolve();
        if (gsiPromise) return gsiPromise;
        gsiPromise = new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://accounts.google.com/gsi/client";
          s.async = true;
          s.onload = () => resolve();
          s.onerror = () => { gsiPromise = null; reject(new Error("Ne mogu se spojiti na Google. Provjeri internetsku vezu.")); };
          document.head.appendChild(s);
        });
        return gsiPromise;
      }
      function getSession() {
        const cid = getClientId();
        if (!session || sessionCid !== cid) {
          session = Cloud.createTokenSession({ gis: window.google, clientId: cid });
          sessionCid = cid;
        }
        return session;
      }
      // Fetch prema Googleu s tokenom iz memorije; na 401 jedna tiha obnova i ponovni pokušaj.
      async function gfetch(url, opts = {}) {
        const s = getSession();
        let tok = await s.ensureToken({ interactive: false });
        const run = (t) => fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${t}` } });
        let r = await run(tok);
        if (r.status === 401) {
          s.invalidate();
          tok = await s.ensureToken({ interactive: false });
          r = await run(tok);
        }
        return r;
      }

      function askChoice(title, text, choices) {
        const dlg = document.getElementById("cloudDialog");
        if (!dlg || typeof dlg.showModal !== "function") {
          return Promise.resolve(confirm(`${title}\n\n${text}`) ? choices[0].value : choices[choices.length - 1].value);
        }
        document.getElementById("cloudDialogTitle").textContent = title;
        document.getElementById("cloudDialogText").textContent = text;
        const row = document.getElementById("cloudDialogActions");
        row.replaceChildren();
        return new Promise((resolve) => {
          const cancelValue = choices[choices.length - 1].value;
          const done = (v) => { dlg.onclose = null; if (dlg.open) dlg.close(); resolve(v); };
          for (const ch of choices) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = ch.primary ? "pill-btn brand" : "mini-btn";
            if (ch.danger) b.style.color = "var(--m-hr)";
            b.textContent = ch.label;
            b.onclick = () => done(ch.value);
            row.appendChild(b);
          }
          dlg.onclose = () => resolve(cancelValue);
          dlg.showModal();
        });
      }

      async function wipeLocalRoutes() {
        await MojeRuteDB.clearAll();
        saveDriveTombstones([]);
        clearLocalPrivacySettings();
        await refreshFromLocalDb(null);
        if (typeof renderPrivacyModal === "function") renderPrivacyModal();
      }

      // Lokalne rute se nikad ne spajaju s Driveom drugog računa bez izričite potvrde.
      async function ensureBoundAccount() {
        if (!account) account = await Cloud.fetchDriveAccount(await getSession().ensureToken({ interactive: false }), (u, o) => gfetch(u, o));
        const pid = account.permissionId;
        const stored = owner.get();
        const ownLocalCount = LOCAL_ROUTES.filter(r => !isSampleRoute(r)).length;
        const decision = Cloud.decideAccountBinding({ storedOwner: stored, currentOwner: pid, localCount: ownLocalCount });
        if (decision === "proceed") {
          if (stored !== pid) { saveDriveTombstones([]); owner.set(pid); }
          return true;
        }
        if (decision === "foreign") {
          const v = await askChoice(
            tr("Na ovom uređaju su rute drugog Google računa", "This device has routes of another Google account"),
            tr(`U ovom pregledniku je ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} koje pripadaju drugom Google računu. One se neće spremiti na tvoj račun. Ako su tvoje i želiš ih sačuvati, odustani, prijavi se onim računom ili ih prvo izvezi.`, `This browser has ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} that belong to another Google account. They will not be saved to your account. If they are yours and you want to keep them, cancel, sign in with that account or export them first.`),
            [{ label: tr("Obriši ih s uređaja i nastavi", "Delete them from this device and continue"), value: "wipe", danger: true }, { label: tr("Odustani", "Cancel"), value: "cancel", primary: true }]
          );
          if (v !== "wipe") { await signOut({ ask: false }); return false; }
          await wipeLocalRoutes();
          owner.set(pid);
          return true;
        }
        if (decision === "claim") {
          const v = await askChoice(
            tr("Spremiti postojeće rute na ovaj račun?", "Save existing routes to this account?"),
            tr(`U ovom pregledniku je ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} spremljenih bez prijave. Želiš li ih spremiti na svoj Google Drive i vidjeti ih i na drugim uređajima?`, `This browser has ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} saved without signing in. Save them to your Google Drive and see them on your other devices too?`),
            [{ label: tr("Spremi postojeće rute na ovaj račun", "Save existing routes to this account"), value: "claim", primary: true }, { label: tr("Odustani od prijave", "Cancel sign-in"), value: "cancel" }]
          );
          if (v !== "claim") { await signOut({ ask: false }); return false; }
          owner.set(pid);
          return true;
        }
        throw new Error(tr("Ne mogu provjeriti Google račun.", "Cannot verify the Google account."));
      }

      async function findVaultFileId() {
        const q = encodeURIComponent(`name='${VAULT_NAME}' and trashed=false`);
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=1`);
        if (!r.ok) throw new Error(`Drive pretraga HTTP ${r.status}`);
        const j = await r.json();
        return (j.files && j.files[0]) ? j.files[0].id : null;
      }
      async function pullRemoteVault() {
        fileId = await findVaultFileId();
        if (!fileId) return [];
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
        // Neuspjelo čitanje NIJE prazan vault: inače bi push prepisao Drive.
        if (!r.ok) throw new Error(`Drive čitanje HTTP ${r.status}`);
        return Cloud.parseVaultPayload(await r.text());
      }
      // Garmin most: vlastiti poslužitelj ostavlja nove aktivnosti u moje_rute_inbox_*.json.
      // Inbox je nepovjerljiv ulaz (ista sanitizacija i privacy zone kao JSON uvoz).
      async function pullGarminInbox() {
        const q = encodeURIComponent(`name contains '${Cloud.INBOX_PREFIX}' and trashed=false`);
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=createdTime&fields=files(id,name,size)&pageSize=${Cloud.MAX_INBOX_FILES}`);
        if (!r.ok) throw new Error(`Drive inbox HTTP ${r.status}`);
        const j = await r.json();
        const files = (Array.isArray(j.files) ? j.files : []).filter(f => f && typeof f.id === "string" && Cloud.isInboxName(f.name));
        const done = [];
        const items = [];
        for (const f of files) {
          if (Number(f.size) > 5 * 1024 * 1024) continue;
          const fr = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`);
          if (!fr.ok) continue;
          try {
            items.push(...Cloud.parseInboxPayload(await fr.text()));
            done.push(f.id);
          } catch (_) { /* neispravan inbox ostaje na Driveu, ne briše se */ }
        }
        const zones = getEffectiveBrowserPrivacyZones();
        const nowIso = new Date().toISOString();
        const clean = [];
        for (const raw of items) {
          if (raw.p === undefined || raw.p === null) continue;
          // Planirane rute iz mosta ostaju planirane (inače postaju današnja "vožnja" s 0 s).
          const san = sanitizeImportedTrack({ ...raw, src: raw.src || "Garmin Connect" }, raw.c === "planned" ? "planned" : "completed");
          if (!san) continue;
          if (zones.length && san.p) san.p = trimPolylineWithZones(san.p, zones);
          san.updated_at = nowIso;
          clean.push(san);
        }
        return { fileIds: done, items: clean };
      }
      // Jednokratni prijenos Commuting oznaka s vlastitog poslužitelja (moje_rute_patch_*.json).
      async function pullCommutePatches() {
        const q = encodeURIComponent(`name contains '${Cloud.PATCH_PREFIX}' and trashed=false`);
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=createdTime&fields=files(id,name,size)&pageSize=${Cloud.MAX_INBOX_FILES}`);
        if (!r.ok) throw new Error(`Drive patch HTTP ${r.status}`);
        const j = await r.json();
        const files = (Array.isArray(j.files) ? j.files : []).filter(f => f && typeof f.id === "string" && Cloud.isPatchName(f.name));
        const done = [];
        const items = [];
        for (const f of files) {
          if (Number(f.size) > 5 * 1024 * 1024) continue;
          const fr = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`);
          if (!fr.ok) continue;
          try {
            items.push(...Cloud.parseCommutePatchPayload(await fr.text()));
            done.push(f.id);
          } catch (_) { /* neispravan prijenos ostaje na Driveu */ }
        }
        return { fileIds: done, items };
      }
      async function deleteGarminInbox(fileIds) {
        for (const id of fileIds) {
          try { await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, { method: "DELETE" }); } catch (_) {}
        }
      }
      async function pullAndMerge(pushAfter = false) {
        if (!session || DEMO_ONLY) return;
        syncing = true; renderUi();
        try {
          if (!(await ensureBoundAccount())) return;
          const remoteItems = await pullRemoteVault();
          let inbox = { fileIds: [], items: [] };
          try { inbox = await pullGarminInbox(); } catch (e) { console.warn("Garmin inbox:", e && e.message); }
          let cmPatch = { fileIds: [], items: [] };
          try { cmPatch = await pullCommutePatches(); } catch (e) { console.warn("Commuting prijenos:", e && e.message); }
          const tombsBefore = loadDriveTombstones();
          const ownLocalRoutes = LOCAL_ROUTES.filter(r => !isSampleRoute(r));
          const inboxSplit = Cloud.splitInboxItems(inbox.items, [...remoteItems, ...ownLocalRoutes, ...tombsBefore]);
          const state = mergeRouteVaultState([...ownLocalRoutes, ...inboxSplit.fresh], remoteItems, tombsBefore);
          // Oznake se primjenjuju na već spojeno stanje, pa nepushana lokalna ručna oznaka ostaje.
          let cmRes = null;
          if (cmPatch.items.length) {
            cmRes = Cloud.applyCommutePatches(state.activeRoutes, cmPatch.items, new Date().toISOString());
            state.activeRoutes = cmRes.routes;
            state.vaultItems = [...cmRes.routes, ...state.tombstones];
          }
          saveDriveTombstones(state.tombstones);
          for (const tb of state.tombstones) {
            await MojeRuteDB.remove(tb.id);
          }
          if (state.activeRoutes.length) {
            await MojeRuteDB.putMany(state.activeRoutes);
          }
          await refreshFromLocalDb(null);
          if (state.activeRoutes.length > 0) maybeAutoHideDemoRoutes();
          const needsPush = (pushAfter || (cmRes && cmRes.changed > 0) || state.vaultItems.length > remoteItems.length || (!fileId && state.vaultItems.length > 0));
          let pushed = false;
          if (needsPush && canPushRouteVault(state.vaultItems, remoteItems) && state.vaultItems.length > 0) {
            await pushRoutes(state.vaultItems, remoteItems);
            pushed = true;
          }
          // Inbox se briše tek kad su nove aktivnosti sigurno u vaultu (ili ih nije ni bilo).
          if (inbox.fileIds.length && (pushed || inboxSplit.fresh.length === 0)) {
            await deleteGarminInbox(inbox.fileIds);
          }
          if (cmPatch.fileIds.length && (pushed || !cmRes || cmRes.changed === 0)) {
            await deleteGarminInbox(cmPatch.fileIds);
          }
          lastSyncAt = Date.now();
          try { localStorage.setItem(LAST_SYNC_KEY, String(lastSyncAt)); } catch (_) {}
          const compCnt = state.activeRoutes.filter(r => r && r.c !== "planned").length;
          const planCnt = state.activeRoutes.length - compCnt;
          const cntTxt = planCnt > 0 ? `${compCnt} + ${planCnt} ${tr("plan.", "planned")}` : `${compCnt}`;
          if (cmRes && (pushed || cmRes.changed === 0)) {
            showSyncToast(tr(`Commuting oznake s poslužitelja: ${cmRes.changed} preneseno, ${cmRes.already} već označeno, ${cmRes.keptManual} ručno odznačeno u cloudu (ostaje), ${cmRes.missing + cmRes.ambiguous} bez para.`, `Commute tags from server: ${cmRes.changed} transferred, ${cmRes.already} already tagged, ${cmRes.keptManual} untagged manually in the cloud (kept), ${cmRes.missing + cmRes.ambiguous} unmatched.`), "ok");
          } else if (pushed && inboxSplit.fresh.length) {
            const n = inboxSplit.fresh.length;
            showSyncToast(tr(`Nove aktivnosti iz Garmina: ${n}. Rute su spremljene na tvoj Google Drive (${cntTxt}).`, `New Garmin activities: ${n}. Routes saved to your Google Drive (${cntTxt}).`), "ok");
          } else {
            showSyncToast(tr(`Rute su spremljene na tvoj Google Drive (${cntTxt}).`, `Routes saved to your Google Drive (${cntTxt}).`), "ok");
          }
        } finally {
          syncing = false; renderUi();
        }
      }
      async function pushRoutes(vaultItems, remoteItems = []) {
        if (!session) return;
        if (!canPushRouteVault(vaultItems, remoteItems)) {
          throw new Error("Drive sigurnosna blokada: sprječeno prepisivanje većeg Drive vaulta praznom ili manjom listom.");
        }
        if (!fileId) fileId = await findVaultFileId();
        const boundary = "mr_drive_" + Math.random().toString(36).slice(2);
        const meta = fileId ? { name: VAULT_NAME } : { name: VAULT_NAME, parents: ["appDataFolder"] };
        const payload = JSON.stringify({ version: 2, updated_at: new Date().toISOString(), tracks: vaultItems || [] });
        if (payload.length > 29 * 1024 * 1024) {
          throw new Error(tr("Google Drive vault prelazi 29 MB. Ukloni dio starih ruta ili koristi self-hosted.", "Google Drive vault exceeds 29 MB. Remove some old routes or use self-hosted."));
        }
        let j = null;
        if (payload.length > 5 * 1024 * 1024) {
          const payloadBytes = new TextEncoder().encode(payload).byteLength;
          const initUrl = fileId
            ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=resumable`
            : `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable`;
          const initResp = await gfetch(initUrl, {
            method: fileId ? "PATCH" : "POST",
            headers: {
              "Content-Type": "application/json; charset=UTF-8",
              "X-Upload-Content-Type": "application/json",
              "X-Upload-Content-Length": String(payloadBytes)
            },
            body: JSON.stringify(meta)
          });
          if (!initResp.ok) throw new Error(`Drive upload init HTTP ${initResp.status}`);
          const uploadUri = initResp.headers.get("Location");
          if (!uploadUri) throw new Error("Drive resumable upload bez Location zaglavlja.");
          const putResp = await gfetch(uploadUri, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: payload
          });
          if (!putResp.ok) throw new Error(`Drive upload HTTP ${putResp.status}`);
          j = await putResp.json();
        } else {
          const body =
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
            `--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
          const url = fileId
            ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart`
            : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
          const r = await gfetch(url, {
            method: fileId ? "PATCH" : "POST",
            headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
            body
          });
          if (!r.ok) throw new Error(`Drive upload HTTP ${r.status}`);
          j = await r.json();
        }
        if (j && j.id) fileId = j.id;
      }
      // Pravo na brisanje: briše SVE datoteke aplikacije u skrivenoj Drive mapi.
      async function deleteAllDriveData() {
        if (!session) return;
        const v = await askChoice(
          tr("Obrisati sve rute s Google Drivea?", "Delete all routes from Google Drive?"),
          tr("Trajno brišemo sve tvoje rute s Google Drivea. Rute u ovom pregledniku ostaju dok ih sam ne obrišeš.", "All your routes on Google Drive will be permanently deleted. Routes in this browser remain until you delete them."),
          [{ label: tr("Obriši sve rute s Drivea", "Delete all from Drive"), value: "delete", danger: true }, { label: tr("Odustani", "Cancel"), value: "cancel", primary: true }]
        );
        if (v !== "delete") return;
        syncing = true; renderUi();
        try {
          let pageToken = "";
          let n = 0;
          do {
            const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
            const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=nextPageToken,files(id)&pageSize=100${pt}`);
            if (!r.ok) throw new Error(`Drive popis HTTP ${r.status}`);
            const j = await r.json();
            for (const f of (j.files || [])) {
              const d = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}`, { method: "DELETE" });
              if (!d.ok && d.status !== 404) throw new Error(`Drive brisanje HTTP ${d.status}`);
              n++;
            }
            pageToken = j.nextPageToken || "";
          } while (pageToken);
          fileId = null;
          saveDriveTombstones([]);
          showSyncToast(n ? tr("Sve rute su obrisane s Google Drivea.", "All routes deleted from Google Drive.") : tr("Na Google Driveu nije bilo ruta.", "No routes found on Google Drive."), "ok");
        } finally {
          syncing = false; renderUi();
        }
      }
      async function signIn() {
        if (DEMO_ONLY) { showDemoOnlyNotice(); return; }
        const cid = getClientId();
        if (!cid) {
          const panel = document.getElementById("gdriveCfgPanel");
          if (panel) panel.style.display = "flex";
          showSyncToast(tr("Google prijava nije postavljena na ovoj instalaciji.", "Google sign-in is not configured on this installation."), "err");
          return;
        }
        // Popup mora krenuti iz klika: GIS čekamo samo ako još nije učitan.
        if (!gisReady()) await loadGsi();
        try {
          await getSession().ensureToken({ interactive: true });
        } catch (e) {
          if (e && e.code === "popup_closed") return;
          throw new Error(tr("Prijava s Googleom nije uspjela. Pokušaj ponovno.", "Google sign-in failed. Please try again."));
        } finally {
          renderUi();
        }
        try { localStorage.setItem(ONBOARD_KEY, "1"); } catch (_) {}
        hideOnboarding();
        try { await pullAndMerge(); } catch (e) { showSyncToast(`${tr("Drive greška:", "Drive error:")} ${e.message}`, "err"); }
      }
      async function signOut({ ask = true } = {}) {
        const s = session;
        account = null; fileId = null; lastSyncAt = 0;
        try { localStorage.removeItem(LAST_SYNC_KEY); } catch (_) {}
        if (s) await s.revoke();
        renderUi();
        if (!ask) return;
        const v = await askChoice(
          tr("Odjavljen si", "Signed out"),
          tr("Pristup tvom Google Driveu je opozvan. Želiš li obrisati i rute s ovog uređaja? Preporučeno na dijeljenom ili tuđem računalu. Rute na Google Driveu ostaju.", "Access to your Google Drive has been revoked. Delete routes from this device too? Recommended on shared computers. Routes on Google Drive remain."),
          [{ label: tr("Obriši rute s ovog uređaja", "Delete from this device"), value: "wipe", danger: true }, { label: tr("Zadrži ih", "Keep them"), value: "keep", primary: true }]
        );
        if (v === "wipe") {
          await wipeLocalRoutes();
          owner.clear();
        }
      }
      function agoText(ms) {
        const min = Math.round((Date.now() - ms) / 60000);
        if (min < 1) return tr("upravo", "just now");
        if (min < 60) return tr(`prije ${min} min`, `${min}m ago`);
        const hrs = Math.round(min / 60);
        if (hrs < 48) return tr(`prije ${hrs} h`, `${hrs}h ago`);
        const days = Math.round(hrs / 24);
        return tr(`prije ${days} d`, `${days}d ago`);
      }
      function isSignedIn() {
        return !!(session && account && !session.needsReauth());
      }
      function hideOnboarding() {
        const ob = document.getElementById("cloudOnboarding");
        if (ob && ob.open) ob.close();
      }
      function maybeShowOnboarding() {
        if (DEMO_ONLY) return;
        if (!embeddedClientId() || isSignedIn() || owner.get()) return;
        if (HAS_LIVE && !WANT_DEMO && !WANT_APP) return;
        try { if (!WANT_APP && localStorage.getItem(ONBOARD_KEY)) return; } catch (_) { return; }
        if (WANT_APP) {
          try { if (localStorage.getItem(ONBOARD_KEY)) return; } catch (_) { return; }
        }
        const ob = document.getElementById("cloudOnboarding");
        if (!ob || typeof ob.showModal !== "function") return;
        document.getElementById("cloudOnboardSignInBtn").onclick = () => signIn().catch(e => showSyncToast(e.message, "err"));
        document.getElementById("cloudOnboardLocalBtn").onclick = () => {
          try { localStorage.setItem(ONBOARD_KEY, "1"); } catch (_) {}
          hideOnboarding();
        };
        ob.showModal();
      }
      function renderUi() {
        const box = document.getElementById("gdriveBox");
        if (!box) return;
        // Demo prikaz se nikad ne spaja na Google Drive.
        box.style.display = (!HAS_LIVE && !DEMO_ONLY) ? "flex" : "none";
        const st = document.getElementById("gdriveStatus");
        const who = document.getElementById("gdriveAccount");
        const inBtn = document.getElementById("gdriveSignInBtn");
        const inLbl = document.getElementById("gdriveSignInLabel");
        const actRow = document.getElementById("gdriveActionsRow");
        const cfgToggle = document.getElementById("gdriveCfgToggle");
        const cid = getClientId();
        const signed = isSignedIn();
        if (signed) sendAppMetric("app_drive_connected");
        const reauth = !!(session && session.needsReauth());
        if (cid && !gisReady()) loadGsi().catch(() => {});
        const hasBoundOwner = Boolean(owner.get());
        let status = tr("Samo na ovom uređaju", "Only on this device");
        if (syncing) status = tr("Sinkroniziram…", "Syncing…");
        else if (reauth) status = tr("Prijavi se ponovno", "Sign in again");
        else if (signed) status = lastSyncAt ? `${tr("Sinkronizirano", "Synced")} ${agoText(lastSyncAt)}` : tr("Prijavljen", "Signed in");
        else if (hasBoundOwner) status = lastSyncAt ? `${tr("Google Drive povezan · zadnji sync", "Google Drive linked · last synced")} ${agoText(lastSyncAt)}` : tr("Google Drive povezan (lokalni prikaz)", "Google Drive linked (local view)");
        else if (!cid) status = tr("Prijava nije postavljena", "Sign-in not configured");
        if (st) st.textContent = status;
        if (who) {
          who.textContent = signed && account.displayName ? account.displayName : "";
          who.style.display = signed && account.displayName ? "block" : "none";
        }
        const linkedOffline = !reauth && hasBoundOwner && !signed;
        if (inLbl) inLbl.textContent = reauth ? tr("Prijavi se ponovno", "Sign in again") : (hasBoundOwner ? tr("Sinkroniziraj s Driveom", "Sync with Drive") : tr("Prijavi se s Googleom", "Sign in with Google"));
        if (inBtn) {
          inBtn.style.display = signed ? "none" : "inline-flex";
          inBtn.className = linkedOffline ? "mini-btn" : "gdrive-btn";
          const gSvg = inBtn.querySelector("svg");
          if (gSvg) gSvg.style.display = linkedOffline ? "none" : "";
        }
        if (actRow) actRow.style.display = signed ? "flex" : "none";
        if (cfgToggle) cfgToggle.style.display = (embeddedClientId() || signed) ? "none" : "block";
      }
      return {
        isSignedIn,
        syncNow: () => pullAndMerge(false),
        syncAfterChange: () => pullAndMerge(true),
        deleteAllDriveData,
        signIn, signOut, renderUi, maybeShowOnboarding,
        hasEmbeddedClientId: () => !!embeddedClientId(),
        saveClientId(val) {
          const v = String(val || "").trim();
          if (v && !Cloud.isValidClientId(v)) return false;
          try { localStorage.setItem(CLIENT_KEY, v); } catch (_) {}
          renderUi();
          return true;
        },
        getClientId
      };
    })();

    async function syncCloudIfSignedIn() {
      if (!GoogleDriveSync.isSignedIn()) return;
      try { await GoogleDriveSync.syncAfterChange(); }
      catch (e) { showSyncToast(`${tr("Drive sync greška:", "Drive sync error:")} ${e.message}`, "err"); }
    }

    document.getElementById("gdriveSignInBtn").onclick = () => GoogleDriveSync.signIn().catch(e => showSyncToast(e.message, "err"));
    document.getElementById("gdriveSyncNowBtn").onclick = () => GoogleDriveSync.syncNow().catch(e => showSyncToast(e.message, "err"));
    document.getElementById("gdriveSignOutBtn").onclick = () => GoogleDriveSync.signOut().catch(e => showSyncToast(e.message, "err"));
    const gdriveDelVaultBtn = document.getElementById("gdriveDeleteVaultBtn");
    if (gdriveDelVaultBtn) gdriveDelVaultBtn.onclick = () => GoogleDriveSync.deleteAllDriveData().catch(e => showSyncToast(e.message, "err"));
    document.getElementById("gdriveCfgToggle").onclick = () => {
      const p = document.getElementById("gdriveCfgPanel");
      const inp = document.getElementById("gdriveClientIdInp");
      if (inp) inp.value = GoogleDriveSync.getClientId();
      if (p) p.style.display = p.style.display === "flex" ? "none" : "flex";
    };
    document.getElementById("gdriveSaveClientIdBtn").onclick = () => {
      const inp = document.getElementById("gdriveClientIdInp");
      const p = document.getElementById("gdriveCfgPanel");
      if (!GoogleDriveSync.saveClientId(inp ? inp.value : "")) {
        showSyncToast("Neispravan Client ID (očekuje se ...apps.googleusercontent.com).", "err");
        return;
      }
      if (p) p.style.display = "none";
      showSyncToast("Google Client ID spremljen u preglednik.", "ok");
    };

    const readZoneLs = (key) => {
      try {
        const raw = localStorage.getItem(key);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (_) {
        return [];
      }
    };
    const writeZoneLs = (key, arr) => {
      try { localStorage.setItem(key, JSON.stringify(arr)); } catch (_) {}
      if (typeof renderHomeSourceCard === "function") renderHomeSourceCard();
    };
    function renderPrivacyModal() {
      const pListEl = document.getElementById("privZonesList");
      const cListEl = document.getElementById("commutePlacesList");
      if (!pListEl || !cListEl) return;
      const renderRows = (el, key, emptyTxt) => {
        const items = readZoneLs(key);
        if (!items.length) {
          el.innerHTML = `<div style="font-size:12px;color:var(--muted);">${emptyTxt}</div>`;
          return;
        }
        el.innerHTML = items.map((z, idx) => {
          const nm = z.name ? `${esc(z.name)} · ` : "";
          const lat = Number(z.lat).toFixed(4), lon = Number(z.lon).toFixed(4);
          const rad = Math.max(50, Number(z.radius_m) || 300);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;">
            <span>${nm}${lat}, ${lon} · ${rad} m</span>
            <button type="button" class="mini-btn" data-zone-key="${esc(key)}" data-zone-idx="${idx}" style="padding:2px 8px;color:var(--m-hr);">${tr("Ukloni", "Remove")}</button>
          </div>`;
        }).join("");
        el.querySelectorAll("[data-zone-idx]").forEach((btn) => {
          btn.onclick = () => {
            const k = btn.dataset.zoneKey;
            const i = parseInt(btn.dataset.zoneIdx, 10);
            const cur = readZoneLs(k);
            cur.splice(i, 1);
            writeZoneLs(k, cur);
            renderPrivacyModal();
          };
        });
      };
      renderRows(pListEl, "moje_rute_privacy_zones", tr("Nema dodanih privacy zona.", "No privacy zones added."));
      renderRows(cListEl, "moje_rute_commute_places", tr("Nema dodanih mjesta za posao.", "No work places added."));
    }

    const openPrivModalBtn = document.getElementById("openPrivacyModalBtn");
    const privModalEl = document.getElementById("privacyModal");
    if (openPrivModalBtn && privModalEl) {
      openPrivModalBtn.onclick = () => {
        const st = document.getElementById("privModalStatus");
        if (st) st.textContent = "";
        renderPrivacyModal();
        privModalEl.classList.add("open");
      };
      const closePrivBtn = document.getElementById("closePrivacyModalBtn");
      if (closePrivBtn) closePrivBtn.onclick = () => privModalEl.classList.remove("open");
      const centerBtn = document.getElementById("privUseMapCenterBtn");
      if (centerBtn) {
        centerBtn.onclick = () => {
          // Pregled i Karta ruta dijele istu Leaflet kartu.
          const c = map.getCenter();
          const latInp = document.getElementById("privLatInp");
          const lonInp = document.getElementById("privLonInp");
          if (latInp) latInp.value = c.lat.toFixed(5);
          if (lonInp) lonInp.value = c.lng.toFixed(5);
        };
      }
      const addPrivBtn = document.getElementById("privAddBtn");
      if (addPrivBtn) {
        addPrivBtn.onclick = () => {
          const kind = document.getElementById("privKindSel")?.value || "privacy";
          const name = String(document.getElementById("privNameInp")?.value || "").trim().slice(0, 60);
          const lat = parseFloat(document.getElementById("privLatInp")?.value || "");
          const lon = parseFloat(document.getElementById("privLonInp")?.value || "");
          const rad = Math.max(50, Math.min(5000, parseInt(document.getElementById("privRadiusInp")?.value || "300", 10) || 300));
          const st = document.getElementById("privModalStatus");
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            if (st) { st.style.color = "var(--m-hr)"; st.textContent = tr("Unesi ispravnu latitudu i longitudu.", "Enter valid latitude and longitude."); }
            return;
          }
          const key = kind === "commute" ? "moje_rute_commute_places" : "moje_rute_privacy_zones";
          const cur = readZoneLs(key);
          cur.push({ name, lat, lon, radius_m: rad });
          writeZoneLs(key, cur);
          renderPrivacyModal();
          if (st) {
            st.style.color = "var(--m-dist)";
            st.textContent = tr("Lokacija spremljena. Klikni 'Primijeni privacy zone' u Bazi ruta za rezanje postojećih ruta.", "Location saved. Click 'Apply privacy zones' in Route database to trim existing routes.");
          }
        };
      }
    }
    window.addEventListener("storage", (ev) => {
      if (ev && (ev.key === "moje_rute_privacy_zones" || ev.key === "moje_rute_commute_places")) {
        if (typeof renderHomeSourceCard === "function") renderHomeSourceCard();
      }
    });

    const applyPrivBtn = document.getElementById("applyPrivacyLocalBtn");
    if (applyPrivBtn) applyPrivBtn.onclick = () => applyPrivacyZonesToLocalRoutes().catch(e => showSyncToast(e.message, "err"));

    const clearSamplesBtn = document.getElementById("clearSamplesBtn");
    if (clearSamplesBtn) {
      clearSamplesBtn.onclick = async () => {
        const samples = LOCAL_ROUTES.filter(isSampleRoute);
        if (!samples.length) return;
        for (const r of samples) {
          await MojeRuteDB.remove(r.id);
        }
        await refreshFromLocalDb(null);
        showSyncToast(tr(`Uklonjeno oglednih ruta: ${samples.length}. Tvoje rute ostaju netaknute.`, `Removed sample routes: ${samples.length}. Your own routes are untouched.`), "ok");
      };
    }

    document.getElementById("clearLocalBtn").onclick = async () => {
      if (!confirm(tr(`Obrisati svih ${LOCAL_ROUTES.length} lokalno spremljenih ${fmtRuteWord(LOCAL_ROUTES.length)} iz preglednika? (Google Drive backup ostaje netaknut.)`, `Delete all ${LOCAL_ROUTES.length} locally saved ${fmtRuteWord(LOCAL_ROUTES.length)} from browser? (Google Drive backup remains untouched.)`))) return;
      await MojeRuteDB.clearAll();
      try { localStorage.removeItem("moje_rute_commute_places"); } catch (_) {}
      await refreshFromLocalDb(null);
    };
    function showDemoOnlyNotice() {
      const _tr = typeof tr === "function" ? tr : (h) => h;
      showSyncToastHtml(
        `${_tr("Demo prikaz je samo za razgledavanje: ne prikazuje i ne sprema tvoje rute.", "Demo view is for browsing only: it does not show or save your routes.")} <button id="demoOpenAppBtn" type="button" class="mini-btn" style="margin-left:8px;padding:2px 8px;">${_tr("Otvori aplikaciju", "Open app")}</button>`,
        "ok",
        10000
      );
      const b = document.getElementById("demoOpenAppBtn");
      if (b) b.onclick = openOwnWorkspace;
    }
    function openOwnWorkspace() {
      location.href = "?app=1" + (APP_LANG === "en" ? "&lang=en" : "");
    }
    // Bez parametara demo rute vrijede samo dok nema vlastitih (applyMergedTracks); ovdje samo obavijest.
    let demoHiddenNoticeShown = false;
    function maybeAutoHideDemoRoutes() {
      if (DEMO_ONLY || !IS_DEMO_MODE || HAS_LIVE || LOCAL_ROUTES.length === 0 || demoHiddenNoticeShown) return false;
      demoHiddenNoticeShown = true;
      showSyncToast(tr("Demo rute su sakrivene, prikazujemo samo tvoje.", "Demo routes hidden, showing only yours."), "ok");
      return true;
    }

    document.getElementById("toggleDemoHideBtn").onclick = openOwnWorkspace;

    renderCatButtons();
    applyFilters(false);
    setAppView("home");
    if (IS_DEMO_MODE && !hadSavedViewport) {
      const demoBounds = L.latLngBounds([]);
      extendBoundsFast(demoFitTracks(filteredTracks), demoBounds);
      if (demoBounds.isValid()) {
        restoringViewport = true; // demo prikaz se ne sprema kao korisnikov
        try { map.fitBounds(demoBounds, { padding: [36, 36], animate: false }); } finally { restoringViewport = false; }
        const c = map.getCenter();
        savedViewport = { lat: c.lat, lng: c.lng, z: map.getZoom() };
      }
    }
    refreshFromLocalDb().then(() => {
      const retState = reportActivePeriods();
      sendAppMetric(DEMO_ONLY ? "app_session_demo" : "app_session_own", retState);
      if (location.hostname === "mojerute.app" && typeof setInterval === "function") {
        setInterval(() => {
          if (typeof document === "undefined" || document.visibilityState === "visible") {
            reportActivePeriods();
            sendAppMetric("app_heartbeat", DEMO_ONLY ? "demo" : "own", false);
          }
        }, 5 * 60 * 1000);
      }
      const mRow = document.getElementById("metricsOptOutRow");
      const mChk = document.getElementById("metricsOptOutChk");
      if (mRow && mChk && location.hostname === "mojerute.app") {
        mRow.style.display = "block";
        mChk.checked = isAppMetricsOptedOut();
        mChk.onchange = () => {
          try {
            localStorage.setItem("moje_rute_metrics_optout", mChk.checked ? "1" : "0");
            if (mChk.checked) {
              localStorage.removeItem("moje_rute_last_visit");
            }
          } catch (_) {}
        };
      }
      const isStaticHosted = isStaticHostedRuntime();
      GoogleDriveSync.maybeShowOnboarding();
      consumeSharedFiles().catch(() => {});
      if (isStaticHosted || DEMO_ONLY) {
        serverApiAvailable = false;
        document.getElementById("syncLatestBtn").style.display = "none";
        renderHomeSourceCard();
        return;
      }
      const tokHealth = getStoredApiToken();
      const healthHeaders = tokHealth ? { "X-API-Token": tokHealth } : {};
      fetch("/api/health", { method: "GET", headers: healthHeaders }).then(async r => {
        serverApiAvailable = r.ok || r.status === 401;
        serverAuthRequired = (r.status === 401);
        serverTokenValid = r.ok;
        serverHealth = r.ok ? await r.json().catch(() => null) : null;
        if (r.status === 401 && tokHealth) setStoredApiToken("");
        document.getElementById("syncLatestBtn").style.display = serverApiAvailable ? "" : "none";
        renderHomeSourceCard();
      }).catch(() => {
        serverApiAvailable = false;
        serverAuthRequired = false;
        serverTokenValid = false;
        serverHealth = null;
        document.getElementById("syncLatestBtn").style.display = "none";
        renderHomeSourceCard();
      });
      const homeTokBtn = document.getElementById("homeApiTokenBtn");
      if (homeTokBtn) {
        homeTokBtn.onclick = async () => {
          const entered = prompt(tr("Unesi API token (MOJE_RUTE_API_TOKEN):", "Enter API token (MOJE_RUTE_API_TOKEN):"), "");
          if (!entered || !entered.trim()) return;
          const tok = entered.trim();
          try {
            const r = await fetch("/api/health", { method: "GET", headers: { "X-API-Token": tok } });
            if (r.ok) {
              setStoredApiToken(tok);
              serverApiAvailable = true;
              serverAuthRequired = false;
              serverTokenValid = true;
              serverHealth = await r.json().catch(() => null);
              renderHomeSourceCard();
              showSyncToast(tr("API token potvrđen.", "API token confirmed."), "ok");
            } else {
              showSyncToast(tr("Neispravan API token.", "Invalid API token."), "err");
            }
          } catch (_) {
            showSyncToast(tr("Poslužitelj nije dostupan.", "Server is not available."), "err");
          }
        };
      }
    });
    // Demo se ne centrira na lokaciju uređaja (screenshot demoa ne smije otkriti kvart).
    if (!DEMO_ONLY) locateDevice(true);

    let deferredPrompt = null;
    const installBtn = document.getElementById("installBtn");
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installBtn.style.display = "inline-flex";
    });
    installBtn.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      installBtn.style.display = "none";
    };
    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      installBtn.style.display = "none";
    });
    (() => {
      const modal = document.getElementById("shareCardModal");
      const openBtn = document.getElementById("shareCardBtn");
      const closeBtn = document.getElementById("closeShareCardBtn");
      const canvas = document.getElementById("shareCardCanvas");
      const dlBtn = document.getElementById("shareCardDlBtn");
      const nativeBtn = document.getElementById("shareCardNativeBtn");
      if (!modal || !openBtn || !canvas) return;

      const TILE_URLS = {
        osm: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
        topo: (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`,
        sat: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        dark: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
      };
      const TILE_ATTR = {
        osm: "© OpenStreetMap",
        topo: "© OpenTopoMap",
        sat: "© Esri Imagery",
        dark: "© OpenStreetMap (Dark)"
      };
      const tileCache = new Map();
      const loadTile = (url) => {
        if (tileCache.has(url)) return tileCache.get(url);
        const p = new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = url;
        });
        tileCache.set(url, p);
        return p;
      };
      const latLonToWorldPx = (lat, lon, z) => {
        const s = 256 * Math.pow(2, z);
        const x = ((lon + 180) / 360) * s;
        const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
        const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s;
        return [x, y];
      };
      const fitZoom = (pts, boxW, boxH) => {
        if (!pts.length) return { z: 10, cx: 0, cy: 0 };
        let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
        for (const [la, lo] of pts) {
          if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
          if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
        }
        for (let z = 17; z >= 5; z--) {
          const [x0, y1] = latLonToWorldPx(minLat, minLon, z);
          const [x1, y0] = latLonToWorldPx(maxLat, maxLon, z);
          const spanX = Math.max(1, x1 - x0), spanY = Math.max(1, y1 - y0);
          if (spanX <= boxW * 0.88 && spanY <= boxH * 0.88) {
            const scale = Math.min(1.95, Math.min((boxW * 0.88) / spanX, (boxH * 0.88) / spanY));
            return { z, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale };
          }
        }
        const [cx, cy] = latLonToWorldPx((minLat + maxLat) / 2, (minLon + maxLon) / 2, 10);
        return { z: 10, cx, cy, scale: 1 };
      };
      const wrapLines = (ctx, text, maxW, font) => {
        ctx.font = font;
        const words = String(text || "").split(/\s+/).filter(Boolean);
        const lines = [];
        let cur = "";
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (ctx.measureText(test).width <= maxW) cur = test;
          else { if (cur) lines.push(cur); cur = w; }
        }
        if (cur) lines.push(cur);
        return lines.slice(0, 2);
      };
      const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };

      let scState = { bm: "osm", fmt: "16x9" };
      let lastCubeSnap = null;
      let seq = 0;

      const getOpaqueBounds = (img) => {
        try {
          const tc = document.createElement("canvas");
          tc.width = img.width; tc.height = img.height;
          const tctx = tc.getContext("2d");
          tctx.drawImage(img, 0, 0);
          const d = tctx.getImageData(0, 0, tc.width, tc.height).data;
          let x0 = tc.width, y0 = tc.height, x1 = 0, y1 = 0;
          for (let y = 0; y < tc.height; y += 2) {
            for (let x = 0; x < tc.width; x += 2) {
              if (d[(y * tc.width + x) * 4 + 3] > 12) {
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (y < y0) y0 = y; if (y > y1) y1 = y;
              }
            }
          }
          if (x1 > x0 + 20 && y1 > y0 + 20) return { sx: x0, sy: y0, sw: x1 - x0 + 2, sh: y1 - y0 + 2 };
        } catch (_) {}
        return { sx: 0, sy: 0, sw: img.width, sh: img.height };
      };
      const loadImageUrl = (url) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

      async function renderShareCardCanvas(track) {
        if (!track) return;
        const mySeq = ++seq;
        const ctx = canvas.getContext("2d");
        const isSq = scState.fmt === "1x1";
        const W = isSq ? 1080 : 1200;
        const H = isSq ? 1080 : 675;
        canvas.width = W;
        canvas.height = H;

        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, "#0b1220");
        bg.addColorStop(0.55, "#101b30");
        bg.addColorStop(1, "#0d1626");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        const zones = !isDemoTrack(track) && typeof getEffectiveBrowserPrivacyZones === "function" ? getEffectiveBrowserPrivacyZones() : [];
        const rawSegs = getSegments(track);
        const segs = (zones.length && typeof trimPointsWithPrivacyZones === "function")
          ? rawSegs.map(s => trimPointsWithPrivacyZones(s, zones)).filter(s => s.length >= 2)
          : rawSegs;
        const allPts = segs.flat();

        const mapBox = isSq ? { x: 48, y: 206, w: W - 96, h: 468 } : { x: 548, y: 44, w: 604, h: 468 };
        const useCubeSnap = scState.bm === "cube" && lastCubeSnap && lastCubeSnap.trackId === track.id && lastCubeSnap.dataUrl;
        const cubeImg = useCubeSnap ? await loadImageUrl(lastCubeSnap.dataUrl) : null;
        if (mySeq !== seq) return;

        const { z, cx, cy, scale: mapScale } = fitZoom(allPts, mapBox.w, mapBox.h);
        const viewW = mapBox.w / mapScale, viewH = mapBox.h / mapScale;
        const topLeftWx = cx - viewW / 2;
        const topLeftWy = cy - viewH / 2;
        const maxT = Math.pow(2, z);
        const tileJobs = [];
        if (!cubeImg && allPts.length) {
          const tx0 = Math.floor(topLeftWx / 256), tx1 = Math.floor((topLeftWx + viewW) / 256);
          const ty0 = Math.floor(topLeftWy / 256), ty1 = Math.floor((topLeftWy + viewH) / 256);
          for (let tx = tx0; tx <= tx1; tx++) {
            for (let ty = ty0; ty <= ty1; ty++) {
              if (ty < 0 || ty >= maxT) continue;
              const wx = ((tx % maxT) + maxT) % maxT;
              const url = TILE_URLS[scState.bm === "cube" ? "osm" : scState.bm](z, wx, ty);
              tileJobs.push(loadTile(url).then(img => ({ img, dx: mapBox.x + (tx * 256 - topLeftWx) * mapScale, dy: mapBox.y + (ty * 256 - topLeftWy) * mapScale })));
            }
          }
        }
        const tiles = await Promise.all(tileJobs);
        if (mySeq !== seq) return;

        const catColor = CATS[track.c]?.color || "#38bdf8";
        const isFoot = track.c === "hike" || track.c === "walk";

        ctx.save();
        rr(ctx, mapBox.x, mapBox.y, mapBox.w, mapBox.h, 20);
        ctx.fillStyle = cubeImg ? "#0b111c" : "#162235";
        ctx.fill();
        ctx.clip();
        if (cubeImg) {
          // contain na 92 % uz rezanje prozirnog ruba oko 3D bloka terena za maksimalni zoom bez rezanja rute.
          const cb = getOpaqueBounds(cubeImg);
          const scale = Math.min((mapBox.w * 0.92) / cb.sw, (mapBox.h * 0.92) / cb.sh);
          const dw = cb.sw * scale, dh = cb.sh * scale;
          ctx.drawImage(cubeImg, cb.sx, cb.sy, cb.sw, cb.sh, mapBox.x + (mapBox.w - dw) / 2, mapBox.y + (mapBox.h - dh) / 2, dw, dh);
        } else {
          if (scState.bm === "dark") ctx.filter = "invert(92%) hue-rotate(180deg) brightness(95%) contrast(92%)";
          const tileSz = 256 * mapScale + 0.5;
          for (const t of tiles) { if (t.img) ctx.drawImage(t.img, t.dx, t.dy, tileSz, tileSz); }
          ctx.filter = "none";
          ctx.fillStyle = (scState.bm === "sat" || scState.bm === "dark") ? "rgba(8,14,26,0.10)" : "rgba(8,14,26,0.06)";
          ctx.fillRect(mapBox.x, mapBox.y, mapBox.w, mapBox.h);

          for (const seg of segs) {
            if (seg.length < 2) continue;
            ctx.beginPath();
            seg.forEach(([la, lo], i) => {
              const [wx, wy] = latLonToWorldPx(la, lo, z);
              const px = mapBox.x + (wx - topLeftWx) * mapScale, py = mapBox.y + (wy - topLeftWy) * mapScale;
              if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            });
            ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 9; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
            ctx.strokeStyle = catColor; ctx.lineWidth = 5; ctx.shadowColor = catColor; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
          }
          if (allPts.length) {
            const [swx, swy] = latLonToWorldPx(allPts[0][0], allPts[0][1], z);
            ctx.beginPath();
            ctx.arc(mapBox.x + (swx - topLeftWx) * mapScale, mapBox.y + (swy - topLeftWy) * mapScale, 7.5, 0, Math.PI * 2);
            ctx.fillStyle = "#22c55e"; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.stroke();
          }
        }
        const attr = cubeImg ? tr("3D Teren · AWS Terrarium", "3D Terrain · AWS Terrarium") : TILE_ATTR[scState.bm === "cube" ? "osm" : scState.bm];
        ctx.font = "600 11px system-ui, sans-serif";
        const aw = ctx.measureText(attr).width + 14;
        ctx.fillStyle = "rgba(11,17,28,0.75)";
        rr(ctx, mapBox.x + mapBox.w - aw - 10, mapBox.y + mapBox.h - 28, aw, 20, 6);
        ctx.fill();
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(attr, mapBox.x + mapBox.w - aw - 3, mapBox.y + mapBox.h - 14);
        ctx.restore();

        rr(ctx, mapBox.x, mapBox.y, mapBox.w, mapBox.h, 20);
        ctx.strokeStyle = "rgba(56,189,248,0.35)"; ctx.lineWidth = 2; ctx.stroke();

        // Header & title
        const lx = 48, maxTextW = isSq ? (W - 96) : 472;
        let ty = 44;
        const catLbl = CATS[track.c]?.label || track.c || "GPS";
        ctx.font = "700 14.5px system-ui, sans-serif";
        const catW = ctx.measureText(catLbl).width + 28;
        rr(ctx, lx, ty, catW, 30, 15);
        ctx.fillStyle = isFoot ? "rgba(249,115,22,0.18)" : "rgba(56,189,248,0.18)"; ctx.fill();
        ctx.strokeStyle = catColor; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = "#f8fafc"; ctx.fillText(catLbl, lx + 14, ty + 20);

        const dateTxt = track.c === "planned"
          ? fmtSourceLabel(track.src || tr("Planirano", "Planned"))
          : `${track.d || ""}${track.t ? ` · ${track.t}` : ""}`;
        ctx.fillStyle = "#94a3b8"; ctx.font = "500 15.5px system-ui, sans-serif";
        ctx.fillText(dateTxt, lx + catW + 12, ty + 20);

        ty += 48;
        const titleFont = `800 ${isSq ? 36 : 32}px system-ui, sans-serif`;
        const titleLines = wrapLines(ctx, track.n || tr("Ruta", "Route"), maxTextW, titleFont);
        ctx.fillStyle = "#f8fafc"; ctx.font = titleFont;
        titleLines.forEach((ln, idx) => ctx.fillText(ln, lx, ty + 26 + idx * 38));

        const badges = [];
        if (track.hr > 0) badges.push([`♥ ${Math.round(track.hr)} bpm`, "#f87171"]);
        if (track.g) badges.push([`⚙ ${String(track.g).slice(0, 28)}`, "#cbd5e1"]);
        const badgeY = ty + 26 + (titleLines.length - 1) * 38 + 20;
        let bx = lx;
        for (const [bTxt, bCol] of badges) {
          ctx.font = "600 13.5px system-ui, sans-serif";
          const bw = ctx.measureText(bTxt).width + 22;
          if (bx + bw > lx + maxTextW) break;
          rr(ctx, bx, badgeY, bw, 26, 13);
          ctx.fillStyle = "rgba(30,41,59,0.85)"; ctx.fill();
          ctx.strokeStyle = "rgba(148,163,184,0.25)"; ctx.lineWidth = 1; ctx.stroke();
          ctx.fillStyle = bCol; ctx.fillText(bTxt, bx + 11, badgeY + 18);
          bx += bw + 10;
        }

        const spdValTxt = isFoot ? fmtPace(track.km || 0, track.dur || 0) : (track.spd ? fmtSpd(track.spd, 1) : "–");
        const metrics = [
          [tr("UDALJENOST", "DISTANCE"), fmtDist(track.km || 0, 2), "#38bdf8"],
          [tr("USPON", "ELEVATION GAIN"), fmtEle(track.ele || 0, true), "#22c55e"],
          [tr("TRAJANJE", "DURATION"), fmtDur(track.dur || 0), "#f8fafc"],
          [isFoot ? tr("TEMPO", "AVG PACE") : tr("PROSJ. BRZINA", "AVG SPEED"), spdValTxt, "#f59e0b"]
        ];
        const gx = 48, gy = isSq ? 696 : 244, gap = 14;
        const cw = isSq ? (W - 96 - gap) / 2 : (472 - gap) / 2;
        const ch = isSq ? 104 : 112;
        metrics.forEach(([lbl, val, col], i) => {
          const mx = gx + (i % 2) * (cw + gap), my = gy + Math.floor(i / 2) * (ch + gap);
          rr(ctx, mx, my, cw, ch, 14);
          ctx.fillStyle = "rgba(17,26,43,0.92)"; ctx.fill();
          ctx.strokeStyle = "rgba(148,163,184,0.2)"; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = "#94a3b8"; ctx.font = "700 12.5px system-ui, sans-serif"; ctx.fillText(lbl, mx + 16, my + 30);
          ctx.fillStyle = col; ctx.font = `800 ${isSq ? 31 : 29}px system-ui, sans-serif`; ctx.fillText(val, mx + 16, my + 76);
        });

        // Detailed Elevation Profile Card
        const ex = 48, ey = isSq ? 928 : 528, ew = W - 96, eh = isSq ? 92 : 90;
        rr(ctx, ex, ey, ew, eh, 12);
        ctx.fillStyle = "rgba(17,26,43,0.92)"; ctx.fill();
        ctx.strokeStyle = "rgba(148,163,184,0.2)"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = "#94a3b8"; ctx.font = "700 11px system-ui, sans-serif";
        ctx.fillText(tr("VISINSKI PROFIL", "ELEVATION PROFILE"), ex + 14, ey + 17);

        const ep = Array.isArray(track.ep) && track.ep.length >= 2 ? track.ep : null;
        if (ep) {
          const mn = Math.min(...ep), mx = Math.max(...ep), span = Math.max(1, mx - mn);
          const rangeTxt = `${fmtEle(mn, false)} – ${fmtEle(mx, false)}`;
          ctx.fillStyle = "#cbd5e1"; ctx.font = "600 11px system-ui, sans-serif";
          ctx.fillText(rangeTxt, ex + ew - ctx.measureText(rangeTxt).width - 14, ey + 17);
          const px0 = ex + 14, py0 = ey + 26, pw = ew - 28, ph = eh - 44;
          ctx.strokeStyle = "rgba(148,163,184,0.14)"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
          for (const f of [0, 0.5, 1]) { ctx.beginPath(); ctx.moveTo(px0, py0 + f * ph); ctx.lineTo(px0 + pw, py0 + f * ph); ctx.stroke(); }
          ctx.setLineDash([]);
          const ptsXY = ep.map((v, i) => [px0 + (i / (ep.length - 1)) * pw, py0 + ph - ((v - mn) / span) * (ph - 6) - 2]);
          ctx.beginPath();
          ptsXY.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.lineTo(px0 + pw, py0 + ph); ctx.lineTo(px0, py0 + ph); ctx.closePath();
          const eg = ctx.createLinearGradient(0, py0, 0, py0 + ph);
          eg.addColorStop(0, isFoot ? "rgba(251,146,60,0.42)" : "rgba(56,189,248,0.42)");
          eg.addColorStop(1, "rgba(56,189,248,0.03)");
          ctx.fillStyle = eg; ctx.fill();
          ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.lineCap = "round";
          const segKm = (track.km || 1) / Math.max(1, ep.length - 1);
          for (let i = 1; i < ptsXY.length; i++) {
            const grade = ((ep[i] - ep[i - 1]) / (segKm * 1000)) * 100;
            ctx.beginPath(); ctx.moveTo(ptsXY[i - 1][0], ptsXY[i - 1][1]); ctx.lineTo(ptsXY[i][0], ptsXY[i][1]);
            ctx.strokeStyle = grade >= 6 ? "#f59e0b" : grade >= 3 ? "#22c55e" : catColor;
            ctx.stroke();
          }
          if (typeof detectClimbs === "function") {
            // detectClimbs vraća cat kao tekst ("HC", "Kat. 1"...) i kraj uspona kao idx1.
            const climbs = detectClimbs(ep, track.km || 0).filter(cl => ["HC", "Kat. 1", "Kat. 2", "Kat. 3"].includes(cl.cat)).slice(0, 3);
            for (const cl of climbs) {
              const pXY = ptsXY[cl.idx1];
              if (!pXY) continue;
              ctx.beginPath(); ctx.arc(pXY[0], pXY[1], 4, 0, Math.PI * 2); ctx.fillStyle = "#f59e0b"; ctx.fill();
              const cLbl = APP_LANG === "en" ? String(cl.cat).replace("Kat.", "Cat.") : String(cl.cat);
              ctx.font = "700 10.5px system-ui, sans-serif";
              const cwP = ctx.measureText(cLbl).width + 10;
              const bxP = Math.min(px0 + pw - cwP, Math.max(px0, pXY[0] - cwP / 2));
              const byP = Math.max(ey + 18, pXY[1] - 20);
              rr(ctx, bxP, byP, cwP, 15, 4);
              ctx.fillStyle = "rgba(245,158,11,0.92)"; ctx.fill();
              ctx.fillStyle = "#0b111c"; ctx.fillText(cLbl, bxP + 5, byP + 11);
            }
          }
          ctx.fillStyle = "#64748b"; ctx.font = "600 10.5px system-ui, sans-serif";
          ctx.fillText("0 " + distUnit(), px0, ey + eh - 5);
          const midKm = fmtDist((track.km || 0) / 2, 1);
          ctx.fillText(midKm, px0 + pw / 2 - ctx.measureText(midKm).width / 2, ey + eh - 5);
          const totKm = fmtDist(track.km || 0, 1);
          ctx.fillText(totKm, px0 + pw - ctx.measureText(totKm).width, ey + eh - 5);
        }

        ctx.fillStyle = "#cbd5e1"; ctx.font = "700 17px system-ui, sans-serif";
        ctx.fillText("Moje Rute · mojerute.app", 48, H - 18);
      }

      openBtn.onclick = () => {
        if (!selectedTrack) return;
        if (scState.bm === "cube" && (!lastCubeSnap || lastCubeSnap.trackId !== selectedTrack.id)) {
          scState.bm = "osm";
          modal.querySelectorAll("[data-sc-bm]").forEach(x => x.classList.toggle("active", x.dataset.scBm === "osm"));
        }
        modal.classList.add("open");
        sendAppMetric("app_share_card", "2d");
        renderShareCardCanvas(selectedTrack);
      };
      const cubeShareBtn = document.getElementById("cubeShareBtn");
      if (cubeShareBtn) {
        cubeShareBtn.onclick = () => {
          const snap = typeof window.captureCubeShareSnapshot === "function" ? window.captureCubeShareSnapshot() : null;
          if (!snap || !snap.dataUrl) {
            showSyncToast(tr("3D prikaz se još učitava.", "3D view is still loading."), "err");
            return;
          }
          lastCubeSnap = snap;
          scState.bm = "cube";
          modal.querySelectorAll("[data-sc-bm]").forEach(x => x.classList.toggle("active", x.dataset.scBm === "cube"));
          document.getElementById("closeCubeBtn")?.click();
          if (selectedTrack) {
            modal.classList.add("open");
            sendAppMetric("app_share_card", "cube");
            renderShareCardCanvas(selectedTrack);
          }
        };
      }
      closeBtn.onclick = () => modal.classList.remove("open");
      modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.remove("open"); });
      modal.querySelectorAll("[data-sc-bm]").forEach(b => {
        b.onclick = () => {
          if (b.dataset.scBm === "cube" && (!lastCubeSnap || lastCubeSnap.trackId !== selectedTrack?.id)) {
            modal.classList.remove("open");
            document.getElementById("openCubeBtn")?.click();
            return;
          }
          scState.bm = b.dataset.scBm;
          modal.querySelectorAll("[data-sc-bm]").forEach(x => x.classList.toggle("active", x === b));
          if (selectedTrack) renderShareCardCanvas(selectedTrack);
        };
      });
      modal.querySelectorAll("[data-sc-fmt]").forEach(b => {
        b.onclick = () => {
          scState.fmt = b.dataset.scFmt;
          modal.querySelectorAll("[data-sc-fmt]").forEach(x => x.classList.toggle("active", x === b));
          if (selectedTrack) renderShareCardCanvas(selectedTrack);
        };
      });
      const fileSlug = () => String(selectedTrack?.n || "moje-rute").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "moje-rute";
      dlBtn.onclick = () => {
        try {
          const a = document.createElement("a");
          a.download = `${fileSlug()}-${scState.fmt}.png`;
          a.href = canvas.toDataURL("image/png");
          a.click();
        } catch (err) {
          showSyncToast(tr("Izvoz slike nije uspio.", "Image export failed."), "err");
        }
      };
      if (typeof navigator.share === "function" && typeof navigator.canShare === "function") {
        nativeBtn.style.display = "inline-flex";
        nativeBtn.onclick = () => {
          canvas.toBlob(async (blob) => {
            if (!blob) return;
            const file = new File([blob], `${fileSlug()}-${scState.fmt}.png`, { type: "image/png" });
            if (navigator.canShare({ files: [file] })) {
              try { await navigator.share({ files: [file], title: selectedTrack?.n || "Moje Rute" }); } catch (_) {}
            } else {
              dlBtn.click();
            }
          }, "image/png");
        };
      }
    })();

    if ("serviceWorker" in navigator) {
      const hadController = !!navigator.serviceWorker.controller;
      let updateToastShown = false;
      const SW_CACHE_KEY = "moje_rute_sw_cache";
      const notifySwUpdate = (cacheName) => {
        if (!hadController || updateToastShown) return;
        if (cacheName) {
          try {
            const prev = localStorage.getItem(SW_CACHE_KEY) || "";
            if (prev === cacheName) return;
            localStorage.setItem(SW_CACHE_KEY, cacheName);
          } catch (_) {}
        }
        updateToastShown = true;
        showSyncToastHtml(
          `${tr("Dostupna je nova verzija, osvježi", "A new version is available, refresh")} <button id="swReloadBtn" type="button" class="mini-btn" style="margin-left:8px;padding:2px 8px;">${tr("Osvježi", "Refresh")}</button>`,
          "ok",
          15000
        );
        const rbtn = document.getElementById("swReloadBtn");
        if (rbtn) rbtn.addEventListener("click", () => window.location.reload());
      };
      navigator.serviceWorker.addEventListener("message", (ev) => {
        if (ev.data && ev.data.type === "SW_UPDATED") notifySwUpdate(ev.data.cache || "");
      });
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
    }
