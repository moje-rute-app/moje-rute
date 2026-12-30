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
          spdStatEl.title = spdInfo.exact ? tr("Stvarna brzina iz GPX zapisa", "Actual speed from the GPX recording") : tr("Procijenjena brzina iz prosjeka i nagiba", "Speed estimated from average and gradient");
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
        openReq3d++;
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

      let openReq3d = 0;
      async function open3D() {
        if (!selectedTrack) return;
        if (typeof maplibregl === "undefined") {
          const req = ++openReq3d;
          modal3d.classList.add("open");
          m3dErr.textContent = tr("Učitavam 3D prikaz…", "Loading 3D view…");
          m3dErr.style.color = "var(--text)";
          m3dErr.style.display = "flex";
          try { await loadVendor3D("maplibre"); } catch (_) {}
          m3dErr.style.color = "";
          m3dErr.textContent = "";
          // Korisnik je u međuvremenu zatvorio prozor.
          if (req !== openReq3d || !selectedTrack) return;
          if (typeof maplibregl === "undefined") {
            m3dErr.textContent = tr("3D prikaz nije učitan. Provjeri internetsku vezu i otvori ga ponovno.", "The 3D view failed to load. Check your internet connection and open it again.");
            return;
          }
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
          closeCube3D();
          const loadGen = openGen;
          loadEl.textContent = tr("Učitavam 3D prikaz…", "Loading 3D view…");
          loadEl.style.display = "flex";
          bgEl.classList.add("open");
          try { await loadVendor3D("three"); } catch (_) {}
          if (loadGen !== openGen || !selectedTrack) return;
          if (typeof THREE === "undefined" || typeof THREE.OrbitControls === "undefined") {
            loadEl.style.display = "none";
            errEl.textContent = tr("3D prikaz nije učitan. Provjeri internetsku vezu i otvori ga ponovno.", "The 3D view failed to load. Check your internet connection and open it again.");
            errEl.style.display = "flex";
            return;
          }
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
          errEl.textContent = tr("Ruta nema dovoljno točaka za 3D kocku.", "The route does not have enough points for the 3D Cube.");
          errEl.style.display = "flex";
          return;
        }

        titleEl.innerHTML = ic("cube") + " " + esc(selectedTrack.n || tr("3D Teren", "3D Terrain"));
        sendAppMetric("app_3d_cube");
        if (layerSel) layerSel.value = activeTex;
        subEl.textContent = (selectedTrack.km ? selectedTrack.km + " km" : "") + (selectedTrack.ele ? (" · +" + selectedTrack.ele + " m") : "") + tr(" · CubeTrek 3D blok terena", " · CubeTrek 3D terrain block");
        loadEl.textContent = tr("Učitavam AWS Terrarium DEM i kartu terena...", "Loading AWS Terrarium DEM and terrain map...");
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
          errEl.textContent = tr("WebGL 3D Kocka greška: ", "WebGL 3D Cube error: ") + err.message;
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
        loadEl.textContent = tr("Mijenjam podlogu karte...", "Changing the basemap...");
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

