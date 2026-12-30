    const APP_VERSION = "v1.0.1";
    // Aplikacija se pokreće samo ako su stigli svi app*.js dijelovi. Djelomično učitana bi sinkronizacijom
    // mogla prepisati nespremljene lokalne izmjene, jer ih ne bi pročitala iz baze.
    let APP_LOAD_FAILED = false;
    let APP_STARTED = false;
    window.addEventListener("error", (e) => {
      const src = (e.target && e.target.src) || e.filename || "";
      if (!APP_STARTED && /\/app(-[a-z0-9]+)?\.js/.test(src)) APP_LOAD_FAILED = true;
    }, true);
    window.addEventListener("load", () => {
      if (APP_STARTED) return;
      const box = document.createElement("div");
      box.id = "appLoadFailed";
      box.setAttribute("role", "alertdialog");
      box.style.cssText = "position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;background:#10141a;color:#fff;text-align:center";
      const msg = document.createElement("p");
      msg.textContent = tr("Aplikacija se nije učitala do kraja. Tvoje rute su sačuvane.", "The app did not load completely. Your routes are safe.");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "mini-btn";
      btn.textContent = tr("Pokušaj ponovno", "Try again");
      btn.addEventListener("click", () => window.location.reload());
      box.append(msg, btn);
      document.body.appendChild(box);
    });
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
    const BASEMAP_LS_KEY = "moje_rute_basemap_v1";
    const VALID_BASEMAPS = new Set(["gmap", "ghyb", "gter", "cyclosm", "dark", "topo", "otm", "sat"]);
    function getSelectedBasemap() {
      try {
        const v = localStorage.getItem(BASEMAP_LS_KEY);
        if (v && VALID_BASEMAPS.has(v)) return v;
      } catch (_) {}
      return "gmap";
    }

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

    // 3D biblioteke su oko 400 KB, pa se učitavaju tek kad korisnik otvori 3D prikaz.
    // Adrese moraju biti i u CSP-u u index.html; po njemu ih provjerava tools/check_cdn_advisories.py.
    const VENDOR_3D = {
      maplibre: [
        { url: "https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.css", integrity: "sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK" },
        { url: "https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.js", integrity: "sha384-X6kbdejl82fAIaiA17OIV7LfhWyT6rQvwuUjE6h1+vcrMM+DMjVkzy6lgHDrNksF" }
      ],
      three: [
        { url: "https://unpkg.com/three@0.147.0/build/three.min.js", integrity: "sha384-vV17nr/rMaJqmeZkFUzXLpHdQ+ME5QHKdydaqqN+3Ga39RJlNrTatJxHwGV4ml2C" },
        { url: "https://unpkg.com/three@0.147.0/examples/js/controls/OrbitControls.js", integrity: "sha384-I0DMsfimAPIqWT8lF+oA997gRgdUi3jhidoTq3fN0zmn35smXZukD01FLnsPRU9i" }
      ]
    };
    const vendorLoads = new Map();
    function loadVendorFile({ url, integrity }) {
      return new Promise((resolve, reject) => {
        const isCss = url.endsWith(".css");
        const el = document.createElement(isCss ? "link" : "script");
        el.integrity = integrity;
        el.crossOrigin = "anonymous";
        el.onload = () => resolve();
        el.onerror = () => { el.remove(); reject(new Error(`Vendor load failed: ${url}`)); };
        if (isCss) { el.rel = "stylesheet"; el.href = url; } else el.src = url;
        document.head.appendChild(el);
      });
    }
    // Redom, jer OrbitControls traži već učitan THREE. Neuspjeh se ne pamti, pa sljedeće otvaranje pokuša ponovno.
    function loadVendor3D(name) {
      if (!vendorLoads.has(name)) {
        const load = VENDOR_3D[name].reduce((p, f) => p.then(() => loadVendorFile(f)), Promise.resolve());
        vendorLoads.set(name, load);
        load.catch(() => vendorLoads.delete(name));
      }
      return vendorLoads.get(name);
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

