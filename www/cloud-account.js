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
    if (!PERMISSION_ID_RE.test(pid)) throw new Error("Neispravan odgovor Google računa.");
    const name = u && typeof u.displayName === "string" ? u.displayName.slice(0, 80) : "";
    return { permissionId: pid, displayName: name };
  }

  function parseVaultPayload(text) {
    const s = typeof text === "string" ? text : "";
    if (s.length > MAX_VAULT_BYTES) throw new Error("Drive vault je prevelik.");
    let j;
    try { j = JSON.parse(s); } catch (_) { throw new Error("Drive vault nije ispravan JSON."); }
    if (!j || typeof j !== "object" || Array.isArray(j) || !Array.isArray(j.tracks)) {
      throw new Error("Drive vault ne odgovara shemi.");
    }
    return j.tracks.filter((x) => x && typeof x === "object" && !Array.isArray(x)).slice(0, MAX_VAULT_ITEMS);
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
            if (!p.interactive) { reauth = true; p.reject(codedError("reauth_required", "Prijavi se ponovno.")); }
            else p.reject(codedError((resp && resp.error) || "auth_failed", "Prijava nije uspjela."));
          });
        },
        error_callback: (err) => {
          const type = (err && err.type) || "auth_failed";
          settle((p) => {
            if (!p.interactive) { reauth = true; p.reject(codedError("reauth_required", "Prijavi se ponovno.")); }
            else p.reject(codedError(type, type === "popup_closed" ? "Prozor za prijavu je zatvoren." : "Prijava nije uspjela."));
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
      if (!interactive && reauth) return Promise.reject(codedError("reauth_required", "Prijavi se ponovno."));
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
    createTokenSession
  };
})(typeof window !== "undefined" ? window : globalThis);
