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
          if (typeof indexedDB === "undefined") { reject(new Error(typeof tr === "function" ? tr("IndexedDB nije dostupan", "IndexedDB is not available") : "IndexedDB nije dostupan")); return; }
          const req = indexedDB.open(DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error(typeof tr === "function" ? tr("IndexedDB greška", "IndexedDB error") : "IndexedDB greška"));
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

    function finalizeParsedRoute({ name, pts, eles, hrs, times, sportRaw, srcName, targetMode, fallbackDateMs = null, partStarts = [] }) {
      if (!pts || pts.length < 2) throw new Error(typeof tr === "function" ? tr("Datoteka nema dovoljno GPS koordinata", "File does not have enough GPS coordinates") : "Datoteka nema dovoljno GPS koordinata");
      let totalM = 0;
      const toRad = Math.PI / 180;
      // Spojene rute udaljene više od 3 km ostaju odvojeni dijelovi (isti prag kao sync na poslužitelju).
      const breaks = [];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
        const stepM = 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
        if (stepM > 3000 && partStarts.includes(i)) { breaks.push(i); continue; }
        totalM += stepM;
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
      const bounds = [0, ...breaks, pts.length];
      const polys = bounds.slice(1)
        .map((end, i) => trimPointsWithPrivacyZones(pts.slice(bounds[i], end)))
        .filter(part => part.length >= 2)
        .map(part => encodePolyline(part));
      const poly = polys.length > 1 ? polys : (polys[0] || "");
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

    function extractGpxPointData(nodes) {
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
      return { pts, eles, hrs, times };
    }

    function computePointsKm(pts) {
      const toRad = Math.PI / 180;
      let totalM = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const dLat = (b[0] - a[0]) * toRad, dLon = (b[1] - a[1]) * toRad;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
        totalM += 2 * 6371000 * Math.asin(Math.sqrt(Math.min(1, h)));
      }
      return +(totalM / 1000).toFixed(2);
    }

    function gpxDirectTagText(el, tag) {
      if (el && el.children && el.children.length) {
        for (let i = 0; i < el.children.length; i++) {
          const ch = el.children[i];
          const ln = String(ch.localName || ch.tagName || "").toLowerCase();
          if (ln === tag) return ch.textContent ? ch.textContent.trim() : "";
        }
        return "";
      }
      const n = el && typeof el.querySelector === "function" ? el.querySelector(tag) : null;
      return n && n.textContent ? n.textContent.trim() : "";
    }

    function collectUntimedMultiGpxGroups(doc, baseFallback) {
      const check = (groupTag, ptTag, allPtNodes) => {
        const groups = Array.from(doc.querySelectorAll(groupTag));
        if (groups.length <= 1) return null;
        const hasAnyTime = allPtNodes.some(pt => {
          const tEl = pt.querySelector("time");
          return Boolean(tEl && Number.isFinite(Date.parse(tEl.textContent)));
        });
        if (hasAnyTime) return null;
        const valid = [];
        for (const el of groups) {
          const data = extractGpxPointData(Array.from(el.querySelectorAll(ptTag)));
          if (data.pts.length >= 2) valid.push({ el, data });
        }
        if (valid.length <= 1) return null;
        return valid.map((item, idx) => ({
          index: idx,
          name: gpxDirectTagText(item.el, "name") || `${baseFallback} ${idx + 1}`,
          type: gpxDirectTagText(item.el, "type") || "",
          pts: item.data.pts,
          eles: item.data.eles,
          hrs: item.data.hrs,
          times: item.data.times,
          km: computePointsKm(item.data.pts),
        }));
      };
      const trkPtNodes = Array.from(doc.querySelectorAll("trkpt"));
      if (trkPtNodes.length) {
        return { trkPtNodes, groups: check("trk", "trkpt", trkPtNodes) };
      }
      const rtePtNodes = Array.from(doc.querySelectorAll("rtept"));
      return { trkPtNodes, groups: rtePtNodes.length ? check("rte", "rtept", rtePtNodes) : null };
    }

    function inspectGpxMultiTracks(xmlText, fileFallbackName = "GPX") {
      if (typeof DOMParser === "undefined") return null;
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      const baseFallback = String(fileFallbackName || "GPX").trim();
      const { groups } = collectUntimedMultiGpxGroups(doc, baseFallback);
      if (!groups || groups.length <= 1) return null;
      return groups.map(g => ({ index: g.index, name: g.name, pts: g.pts.length, km: g.km, start: g.pts[0], end: g.pts[g.pts.length - 1] }));
    }

    function parseGpxText(xmlText, fallbackName, sportOverride, targetMode, fileFallbackName = fallbackName, gpxSelection = null) {
      const doc = new DOMParser().parseFromString(xmlText, "application/xml");
      const creator = doc.documentElement ? (doc.documentElement.getAttribute("creator") || "") : "";
      const metaTimeEl = doc.querySelector("metadata > time");
      const fallbackDateMs = metaTimeEl ? Date.parse(metaTimeEl.textContent) : null;
      const baseFallback = String(fileFallbackName || fallbackName || "GPX").trim();
      const { trkPtNodes, groups } = collectUntimedMultiGpxGroups(doc, baseFallback);
      if (groups && groups.length > 1) {
        let chosen = groups;
        if (gpxSelection && Array.isArray(gpxSelection.indices) && gpxSelection.indices.length) {
          const wanted = [];
          const seen = new Set();
          for (const rawIdx of gpxSelection.indices) {
            if (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < groups.length && !seen.has(rawIdx)) {
              seen.add(rawIdx);
              wanted.push(groups[rawIdx]);
            }
          }
          if (wanted.length) chosen = wanted;
        }
        const customRaw = (gpxSelection && fallbackName && fallbackName !== fileFallbackName) ? String(fallbackName).trim() : "";
        if (gpxSelection && gpxSelection.merge === true && chosen.length >= 2) {
          const pts = [], eles = [], hrs = [], times = [], partStarts = [];
          for (const g of chosen) {
            if (pts.length) partStarts.push(pts.length);
            pts.push(...g.pts);
            eles.push(...g.eles);
            hrs.push(...g.hrs);
            times.push(...g.times);
          }
          const mergedName = customRaw || chosen[0].name || baseFallback;
          const mergedSport = sportOverride || chosen[0].type || "";
          return [finalizeParsedRoute({
            name: mergedName,
            pts,
            eles,
            hrs,
            times,
            sportRaw: mergedSport,
            srcName: "GPX",
            targetMode,
            fallbackDateMs,
            partStarts
          })];
        }
        return chosen.map((g) => finalizeParsedRoute({
          name: (chosen.length === 1 && customRaw) || g.name,
          pts: g.pts,
          eles: g.eles,
          hrs: g.hrs,
          times: g.times,
          sportRaw: sportOverride || g.type || "",
          srcName: "GPX",
          targetMode,
          fallbackDateMs
        }));
      }

      const trkNode = doc.querySelector("trk > name, rte > name");
      const metaNode = doc.querySelector("metadata > name");
      const trkName = trkNode ? trkNode.textContent.trim() : "";
      const metaName = metaNode ? metaNode.textContent.trim() : "";
      const rawName = trkName || (!isGenericRouteName(metaName, creator) ? metaName : "") || fallbackName;
      const typeNode = doc.querySelector("trk > type");
      const sport = sportOverride || (typeNode && typeNode.textContent.trim()) || "";
      let nodes = trkPtNodes;
      if (!nodes.length) nodes = Array.from(doc.querySelectorAll("rtept"));
      if (!nodes.length) nodes = Array.from(doc.querySelectorAll("wpt"));
      const { pts, eles, hrs, times } = extractGpxPointData(nodes);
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
      if (dv.byteLength < 16) throw new Error(typeof tr === "function" ? tr("FIT datoteka je prekratka", "The FIT file is too short") : "FIT datoteka je prekratka");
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
          throw new Error(typeof tr === "function" ? tr("Dekomprimirana arhiva prelazi sigurnosni limit", "The decompressed archive exceeds the safety limit") : "Dekomprimirana arhiva prelazi sigurnosni limit");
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

    function buildRouteImportDedupKey(r) {
      if (!r || typeof r !== "object") return "";
      const kind = r.c === "planned" ? "p" : "c";
      // Planirana ruta nema vrijeme vožnje (d/t je trenutak uvoza), pa je ista samo ako je ista trasa.
      const trace = Array.isArray(r.p) ? r.p.join("|") : String(r.p || "");
      if (kind === "p" && trace) return `p|${trace}`;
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
      const fileBaseName = fileName.replace(/\.(gpx|kml|kmz|tcx|fit|zip|json)(\.gz)?$/i, "");
      const baseName = customName || fileBaseName;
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
                if (stravaMeta.name && !singleCustom && parsed.length === 1) r.n = stravaMeta.name;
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
      return parseGpxText(txt, baseName, sportOverride, targetMode, fileBaseName, (opts && opts.gpxSelection) || null);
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
