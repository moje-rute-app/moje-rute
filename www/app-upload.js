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
      clearGpxTrackPicker();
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

    function clearGpxTrackPicker() {
      const el = document.getElementById("gpxTrackPicker");
      if (el) el.remove();
    }
    function getGpxPickerSelection() {
      const picker = document.getElementById("gpxTrackPicker");
      if (!picker) return null;
      const indices = Array.from(picker.querySelectorAll('input[type="checkbox"]:checked'))
        .map((el) => parseInt(el.dataset.trackIndex, 10))
        .filter((n) => Number.isInteger(n));
      const mergeRadio = picker.querySelector('input[name="gpxMergeMode"]:checked');
      const merge = Boolean(indices.length >= 2 && mergeRadio && mergeRadio.value === "merge");
      return { indices, merge };
    }
    // Spajanje udaljenih ruta: upozori prije uvoza i dopusti odustajanje (isti prag od 3 km kao kod uvoza).
    function confirmMergeGaps(indices, toGarmin) {
      const picker = document.getElementById("gpxTrackPicker");
      const byIndex = new Map(((picker && picker._tracks) || []).map((t) => [t.index, t]));
      let maxKm = 0;
      for (let i = 1; i < indices.length; i++) {
        const a = byIndex.get(indices[i - 1]), b = byIndex.get(indices[i]);
        if (a && b && Array.isArray(a.end) && Array.isArray(b.start)) maxKm = Math.max(maxKm, computePointsKm([a.end, b.start]));
      }
      if (maxKm <= 3) return true;
      const gap = fmtDist(maxKm, 1);
      const ok = confirm(toGarmin
        ? tr(
          `Odabrane rute nisu povezane, najveći razmak je ${gap}. U aplikaciji će ostati odvojeni dijelovi, ali će ih Garmin spojiti ravnom crtom i uračunati razmak u duljinu.\n\nSvejedno spojiti?`,
          `The selected routes are not connected, the largest gap is ${gap}. The app will keep the parts separate, but Garmin will join them with a straight line and count the gap as distance.\n\nMerge anyway?`
        )
        : tr(
          `Odabrane rute nisu povezane, najveći razmak je ${gap}. Na karti će ostati odvojeni dijelovi.\n\nSvejedno spojiti?`,
          `The selected routes are not connected, the largest gap is ${gap}. They will stay separate parts on the map.\n\nMerge anyway?`
        ));
      if (!ok) {
        uploadStatus.style.color = "var(--amber)";
        uploadStatus.textContent = tr("Ništa nije uvezeno. Odaberi druge rute ili zasebni uvoz.", "Nothing was imported. Select other routes or import them separately.");
      }
      return ok;
    }
    function renderGpxTrackPicker(tracks) {
      clearGpxTrackPicker();
      if (!uploadStatus || !uploadStatus.parentNode) return;
      const box = document.createElement("div");
      box.id = "gpxTrackPicker";
      box._tracks = tracks;
      box.style.cssText = "margin-top:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;display:flex;flex-direction:column;gap:6px;max-height:220px;overflow:auto;background:var(--card-bg,transparent);";
      const _fd = typeof fmtDist === "function" ? fmtDist : (k, d = 2) => `${Number(k || 0).toFixed(d)} km`;
      const note = document.createElement("div");
      note.id = "gpxPickerNote";
      note.style.cssText = "font-size:11.5px;color:var(--muted,#888);";
      note.textContent = tr(
        "Kad je odabrano više ruta zasebno, koriste se nazivi iz datoteke.",
        "When multiple routes are imported separately, names from the file are used."
      );
      box.appendChild(note);

      const modeWrap = document.createElement("div");
      modeWrap.id = "gpxMergeModeWrap";
      modeWrap.style.cssText = "display:none;margin-top:4px;padding-top:6px;border-top:1px solid var(--border);flex-direction:column;gap:4px;font-size:12px;";
      const modeTitle = document.createElement("div");
      modeTitle.style.cssText = "font-weight:600;color:var(--muted,#888);font-size:11.5px;";
      modeTitle.textContent = tr("Odabrano je više ruta — kako ih uvesti?", "Multiple routes selected — how should they be imported?");
      modeWrap.appendChild(modeTitle);
      [
        { value: "separate", label: tr("Uvezi svaku zasebno", "Import each separately"), checked: true },
        { value: "merge", label: tr("Spoji odabrane u jednu rutu", "Merge selected into one route"), checked: false },
      ].forEach((opt) => {
        const ml = document.createElement("label");
        ml.style.cssText = "display:flex;align-items:center;gap:8px;cursor:pointer;";
        const r = document.createElement("input");
        r.type = "radio";
        r.name = "gpxMergeMode";
        r.value = opt.value;
        r.checked = opt.checked;
        const sp = document.createElement("span");
        sp.textContent = opt.label;
        ml.appendChild(r);
        ml.appendChild(sp);
        modeWrap.appendChild(ml);
      });

      const syncMergeModeUi = () => {
        const checkedCount = box.querySelectorAll('input[type="checkbox"]:checked').length;
        modeWrap.style.display = checkedCount >= 2 ? "flex" : "none";
      };

      tracks.forEach((t, pos) => {
        const lbl = document.createElement("label");
        lbl.style.cssText = "display:flex;align-items:center;gap:8px;font-size:12.5px;cursor:pointer;";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.dataset.trackIndex = String(t.index);
        cb.checked = pos === 0;
        cb.addEventListener("change", syncMergeModeUi);
        const txt = document.createElement("span");
        txt.textContent = `${t.name || tr(`Ruta #${t.index + 1}`, `Route #${t.index + 1}`)} (${_fd(t.km, 2)} · ${t.pts} ${tr("točaka", "pts")})`;
        lbl.appendChild(cb);
        lbl.appendChild(txt);
        box.appendChild(lbl);
      });
      box.appendChild(modeWrap);
      syncMergeModeUi();
      uploadStatus.parentNode.insertBefore(box, uploadStatus.nextSibling);
    }

    function openUploadModal(defaultTarget = null) {
      if (DEMO_ONLY) { showDemoOnlyNotice(); return; }
      clearGpxTrackPicker();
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
      clearGpxTrackPicker();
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
        fr.onerror = () => reject(new Error(typeof tr === "function" ? tr("Greška čitanja datoteke", "Error reading the file") : "Greška čitanja datoteke"));
        fr.readAsDataURL(file);
      });
    }

    function isStaticHostedRuntime() {
      return /(?:^|\.)(github\.io|pages\.dev|mojerute\.app)$/i.test(location.hostname) || location.protocol === "file:" || GoogleDriveSync.hasEmbeddedClientId();
    }
    function isSelfHostedRuntime() {
      return !isStaticHostedRuntime() && !DEMO_ONLY;
    }
    function canUseSessionCookie() {
      if (!isSelfHostedRuntime()) return false;
      if (location.protocol === "https:") return true;
      if (location.protocol === "http:") {
        return location.hostname === "localhost" || location.hostname === "127.0.0.1" || location.hostname === "[::1]" || location.hostname === "::1";
      }
      return false;
    }
    const SESSION_EXCHANGE_TIMEOUT_MS = 5000;
    let _sessionExchangePromise = null;
    let _sessionExchangeFailed = false;
    function establishSession(tok, externalSignal) {
      const val = String(tok || "").trim();
      if (!val || !canUseSessionCookie() || _sessionExchangeFailed) return Promise.resolve(false);
      if (_sessionExchangePromise) return _sessionExchangePromise;
      const ac = externalSignal ? null : new AbortController();
      const timer = ac ? setTimeout(() => ac.abort(), SESSION_EXCHANGE_TIMEOUT_MS) : null;
      const sig = externalSignal || ac.signal;
      _sessionExchangePromise = (async () => {
        try {
          const rSess = await fetch("/api/session", { method: "POST", headers: { "X-API-Token": val }, signal: sig });
          if (rSess.status !== 200) {
            _sessionExchangeFailed = true;
            return false;
          }
          const rCheck = await fetch("/api/health", { method: "GET", signal: sig });
          if (rCheck.status !== 200) {
            _sessionExchangeFailed = true;
            return false;
          }
          try {
            if (localStorage.getItem("moje_rute_api_token") === val) localStorage.removeItem("moje_rute_api_token");
          } catch (_) {}
          try {
            if (sessionStorage.getItem("moje_rute_api_token") === val) sessionStorage.removeItem("moje_rute_api_token");
          } catch (_) {}
          return true;
        } catch (_) {
          _sessionExchangeFailed = true;
          return false;
        } finally {
          if (timer) clearTimeout(timer);
          _sessionExchangePromise = null;
        }
      })();
      return _sessionExchangePromise;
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
      if (DEMO_ONLY) {
        fetchOpts.credentials = "omit";
      }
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
            let sessOk = false;
            if (canUseSessionCookie()) {
              const ac = new AbortController();
              const timer = setTimeout(() => ac.abort(), SESSION_EXCHANGE_TIMEOUT_MS);
              try {
                if (typeof serverHealth === "undefined" || !serverHealth) {
                  const rh = await fetch("/api/health", { method: "GET", headers: { "X-API-Token": tok }, signal: ac.signal });
                  if (rh.ok) serverHealth = await rh.json().catch(() => null);
                }
                const hasSess = typeof serverHealth !== "undefined" && serverHealth && Array.isArray(serverHealth.features) && serverHealth.features.includes("session");
                if (hasSess) {
                  sessOk = await establishSession(tok, ac.signal);
                }
              } catch (_) {
                sessOk = false;
              } finally {
                clearTimeout(timer);
              }
            }
            if (!sessOk) setStoredApiToken(tok);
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
          const picker = document.getElementById("gpxTrackPicker");
          const pickerSel = getGpxPickerSelection();
          const pickedIndices = pickerSel ? pickerSel.indices : [];
          const mergePicked = Boolean(pickerSel && pickerSel.merge);
          if (picker && !pickedIndices.length) {
            uploadStatus.style.color = "var(--amber)";
            uploadStatus.textContent = tr("Odaberi barem jednu rutu s popisa.", "Select at least one route from the list.");
            shouldClose = false;
            return;
          }
          if (mergePicked && !confirmMergeGaps(pickedIndices, wantedGarmin)) return;
          const indicesToSend = mergePicked ? [null] : (pickedIndices.length ? pickedIndices : [null]);
          const savedResults = [];
          const savedIndices = [];
          const garminErrors = [];
          const serverWarnings = [];
          for (let k = 0; k < indicesToSend.length; k++) {
            const tIdx = indicesToSend[k];
            if (indicesToSend.length > 1) {
              uploadStatus.style.color = "var(--accent)";
              uploadStatus.textContent = tr(`Učitavam rutu ${k + 1}/${indicesToSend.length}...`, `Uploading route ${k + 1}/${indicesToSend.length}...`);
            }
            const reqPayload = {
              filename: fileObj.name,
              data_b64,
              name: (mergePicked || indicesToSend.length === 1) ? customName : "",
              activity_type: sportType,
              sync_garmin: wantedGarmin,
            };
            if (mergePicked) {
              reqPayload.track_indices = pickedIndices;
              reqPayload.merge = true;
            } else if (tIdx !== null) {
              reqPayload.track_index = tIdx;
            }
            const resp = await apiFetch("/api/upload-planned", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(reqPayload)
            }).catch((e) => {
              // Prekid mreže nakon što je barem jedna ruta spremljena: prikaži djelomičan uspjeh.
              if (!savedResults.length) throw e;
              return { ok: false, status: 0, networkError: (e && e.message) || String(e) };
            });
            if (!resp.ok) {
              let errTxt = `HTTP ${resp.status}`;
              let errJson = null;
              if (resp.networkError) errTxt = resp.networkError;
              else try { errJson = await readJsonSafe(resp); if (errJson.error) errTxt = errJson.error; } catch (e) { if (e && e.message) errTxt = e.message; }
              if (resp.status === 400 && errJson && errJson.code === "multiple_tracks" && Array.isArray(errJson.tracks)) {
                const cnt = errJson.tracks.length;
                renderGpxTrackPicker(errJson.tracks);
                uploadStatus.style.color = "var(--amber)";
                uploadStatus.textContent = tr(
                  `GPX datoteka sadrži ${cnt} ${fmtRuteWord(cnt)}. Odaberi jednu ili više ruta za uvoz.`,
                  `This GPX file contains ${cnt} routes. Select one or more routes to import.`
                );
                shouldClose = false;
                return;
              }
              if (savedResults.length > 0) {
                if (picker) {
                  for (const sIdx of savedIndices) {
                    const cb = picker.querySelector(`input[type="checkbox"][data-track-index="${sIdx}"]`);
                    if (cb) cb.checked = false;
                  }
                }
                await reloadDataScript(savedResults[savedResults.length - 1].id);
                const partialMsg = tr(
                  `Spremljeno ${savedResults.length} od ${indicesToSend.length} (${errTxt}).`,
                  `Saved ${savedResults.length} of ${indicesToSend.length} (${errTxt}).`
                );
                uploadStatus.style.color = "var(--amber)";
                uploadStatus.textContent = partialMsg;
                showSyncToast(partialMsg, "err", 6500);
                shouldClose = false;
                return;
              }
              if (resp.status === 409) {
                uploadStatus.style.color = "var(--amber)";
                uploadStatus.textContent = errTxt;
                showSyncToast(errTxt, "err", 6000);
                shouldClose = false;
                return;
              }
              throw new Error(errTxt);
            }
            const resItem = await readJsonSafe(resp);
            savedResults.push(resItem);
            if (tIdx !== null) savedIndices.push(tIdx);
            if (resItem && resItem.warning) serverWarnings.push(String(resItem.warning));
            else if (wantedGarmin && resItem && resItem.garmin_error) garminErrors.push(String(resItem.garmin_error));
          }
          clearGpxTrackPicker();
          const lastRes = savedResults[savedResults.length - 1];
          await reloadDataScript(lastRes.id);
          if (indicesToSend.length > 1) {
            const n = savedResults.length;
            if (garminErrors.length || serverWarnings.length) {
              // Upozorenje (npr. ruta već postoji na Garminu) ne znači da je ruta samo na poslužitelju.
              const reason = Array.from(new Set([...garminErrors, ...serverWarnings])).join("; ");
              const warnMsg = garminErrors.length
                ? tr(
                  `Spremljeno samo na poslužitelj (${garminErrors.length} od ${n} ${fmtRuteWord(n)}) · ${reason}`,
                  `Saved to server only (${garminErrors.length} of ${n} routes) · ${reason}`
                )
                : tr(`Obrađeno ${n} ${fmtRuteWord(n)} · ${reason}`, `Processed ${n} routes · ${reason}`);
              uploadStatus.style.color = "var(--amber)";
              uploadStatus.textContent = warnMsg;
              showSyncToast(warnMsg, "err", 6500);
              shouldClose = false;
            } else {
              uploadStatus.style.color = "var(--m-dist)";
              uploadStatus.textContent = tr(
                `Dodano ${n} ${fmtRuteWord(n)} na poslužitelj.`,
                `Added ${n} routes to server.`
              );
              shouldClose = true;
            }
          } else {
            shouldClose = presentServerUploadOutcome(lastRes, wantedGarmin, uploadStatus).shouldAutoClose;
          }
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
              let gpxSelection = null;
              if (uploadFiles.length === 1 && /\.gpx$/i.test(f.name || "") && typeof inspectGpxMultiTracks === "function") {
                const pickerSel = getGpxPickerSelection();
                if (pickerSel) {
                  if (!pickerSel.indices.length) {
                    uploadStatus.style.color = "var(--amber)";
                    uploadStatus.textContent = tr("Odaberi barem jednu rutu s popisa.", "Select at least one route from the list.");
                    shouldClose = false;
                    return;
                  }
                  if (pickerSel.merge && !confirmMergeGaps(pickerSel.indices, false)) return;
                  gpxSelection = pickerSel;
                } else {
                  const xmlTxt = new TextDecoder().decode(new Uint8Array(buf));
                  const stem = (f.name || "ruta").replace(/\.gpx$/i, "");
                  const multi = inspectGpxMultiTracks(xmlTxt, stem);
                  if (multi && multi.length > 1) {
                    renderGpxTrackPicker(multi);
                    uploadStatus.style.color = "var(--amber)";
                    uploadStatus.textContent = tr(
                      `GPX datoteka sadrži ${multi.length} ${fmtRuteWord(multi.length)}. Odaberi jednu ili više ruta za uvoz.`,
                      `This GPX file contains ${multi.length} routes. Select one or more routes to import.`
                    );
                    shouldClose = false;
                    return;
                  }
                }
              }
              const items = await parseAnyRouteFile(f.name, buf, customName, sportType, targetMode, { forceSportOverride: uploadTypeUserChanged, stats, budget, partialResults, onProgress, gpxSelection });
              clearGpxTrackPicker();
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
      showSyncToastHtml(`${ic("loader", "spin")} ${tr("Provjeravam Garmin Connect…", "Checking Garmin Connect…")}`, "", 0);
      try {
        const resp = await apiFetch("/api/sync-latest", { method: "POST" });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
        if (res.garmin === "not_connected") {
          serverHealth = { ...(serverHealth || {}), garmin_connected: false };
          renderHomeSourceCard();
          await reloadDataScript(null);
          showSyncToast(tr(res.message || "Garmin nije povezan, pokreni --login", "Garmin is not connected, run --login"), "err", 6000);
          return;
        }
        const sum = res.summary || {};
        const addedCnt = Number(sum.added_count || 0);
        const newest = (Array.isArray(sum.added) && sum.added[0]) || sum.latest || null;
        if (addedCnt > 0) {
          await reloadDataScript(newest ? newest.id : null);
          const msg = addedCnt === 1 && newest
            ? `${ic("check")} ${tr("Dodano", "Added")}: <b>${esc(newest.n)}</b> (${Number(newest.km || 0).toFixed(1)} km)`
            : `${ic("check")} ${tr(`Dodano ${addedCnt} novih aktivnosti`, `Added ${addedCnt} new ${addedCnt === 1 ? "activity" : "activities"}`)}${newest ? ` · ${tr("zadnja", "latest")}: <b>${esc(newest.n)}</b>` : ""}`;
          showSyncToastHtml(msg, "ok", 5500);
        } else {
          const tail = sum.latest ? ` (${tr("zadnja", "latest")}: ${esc(sum.latest.d)} · ${esc(sum.latest.n)})` : "";
          showSyncToastHtml(`${ic("check")} ${tr("Nema novih aktivnosti", "No new activities")}${tail}`, "", 4000);
        }
      } catch (err) {
        showSyncToastHtml(`${ic("alert")} ${tr("Sync nije uspio:", "Sync failed:")} ${esc(err.message)}`, "err", 6000);
      } finally {
        btn.innerHTML = oldHtml;
        btn.disabled = false;
      }
    };

    // Poslužitelj šalje nazive koraka na hrvatskom.
    const SYNC_STAGES_EN = {
      "Pokretanje sinkronizacije": "Starting the sync",
      "Preuzimanje GPX datoteka": "Downloading GPX files",
      "Obrada ruta": "Processing routes",
      "Generiranje karte": "Generating the map"
    };
    function syncStageLabel(stage) {
      if (!stage) return tr("Sinkronizacija u tijeku", "Sync in progress");
      return tr(stage, SYNC_STAGES_EN[stage] || stage);
    }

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
          throw new Error(typeof tr === "function" ? tr("Sinkronizacija još traje na poslužitelju — provjeri uskoro.", "The sync is still running on the server. Check again soon.") : "Sinkronizacija još traje na poslužitelju — provjeri uskoro.");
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
          throw new Error(typeof tr === "function" ? tr("Status sinkronizacije nije poznat (poslužitelj je možda restartan). Osvježi stranicu za provjeru.", "The sync status is unknown (the server may have restarted). Refresh the page to check.") : "Status sinkronizacije nije poznat (poslužitelj je možda restartan). Osvježi stranicu za provjeru.");
        }
        if (st.status === "running") {
          if (onProgress) onProgress(st.progress || {});
          continue;
        }
        if (st.status === "error") {
          throw new Error(st.error || (typeof tr === "function" ? tr("Sinkronizacija nije uspjela", "Sync failed") : "Sinkronizacija nije uspjela"));
        }
        return st.summary || {};
      }
    }

    document.getElementById("syncGarminBtn").onclick = async () => {
      const btn = document.getElementById("syncGarminBtn");
      const oldHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `${ic("loader", "spin")} ${tr("Sinkroniziram...", "Syncing...")}`;
      showSyncToastHtml(`${ic("loader", "spin")} ${tr("Pokrećem sinkronizaciju s Garmin Connectom…", "Starting the Garmin Connect sync…")}`, "", 0);
      try {
        const resp = await apiFetch("/api/sync-garmin", { method: "POST" });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) throw new Error(res.error || `HTTP ${resp.status}`);
        if (res.garmin === "not_connected") {
          serverHealth = { ...(serverHealth || {}), garmin_connected: false };
          renderHomeSourceCard();
          await reloadDataScript(null);
          showSyncToast(tr(res.message || "Garmin nije povezan, pokreni --login", "Garmin is not connected, run --login"), "err", 6000);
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
              const stage = esc(syncStageLabel(pr.stage));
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
      const isGarminCourse = selectedTrack.id.startsWith("course_");
      if (!selectedTrack.id.startsWith("plan_") && !isGarminCourse) return;
      const confirmMsg = isGarminCourse
        ? tr(`Trajno obrisati rutu "${selectedTrack.n}" s Mojih Ruta i s Garmin Connecta?`, `Permanently delete route "${selectedTrack.n}" from Moje Rute and Garmin Connect?`)
        : tr(`Obrisati lokalnu planiranu rutu "${selectedTrack.n}"?`, `Delete local planned route "${selectedTrack.n}"?`);
      if (!confirm(confirmMsg)) return;
      try {
        const payload = isGarminCourse
          ? { id: selectedTrack.id, delete_garmin: true }
          : { id: selectedTrack.id };
        const resp = await apiFetch("/api/delete-planned", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const res = await readJsonSafe(resp);
        if (!resp.ok || !res.ok) {
          if (res && res.garmin_deleted) {
            closeDetailCard();
            await reloadDataScript(null).catch(() => {});
            throw new Error(res.error || tr("Ruta je obrisana na Garminu, ali osvježavanje karte nije uspjelo", "Route was deleted on Garmin, but map refresh failed"));
          }
          throw new Error(res.error || `HTTP ${resp.status}`);
        }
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

