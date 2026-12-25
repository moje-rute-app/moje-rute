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

