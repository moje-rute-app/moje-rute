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
          document.getElementById("liveTurnDist").textContent = tr("GPS greška", "GPS error");
          document.getElementById("liveTurnLbl").textContent = err.code === 1 ? tr("Lokacija uskraćena", "Location denied") : tr("Čekam bolji signal…", "Waiting for a better signal…");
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
        btn.textContent = tr("Nedostupno (HTTP)", "Unavailable (HTTP)");
        return;
      }
      const coords = getFlatCoords(selectedTrack);
      const tiles = collectRouteTiles(coords, 220);
      if (!tiles.length) return;
      const bmKey = getSelectedBasemap();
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
        s.onerror = () => reject(new Error(typeof tr === "function" ? tr("Neuspješno ponovno učitavanje podataka", "Reloading the data failed") : "Neuspješno ponovno učitavanje podataka"));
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

