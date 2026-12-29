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
      "#statsBtn span": "Stats",
      "#mapBarCompletedBtn": "Completed",
      "#mapBarPlannedBtn": "Planned",
      "#mapBarOverlayPlannedBtn": "+ Planned",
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
        ["4. Map, Heatmap, Public GPS, Squares & 3D", "The Completed, Planned and + Planned buttons on the map choose which routes you see. Heatmap shows the density of your own routes; Public GPS shows anonymous OpenStreetMap tracks to discover new trails. Squares highlights your Explorer Tiles Z14 and Max Square. Click any route for ClimbPro climb grading, surface breakdown, 3D Cube and 3D Flyover."],
        ["5. Units & Language", "Use the km / mi and HR / EN toggles at any time: in the top bar, or in the ☰ menu on a phone. All stored values remain metric; conversion applies on display only."]
      ] : [
        ["1. Gdje su spremljeni moji podaci?", "Bez poslužitelja rute se spremaju lokalno u tvom pregledniku (IndexedDB). Prijava s Googleom sinkronizira ih preko skrivene mape tvog osobnog Google Drivea — nemamo poslužitelj koji vidi tvoje rute."],
        ["2. Kako uvesti rute (GPX / FIT / TCX / KML / ZIP)", "Klikni Učitaj (ili povuci datoteke). Podržane su pojedinačne datoteke, cijeli Strava export (.zip s activities.csv i .fit.gz/.gpx.gz) te Garmin bulk export (.zip s ugniježđenim UploadedFiles_*.zip; ako je arhiva veća od 4 GB / ZIP64, raspakiraj je i odaberi sve UploadedFiles_*_Part*.zip datoteke odjednom). Na Androidu instalirana aplikacija prima datoteke i iz izbornika Dijeli drugih aplikacija (Strava i Garmin Connect iz mobilne aplikacije dijele samo poveznicu: GPX izvezi na njihovom webu). Duplikati i nepodržani sportovi (trčanje, plivanje) automatski se preskaču. Demo rute se ne spremaju i nikad se ne prikazuju uz tvoje: nakon prvog uvoza sakriju se same. Demo prikaz (?demo=1) je samo za razgledavanje: ne prikazuje tvoje rute, ne prima uvoz i ne spaja se na Google Drive."],
        ["3. Privacy zone & Mjesta za posao", "U kartici Baza ruta otvori 'Privacy zone & Posao'. Klikni 'Uzmi centar karte' da označiš kuću ili posao i postavi radijus (zadano 300 m). Novi uvozi režu se automatski, a za postojeće rute klikni 'Primijeni privacy zone'. Mjesta za posao automatski označavaju i vožnje na posao."],
        ["4. Karta, Heatmapa, Javni GPS, Kvadrati & 3D", "Gumbima Odrađene, Planirane i + Planirane na karti biraš koje rute vidiš. Heatmapa prikazuje gustoću tvojih prolazaka; Javni GPS prikazuje anonimne javne OpenStreetMap tragove za otkrivanje novih staza. Kvadrati ističu osvojene Explorer kvadrate Z14 i Max Kvadrat. Klikom na rutu dobivaš ClimbPro analizu uspona, udio podloge, 3D Kocku i 3D Flyover."],
        ["5. Mjerne jedinice & Jezik", "U svakom trenutku možeš prebaciti km / mi i HR / EN: u gornjoj traci, a na mobitelu u izborniku ☰. Sve spremljene vrijednosti ostaju metričke; pretvorba se primjenjuje samo na prikazu."]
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
      const bmKey = getSelectedBasemap();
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

      document.getElementById("navHomeBtn")?.classList.toggle("active", appView === "home");
      document.getElementById("navMapBtn")?.classList.toggle("active", appView === "map");
      document.getElementById("statsBtn")?.classList.toggle("active", appView === "stats");
      document.getElementById("mNavHome")?.classList.toggle("active", appView === "home");
      document.getElementById("mNavMap")?.classList.toggle("active", appView === "map");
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
    document.getElementById("navMapBtn").onclick = () => setAppView("map");
    document.getElementById("mNavHome").onclick = () => setAppView("home");
    document.getElementById("mNavMap").onclick = () => setAppView("map");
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
      const quickRow = document.getElementById("mDrawerQuickRow");
      const navRight = document.querySelector(".app-navbar .nav-right");
      const helpBtn = document.getElementById("helpBtn");
      const quickIds = ["unitsToggleBtn", "langToggleBtn", "themeToggleBtn", "installBtn"];
      const isMob = mobileMq ? mobileMq.matches : window.innerWidth <= 768;
      if (isMob) {
        if (quickRow) quickIds.forEach(id => { const el = document.getElementById(id); if (el && el.parentElement !== quickRow) quickRow.appendChild(el); });
        [srcCard, statsCard, goalsCard].forEach(c => { if (c && c.parentElement !== homeDrawerBody) homeDrawerBody.appendChild(c); });
      } else {
        if (navRight) quickIds.forEach(id => {
          const el = document.getElementById(id);
          if (el && el.parentElement !== navRight) navRight.insertBefore(el, helpBtn || null);
        });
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

