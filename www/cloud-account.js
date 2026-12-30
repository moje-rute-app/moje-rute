/*
 * Moje Rute: Google prijava za cloud korisnike.
 *
 * Čista logika bez DOM-a, da se može testirati u Nodeu (tests/test_frontend.mjs):
 *  - validacija ugrađenog Client ID-a iz cloud-config.js
 *  - token sesija: access token je SAMO u memoriji (closure), nikad u web storageu ni URL-u
 *  - identitet računa (Drive about.permissionId) i vezanje lokalnih ruta uz račun
 *  - validacija Drive vaulta kao nepovjerljivog ulaza
 *
 * Google prijava ovdje NIJE autentikacija prema našem poslužitelju (nema ga).
 * Služi samo za pristup korisnikovoj skrivenoj Drive mapi (scope drive.appdata).
 */
(function (root) {
  "use strict";

  // tr je u app-core.js; u testovima ga nema.
  const L = (hr, en) => (typeof root.tr === "function" ? root.tr(hr, en) : hr);

  const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
  const OWNER_KEY = "moje_rute_cloud_owner_v1";
  const MAX_VAULT_BYTES = 30 * 1024 * 1024;
  const MAX_VAULT_ITEMS = 20000;
  const EXPIRY_SKEW_MS = 60 * 1000;
  const CLIENT_ID_RE = /^[0-9]{6,30}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
  const PERMISSION_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;

  function getEmbeddedClientId(cfg) {
    if (!cfg || typeof cfg !== "object") return "";
    const raw = typeof cfg.googleClientId === "string" ? cfg.googleClientId.trim() : "";
    return CLIENT_ID_RE.test(raw) ? raw : "";
  }

  function isValidClientId(id) {
    return CLIENT_ID_RE.test(String(id || "").trim());
  }

  /**
   * Odluka što napraviti s lokalnim rutama nakon prijave.
   *  proceed: isti vlasnik ili nema lokalnih ruta, normalna sinkronizacija
   *  foreign: lokalne rute pripadaju DRUGOM računu, nikad spajati, pitati korisnika
   *  claim:   lokalne rute nastale bez prijave, spojiti samo uz izričit pristanak
   *  error:   nemamo identitet računa, ne sinkronizirati
   */
  function decideAccountBinding({ storedOwner, currentOwner, localCount }) {
    if (!currentOwner) return "error";
    if (!localCount) return "proceed";
    if (storedOwner && storedOwner === currentOwner) return "proceed";
    if (storedOwner) return "foreign";
    return "claim";
  }

  function createOwnerStore(storage) {
    return {
      get() {
        try {
          const v = storage.getItem(OWNER_KEY) || "";
          return PERMISSION_ID_RE.test(v) ? v : "";
        } catch (_) { return ""; }
      },
      set(id) {
        if (!PERMISSION_ID_RE.test(String(id || ""))) return;
        try { storage.setItem(OWNER_KEY, String(id)); } catch (_) {}
      },
      clear() {
        try { storage.removeItem(OWNER_KEY); } catch (_) {}
      }
    };
  }

  function httpError(msg, status) {
    const e = new Error(msg);
    e.status = status;
    return e;
  }

  async function fetchDriveAccount(token, fetchImpl) {
    const r = await fetchImpl("https://www.googleapis.com/drive/v3/about?fields=user(permissionId,displayName)", {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!r.ok) throw httpError(`Drive about HTTP ${r.status}`, r.status);
    const j = await r.json();
    const u = j && j.user;
    const pid = u && typeof u.permissionId === "string" ? u.permissionId : "";
    if (!PERMISSION_ID_RE.test(pid)) throw new Error(L("Neispravan odgovor Google računa.", "Invalid response from the Google account."));
    const name = u && typeof u.displayName === "string" ? u.displayName.slice(0, 80) : "";
    return { permissionId: pid, displayName: name };
  }

  function parseVaultPayload(text) {
    const s = typeof text === "string" ? text : "";
    if (s.length > MAX_VAULT_BYTES) throw new Error(L("Drive vault je prevelik.", "Drive vault is too large."));
    let j;
    try { j = JSON.parse(s); } catch (_) { throw new Error(L("Drive vault nije ispravan JSON.", "Drive vault is not valid JSON.")); }
    if (!j || typeof j !== "object" || Array.isArray(j) || !Array.isArray(j.tracks)) {
      throw new Error(L("Drive vault ne odgovara shemi.", "Drive vault does not match the schema."));
    }
    return j.tracks.filter((x) => x && typeof x === "object" && !Array.isArray(x)).slice(0, MAX_VAULT_ITEMS);
  }

  // Garmin most (self-hosted -> Drive inbox): server piše samo nove datoteke
  // moje_rute_inbox_<ts>.json u appDataFolder, app ih spaja u vault i briše.
  const INBOX_PREFIX = "moje_rute_inbox_";
  const INBOX_NAME_RE = /^moje_rute_inbox_[0-9A-Za-z_-]{1,64}\.json$/;
  const MAX_INBOX_FILES = 20;
  const MAX_INBOX_BYTES = 5 * 1024 * 1024;
  const MAX_INBOX_ITEMS = 2000;

  function isInboxName(name) {
    return typeof name === "string" && INBOX_NAME_RE.test(name);
  }

  function parseInboxPayload(text) {
    const s = typeof text === "string" ? text : "";
    if (s.length > MAX_INBOX_BYTES) throw new Error(L("Garmin inbox je prevelik.", "Garmin inbox is too large."));
    let j;
    try { j = JSON.parse(s); } catch (_) { throw new Error(L("Garmin inbox nije ispravan JSON.", "Garmin inbox is not valid JSON.")); }
    if (!j || typeof j !== "object" || Array.isArray(j) || !Array.isArray(j.tracks)) {
      throw new Error(L("Garmin inbox ne odgovara shemi.", "Garmin inbox does not match the schema."));
    }
    // Inbox nosi odrađene aktivnosti i planirane rute (bez tombstoneova).
    return j.tracks
      .filter((x) => x && typeof x === "object" && !Array.isArray(x) && !x.deleted)
      .slice(0, MAX_INBOX_ITEMS);
  }

  // Jednokratni prijenos ručnih Commuting oznaka s vlastitog poslužitelja (CT 108 → cloud).
  // Poseban prefiks: starije verzije aplikacije ove datoteke ne vide pa ih ne mogu
  // "potrošiti" i obrisati. Nosi samo ID, početak, km, trajanje i cm, bez trase.
  const PATCH_PREFIX = "moje_rute_patch_";
  const PATCH_NAME_RE = /^moje_rute_patch_[0-9A-Za-z_-]{1,64}\.json$/;
  const MAX_PATCH_ITEMS = 5000;

  function isPatchName(name) {
    return typeof name === "string" && PATCH_NAME_RE.test(name);
  }

  function parseCommutePatchPayload(text) {
    const s = typeof text === "string" ? text : "";
    if (s.length > MAX_INBOX_BYTES) throw new Error(L("Commuting prijenos je prevelik.", "Commuting transfer is too large."));
    let j;
    try { j = JSON.parse(s); } catch (_) { throw new Error(L("Commuting prijenos nije ispravan JSON.", "Commuting transfer is not valid JSON.")); }
    if (!j || typeof j !== "object" || j.kind !== "commute_patch" || !Array.isArray(j.commute)) {
      throw new Error(L("Commuting prijenos ne odgovara shemi.", "Commuting transfer does not match the schema."));
    }
    return j.commute
      .filter((x) => x && typeof x === "object" && !Array.isArray(x))
      .map((x) => ({
        id: String(x.id || "").slice(0, 80),
        d: typeof x.d === "string" ? x.d.slice(0, 10) : "",
        t: typeof x.t === "string" ? x.t.slice(0, 5) : "",
        km: Number(x.km),
        dur: Number(x.dur),
        cm: x.cm ? 1 : 0
      }))
      .filter((x) => x.id || x.d)
      .slice(0, MAX_PATCH_ITEMS);
  }

  /**
   * Primjenjuje Commuting oznake na postojeće odrađene rute: prvo po ID-u, zatim ista
   * aktivnost (isSameActivity), a tek onda labavije uparivanje za commute
   * (isSameCommuteRide). Pogodak mora biti jedinstven. Ruta koja već ima cm_src "manual"
   * (označena ili odznačena u cloudu) ostaje kakva jest. Mijenja se samo cm, cm_src i
   * updated_at; trasa, naziv i vrsta nikad.
   */
  function applyCommutePatches(routes, patches, nowIso) {
    const list = (routes || []).slice();
    const byId = new Map();
    const byDay = new Map();
    list.forEach((x, i) => {
      if (!x || typeof x !== "object" || x.deleted || x.c === "planned") return;
      byId.set(String(x.id || ""), i);
      const k = dayNumber(x.d);
      if (!Number.isFinite(k)) return;
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(i);
    });
    const res = { routes: list, changed: 0, already: 0, keptManual: 0, missing: 0, ambiguous: 0 };
    const touched = new Set();
    for (const p of (patches || [])) {
      let idx = p && p.id && byId.has(p.id) ? byId.get(p.id) : -1;
      if (idx < 0 && p) {
        const k = dayNumber(p.d);
        const near = [k - 1, k, k + 1].flatMap((dk) => byDay.get(dk) || []);
        // Prednost ima vožnja s istim satom početka (+-5 min). Pomak u punim satima (zona)
        // vrijedi tek kad takve nema, jer jutarnja i popodnevna vožnja istog dana znaju biti
        // razmaknute točno nekoliko sati.
        const strict = near.filter((i) => isSameActivity(p, list[i]));
        const loose = near.filter((i) => isSameCommuteRide(p, list[i]));
        const sameClock = [...new Set([...strict, ...loose])].filter((i) => startDiffMinutes(p, list[i]) <= 5);
        let hits = sameClock.length ? sameClock : (strict.length ? strict : loose);
        if (hits.length > 1) { res.ambiguous++; continue; }
        if (hits.length === 1) idx = hits[0];
      }
      if (idx < 0 || touched.has(idx)) { res.missing++; continue; }
      const r = list[idx];
      if (r.cm_src === "manual") {
        if ((r.cm ? 1 : 0) === (p.cm ? 1 : 0)) res.already++; else res.keptManual++;
        continue;
      }
      list[idx] = { ...r, cm: p.cm ? 1 : 0, cm_src: "manual", updated_at: nowIso };
      touched.add(idx);
      res.changed++;
    }
    return res;
  }

  function minutesOfDay(t) {
    const m = /^(\d{2}):(\d{2})/.exec(typeof t === "string" ? t : "");
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  }
  function dayNumber(d) {
    const n = Date.parse(`${typeof d === "string" ? d.slice(0, 10) : ""}T00:00:00Z`);
    return Number.isFinite(n) ? Math.round(n / 86400000) : NaN;
  }

  function startDiffMinutes(a, b) {
    return Math.abs((dayNumber(a.d) * 1440 + minutesOfDay(a.t)) - (dayNumber(b.d) * 1440 + minutesOfDay(b.t)));
  }

  // Labavije uparivanje samo za prijenos Commuting oznaka. FIT iz bulk uvoza ima ukupno
  // vrijeme, a Garmin API vrijeme kretanja, pa se na gradskoj vožnji sa semaforima trajanje
  // razlikuje i 40 %; početak zna kasniti nekoliko minuta. Zato: pomak u punim satima
  // +-5 min, udaljenost 5 % (min 0,3 km), trajanje se ne gleda. Dira se samo oznaka.
  function isSameCommuteRide(a, b) {
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (a.c === "planned" || b.c === "planned") return false;
    const dayA = dayNumber(a.d), dayB = dayNumber(b.d);
    const minA = minutesOfDay(a.t), minB = minutesOfDay(b.t);
    if (!Number.isFinite(dayA) || !Number.isFinite(dayB) || !Number.isFinite(minA) || !Number.isFinite(minB)) return false;
    const diff = Math.abs((dayA * 1440 + minA) - (dayB * 1440 + minB));
    if (diff > 14 * 60 + 5) return false;
    const offHour = diff % 60;
    if (Math.min(offHour, 60 - offHour) > 5) return false;
    const kmA = Number(a.km), kmB = Number(b.km);
    if (!Number.isFinite(kmA) || !Number.isFinite(kmB) || kmA <= 0 || kmB <= 0) return false;
    return Math.abs(kmA - kmB) <= Math.max(0.3, 0.05 * Math.max(kmA, kmB));
  }

  // Ista aktivnost iz dva izvora (Garmin API na serveru i FIT iz bulk uvoza) nema isti ID
  // ni iste brojke do decimale. Uspoređujemo početak (dopušten pomak vremenske zone u punim
  // satima, +-2 min), udaljenost (3 %, min 0,2 km) i trajanje (5 %, min 120 s) ako ga obje imaju.
  function isSameActivity(a, b) {
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    if (a.c === "planned" || b.c === "planned") {
      if (a.c !== "planned" || b.c !== "planned") return false;
      if (typeof a.p === "string" && a.p && a.p === b.p) return true;
      const na = String(a.n || "").trim().toLowerCase();
      const nb = String(b.n || "").trim().toLowerCase();
      const kmA = Number(a.km), kmB = Number(b.km);
      return Boolean(na && na === nb && Number.isFinite(kmA) && Number.isFinite(kmB) && Math.abs(kmA - kmB) <= Math.max(0.2, 0.03 * Math.max(kmA, kmB)));
    }
    const dayA = dayNumber(a.d), dayB = dayNumber(b.d);
    const minA = minutesOfDay(a.t), minB = minutesOfDay(b.t);
    if (!Number.isFinite(dayA) || !Number.isFinite(dayB) || !Number.isFinite(minA) || !Number.isFinite(minB)) return false;
    const diff = Math.abs((dayA * 1440 + minA) - (dayB * 1440 + minB));
    if (diff > 14 * 60 + 2) return false;
    const offHour = diff % 60;
    if (Math.min(offHour, 60 - offHour) > 2) return false;
    const kmA = Number(a.km), kmB = Number(b.km);
    if (!Number.isFinite(kmA) || !Number.isFinite(kmB)) return false;
    if (Math.abs(kmA - kmB) > Math.max(0.2, 0.03 * Math.max(kmA, kmB))) return false;
    const durA = Number(a.dur), durB = Number(b.dur);
    if (durA > 0 && durB > 0 && Math.abs(durA - durB) > Math.max(120, 0.05 * Math.max(durA, durB))) return false;
    return true;
  }

  /**
   * Odvaja nove aktivnosti iz inboxa od onih koje već postoje (isti ID, ista aktivnost
   * iz drugog izvora ili ID obrisan na ovom računu). Postojeće rute se nikad ne mijenjaju.
   */
  function splitInboxItems(inboxItems, existingItems) {
    const existing = (existingItems || []).filter((x) => x && typeof x === "object");
    const ids = new Set(existing.map((x) => String(x.id || "")).filter(Boolean));
    const existingPlanned = [];
    const byDay = new Map();
    for (const x of existing) {
      if (x.deleted) continue;
      if (x.c === "planned") { existingPlanned.push(x); continue; }
      const k = dayNumber(x.d);
      if (!Number.isFinite(k)) continue;
      if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push(x);
    }
    const fresh = [];
    let duplicates = 0;
    for (const raw of (inboxItems || [])) {
      if (!raw || typeof raw !== "object") continue;
      const id = String(raw.id || "").slice(0, 80);
      if (!id || ids.has(id)) { duplicates++; continue; }
      if (raw.c === "planned") {
        if (existingPlanned.some((x) => isSameActivity(raw, x))) { duplicates++; continue; }
        ids.add(id);
        existingPlanned.push(raw);
        fresh.push(raw);
        continue;
      }
      const k = dayNumber(raw.d);
      let dup = false;
      for (const dk of [k - 1, k, k + 1]) {
        for (const x of (byDay.get(dk) || [])) {
          if (isSameActivity(raw, x)) { dup = true; break; }
        }
        if (dup) break;
      }
      if (dup) { duplicates++; continue; }
      ids.add(id);
      if (Number.isFinite(k)) {
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k).push(raw);
      }
      fresh.push(raw);
    }
    return { fresh, duplicates };
  }

  function codedError(code, msg) {
    const e = new Error(msg || code);
    e.code = code;
    return e;
  }

  /**
   * Token sesija nad Google Identity Services (GIS) token klijentom.
   * Token živi samo u ovoj closure; nema storagea.
   */
  function createTokenSession({ gis, clientId, now }) {
    const clock = typeof now === "function" ? now : () => Date.now();
    let token = null;
    let expiresAt = 0;
    let reauth = false;
    let inflight = null;
    let pending = null;
    let client = null;

    function settle(fn) {
      const p = pending;
      pending = null;
      inflight = null;
      if (p) fn(p);
    }

    function getClient() {
      if (client) return client;
      client = gis.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPE,
        callback: (resp) => {
          if (resp && resp.access_token) {
            token = resp.access_token;
            const ttl = Number(resp.expires_in) > 0 ? Number(resp.expires_in) : 3600;
            expiresAt = clock() + ttl * 1000;
            reauth = false;
            settle((p) => p.resolve(token));
            return;
          }
          settle((p) => {
            if (!p.interactive) { reauth = true; p.reject(codedError("reauth_required", L("Prijavi se ponovno.", "Sign in again."))); }
            else p.reject(codedError((resp && resp.error) || "auth_failed", L("Prijava nije uspjela.", "Sign-in failed.")));
          });
        },
        error_callback: (err) => {
          const type = (err && err.type) || "auth_failed";
          settle((p) => {
            if (!p.interactive) { reauth = true; p.reject(codedError("reauth_required", L("Prijavi se ponovno.", "Sign in again."))); }
            else p.reject(codedError(type, type === "popup_closed" ? L("Prozor za prijavu je zatvoren.", "The sign-in window was closed.") : L("Prijava nije uspjela.", "Sign-in failed.")));
          });
        }
      });
      return client;
    }

    function valid() {
      return !!token && clock() < expiresAt - EXPIRY_SKEW_MS;
    }

    function ensureToken({ interactive } = {}) {
      if (valid()) return Promise.resolve(token);
      if (!interactive && reauth) return Promise.reject(codedError("reauth_required", L("Prijavi se ponovno.", "Sign in again.")));
      if (inflight) return inflight;
      token = null;
      inflight = new Promise((resolve, reject) => {
        pending = { resolve, reject, interactive: !!interactive };
        try {
          getClient().requestAccessToken({ prompt: "" });
        } catch (e) {
          settle((p) => p.reject(codedError("auth_failed", e && e.message)));
        }
      });
      return inflight;
    }

    function invalidate() {
      token = null;
      expiresAt = 0;
    }

    function revoke() {
      const old = token;
      invalidate();
      reauth = false;
      if (!old) return Promise.resolve();
      return new Promise((resolve) => {
        let done = false;
        const fin = () => { if (!done) { done = true; resolve(); } };
        try { gis.accounts.oauth2.revoke(old, fin); } catch (_) { fin(); }
        setTimeout(fin, 4000);
      });
    }

    return {
      ensureToken,
      invalidate,
      revoke,
      hasToken: () => valid(),
      peekToken: () => (valid() ? token : null),
      needsReauth: () => reauth
    };
  }

  root.MojeRuteCloud = {
    SCOPE,
    MAX_VAULT_BYTES,
    MAX_VAULT_ITEMS,
    getEmbeddedClientId,
    isValidClientId,
    decideAccountBinding,
    createOwnerStore,
    fetchDriveAccount,
    parseVaultPayload,
    INBOX_PREFIX,
    MAX_INBOX_FILES,
    isInboxName,
    parseInboxPayload,
    isSameActivity,
    isSameCommuteRide,
    splitInboxItems,
    PATCH_PREFIX,
    isPatchName,
    parseCommutePatchPayload,
    applyCommutePatches,
    createTokenSession
  };
})(typeof window !== "undefined" ? window : globalThis);
