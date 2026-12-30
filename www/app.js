    if (APP_LOAD_FAILED) throw new Error("Dio aplikacije nije učitan; pokretanje je zaustavljeno.");
    APP_STARTED = true;
    // Google prijava (cloud korisnici). Logika tokena i vezanja računa je u cloud-account.js.
    const GoogleDriveSync = (() => {
      const CLIENT_KEY = "moje_rute_gdrive_client_id_v1";
      const ONBOARD_KEY = "moje_rute_cloud_onboarded_v1";
      const VAULT_NAME = "moje_rute_vault_v1.json";
      const Cloud = window.MojeRuteCloud;
      const owner = Cloud.createOwnerStore(localStorage);
      let session = null;
      let sessionCid = "";
      let account = null; // { permissionId, displayName } samo u memoriji
      let fileId = null;
      let syncing = false;
      const LAST_SYNC_KEY = "moje_rute_cloud_last_sync_v1";
      let lastSyncAt = 0;
      try { lastSyncAt = Number(localStorage.getItem(LAST_SYNC_KEY) || 0) || 0; } catch (_) {}
      let gsiPromise = null;

      function embeddedClientId() {
        return Cloud.getEmbeddedClientId(window.MOJE_RUTE_CLOUD_CONFIG);
      }
      function getClientId() {
        const preset = embeddedClientId();
        if (preset) return preset;
        try { return (localStorage.getItem(CLIENT_KEY) || "").trim(); } catch (_) { return ""; }
      }
      function gisReady() {
        return !!(window.google && window.google.accounts && window.google.accounts.oauth2);
      }
      function loadGsi() {
        if (gisReady()) return Promise.resolve();
        if (gsiPromise) return gsiPromise;
        gsiPromise = new Promise((resolve, reject) => {
          const s = document.createElement("script");
          s.src = "https://accounts.google.com/gsi/client";
          s.async = true;
          s.onload = () => resolve();
          s.onerror = () => { gsiPromise = null; reject(new Error(tr("Ne mogu se spojiti na Google. Provjeri internetsku vezu.", "Cannot connect to Google. Check your internet connection."))); };
          document.head.appendChild(s);
        });
        return gsiPromise;
      }
      function getSession() {
        const cid = getClientId();
        if (!session || sessionCid !== cid) {
          session = Cloud.createTokenSession({ gis: window.google, clientId: cid });
          sessionCid = cid;
        }
        return session;
      }
      // Fetch prema Googleu s tokenom iz memorije; na 401 jedna tiha obnova i ponovni pokušaj.
      async function gfetch(url, opts = {}) {
        const s = getSession();
        let tok = await s.ensureToken({ interactive: false });
        const run = (t) => fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${t}` } });
        let r = await run(tok);
        if (r.status === 401) {
          s.invalidate();
          tok = await s.ensureToken({ interactive: false });
          r = await run(tok);
        }
        return r;
      }

      function askChoice(title, text, choices) {
        const dlg = document.getElementById("cloudDialog");
        if (!dlg || typeof dlg.showModal !== "function") {
          return Promise.resolve(confirm(`${title}\n\n${text}`) ? choices[0].value : choices[choices.length - 1].value);
        }
        document.getElementById("cloudDialogTitle").textContent = title;
        document.getElementById("cloudDialogText").textContent = text;
        const row = document.getElementById("cloudDialogActions");
        row.replaceChildren();
        return new Promise((resolve) => {
          const cancelValue = choices[choices.length - 1].value;
          const done = (v) => { dlg.onclose = null; if (dlg.open) dlg.close(); resolve(v); };
          for (const ch of choices) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = ch.primary ? "pill-btn brand" : "mini-btn";
            if (ch.danger) b.style.color = "var(--m-hr)";
            b.textContent = ch.label;
            b.onclick = () => done(ch.value);
            row.appendChild(b);
          }
          dlg.onclose = () => resolve(cancelValue);
          dlg.showModal();
        });
      }

      async function wipeLocalRoutes() {
        await MojeRuteDB.clearAll();
        saveDriveTombstones([]);
        clearLocalPrivacySettings();
        await refreshFromLocalDb(null);
        if (typeof renderPrivacyModal === "function") renderPrivacyModal();
      }

      // Lokalne rute se nikad ne spajaju s Driveom drugog računa bez izričite potvrde.
      async function ensureBoundAccount() {
        if (!account) account = await Cloud.fetchDriveAccount(await getSession().ensureToken({ interactive: false }), (u, o) => gfetch(u, o));
        const pid = account.permissionId;
        const stored = owner.get();
        const ownLocalCount = LOCAL_ROUTES.filter(r => !isSampleRoute(r)).length;
        const decision = Cloud.decideAccountBinding({ storedOwner: stored, currentOwner: pid, localCount: ownLocalCount });
        if (decision === "proceed") {
          if (stored !== pid) { saveDriveTombstones([]); owner.set(pid); }
          return true;
        }
        if (decision === "foreign") {
          const v = await askChoice(
            tr("Na ovom uređaju su rute drugog Google računa", "This device has routes of another Google account"),
            tr(`U ovom pregledniku je ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} koje pripadaju drugom Google računu. One se neće spremiti na tvoj račun. Ako su tvoje i želiš ih sačuvati, odustani, prijavi se onim računom ili ih prvo izvezi.`, `This browser has ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} that belong to another Google account. They will not be saved to your account. If they are yours and you want to keep them, cancel, sign in with that account or export them first.`),
            [{ label: tr("Obriši ih s uređaja i nastavi", "Delete them from this device and continue"), value: "wipe", danger: true }, { label: tr("Odustani", "Cancel"), value: "cancel", primary: true }]
          );
          if (v !== "wipe") { await signOut({ ask: false }); return false; }
          await wipeLocalRoutes();
          owner.set(pid);
          return true;
        }
        if (decision === "claim") {
          const v = await askChoice(
            tr("Spremiti postojeće rute na ovaj račun?", "Save existing routes to this account?"),
            tr(`U ovom pregledniku je ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} spremljenih bez prijave. Želiš li ih spremiti na svoj Google Drive i vidjeti ih i na drugim uređajima?`, `This browser has ${ownLocalCount} ${fmtRuteWord(ownLocalCount)} saved without signing in. Save them to your Google Drive and see them on your other devices too?`),
            [{ label: tr("Spremi postojeće rute na ovaj račun", "Save existing routes to this account"), value: "claim", primary: true }, { label: tr("Odustani od prijave", "Cancel sign-in"), value: "cancel" }]
          );
          if (v !== "claim") { await signOut({ ask: false }); return false; }
          owner.set(pid);
          return true;
        }
        throw new Error(tr("Ne mogu provjeriti Google račun.", "Cannot verify the Google account."));
      }

      async function findVaultFileId() {
        const q = encodeURIComponent(`name='${VAULT_NAME}' and trashed=false`);
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)&pageSize=1`);
        if (!r.ok) throw new Error(tr(`Drive pretraga HTTP ${r.status}`, `Drive search HTTP ${r.status}`));
        const j = await r.json();
        return (j.files && j.files[0]) ? j.files[0].id : null;
      }
      async function pullRemoteVault() {
        fileId = await findVaultFileId();
        if (!fileId) return [];
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
        // Neuspjelo čitanje NIJE prazan vault: inače bi push prepisao Drive.
        if (!r.ok) throw new Error(tr(`Drive čitanje HTTP ${r.status}`, `Drive read HTTP ${r.status}`));
        return Cloud.parseVaultPayload(await r.text());
      }
      // Garmin most: vlastiti poslužitelj ostavlja nove aktivnosti u moje_rute_inbox_*.json.
      // Inbox je nepovjerljiv ulaz (ista sanitizacija i privacy zone kao JSON uvoz).
      async function pullGarminInbox() {
        const q = encodeURIComponent(`name contains '${Cloud.INBOX_PREFIX}' and trashed=false`);
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=createdTime&fields=files(id,name,size)&pageSize=${Cloud.MAX_INBOX_FILES}`);
        if (!r.ok) throw new Error(`Drive inbox HTTP ${r.status}`);
        const j = await r.json();
        const files = (Array.isArray(j.files) ? j.files : []).filter(f => f && typeof f.id === "string" && Cloud.isInboxName(f.name));
        const done = [];
        const items = [];
        for (const f of files) {
          if (Number(f.size) > 5 * 1024 * 1024) continue;
          const fr = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`);
          if (!fr.ok) continue;
          try {
            items.push(...Cloud.parseInboxPayload(await fr.text()));
            done.push(f.id);
          } catch (_) { /* neispravan inbox ostaje na Driveu, ne briše se */ }
        }
        const zones = getEffectiveBrowserPrivacyZones();
        const nowIso = new Date().toISOString();
        const clean = [];
        for (const raw of items) {
          if (raw.p === undefined || raw.p === null) continue;
          // Planirane rute iz mosta ostaju planirane (inače postaju današnja "vožnja" s 0 s).
          const san = sanitizeImportedTrack({ ...raw, src: raw.src || "Garmin Connect" }, raw.c === "planned" ? "planned" : "completed");
          if (!san) continue;
          if (zones.length && san.p) san.p = trimPolylineWithZones(san.p, zones);
          san.updated_at = nowIso;
          clean.push(san);
        }
        return { fileIds: done, items: clean };
      }
      // Jednokratni prijenos Commuting oznaka s vlastitog poslužitelja (moje_rute_patch_*.json).
      async function pullCommutePatches() {
        const q = encodeURIComponent(`name contains '${Cloud.PATCH_PREFIX}' and trashed=false`);
        const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=createdTime&fields=files(id,name,size)&pageSize=${Cloud.MAX_INBOX_FILES}`);
        if (!r.ok) throw new Error(`Drive patch HTTP ${r.status}`);
        const j = await r.json();
        const files = (Array.isArray(j.files) ? j.files : []).filter(f => f && typeof f.id === "string" && Cloud.isPatchName(f.name));
        const done = [];
        const items = [];
        for (const f of files) {
          if (Number(f.size) > 5 * 1024 * 1024) continue;
          const fr = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}?alt=media`);
          if (!fr.ok) continue;
          try {
            items.push(...Cloud.parseCommutePatchPayload(await fr.text()));
            done.push(f.id);
          } catch (_) { /* neispravan prijenos ostaje na Driveu */ }
        }
        return { fileIds: done, items };
      }
      async function deleteGarminInbox(fileIds) {
        for (const id of fileIds) {
          try { await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, { method: "DELETE" }); } catch (_) {}
        }
      }
      async function pullAndMerge(pushAfter = false) {
        if (!session || DEMO_ONLY) return;
        syncing = true; renderUi();
        try {
          if (!(await ensureBoundAccount())) return;
          const remoteItems = await pullRemoteVault();
          let inbox = { fileIds: [], items: [] };
          try { inbox = await pullGarminInbox(); } catch (e) { console.warn("Garmin inbox:", e && e.message); }
          let cmPatch = { fileIds: [], items: [] };
          try { cmPatch = await pullCommutePatches(); } catch (e) { console.warn("Commuting prijenos:", e && e.message); }
          const tombsBefore = loadDriveTombstones();
          const ownLocalRoutes = LOCAL_ROUTES.filter(r => !isSampleRoute(r));
          const inboxSplit = Cloud.splitInboxItems(inbox.items, [...remoteItems, ...ownLocalRoutes, ...tombsBefore]);
          const state = mergeRouteVaultState([...ownLocalRoutes, ...inboxSplit.fresh], remoteItems, tombsBefore);
          // Oznake se primjenjuju na već spojeno stanje, pa nepushana lokalna ručna oznaka ostaje.
          let cmRes = null;
          if (cmPatch.items.length) {
            cmRes = Cloud.applyCommutePatches(state.activeRoutes, cmPatch.items, new Date().toISOString());
            state.activeRoutes = cmRes.routes;
            state.vaultItems = [...cmRes.routes, ...state.tombstones];
          }
          saveDriveTombstones(state.tombstones);
          for (const tb of state.tombstones) {
            await MojeRuteDB.remove(tb.id);
          }
          if (state.activeRoutes.length) {
            await MojeRuteDB.putMany(state.activeRoutes);
          }
          await refreshFromLocalDb(null);
          if (state.activeRoutes.length > 0) maybeAutoHideDemoRoutes();
          const needsPush = (pushAfter || (cmRes && cmRes.changed > 0) || state.vaultItems.length > remoteItems.length || (!fileId && state.vaultItems.length > 0));
          let pushed = false;
          if (needsPush && canPushRouteVault(state.vaultItems, remoteItems) && state.vaultItems.length > 0) {
            await pushRoutes(state.vaultItems, remoteItems);
            pushed = true;
          }
          // Inbox se briše tek kad su nove aktivnosti sigurno u vaultu (ili ih nije ni bilo).
          if (inbox.fileIds.length && (pushed || inboxSplit.fresh.length === 0)) {
            await deleteGarminInbox(inbox.fileIds);
          }
          if (cmPatch.fileIds.length && (pushed || !cmRes || cmRes.changed === 0)) {
            await deleteGarminInbox(cmPatch.fileIds);
          }
          lastSyncAt = Date.now();
          try { localStorage.setItem(LAST_SYNC_KEY, String(lastSyncAt)); } catch (_) {}
          const compCnt = state.activeRoutes.filter(r => r && r.c !== "planned").length;
          const planCnt = state.activeRoutes.length - compCnt;
          const cntTxt = planCnt > 0 ? `${compCnt} + ${planCnt} ${tr("plan.", "planned")}` : `${compCnt}`;
          if (cmRes && (pushed || cmRes.changed === 0)) {
            showSyncToast(tr(`Commuting oznake s poslužitelja: ${cmRes.changed} preneseno, ${cmRes.already} već označeno, ${cmRes.keptManual} ručno odznačeno u cloudu (ostaje), ${cmRes.missing + cmRes.ambiguous} bez para.`, `Commute tags from server: ${cmRes.changed} transferred, ${cmRes.already} already tagged, ${cmRes.keptManual} untagged manually in the cloud (kept), ${cmRes.missing + cmRes.ambiguous} unmatched.`), "ok");
          } else if (pushed && inboxSplit.fresh.length) {
            const n = inboxSplit.fresh.length;
            showSyncToast(tr(`Nove aktivnosti iz Garmina: ${n}. Rute su spremljene na tvoj Google Drive (${cntTxt}).`, `New Garmin activities: ${n}. Routes saved to your Google Drive (${cntTxt}).`), "ok");
          } else {
            showSyncToast(tr(`Rute su spremljene na tvoj Google Drive (${cntTxt}).`, `Routes saved to your Google Drive (${cntTxt}).`), "ok");
          }
        } finally {
          syncing = false; renderUi();
        }
      }
      async function pushRoutes(vaultItems, remoteItems = []) {
        if (!session) return;
        if (!canPushRouteVault(vaultItems, remoteItems)) {
          throw new Error(tr("Drive sigurnosna blokada: sprječeno prepisivanje većeg Drive vaulta praznom ili manjom listom.", "Drive safety block: a larger Drive vault was not overwritten with an empty or smaller list."));
        }
        if (!fileId) fileId = await findVaultFileId();
        const boundary = "mr_drive_" + Math.random().toString(36).slice(2);
        const meta = fileId ? { name: VAULT_NAME } : { name: VAULT_NAME, parents: ["appDataFolder"] };
        const payload = JSON.stringify({ version: 2, updated_at: new Date().toISOString(), tracks: vaultItems || [] });
        if (payload.length > 29 * 1024 * 1024) {
          throw new Error(tr("Google Drive vault prelazi 29 MB. Ukloni dio starih ruta ili koristi self-hosted.", "Google Drive vault exceeds 29 MB. Remove some old routes or use self-hosted."));
        }
        let j = null;
        if (payload.length > 5 * 1024 * 1024) {
          const payloadBytes = new TextEncoder().encode(payload).byteLength;
          const initUrl = fileId
            ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=resumable`
            : `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable`;
          const initResp = await gfetch(initUrl, {
            method: fileId ? "PATCH" : "POST",
            headers: {
              "Content-Type": "application/json; charset=UTF-8",
              "X-Upload-Content-Type": "application/json",
              "X-Upload-Content-Length": String(payloadBytes)
            },
            body: JSON.stringify(meta)
          });
          if (!initResp.ok) throw new Error(`Drive upload init HTTP ${initResp.status}`);
          const uploadUri = initResp.headers.get("Location");
          if (!uploadUri) throw new Error(tr("Drive resumable upload bez Location zaglavlja.", "Drive resumable upload is missing the Location header."));
          const putResp = await gfetch(uploadUri, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: payload
          });
          if (!putResp.ok) throw new Error(`Drive upload HTTP ${putResp.status}`);
          j = await putResp.json();
        } else {
          const body =
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
            `--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
          const url = fileId
            ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart`
            : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
          const r = await gfetch(url, {
            method: fileId ? "PATCH" : "POST",
            headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
            body
          });
          if (!r.ok) throw new Error(`Drive upload HTTP ${r.status}`);
          j = await r.json();
        }
        if (j && j.id) fileId = j.id;
      }
      // Pravo na brisanje: briše SVE datoteke aplikacije u skrivenoj Drive mapi.
      async function deleteAllDriveData() {
        if (!session) return;
        const v = await askChoice(
          tr("Obrisati sve rute s Google Drivea?", "Delete all routes from Google Drive?"),
          tr("Trajno brišemo sve tvoje rute s Google Drivea. Rute u ovom pregledniku ostaju dok ih sam ne obrišeš.", "All your routes on Google Drive will be permanently deleted. Routes in this browser remain until you delete them."),
          [{ label: tr("Obriši sve rute s Drivea", "Delete all from Drive"), value: "delete", danger: true }, { label: tr("Odustani", "Cancel"), value: "cancel", primary: true }]
        );
        if (v !== "delete") return;
        syncing = true; renderUi();
        try {
          let pageToken = "";
          let n = 0;
          do {
            const pt = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
            const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=nextPageToken,files(id)&pageSize=100${pt}`);
            if (!r.ok) throw new Error(tr(`Drive popis HTTP ${r.status}`, `Drive list HTTP ${r.status}`));
            const j = await r.json();
            for (const f of (j.files || [])) {
              const d = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}`, { method: "DELETE" });
              if (!d.ok && d.status !== 404) throw new Error(tr(`Drive brisanje HTTP ${d.status}`, `Drive delete HTTP ${d.status}`));
              n++;
            }
            pageToken = j.nextPageToken || "";
          } while (pageToken);
          fileId = null;
          saveDriveTombstones([]);
          showSyncToast(n ? tr("Sve rute su obrisane s Google Drivea.", "All routes deleted from Google Drive.") : tr("Na Google Driveu nije bilo ruta.", "No routes found on Google Drive."), "ok");
        } finally {
          syncing = false; renderUi();
        }
      }
      async function signIn() {
        if (DEMO_ONLY) { showDemoOnlyNotice(); return; }
        const cid = getClientId();
        if (!cid) {
          const panel = document.getElementById("gdriveCfgPanel");
          if (panel) panel.style.display = "flex";
          showSyncToast(tr("Google prijava nije postavljena na ovoj instalaciji.", "Google sign-in is not configured on this installation."), "err");
          return;
        }
        // Popup mora krenuti iz klika: GIS čekamo samo ako još nije učitan.
        if (!gisReady()) await loadGsi();
        try {
          await getSession().ensureToken({ interactive: true });
        } catch (e) {
          if (e && e.code === "popup_closed") return;
          throw new Error(tr("Prijava s Googleom nije uspjela. Pokušaj ponovno.", "Google sign-in failed. Please try again."));
        } finally {
          renderUi();
        }
        try { localStorage.setItem(ONBOARD_KEY, "1"); } catch (_) {}
        hideOnboarding();
        try { await pullAndMerge(); } catch (e) { showSyncToast(`${tr("Drive greška:", "Drive error:")} ${e.message}`, "err"); }
      }
      async function signOut({ ask = true } = {}) {
        const s = session;
        account = null; fileId = null; lastSyncAt = 0;
        try { localStorage.removeItem(LAST_SYNC_KEY); } catch (_) {}
        if (s) await s.revoke();
        renderUi();
        if (!ask) return;
        const v = await askChoice(
          tr("Odjavljen si", "Signed out"),
          tr("Pristup tvom Google Driveu je opozvan. Želiš li obrisati i rute s ovog uređaja? Preporučeno na dijeljenom ili tuđem računalu. Rute na Google Driveu ostaju.", "Access to your Google Drive has been revoked. Delete routes from this device too? Recommended on shared computers. Routes on Google Drive remain."),
          [{ label: tr("Obriši rute s ovog uređaja", "Delete from this device"), value: "wipe", danger: true }, { label: tr("Zadrži ih", "Keep them"), value: "keep", primary: true }]
        );
        if (v === "wipe") {
          await wipeLocalRoutes();
          owner.clear();
        }
      }
      function agoText(ms) {
        const min = Math.round((Date.now() - ms) / 60000);
        if (min < 1) return tr("upravo", "just now");
        if (min < 60) return tr(`prije ${min} min`, `${min}m ago`);
        const hrs = Math.round(min / 60);
        if (hrs < 48) return tr(`prije ${hrs} h`, `${hrs}h ago`);
        const days = Math.round(hrs / 24);
        return tr(`prije ${days} d`, `${days}d ago`);
      }
      function isSignedIn() {
        return !!(session && account && !session.needsReauth());
      }
      function hideOnboarding() {
        const ob = document.getElementById("cloudOnboarding");
        if (ob && ob.open) ob.close();
      }
      function maybeShowOnboarding() {
        if (DEMO_ONLY) return;
        if (!embeddedClientId() || isSignedIn() || owner.get()) return;
        if (HAS_LIVE && !WANT_DEMO && !WANT_APP) return;
        try { if (!WANT_APP && localStorage.getItem(ONBOARD_KEY)) return; } catch (_) { return; }
        if (WANT_APP) {
          try { if (localStorage.getItem(ONBOARD_KEY)) return; } catch (_) { return; }
        }
        const ob = document.getElementById("cloudOnboarding");
        if (!ob || typeof ob.showModal !== "function") return;
        document.getElementById("cloudOnboardSignInBtn").onclick = () => signIn().catch(e => showSyncToast(e.message, "err"));
        document.getElementById("cloudOnboardLocalBtn").onclick = () => {
          try { localStorage.setItem(ONBOARD_KEY, "1"); } catch (_) {}
          hideOnboarding();
        };
        ob.showModal();
      }
      function renderUi() {
        const box = document.getElementById("gdriveBox");
        if (!box) return;
        // Demo prikaz se nikad ne spaja na Google Drive.
        box.style.display = (!HAS_LIVE && !DEMO_ONLY) ? "flex" : "none";
        const st = document.getElementById("gdriveStatus");
        const who = document.getElementById("gdriveAccount");
        const inBtn = document.getElementById("gdriveSignInBtn");
        const inLbl = document.getElementById("gdriveSignInLabel");
        const actRow = document.getElementById("gdriveActionsRow");
        const cfgToggle = document.getElementById("gdriveCfgToggle");
        const cid = getClientId();
        const signed = isSignedIn();
        if (signed) sendAppMetric("app_drive_connected");
        const reauth = !!(session && session.needsReauth());
        if (cid && !gisReady()) loadGsi().catch(() => {});
        const hasBoundOwner = Boolean(owner.get());
        let status = tr("Samo na ovom uređaju", "Only on this device");
        if (syncing) status = tr("Sinkroniziram…", "Syncing…");
        else if (reauth) status = tr("Prijavi se ponovno", "Sign in again");
        else if (signed) status = lastSyncAt ? `${tr("Sinkronizirano", "Synced")} ${agoText(lastSyncAt)}` : tr("Prijavljen", "Signed in");
        else if (hasBoundOwner) status = lastSyncAt ? `${tr("Google Drive povezan · zadnji sync", "Google Drive linked · last synced")} ${agoText(lastSyncAt)}` : tr("Google Drive povezan (lokalni prikaz)", "Google Drive linked (local view)");
        else if (!cid) status = tr("Prijava nije postavljena", "Sign-in not configured");
        if (st) st.textContent = status;
        if (who) {
          who.textContent = signed && account.displayName ? account.displayName : "";
          who.style.display = signed && account.displayName ? "block" : "none";
        }
        const linkedOffline = !reauth && hasBoundOwner && !signed;
        if (inLbl) inLbl.textContent = reauth ? tr("Prijavi se ponovno", "Sign in again") : (hasBoundOwner ? tr("Sinkroniziraj s Driveom", "Sync with Drive") : tr("Prijavi se s Googleom", "Sign in with Google"));
        if (inBtn) {
          inBtn.style.display = signed ? "none" : "inline-flex";
          inBtn.className = linkedOffline ? "mini-btn" : "gdrive-btn";
          const gSvg = inBtn.querySelector("svg");
          if (gSvg) gSvg.style.display = linkedOffline ? "none" : "";
        }
        if (actRow) actRow.style.display = signed ? "flex" : "none";
        if (cfgToggle) cfgToggle.style.display = (embeddedClientId() || signed) ? "none" : "block";
      }
      return {
        isSignedIn,
        syncNow: () => pullAndMerge(false),
        syncAfterChange: () => pullAndMerge(true),
        deleteAllDriveData,
        signIn, signOut, renderUi, maybeShowOnboarding,
        hasEmbeddedClientId: () => !!embeddedClientId(),
        saveClientId(val) {
          const v = String(val || "").trim();
          if (v && !Cloud.isValidClientId(v)) return false;
          try { localStorage.setItem(CLIENT_KEY, v); } catch (_) {}
          renderUi();
          return true;
        },
        getClientId
      };
    })();

    async function syncCloudIfSignedIn() {
      if (!GoogleDriveSync.isSignedIn()) return;
      try { await GoogleDriveSync.syncAfterChange(); }
      catch (e) { showSyncToast(`${tr("Drive sync greška:", "Drive sync error:")} ${e.message}`, "err"); }
    }

    document.getElementById("gdriveSignInBtn").onclick = () => GoogleDriveSync.signIn().catch(e => showSyncToast(e.message, "err"));
    document.getElementById("gdriveSyncNowBtn").onclick = () => GoogleDriveSync.syncNow().catch(e => showSyncToast(e.message, "err"));
    document.getElementById("gdriveSignOutBtn").onclick = () => GoogleDriveSync.signOut().catch(e => showSyncToast(e.message, "err"));
    const gdriveDelVaultBtn = document.getElementById("gdriveDeleteVaultBtn");
    if (gdriveDelVaultBtn) gdriveDelVaultBtn.onclick = () => GoogleDriveSync.deleteAllDriveData().catch(e => showSyncToast(e.message, "err"));
    document.getElementById("gdriveCfgToggle").onclick = () => {
      const p = document.getElementById("gdriveCfgPanel");
      const inp = document.getElementById("gdriveClientIdInp");
      if (inp) inp.value = GoogleDriveSync.getClientId();
      if (p) p.style.display = p.style.display === "flex" ? "none" : "flex";
    };
    document.getElementById("gdriveSaveClientIdBtn").onclick = () => {
      const inp = document.getElementById("gdriveClientIdInp");
      const p = document.getElementById("gdriveCfgPanel");
      if (!GoogleDriveSync.saveClientId(inp ? inp.value : "")) {
        showSyncToast(tr("Neispravan Client ID (očekuje se ...apps.googleusercontent.com).", "Invalid Client ID (expected ...apps.googleusercontent.com)."), "err");
        return;
      }
      if (p) p.style.display = "none";
      showSyncToast(tr("Google Client ID spremljen u preglednik.", "Google Client ID saved in the browser."), "ok");
    };

    const readZoneLs = (key) => {
      try {
        const raw = localStorage.getItem(key);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
      } catch (_) {
        return [];
      }
    };
    const writeZoneLs = (key, arr) => {
      try { localStorage.setItem(key, JSON.stringify(arr)); } catch (_) {}
      if (typeof renderHomeSourceCard === "function") renderHomeSourceCard();
    };
    function renderPrivacyModal() {
      const pListEl = document.getElementById("privZonesList");
      const cListEl = document.getElementById("commutePlacesList");
      if (!pListEl || !cListEl) return;
      const renderRows = (el, key, emptyTxt) => {
        const items = readZoneLs(key);
        if (!items.length) {
          el.innerHTML = `<div style="font-size:12px;color:var(--muted);">${emptyTxt}</div>`;
          return;
        }
        el.innerHTML = items.map((z, idx) => {
          const nm = z.name ? `${esc(z.name)} · ` : "";
          const lat = Number(z.lat).toFixed(4), lon = Number(z.lon).toFixed(4);
          const rad = Math.max(50, Number(z.radius_m) || 300);
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;font-size:12px;">
            <span>${nm}${lat}, ${lon} · ${rad} m</span>
            <button type="button" class="mini-btn" data-zone-key="${esc(key)}" data-zone-idx="${idx}" style="padding:2px 8px;color:var(--m-hr);">${tr("Ukloni", "Remove")}</button>
          </div>`;
        }).join("");
        el.querySelectorAll("[data-zone-idx]").forEach((btn) => {
          btn.onclick = () => {
            const k = btn.dataset.zoneKey;
            const i = parseInt(btn.dataset.zoneIdx, 10);
            const cur = readZoneLs(k);
            cur.splice(i, 1);
            writeZoneLs(k, cur);
            renderPrivacyModal();
          };
        });
      };
      renderRows(pListEl, "moje_rute_privacy_zones", tr("Nema dodanih privacy zona.", "No privacy zones added."));
      renderRows(cListEl, "moje_rute_commute_places", tr("Nema dodanih mjesta za posao.", "No work places added."));
    }

    const openPrivModalBtn = document.getElementById("openPrivacyModalBtn");
    const privModalEl = document.getElementById("privacyModal");
    if (openPrivModalBtn && privModalEl) {
      openPrivModalBtn.onclick = () => {
        const st = document.getElementById("privModalStatus");
        if (st) st.textContent = "";
        renderPrivacyModal();
        privModalEl.classList.add("open");
      };
      const closePrivBtn = document.getElementById("closePrivacyModalBtn");
      if (closePrivBtn) closePrivBtn.onclick = () => privModalEl.classList.remove("open");
      const centerBtn = document.getElementById("privUseMapCenterBtn");
      if (centerBtn) {
        centerBtn.onclick = () => {
          // Pregled i Karta ruta dijele istu Leaflet kartu.
          const c = map.getCenter();
          const latInp = document.getElementById("privLatInp");
          const lonInp = document.getElementById("privLonInp");
          if (latInp) latInp.value = c.lat.toFixed(5);
          if (lonInp) lonInp.value = c.lng.toFixed(5);
        };
      }
      const addPrivBtn = document.getElementById("privAddBtn");
      if (addPrivBtn) {
        addPrivBtn.onclick = () => {
          const kind = document.getElementById("privKindSel")?.value || "privacy";
          const name = String(document.getElementById("privNameInp")?.value || "").trim().slice(0, 60);
          const lat = parseFloat(document.getElementById("privLatInp")?.value || "");
          const lon = parseFloat(document.getElementById("privLonInp")?.value || "");
          const rad = Math.max(50, Math.min(5000, parseInt(document.getElementById("privRadiusInp")?.value || "300", 10) || 300));
          const st = document.getElementById("privModalStatus");
          if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
            if (st) { st.style.color = "var(--m-hr)"; st.textContent = tr("Unesi ispravnu latitudu i longitudu.", "Enter valid latitude and longitude."); }
            return;
          }
          const key = kind === "commute" ? "moje_rute_commute_places" : "moje_rute_privacy_zones";
          const cur = readZoneLs(key);
          cur.push({ name, lat, lon, radius_m: rad });
          writeZoneLs(key, cur);
          renderPrivacyModal();
          if (st) {
            st.style.color = "var(--m-dist)";
            st.textContent = tr("Lokacija spremljena. Klikni 'Primijeni privacy zone' u Bazi ruta za rezanje postojećih ruta.", "Location saved. Click 'Apply privacy zones' in Route database to trim existing routes.");
          }
        };
      }
    }
    window.addEventListener("storage", (ev) => {
      if (ev && (ev.key === "moje_rute_privacy_zones" || ev.key === "moje_rute_commute_places")) {
        if (typeof renderHomeSourceCard === "function") renderHomeSourceCard();
      }
    });

    const applyPrivBtn = document.getElementById("applyPrivacyLocalBtn");
    if (applyPrivBtn) applyPrivBtn.onclick = () => applyPrivacyZonesToLocalRoutes().catch(e => showSyncToast(e.message, "err"));

    const clearSamplesBtn = document.getElementById("clearSamplesBtn");
    if (clearSamplesBtn) {
      clearSamplesBtn.onclick = async () => {
        const samples = LOCAL_ROUTES.filter(isSampleRoute);
        if (!samples.length) return;
        for (const r of samples) {
          await MojeRuteDB.remove(r.id);
        }
        await refreshFromLocalDb(null);
        showSyncToast(tr(`Uklonjeno oglednih ruta: ${samples.length}. Tvoje rute ostaju netaknute.`, `Removed sample routes: ${samples.length}. Your own routes are untouched.`), "ok");
      };
    }

    document.getElementById("clearLocalBtn").onclick = async () => {
      if (!confirm(tr(`Obrisati svih ${LOCAL_ROUTES.length} lokalno spremljenih ${fmtRuteWord(LOCAL_ROUTES.length)} iz preglednika? (Google Drive backup ostaje netaknut.)`, `Delete all ${LOCAL_ROUTES.length} locally saved ${fmtRuteWord(LOCAL_ROUTES.length)} from browser? (Google Drive backup remains untouched.)`))) return;
      await MojeRuteDB.clearAll();
      try { localStorage.removeItem("moje_rute_commute_places"); } catch (_) {}
      await refreshFromLocalDb(null);
    };
    function showDemoOnlyNotice() {
      const _tr = typeof tr === "function" ? tr : (h) => h;
      showSyncToastHtml(
        `${_tr("Demo prikaz je samo za razgledavanje: ne prikazuje i ne sprema tvoje rute.", "Demo view is for browsing only: it does not show or save your routes.")} <button id="demoOpenAppBtn" type="button" class="mini-btn" style="margin-left:8px;padding:2px 8px;">${_tr("Otvori aplikaciju", "Open app")}</button>`,
        "ok",
        10000
      );
      const b = document.getElementById("demoOpenAppBtn");
      if (b) b.onclick = openOwnWorkspace;
    }
    function openOwnWorkspace() {
      location.href = "?app=1" + (APP_LANG === "en" ? "&lang=en" : "");
    }
    // Bez parametara demo rute vrijede samo dok nema vlastitih (applyMergedTracks); ovdje samo obavijest.
    let demoHiddenNoticeShown = false;
    function maybeAutoHideDemoRoutes() {
      if (DEMO_ONLY || !IS_DEMO_MODE || HAS_LIVE || LOCAL_ROUTES.length === 0 || demoHiddenNoticeShown) return false;
      demoHiddenNoticeShown = true;
      showSyncToast(tr("Demo rute su sakrivene, prikazujemo samo tvoje.", "Demo routes hidden, showing only yours."), "ok");
      return true;
    }

    document.getElementById("toggleDemoHideBtn").onclick = openOwnWorkspace;

    renderCatButtons();
    applyFilters(false);
    setAppView("home");
    if (IS_DEMO_MODE && !hadSavedViewport) {
      const demoBounds = L.latLngBounds([]);
      extendBoundsFast(demoFitTracks(filteredTracks), demoBounds);
      if (demoBounds.isValid()) {
        restoringViewport = true; // demo prikaz se ne sprema kao korisnikov
        try { map.fitBounds(demoBounds, { padding: [36, 36], animate: false }); } finally { restoringViewport = false; }
        const c = map.getCenter();
        savedViewport = { lat: c.lat, lng: c.lng, z: map.getZoom() };
      }
    }
    refreshFromLocalDb().then(() => {
      const retState = reportActivePeriods();
      sendAppMetric(DEMO_ONLY ? "app_session_demo" : "app_session_own", retState);
      if (location.hostname === "mojerute.app" && typeof setInterval === "function") {
        setInterval(() => {
          if (typeof document === "undefined" || document.visibilityState === "visible") {
            reportActivePeriods();
            sendAppMetric("app_heartbeat", DEMO_ONLY ? "demo" : "own", false);
          }
        }, 5 * 60 * 1000);
      }
      const mRow = document.getElementById("metricsOptOutRow");
      const mChk = document.getElementById("metricsOptOutChk");
      if (mRow && mChk && location.hostname === "mojerute.app") {
        mRow.style.display = "block";
        mChk.checked = isAppMetricsOptedOut();
        mChk.onchange = () => {
          try {
            localStorage.setItem("moje_rute_metrics_optout", mChk.checked ? "1" : "0");
            if (mChk.checked) {
              localStorage.removeItem("moje_rute_last_visit");
            }
          } catch (_) {}
        };
      }
      const isStaticHosted = isStaticHostedRuntime();
      GoogleDriveSync.maybeShowOnboarding();
      consumeSharedFiles().catch(() => {});
      if (isStaticHosted || DEMO_ONLY) {
        serverApiAvailable = false;
        document.getElementById("syncLatestBtn").style.display = "none";
        renderHomeSourceCard();
        return;
      }
      const tokHealth = getStoredApiToken();
      const healthHeaders = tokHealth ? { "X-API-Token": tokHealth } : {};
      fetch("/api/health", { method: "GET", headers: healthHeaders }).then(async r => {
        serverApiAvailable = r.ok || r.status === 401;
        serverAuthRequired = (r.status === 401);
        serverTokenValid = r.ok;
        serverHealth = r.ok ? await r.json().catch(() => null) : null;
        if (r.status === 401 && tokHealth) setStoredApiToken("");
        document.getElementById("syncLatestBtn").style.display = serverApiAvailable ? "" : "none";
        renderHomeSourceCard();
        if (r.ok && tokHealth && serverHealth && Array.isArray(serverHealth.features) && serverHealth.features.includes("session")) {
          establishSession(tokHealth).catch(() => {});
        }
      }).catch(() => {
        serverApiAvailable = false;
        serverAuthRequired = false;
        serverTokenValid = false;
        serverHealth = null;
        document.getElementById("syncLatestBtn").style.display = "none";
        renderHomeSourceCard();
      });
      const homeTokBtn = document.getElementById("homeApiTokenBtn");
      if (homeTokBtn) {
        homeTokBtn.onclick = async () => {
          const entered = prompt(tr("Unesi API token (MOJE_RUTE_API_TOKEN):", "Enter API token (MOJE_RUTE_API_TOKEN):"), "");
          if (!entered || !entered.trim()) return;
          const tok = entered.trim();
          try {
            const r = await fetch("/api/health", { method: "GET", headers: { "X-API-Token": tok } });
            if (r.ok) {
              const healthData = await r.json().catch(() => null);
              const canSess = healthData && Array.isArray(healthData.features) && healthData.features.includes("session");
              const sessOk = canSess ? await establishSession(tok) : false;
              if (!sessOk) setStoredApiToken(tok);
              serverApiAvailable = true;
              serverAuthRequired = false;
              serverTokenValid = true;
              serverHealth = healthData;
              renderHomeSourceCard();
              showSyncToast(tr("API token potvrđen.", "API token confirmed."), "ok");
            } else {
              showSyncToast(tr("Neispravan API token.", "Invalid API token."), "err");
            }
          } catch (_) {
            showSyncToast(tr("Poslužitelj nije dostupan.", "Server is not available."), "err");
          }
        };
      }
    });
    // Demo se ne centrira na lokaciju uređaja (screenshot demoa ne smije otkriti kvart).
    if (!DEMO_ONLY) locateDevice(true);

    let deferredPrompt = null;
    const installBtn = document.getElementById("installBtn");
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredPrompt = e;
      installBtn.style.display = "inline-flex";
    });
    installBtn.onclick = async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null;
      installBtn.style.display = "none";
    };
    window.addEventListener("appinstalled", () => {
      deferredPrompt = null;
      installBtn.style.display = "none";
    });
    (() => {
      const modal = document.getElementById("shareCardModal");
      const openBtn = document.getElementById("shareCardBtn");
      const closeBtn = document.getElementById("closeShareCardBtn");
      const canvas = document.getElementById("shareCardCanvas");
      const dlBtn = document.getElementById("shareCardDlBtn");
      const nativeBtn = document.getElementById("shareCardNativeBtn");
      if (!modal || !openBtn || !canvas) return;

      const TILE_URLS = {
        osm: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
        topo: (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`,
        sat: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
        dark: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
      };
      const TILE_ATTR = {
        osm: "© OpenStreetMap",
        topo: "© OpenTopoMap",
        sat: "© Esri Imagery",
        dark: "© OpenStreetMap (Dark)"
      };
      const tileCache = new Map();
      const loadTile = (url) => {
        if (tileCache.has(url)) return tileCache.get(url);
        const p = new Promise((resolve) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = url;
        });
        tileCache.set(url, p);
        return p;
      };
      const latLonToWorldPx = (lat, lon, z) => {
        const s = 256 * Math.pow(2, z);
        const x = ((lon + 180) / 360) * s;
        const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
        const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s;
        return [x, y];
      };
      const fitZoom = (pts, boxW, boxH) => {
        if (!pts.length) return { z: 10, cx: 0, cy: 0 };
        let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
        for (const [la, lo] of pts) {
          if (la < minLat) minLat = la; if (la > maxLat) maxLat = la;
          if (lo < minLon) minLon = lo; if (lo > maxLon) maxLon = lo;
        }
        for (let z = 17; z >= 5; z--) {
          const [x0, y1] = latLonToWorldPx(minLat, minLon, z);
          const [x1, y0] = latLonToWorldPx(maxLat, maxLon, z);
          const spanX = Math.max(1, x1 - x0), spanY = Math.max(1, y1 - y0);
          if (spanX <= boxW * 0.88 && spanY <= boxH * 0.88) {
            const scale = Math.min(1.95, Math.min((boxW * 0.88) / spanX, (boxH * 0.88) / spanY));
            return { z, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale };
          }
        }
        const [cx, cy] = latLonToWorldPx((minLat + maxLat) / 2, (minLon + maxLon) / 2, 10);
        return { z: 10, cx, cy, scale: 1 };
      };
      const wrapLines = (ctx, text, maxW, font) => {
        ctx.font = font;
        const words = String(text || "").split(/\s+/).filter(Boolean);
        const lines = [];
        let cur = "";
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (ctx.measureText(test).width <= maxW) cur = test;
          else { if (cur) lines.push(cur); cur = w; }
        }
        if (cur) lines.push(cur);
        return lines.slice(0, 2);
      };
      const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };

      let scState = { bm: "osm", fmt: "16x9" };
      let lastCubeSnap = null;
      let seq = 0;

      const getOpaqueBounds = (img) => {
        try {
          const tc = document.createElement("canvas");
          tc.width = img.width; tc.height = img.height;
          const tctx = tc.getContext("2d");
          tctx.drawImage(img, 0, 0);
          const d = tctx.getImageData(0, 0, tc.width, tc.height).data;
          let x0 = tc.width, y0 = tc.height, x1 = 0, y1 = 0;
          for (let y = 0; y < tc.height; y += 2) {
            for (let x = 0; x < tc.width; x += 2) {
              if (d[(y * tc.width + x) * 4 + 3] > 12) {
                if (x < x0) x0 = x; if (x > x1) x1 = x;
                if (y < y0) y0 = y; if (y > y1) y1 = y;
              }
            }
          }
          if (x1 > x0 + 20 && y1 > y0 + 20) return { sx: x0, sy: y0, sw: x1 - x0 + 2, sh: y1 - y0 + 2 };
        } catch (_) {}
        return { sx: 0, sy: 0, sw: img.width, sh: img.height };
      };
      const loadImageUrl = (url) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = url;
      });

      async function renderShareCardCanvas(track) {
        if (!track) return;
        const mySeq = ++seq;
        const ctx = canvas.getContext("2d");
        const isSq = scState.fmt === "1x1";
        const W = isSq ? 1080 : 1200;
        const H = isSq ? 1080 : 675;
        canvas.width = W;
        canvas.height = H;

        const bg = ctx.createLinearGradient(0, 0, W, H);
        bg.addColorStop(0, "#0b1220");
        bg.addColorStop(0.55, "#101b30");
        bg.addColorStop(1, "#0d1626");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        const zones = !isDemoTrack(track) && typeof getEffectiveBrowserPrivacyZones === "function" ? getEffectiveBrowserPrivacyZones() : [];
        const rawSegs = getSegments(track);
        const segs = (zones.length && typeof trimPointsWithPrivacyZones === "function")
          ? rawSegs.map(s => trimPointsWithPrivacyZones(s, zones)).filter(s => s.length >= 2)
          : rawSegs;
        const allPts = segs.flat();

        const mapBox = isSq ? { x: 48, y: 206, w: W - 96, h: 468 } : { x: 548, y: 44, w: 604, h: 468 };
        const useCubeSnap = scState.bm === "cube" && lastCubeSnap && lastCubeSnap.trackId === track.id && lastCubeSnap.dataUrl;
        const cubeImg = useCubeSnap ? await loadImageUrl(lastCubeSnap.dataUrl) : null;
        if (mySeq !== seq) return;

        const { z, cx, cy, scale: mapScale } = fitZoom(allPts, mapBox.w, mapBox.h);
        const viewW = mapBox.w / mapScale, viewH = mapBox.h / mapScale;
        const topLeftWx = cx - viewW / 2;
        const topLeftWy = cy - viewH / 2;
        const maxT = Math.pow(2, z);
        const tileJobs = [];
        if (!cubeImg && allPts.length) {
          const tx0 = Math.floor(topLeftWx / 256), tx1 = Math.floor((topLeftWx + viewW) / 256);
          const ty0 = Math.floor(topLeftWy / 256), ty1 = Math.floor((topLeftWy + viewH) / 256);
          for (let tx = tx0; tx <= tx1; tx++) {
            for (let ty = ty0; ty <= ty1; ty++) {
              if (ty < 0 || ty >= maxT) continue;
              const wx = ((tx % maxT) + maxT) % maxT;
              const url = TILE_URLS[scState.bm === "cube" ? "osm" : scState.bm](z, wx, ty);
              tileJobs.push(loadTile(url).then(img => ({ img, dx: mapBox.x + (tx * 256 - topLeftWx) * mapScale, dy: mapBox.y + (ty * 256 - topLeftWy) * mapScale })));
            }
          }
        }
        const tiles = await Promise.all(tileJobs);
        if (mySeq !== seq) return;

        const catColor = CATS[track.c]?.color || "#38bdf8";
        const isFoot = track.c === "hike" || track.c === "walk";

        ctx.save();
        rr(ctx, mapBox.x, mapBox.y, mapBox.w, mapBox.h, 20);
        ctx.fillStyle = cubeImg ? "#0b111c" : "#162235";
        ctx.fill();
        ctx.clip();
        if (cubeImg) {
          // contain na 92 % uz rezanje prozirnog ruba oko 3D bloka terena za maksimalni zoom bez rezanja rute.
          const cb = getOpaqueBounds(cubeImg);
          const scale = Math.min((mapBox.w * 0.92) / cb.sw, (mapBox.h * 0.92) / cb.sh);
          const dw = cb.sw * scale, dh = cb.sh * scale;
          ctx.drawImage(cubeImg, cb.sx, cb.sy, cb.sw, cb.sh, mapBox.x + (mapBox.w - dw) / 2, mapBox.y + (mapBox.h - dh) / 2, dw, dh);
        } else {
          if (scState.bm === "dark") ctx.filter = "invert(92%) hue-rotate(180deg) brightness(95%) contrast(92%)";
          const tileSz = 256 * mapScale + 0.5;
          for (const t of tiles) { if (t.img) ctx.drawImage(t.img, t.dx, t.dy, tileSz, tileSz); }
          ctx.filter = "none";
          ctx.fillStyle = (scState.bm === "sat" || scState.bm === "dark") ? "rgba(8,14,26,0.10)" : "rgba(8,14,26,0.06)";
          ctx.fillRect(mapBox.x, mapBox.y, mapBox.w, mapBox.h);

          for (const seg of segs) {
            if (seg.length < 2) continue;
            ctx.beginPath();
            seg.forEach(([la, lo], i) => {
              const [wx, wy] = latLonToWorldPx(la, lo, z);
              const px = mapBox.x + (wx - topLeftWx) * mapScale, py = mapBox.y + (wy - topLeftWy) * mapScale;
              if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
            });
            ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 9; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
            ctx.strokeStyle = catColor; ctx.lineWidth = 5; ctx.shadowColor = catColor; ctx.shadowBlur = 10; ctx.stroke(); ctx.shadowBlur = 0;
          }
          if (allPts.length) {
            const [swx, swy] = latLonToWorldPx(allPts[0][0], allPts[0][1], z);
            ctx.beginPath();
            ctx.arc(mapBox.x + (swx - topLeftWx) * mapScale, mapBox.y + (swy - topLeftWy) * mapScale, 7.5, 0, Math.PI * 2);
            ctx.fillStyle = "#22c55e"; ctx.fill(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.stroke();
          }
        }
        const attr = cubeImg ? tr("3D Teren · AWS Terrarium", "3D Terrain · AWS Terrarium") : TILE_ATTR[scState.bm === "cube" ? "osm" : scState.bm];
        ctx.font = "600 11px system-ui, sans-serif";
        const aw = ctx.measureText(attr).width + 14;
        ctx.fillStyle = "rgba(11,17,28,0.75)";
        rr(ctx, mapBox.x + mapBox.w - aw - 10, mapBox.y + mapBox.h - 28, aw, 20, 6);
        ctx.fill();
        ctx.fillStyle = "#e2e8f0";
        ctx.fillText(attr, mapBox.x + mapBox.w - aw - 3, mapBox.y + mapBox.h - 14);
        ctx.restore();

        rr(ctx, mapBox.x, mapBox.y, mapBox.w, mapBox.h, 20);
        ctx.strokeStyle = "rgba(56,189,248,0.35)"; ctx.lineWidth = 2; ctx.stroke();

        // Header & title
        const lx = 48, maxTextW = isSq ? (W - 96) : 472;
        let ty = 44;
        const catLbl = CATS[track.c]?.label || track.c || "GPS";
        ctx.font = "700 14.5px system-ui, sans-serif";
        const catW = ctx.measureText(catLbl).width + 28;
        rr(ctx, lx, ty, catW, 30, 15);
        ctx.fillStyle = isFoot ? "rgba(249,115,22,0.18)" : "rgba(56,189,248,0.18)"; ctx.fill();
        ctx.strokeStyle = catColor; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = "#f8fafc"; ctx.fillText(catLbl, lx + 14, ty + 20);

        const dateTxt = track.c === "planned"
          ? fmtSourceLabel(track.src || tr("Planirano", "Planned"))
          : `${track.d || ""}${track.t ? ` · ${track.t}` : ""}`;
        ctx.fillStyle = "#94a3b8"; ctx.font = "500 15.5px system-ui, sans-serif";
        ctx.fillText(dateTxt, lx + catW + 12, ty + 20);

        ty += 48;
        const titleFont = `800 ${isSq ? 36 : 32}px system-ui, sans-serif`;
        const titleLines = wrapLines(ctx, track.n || tr("Ruta", "Route"), maxTextW, titleFont);
        ctx.fillStyle = "#f8fafc"; ctx.font = titleFont;
        titleLines.forEach((ln, idx) => ctx.fillText(ln, lx, ty + 26 + idx * 38));

        const badges = [];
        if (track.hr > 0) badges.push([`♥ ${Math.round(track.hr)} bpm`, "#f87171"]);
        if (track.g) badges.push([`⚙ ${String(track.g).slice(0, 28)}`, "#cbd5e1"]);
        const badgeY = ty + 26 + (titleLines.length - 1) * 38 + 20;
        let bx = lx;
        for (const [bTxt, bCol] of badges) {
          ctx.font = "600 13.5px system-ui, sans-serif";
          const bw = ctx.measureText(bTxt).width + 22;
          if (bx + bw > lx + maxTextW) break;
          rr(ctx, bx, badgeY, bw, 26, 13);
          ctx.fillStyle = "rgba(30,41,59,0.85)"; ctx.fill();
          ctx.strokeStyle = "rgba(148,163,184,0.25)"; ctx.lineWidth = 1; ctx.stroke();
          ctx.fillStyle = bCol; ctx.fillText(bTxt, bx + 11, badgeY + 18);
          bx += bw + 10;
        }

        const spdValTxt = isFoot ? fmtPace(track.km || 0, track.dur || 0) : (track.spd ? fmtSpd(track.spd, 1) : "–");
        const metrics = [
          [tr("UDALJENOST", "DISTANCE"), fmtDist(track.km || 0, 2), "#38bdf8"],
          [tr("USPON", "ELEVATION GAIN"), fmtEle(track.ele || 0, true), "#22c55e"],
          [tr("TRAJANJE", "DURATION"), fmtDur(track.dur || 0), "#f8fafc"],
          [isFoot ? tr("TEMPO", "AVG PACE") : tr("PROSJ. BRZINA", "AVG SPEED"), spdValTxt, "#f59e0b"]
        ];
        const gx = 48, gy = isSq ? 696 : 244, gap = 14;
        const cw = isSq ? (W - 96 - gap) / 2 : (472 - gap) / 2;
        const ch = isSq ? 104 : 112;
        metrics.forEach(([lbl, val, col], i) => {
          const mx = gx + (i % 2) * (cw + gap), my = gy + Math.floor(i / 2) * (ch + gap);
          rr(ctx, mx, my, cw, ch, 14);
          ctx.fillStyle = "rgba(17,26,43,0.92)"; ctx.fill();
          ctx.strokeStyle = "rgba(148,163,184,0.2)"; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = "#94a3b8"; ctx.font = "700 12.5px system-ui, sans-serif"; ctx.fillText(lbl, mx + 16, my + 30);
          ctx.fillStyle = col; ctx.font = `800 ${isSq ? 31 : 29}px system-ui, sans-serif`; ctx.fillText(val, mx + 16, my + 76);
        });

        // Detailed Elevation Profile Card
        const ex = 48, ey = isSq ? 928 : 528, ew = W - 96, eh = isSq ? 92 : 90;
        rr(ctx, ex, ey, ew, eh, 12);
        ctx.fillStyle = "rgba(17,26,43,0.92)"; ctx.fill();
        ctx.strokeStyle = "rgba(148,163,184,0.2)"; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = "#94a3b8"; ctx.font = "700 11px system-ui, sans-serif";
        ctx.fillText(tr("VISINSKI PROFIL", "ELEVATION PROFILE"), ex + 14, ey + 17);

        const ep = Array.isArray(track.ep) && track.ep.length >= 2 ? track.ep : null;
        if (ep) {
          const mn = Math.min(...ep), mx = Math.max(...ep), span = Math.max(1, mx - mn);
          const rangeTxt = `${fmtEle(mn, false)} – ${fmtEle(mx, false)}`;
          ctx.fillStyle = "#cbd5e1"; ctx.font = "600 11px system-ui, sans-serif";
          ctx.fillText(rangeTxt, ex + ew - ctx.measureText(rangeTxt).width - 14, ey + 17);
          const px0 = ex + 14, py0 = ey + 26, pw = ew - 28, ph = eh - 44;
          ctx.strokeStyle = "rgba(148,163,184,0.14)"; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
          for (const f of [0, 0.5, 1]) { ctx.beginPath(); ctx.moveTo(px0, py0 + f * ph); ctx.lineTo(px0 + pw, py0 + f * ph); ctx.stroke(); }
          ctx.setLineDash([]);
          const ptsXY = ep.map((v, i) => [px0 + (i / (ep.length - 1)) * pw, py0 + ph - ((v - mn) / span) * (ph - 6) - 2]);
          ctx.beginPath();
          ptsXY.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
          ctx.lineTo(px0 + pw, py0 + ph); ctx.lineTo(px0, py0 + ph); ctx.closePath();
          const eg = ctx.createLinearGradient(0, py0, 0, py0 + ph);
          eg.addColorStop(0, isFoot ? "rgba(251,146,60,0.42)" : "rgba(56,189,248,0.42)");
          eg.addColorStop(1, "rgba(56,189,248,0.03)");
          ctx.fillStyle = eg; ctx.fill();
          ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.lineCap = "round";
          const segKm = (track.km || 1) / Math.max(1, ep.length - 1);
          for (let i = 1; i < ptsXY.length; i++) {
            const grade = ((ep[i] - ep[i - 1]) / (segKm * 1000)) * 100;
            ctx.beginPath(); ctx.moveTo(ptsXY[i - 1][0], ptsXY[i - 1][1]); ctx.lineTo(ptsXY[i][0], ptsXY[i][1]);
            ctx.strokeStyle = grade >= 6 ? "#f59e0b" : grade >= 3 ? "#22c55e" : catColor;
            ctx.stroke();
          }
          if (typeof detectClimbs === "function") {
            // detectClimbs vraća cat kao tekst ("HC", "Kat. 1"...) i kraj uspona kao idx1.
            const climbs = detectClimbs(ep, track.km || 0).filter(cl => ["HC", "Kat. 1", "Kat. 2", "Kat. 3"].includes(cl.cat)).slice(0, 3);
            for (const cl of climbs) {
              const pXY = ptsXY[cl.idx1];
              if (!pXY) continue;
              ctx.beginPath(); ctx.arc(pXY[0], pXY[1], 4, 0, Math.PI * 2); ctx.fillStyle = "#f59e0b"; ctx.fill();
              const cLbl = APP_LANG === "en" ? String(cl.cat).replace("Kat.", "Cat.") : String(cl.cat);
              ctx.font = "700 10.5px system-ui, sans-serif";
              const cwP = ctx.measureText(cLbl).width + 10;
              const bxP = Math.min(px0 + pw - cwP, Math.max(px0, pXY[0] - cwP / 2));
              const byP = Math.max(ey + 18, pXY[1] - 20);
              rr(ctx, bxP, byP, cwP, 15, 4);
              ctx.fillStyle = "rgba(245,158,11,0.92)"; ctx.fill();
              ctx.fillStyle = "#0b111c"; ctx.fillText(cLbl, bxP + 5, byP + 11);
            }
          }
          ctx.fillStyle = "#64748b"; ctx.font = "600 10.5px system-ui, sans-serif";
          ctx.fillText("0 " + distUnit(), px0, ey + eh - 5);
          const midKm = fmtDist((track.km || 0) / 2, 1);
          ctx.fillText(midKm, px0 + pw / 2 - ctx.measureText(midKm).width / 2, ey + eh - 5);
          const totKm = fmtDist(track.km || 0, 1);
          ctx.fillText(totKm, px0 + pw - ctx.measureText(totKm).width, ey + eh - 5);
        }

        ctx.fillStyle = "#cbd5e1"; ctx.font = "700 17px system-ui, sans-serif";
        ctx.fillText("Moje Rute · mojerute.app", 48, H - 18);
      }

      openBtn.onclick = () => {
        if (!selectedTrack) return;
        if (scState.bm === "cube" && (!lastCubeSnap || lastCubeSnap.trackId !== selectedTrack.id)) {
          scState.bm = "osm";
          modal.querySelectorAll("[data-sc-bm]").forEach(x => x.classList.toggle("active", x.dataset.scBm === "osm"));
        }
        modal.classList.add("open");
        sendAppMetric("app_share_card", "2d");
        renderShareCardCanvas(selectedTrack);
      };
      const cubeShareBtn = document.getElementById("cubeShareBtn");
      if (cubeShareBtn) {
        cubeShareBtn.onclick = () => {
          const snap = typeof window.captureCubeShareSnapshot === "function" ? window.captureCubeShareSnapshot() : null;
          if (!snap || !snap.dataUrl) {
            showSyncToast(tr("3D prikaz se još učitava.", "3D view is still loading."), "err");
            return;
          }
          lastCubeSnap = snap;
          scState.bm = "cube";
          modal.querySelectorAll("[data-sc-bm]").forEach(x => x.classList.toggle("active", x.dataset.scBm === "cube"));
          document.getElementById("closeCubeBtn")?.click();
          if (selectedTrack) {
            modal.classList.add("open");
            sendAppMetric("app_share_card", "cube");
            renderShareCardCanvas(selectedTrack);
          }
        };
      }
      closeBtn.onclick = () => modal.classList.remove("open");
      modal.addEventListener("click", (e) => { if (e.target === modal) modal.classList.remove("open"); });
      modal.querySelectorAll("[data-sc-bm]").forEach(b => {
        b.onclick = () => {
          if (b.dataset.scBm === "cube" && (!lastCubeSnap || lastCubeSnap.trackId !== selectedTrack?.id)) {
            modal.classList.remove("open");
            document.getElementById("openCubeBtn")?.click();
            return;
          }
          scState.bm = b.dataset.scBm;
          modal.querySelectorAll("[data-sc-bm]").forEach(x => x.classList.toggle("active", x === b));
          if (selectedTrack) renderShareCardCanvas(selectedTrack);
        };
      });
      modal.querySelectorAll("[data-sc-fmt]").forEach(b => {
        b.onclick = () => {
          scState.fmt = b.dataset.scFmt;
          modal.querySelectorAll("[data-sc-fmt]").forEach(x => x.classList.toggle("active", x === b));
          if (selectedTrack) renderShareCardCanvas(selectedTrack);
        };
      });
      const fileSlug = () => String(selectedTrack?.n || "moje-rute").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "moje-rute";
      dlBtn.onclick = () => {
        try {
          const a = document.createElement("a");
          a.download = `${fileSlug()}-${scState.fmt}.png`;
          a.href = canvas.toDataURL("image/png");
          a.click();
        } catch (err) {
          showSyncToast(tr("Izvoz slike nije uspio.", "Image export failed."), "err");
        }
      };
      if (typeof navigator.share === "function" && typeof navigator.canShare === "function") {
        nativeBtn.style.display = "inline-flex";
        nativeBtn.onclick = () => {
          canvas.toBlob(async (blob) => {
            if (!blob) return;
            const file = new File([blob], `${fileSlug()}-${scState.fmt}.png`, { type: "image/png" });
            if (navigator.canShare({ files: [file] })) {
              try { await navigator.share({ files: [file], title: selectedTrack?.n || "Moje Rute" }); } catch (_) {}
            } else {
              dlBtn.click();
            }
          }, "image/png");
        };
      }
    })();

    if ("serviceWorker" in navigator) {
      const hadController = !!navigator.serviceWorker.controller;
      let updateToastShown = false;
      const SW_CACHE_KEY = "moje_rute_sw_cache";
      const notifySwUpdate = (cacheName) => {
        if (!hadController || updateToastShown) return;
        if (cacheName) {
          try {
            const prev = localStorage.getItem(SW_CACHE_KEY) || "";
            if (prev === cacheName) return;
            localStorage.setItem(SW_CACHE_KEY, cacheName);
          } catch (_) {}
        }
        updateToastShown = true;
        showSyncToastHtml(
          `${tr("Dostupna je nova verzija, osvježi", "A new version is available, refresh")} <button id="swReloadBtn" type="button" class="mini-btn" style="margin-left:8px;padding:2px 8px;">${tr("Osvježi", "Refresh")}</button>`,
          "ok",
          15000
        );
        const rbtn = document.getElementById("swReloadBtn");
        if (rbtn) rbtn.addEventListener("click", () => window.location.reload());
      };
      navigator.serviceWorker.addEventListener("message", (ev) => {
        if (ev.data && ev.data.type === "SW_UPDATED") notifySwUpdate(ev.data.cache || "");
      });
      navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {});
    }
