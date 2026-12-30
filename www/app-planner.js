// Route Planner (FOSSGIS Valhalla primarno + BRouter fallback + rucna ravna linija + klik na liniju + SVG visinski profil)
(() => {
  const VALHALLA_ROUTE_URL = "https://valhalla1.openstreetmap.de/route";
  const VALHALLA_HEIGHT_URL = "https://valhalla1.openstreetmap.de/height";
  const BROUTER_URL = "https://brouter.de/brouter";
  const BROUTER_PROFILES = {
    mtb: "mtb",
    gravel: "trekking",
    road: "fastbike",
    hike: "hiking-mountain",
  };
  const VALHALLA_COSTING = {
    mtb: { costing: "bicycle", costing_options: { bicycle: { bicycle_type: "Mountain", use_roads: 0.1 } } },
    gravel: { costing: "bicycle", costing_options: { bicycle: { bicycle_type: "Cross", use_roads: 0.3 } } },
    road: { costing: "bicycle", costing_options: { bicycle: { bicycle_type: "Road", use_roads: 0.85 } } },
    hike: { costing: "pedestrian" },
  };
  const PLANNER_SPORT_MAP = {
    mtb: "mountain_biking",
    gravel: "gravel_cycling",
    road: "road_biking",
    hike: "hiking",
  };
  const segCache = new Map();
  let active = false;
  let straightMode = false;
  let profileKey = "mtb";
  // Svaka točka (osim prve) nosi dionicu koja do nje vodi: `straight` je način crtanja, `seg` geometrija, a `req`
  // broj zadnjeg zahtjeva. Tako kasni odgovor routera ne može završiti na krivoj ili već obrisanoj dionici.
  let waypoints = [];
  let segmentLayers = [];
  let eleHoverState = null;
  let eleHoverMarker = null;

  function decodePolyline6(str) {
    const coords = [];
    let idx = 0, lat = 0, lng = 0;
    while (idx < str.length) {
      let b, shift = 0, res = 0;
      do { b = str.charCodeAt(idx++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += (res & 1) ? ~(res >> 1) : (res >> 1);
      shift = 0; res = 0;
      do { b = str.charCodeAt(idx++) - 63; res |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lng += (res & 1) ? ~(res >> 1) : (res >> 1);
      coords.push([lat / 1e6, lng / 1e6]);
    }
    return coords;
  }

  function buildBrouterUrl(a, b, prof) {
    const bp = BROUTER_PROFILES[prof] || BROUTER_PROFILES.mtb;
    const lonlats = `${a.lng.toFixed(6)},${a.lat.toFixed(6)}|${b.lng.toFixed(6)},${b.lat.toFixed(6)}`;
    return `${BROUTER_URL}?lonlats=${encodeURIComponent(lonlats)}&profile=${encodeURIComponent(bp)}&alternativeidx=0&format=geojson`;
  }

  async function fetchValhallaSegment(a, b, prof) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const cfg = VALHALLA_COSTING[prof] || VALHALLA_COSTING.mtb;
      const body = {
        locations: [{ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng }],
        units: "kilometers",
        ...cfg,
      };
      const resp = await fetch(VALHALLA_ROUTE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!resp.ok) throw new Error(`Valhalla HTTP ${resp.status}`);
      const data = await resp.json();
      const shape = data && data.trip && data.trip.legs && data.trip.legs[0] && data.trip.legs[0].shape;
      if (!shape) throw new Error("Valhalla prazan shape");
      const pts = decodePolyline6(shape);
      if (pts.length < 2) throw new Error("Valhalla premalo tocaka");
      let eles = pts.map(() => null);
      try {
        const hCtrl = new AbortController();
        const hTimer = setTimeout(() => hCtrl.abort(), 5000);
        try {
          const hResp = await fetch(VALHALLA_HEIGHT_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ encoded_polyline: shape, polyline_precision: 6, range: false }),
            signal: hCtrl.signal,
          });
          if (hResp.ok) {
            const hData = await hResp.json();
            if (Array.isArray(hData.height) && hData.height.length === pts.length) {
              eles = hData.height.map((h) => (Number.isFinite(h) ? h : null));
            }
          }
        } finally { clearTimeout(hTimer); }
      } catch (_) {}
      return { pts, eles, straight: false };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchBrouterSegment(a, b, prof) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const resp = await fetch(buildBrouterUrl(a, b, prof), { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`BRouter HTTP ${resp.status}`);
      const geo = await resp.json();
      const coords = geo && geo.features && geo.features[0] && geo.features[0].geometry && geo.features[0].geometry.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) throw new Error("Prazan odgovor");
      const pts = coords.map((c) => [c[1], c[0]]);
      const eles = coords.map((c) => (Number.isFinite(c[2]) ? c[2] : null));
      return { pts, eles, straight: false };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchRoutedSegment(a, b, prof) {
    const key = `${prof}|${a.lng.toFixed(5)},${a.lat.toFixed(5)}|${b.lng.toFixed(5)},${b.lat.toFixed(5)}`;
    if (segCache.has(key)) return segCache.get(key);
    let res = null;
    try {
      res = await fetchValhallaSegment(a, b, prof);
    } catch (_) {
      res = await fetchBrouterSegment(a, b, prof);
    }
    segCache.set(key, res);
    return res;
  }

  function straightSegment(a, b) {
    return { pts: [[a.lat, a.lng], [b.lat, b.lng]], eles: [null, null], straight: true };
  }

  function mergePlannerSegments(segs) {
    const pts = [];
    const eles = [];
    for (const s of segs) {
      if (!s || !s.pts || !s.pts.length) continue;
      const startIdx = pts.length ? 1 : 0;
      for (let i = startIdx; i < s.pts.length; i++) {
        pts.push(s.pts[i]);
        eles.push(s.eles && i < s.eles.length ? s.eles[i] : null);
      }
    }
    return { pts, eles };
  }

  function computePlannerStats(pts, eles) {
    let totalM = 0;
    const toRad = Math.PI / 180;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
      totalM += 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
    }
    let gain = 0;
    const validEles = eles.filter((e) => e !== null && Number.isFinite(e));
    if (validEles.length >= 2) {
      let prev = validEles[0];
      for (let i = 1; i < validEles.length; i++) {
        const d = validEles[i] - prev;
        if (d >= 1.5) { gain += d; prev = validEles[i]; }
        else if (d <= -1.5) prev = validEles[i];
      }
    }
    return { km: totalM / 1000, eleGain: Math.round(gain) };
  }

  function clearEleHover() {
    const cur = document.getElementById("plannerEleCursor");
    const dot = document.getElementById("plannerEleDot");
    const tip = document.getElementById("plannerEleTip");
    if (cur) cur.setAttribute("display", "none");
    if (dot) dot.style.display = "none";
    if (tip) tip.style.display = "none";
    if (eleHoverMarker && typeof map !== "undefined" && map) {
      map.removeLayer(eleHoverMarker);
      eleHoverMarker = null;
    }
  }

  function renderPlannerElevation(eles, pts) {
    const wrap = document.getElementById("plannerEleWrap");
    const svg = document.getElementById("plannerEleSvg");
    const rng = document.getElementById("plannerEleRange");
    if (!wrap || !svg || !rng) return;
    clearEleHover();
    const pairs = [];
    for (let i = 0; i < (eles || []).length; i++) {
      const e = eles[i];
      const p = pts && pts[i];
      if (e !== null && Number.isFinite(e) && p) pairs.push({ p, e });
    }
    if (pairs.length < 2) {
      eleHoverState = null;
      wrap.classList.remove("open");
      svg.replaceChildren();
      rng.textContent = "";
      return;
    }
    const W = 240, H = 40, pad = 3;
    const step = Math.max(1, Math.floor(pairs.length / 80));
    const sampled = [];
    for (let i = 0; i < pairs.length; i += step) sampled.push(pairs[i]);
    if (sampled[sampled.length - 1] !== pairs[pairs.length - 1]) sampled.push(pairs[pairs.length - 1]);
    const mn = Math.min(...sampled.map((x) => x.e)), mx = Math.max(...sampled.map((x) => x.e));
    const span = Math.max(10, mx - mn);
    const coords = sampled.map((x, i) => {
      const px = ((i / (sampled.length - 1)) * W).toFixed(1);
      const py = (H - pad - ((x.e - mn) / span) * (H - 2 * pad)).toFixed(1);
      return `${px},${py}`;
    });
    const ns = "http://www.w3.org/2000/svg";
    const poly = document.createElementNS(ns, "polygon");
    poly.setAttribute("points", `0,${H} ${coords.join(" ")} ${W},${H}`);
    poly.setAttribute("fill", "rgba(232,121,249,0.22)");
    const line = document.createElementNS(ns, "polyline");
    line.setAttribute("points", coords.join(" "));
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", "#e879f9");
    line.setAttribute("stroke-width", "1.8");
    line.setAttribute("vector-effect", "non-scaling-stroke");
    const cur = document.createElementNS(ns, "line");
    cur.id = "plannerEleCursor";
    cur.setAttribute("y1", "0");
    cur.setAttribute("y2", String(H));
    cur.setAttribute("stroke", "rgba(255,255,255,0.65)");
    cur.setAttribute("stroke-width", "1");
    cur.setAttribute("vector-effect", "non-scaling-stroke");
    cur.setAttribute("display", "none");
    svg.replaceChildren(poly, line, cur);
    const baseRangeTxt = `${eleVal(mn)}–${eleVal(mx)} ${eleUnit()} ${tr("n.v.", "a.s.l.")}`;
    eleHoverState = { pairs, mn, span, W, H, pad, baseRangeTxt };
    rng.textContent = baseRangeTxt;
    wrap.classList.add("open");
  }

  function handleEleHover(clientX) {
    if (!eleHoverState || typeof map === "undefined" || !map) return;
    const svg = document.getElementById("plannerEleSvg");
    const cur = document.getElementById("plannerEleCursor");
    const dot = document.getElementById("plannerEleDot");
    const tip = document.getElementById("plannerEleTip");
    if (!svg || !cur || !dot || !tip) return;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const { pairs, mn, span, W, H, pad } = eleHoverState;
    const idx = Math.round(ratio * (pairs.length - 1));
    const item = pairs[idx];
    if (!item) return;
    const xSvg = (ratio * W).toFixed(1);
    const ySvg = H - pad - ((item.e - mn) / span) * (H - 2 * pad);
    cur.setAttribute("x1", xSvg);
    cur.setAttribute("x2", xSvg);
    cur.setAttribute("display", "");
    const leftPx = ratio * rect.width;
    const topPx = 6 + (ySvg / H) * rect.height;
    dot.style.left = `${leftPx.toFixed(1)}px`;
    dot.style.top = `${topPx.toFixed(1)}px`;
    dot.style.display = "block";
    const clampedPct = Math.max(8, Math.min(92, ratio * 100));
    tip.style.left = `${clampedPct.toFixed(1)}%`;
    tip.textContent = fmtEle(item.e);
    tip.style.display = "block";
    if (!eleHoverMarker) {
      eleHoverMarker = L.circleMarker(item.p, {
        radius: 6, color: "#fff", weight: 2, fillColor: "#e879f9", fillOpacity: 1, interactive: false,
      }).addTo(map);
    } else {
      eleHoverMarker.setLatLng(item.p);
    }
  }

  function currentSegments() { return waypoints.slice(1).map((wp) => wp.seg); }
  function isBusy() { return waypoints.some((wp) => wp.pending); }
  // Planer prima klikove samo na velikoj karti; u Pregledu je ista karta mali prikaz bez alata planera.
  function isPlannerActive() { return active && (typeof appView === "undefined" || appView === "map"); }

  function updateHud() {
    const statsEl = document.getElementById("plannerStats");
    const saveBtn = document.getElementById("plannerSaveBtn");
    const gpxBtn = document.getElementById("plannerGpxBtn");
    const undoBtn = document.getElementById("plannerUndoBtn");
    const { pts, eles } = mergePlannerSegments(currentSegments());
    const hasRoute = pts.length >= 2;
    if (saveBtn) saveBtn.disabled = !hasRoute || isBusy();
    if (gpxBtn) gpxBtn.disabled = !hasRoute || isBusy();
    if (undoBtn) undoBtn.disabled = waypoints.length === 0;
    if (!statsEl) return;
    if (isBusy()) {
      statsEl.textContent = tr("Rutiram…", "Routing…");
      return;
    }
    if (!waypoints.length) {
      statsEl.textContent = tr("Klikni kartu za početak · klik na liniju dodaje točku", "Click map to start · click line to insert point");
      renderPlannerElevation([], []);
      return;
    }
    if (!hasRoute) {
      statsEl.textContent = tr("Dodaj još 1 točku", "Add 1 more point");
      renderPlannerElevation([], []);
      return;
    }
    const st = computePlannerStats(pts, eles);
    const distTxt = typeof fmtDist === "function" ? fmtDist(st.km, 1) : `${st.km.toFixed(1)} km`;
    const eleTxt = st.eleGain > 0 ? ` · ${fmtEle(st.eleGain, true)}` : "";
    statsEl.textContent = `${distTxt}${eleTxt}`;
    renderPlannerElevation(eles, pts);
  }

  function clearSegmentLayers() {
    if (typeof map === "undefined" || !map) return;
    segmentLayers.forEach((l) => map.removeLayer(l));
    segmentLayers = [];
  }

  function redrawMapLines() {
    if (typeof map === "undefined" || !map) return;
    clearSegmentLayers();
    currentSegments().forEach((s, segIdx) => {
      if (!s || !s.pts || s.pts.length < 2) return;
      const style = s.straight
        ? { color: "#f59e0b", weight: 3.5, opacity: 0.9, dashArray: "7 6" }
        : { color: "#e879f9", weight: 4.5, opacity: 0.92 };
      const visLine = L.polyline(s.pts, style).addTo(map);
      const hitLine = L.polyline(s.pts, { color: "#000", weight: 16, opacity: 0.01 }).addTo(map);
      hitLine.on("click", (e) => {
        if (!isPlannerActive() || !e || !e.latlng) return;
        L.DomEvent.stopPropagation(e);
        insertWaypointAt(segIdx + 1, e.latlng);
      });
      segmentLayers.push(visLine, hitLine);
    });
    updateHud();
  }

  function refreshMarkerBadges() {
    waypoints.forEach((wp, idx) => {
      if (!wp.marker) return;
      const cls = idx === 0 ? "planner-wp start" : (idx === waypoints.length - 1 ? "planner-wp end" : "planner-wp");
      wp.marker.setIcon(L.divIcon({
        className: "",
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        html: `<div class="${cls}">${idx + 1}</div>`
      }));
    });
  }

  async function computeSegment(wp) {
    const idx = waypoints.indexOf(wp);
    if (idx < 1) return;
    const prev = waypoints[idx - 1];
    const req = ++wp.req;
    if (wp.straight) {
      wp.pending = false;
      wp.seg = straightSegment(prev, wp);
      redrawMapLines();
      return;
    }
    wp.pending = true;
    updateHud();
    let seg = null;
    try {
      seg = await fetchRoutedSegment(prev, wp, profileKey);
    } catch (_) {}
    if (wp.req !== req || waypoints.indexOf(wp) < 1) return;
    if (!seg) {
      seg = straightSegment(prev, wp);
      if (typeof showSyncToast === "function") {
        showSyncToast(tr("Router nedostupan — korištena ravna linija", "Router unavailable — used straight line"), "err", 3200);
      }
    }
    wp.pending = false;
    wp.seg = seg;
    redrawMapLines();
  }

  // Redom, ne paralelno: javni routeri ograničavaju broj istodobnih zahtjeva.
  async function rerouteAll() {
    const todo = waypoints.slice(1).filter((wp) => !wp.straight);
    todo.forEach((wp) => { wp.req++; wp.pending = true; });
    updateHud();
    for (const wp of todo) await computeSegment(wp);
  }

  function dropSegment(wp) {
    wp.req++;
    wp.pending = false;
    wp.seg = null;
  }

  function createWaypointMarker(wp) {
    const m = L.marker([wp.lat, wp.lng], { draggable: true }).addTo(map);
    m.on("dragend", async () => {
      const pos = m.getLatLng();
      wp.lat = pos.lat;
      wp.lng = pos.lng;
      const idx = waypoints.indexOf(wp);
      if (idx < 0) return;
      await Promise.all([computeSegment(wp), computeSegment(waypoints[idx + 1])]);
    });
    m.on("contextmenu", async (e) => {
      if (e && e.originalEvent) e.originalEvent.preventDefault();
      const idx = waypoints.indexOf(wp);
      if (idx < 0) return;
      map.removeLayer(m);
      dropSegment(wp);
      waypoints.splice(idx, 1);
      refreshMarkerBadges();
      const next = waypoints[idx];
      if (next && idx > 0) { await computeSegment(next); return; }
      if (next) dropSegment(next);
      redrawMapLines();
    });
    return m;
  }

  function newWaypoint(latlng, straight) {
    const wp = { lat: latlng.lat, lng: latlng.lng, marker: null, straight, seg: null, req: 0, pending: false };
    wp.marker = createWaypointMarker(wp);
    return wp;
  }

  async function insertWaypointAt(insertIdx, latlng) {
    if (typeof map === "undefined" || !map) return;
    const next = waypoints[insertIdx];
    if (!next) return;
    const wp = newWaypoint(latlng, next.straight);
    waypoints.splice(insertIdx, 0, wp);
    refreshMarkerBadges();
    await Promise.all([computeSegment(wp), computeSegment(next)]);
  }

  function addWaypoint(latlng) {
    if (typeof map === "undefined" || !map) return;
    const wp = newWaypoint(latlng, straightMode);
    waypoints.push(wp);
    refreshMarkerBadges();
    if (waypoints.length >= 2) {
      computeSegment(wp);
    } else {
      redrawMapLines();
    }
  }

  async function undoWaypoint() {
    if (!waypoints.length) return;
    const last = waypoints.pop();
    if (last && last.marker && typeof map !== "undefined") map.removeLayer(last.marker);
    refreshMarkerBadges();
    redrawMapLines();
  }

  function clearPlanner() {
    if (typeof map !== "undefined") {
      waypoints.forEach((wp) => wp.marker && map.removeLayer(wp.marker));
    }
    clearSegmentLayers();
    clearEleHover();
    waypoints = [];
    redrawMapLines();
  }

  function setPlannerActive(next) {
    active = !!next;
    const hud = document.getElementById("plannerHud");
    const btn = document.getElementById("openPlannerBtn");
    const mapEl = document.getElementById("map");
    const garminLbl = document.getElementById("plannerGarminLbl");
    if (hud) hud.classList.toggle("open", active);
    // Na mobitelu bočna traka prekriva cijelu kartu.
    const sidebarBtn = document.getElementById("toggleSidebarBtn");
    if (active && window.matchMedia("(max-width: 768px)").matches && sidebarBtn && !document.getElementById("sidebar").classList.contains("collapsed")) sidebarBtn.click();
    if (btn) btn.classList.toggle("active", active);
    if (garminLbl) garminLbl.style.display = (typeof serverApiAvailable !== "undefined" && serverApiAvailable) ? "inline-flex" : "none";
    if (mapEl) mapEl.style.cursor = active ? "crosshair" : "";
    if (!active) clearPlanner();
    else updateHud();
  }

  function buildPlannerGpx(name, pts, eles) {
    const trkpts = pts.map(([la, lo], i) => {
      const ele = eles[i] !== null && Number.isFinite(eles[i]) ? `<ele>${eles[i].toFixed(1)}</ele>` : "";
      return `      <trkpt lat="${la.toFixed(6)}" lon="${lo.toFixed(6)}">${ele}</trkpt>`;
    }).join("\n");
    const safeEsc = typeof esc === "function" ? esc(name) : name;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Moje Rute Planner" xmlns="http://www.topografix.com/GPX/1/1">\n  <trk>\n    <name>${safeEsc}</name>\n    <trkseg>\n${trkpts}\n    </trkseg>\n  </trk>\n</gpx>\n`;
  }

  // Ravna dionica ima samo dva kraja. Bez međutočaka bi privacy zona oko jednog kraja odrezala cijelu dionicu.
  function densifyForZones(pts, eles, stepM = 50) {
    const outPts = [], outEles = [];
    for (let i = 0; i < pts.length; i++) {
      if (i > 0) {
        const n = Math.ceil(computePlannerStats([pts[i - 1], pts[i]], []).km * 1000 / stepM);
        for (let k = 1; k < n; k++) {
          outPts.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k / n, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k / n]);
          outEles.push(null);
        }
      }
      outPts.push(pts[i]);
      outEles.push(eles[i]);
    }
    return { pts: outPts, eles: outEles };
  }

  // Vraća točke za spremanje u pregledniku ili null ako korisnik odustane.
  function preparePtsForZones(pts, eles) {
    const zones = getEffectiveBrowserPrivacyZones();
    if (!zones.length) return { pts, eles };
    const dense = densifyForZones(pts, eles);
    const kept = trimPointsWithPrivacyZones(dense.pts, zones).length;
    if (kept === dense.pts.length) return { pts, eles };
    if (kept < 2) {
      showSyncToast(tr("Cijela ruta je unutar privacy zone pa bi se spremila bez trase. Preuzmi je kao GPX.", "The whole route is inside a privacy zone, so it would be saved without a track. Download it as GPX."), "err", 6000);
      return null;
    }
    return confirm(tr("Početak ili kraj rute unutar privacy zone neće biti spremljen. Za cijelu rutu odustani i prvo preuzmi GPX. Spremiti?", "The start or end of the route inside a privacy zone will not be saved. For the full route, cancel and download the GPX first. Save?")) ? dense : null;
  }

  async function saveToPlanned() {
    const { pts, eles } = mergePlannerSegments(currentSegments());
    if (pts.length < 2) return;
    const nameInp = document.getElementById("plannerNameInp");
    const rawName = (nameInp && nameInp.value.trim()) || tr("Planirana ruta", "Planned route");
    const saveBtn = document.getElementById("plannerSaveBtn");
    if (saveBtn) saveBtn.disabled = true;
    try {
      if (typeof serverApiAvailable !== "undefined" && serverApiAvailable) {
        const gpx = buildPlannerGpx(rawName, pts, eles);
        const bytes = new TextEncoder().encode(gpx);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        const data_b64 = window.btoa(bin);
        const safeName = rawName.replace(/[^a-zA-Z0-9čćžšđČĆŽŠĐ_-]+/g, "_").replace(/^_+|_+$/g, "") || "planirana_ruta";
        const garminChk = document.getElementById("plannerGarminChk");
        const wantedGarmin = !!(garminChk && garminChk.checked);
        const resp = await apiFetch("/api/upload-planned", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: `${safeName}.gpx`,
            data_b64,
            name: rawName,
            activity_type: PLANNER_SPORT_MAP[profileKey] || "mountain_biking",
            sync_garmin: wantedGarmin,
          }),
        });
        if (!resp.ok) {
          let errTxt = `HTTP ${resp.status}`;
          try { const j = await readJsonSafe(resp); if (j.error) errTxt = j.error; } catch (_) {}
          throw new Error(errTxt);
        }
        const res = await readJsonSafe(resp);
        await reloadDataScript(res.id);
        if (typeof showSyncToast === "function") {
          if ((wantedGarmin && res && res.garmin_error) || (res && res.warning)) {
            const msg = (res && res.warning)
              ? String(res.warning)
              : tr(`Spremljeno na poslužitelj · ${res.garmin_error}`, `Saved to server · ${res.garmin_error}`);
            showSyncToast(msg, "err", 6000);
          } else if (res && res.garmin_synced) {
            showSyncToast(tr(`Spremljeno i poslano na Garmin Connect (Course #${res.garmin_course_id}).`, `Saved and sent to Garmin Connect (Course #${res.garmin_course_id}).`), "ok", 4500);
          } else {
            showSyncToast(tr(`Spremljeno u Planirane na poslužitelj: ${rawName}`, `Saved to Planned on server: ${rawName}`), "ok", 3500);
          }
        }
        setPlannerActive(false);
        return;
      }
      const toSave = preparePtsForZones(pts, eles);
      if (!toSave) { updateHud(); return; }
      const route = finalizeParsedRoute({
        name: rawName,
        pts: toSave.pts,
        eles: toSave.eles,
        hrs: [],
        times: [],
        sportRaw: "planned",
        srcName: "Route Planner",
        targetMode: "planned",
      });
      clearDriveTombstonesFor([route.id]);
      await MojeRuteDB.putMany([route]);
      await refreshFromLocalDb(route.id);
      maybeAutoHideDemoRoutes(1);
      await syncCloudIfSignedIn();
      if (typeof showSyncToast === "function") {
        showSyncToast(tr(`Spremljeno u Planirane: ${rawName}`, `Saved to Planned: ${rawName}`), "ok", 3500);
      }
      setPlannerActive(false);
    } catch (e) {
      if (typeof showSyncToast === "function") {
        showSyncToast((e && e.message) || tr("Spremanje nije uspjelo", "Save failed"), "err", 4500);
      }
      updateHud();
    }
  }

  function downloadPlannerGpx() {
    const { pts, eles } = mergePlannerSegments(currentSegments());
    if (pts.length < 2) return;
    const nameInp = document.getElementById("plannerNameInp");
    const rawName = (nameInp && nameInp.value.trim()) || tr("Planirana ruta", "Planned route");
    const gpx = buildPlannerGpx(rawName, pts, eles);
    const safeName = rawName.replace(/[^a-zA-Z0-9čćžšđČĆŽŠĐ_-]+/g, "_").replace(/^_+|_+$/g, "") || "planirana_ruta";
    const blobUrl = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = `${safeName}.gpx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
  }

  const plannerApi = {
    buildBrouterUrl,
    decodePolyline6,
    mergePlannerSegments,
    computePlannerStats,
    buildPlannerGpx,
    isActive: isPlannerActive,
  };
  if (typeof window !== "undefined") {
    window.MojeRutePlanner = plannerApi;
    const initPlannerUi = () => {
      const openBtn = document.getElementById("openPlannerBtn");
      const closeBtn = document.getElementById("plannerCloseBtn");
      const undoBtn = document.getElementById("plannerUndoBtn");
      const clearBtn = document.getElementById("plannerClearBtn");
      const saveBtn = document.getElementById("plannerSaveBtn");
      const gpxBtn = document.getElementById("plannerGpxBtn");
      const profSel = document.getElementById("plannerProfileSel");
      const straightBtn = document.getElementById("plannerStraightBtn");

      if (openBtn) {
        openBtn.addEventListener("click", () => {
          if (typeof setAppView === "function") setAppView("map");
          setPlannerActive(!active);
        });
      }
      if (closeBtn) closeBtn.addEventListener("click", () => setPlannerActive(false));
      if (undoBtn) undoBtn.addEventListener("click", undoWaypoint);
      if (clearBtn) clearBtn.addEventListener("click", clearPlanner);
      if (saveBtn) saveBtn.addEventListener("click", saveToPlanned);
      if (gpxBtn) gpxBtn.addEventListener("click", downloadPlannerGpx);
      if (profSel) {
        profSel.addEventListener("change", () => {
          profileKey = profSel.value || "mtb";
          rerouteAll();
        });
      }
      if (straightBtn) {
        straightBtn.addEventListener("click", () => {
          straightMode = !straightMode;
          straightBtn.classList.toggle("active", straightMode);
          straightBtn.setAttribute("aria-pressed", straightMode ? "true" : "false");
        });
      }
      if (typeof map !== "undefined" && map) {
        map.on("click", (e) => {
          if (!isPlannerActive() || !e || !e.latlng) return;
          addWaypoint(e.latlng);
        });
      }
      const eleSvg = document.getElementById("plannerEleSvg");
      if (eleSvg) {
        eleSvg.addEventListener("mousemove", (e) => handleEleHover(e.clientX));
        eleSvg.addEventListener("mouseleave", clearEleHover);
        eleSvg.addEventListener("touchmove", (e) => {
          if (e.touches && e.touches[0]) handleEleHover(e.touches[0].clientX);
        }, { passive: true });
        eleSvg.addEventListener("touchend", clearEleHover);
      }
    };
    if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", initPlannerUi);
    else initPlannerUi();
  }
})();
