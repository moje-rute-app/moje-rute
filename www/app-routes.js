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
          document.getElementById("eleRange").textContent = tr("Datoteka nema podatke o visini", "The file has no elevation data");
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
      const delBtn = document.getElementById("delPlanBtn");
      const canDelGarminCourse = Boolean(
        isPlan &&
        typeof t.id === "string" &&
        t.id.startsWith("course_") &&
        typeof isSelfHostedRuntime === "function" && isSelfHostedRuntime() &&
        typeof serverHealth !== "undefined" && serverHealth && serverHealth.garmin_connected === true &&
        t.src !== "Garmin Explore / MTB Planning"
      );
      const canDel = Boolean(t.local || (isPlan && t.id.startsWith("plan_")) || canDelGarminCourse);
      delBtn.style.display = canDel ? "" : "none";
      if (canDelGarminCourse) {
        delBtn.title = tr("Obriši s Mojih Ruta i s Garmin Connecta", "Delete from Moje Rute and Garmin Connect");
      } else {
        delBtn.title = tr("Obriši lokalnu rutu", "Delete local route");
      }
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
      const titleSuffix = (t.d ? ` (${t.d})` : "") + (isReversed ? tr(" [Obrnuto]", " [Reversed]") : "");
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
          if (tags.military === "bunker" || tags.historic === "bunker" || tags.man_made === "bunker") lbl = tr("Vojni bunker", "Military bunker");
          else if (tags.tourism === "viewpoint") lbl = tr("Vidikovac", "Viewpoint");
          else if (tags.natural === "cave_entrance") lbl = tr("Špilja", "Cave");
          else if (tags.historic === "ruins") lbl = tr("Ruševine", "Ruins");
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
      btn.textContent = tr("Učitavam...", "Loading...");
      box.innerHTML = `<div class="surf-head"><span>${tr("Čitam HR uzorke iz GPX zapisa...", "Reading HR samples from the GPX recording...")}</span></div>`;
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
          btn.textContent = tr("Zone pulsa", "HR Zones");
        }
      }
    };

