const CACHE_NAME = "moje-rute-v70-85b38c0f";
const DATA_CACHE = "moje-rute-data-v1";
const TILE_CACHE = "moje-rute-tiles-v1";
// Datoteke dijeljene iz drugih aplikacija (Web Share Target) čekaju ovdje dok ih app ne preuzme.
const SHARE_CACHE = "moje-rute-share-v1";
const SHARE_MAX_FILES = 20;
const MAX_TILE_CACHE_ENTRIES = 1200;
const MAX_APP_CACHE_ENTRIES = 80;
const STATIC_ASSETS = ["./", "./index.html", "./app-core.js?v=2ddd2b91", "./app-import.js?v=08de6ce7", "./app-map.js?v=b45c9ec8", "./app-planner.js?v=2f0e42a0", "./app-routes.js?v=6947cc54", "./app-stats.js?v=55dd3d21", "./app-nav.js?v=b6906ce4", "./app-upload.js?v=98b7ca5b", "./app-3d.js?v=c6e01b08", "./app-home.js?v=f7b618d0", "./app.js?v=c65d6294", "./cloud-account.js?v=803db6dd", "./tracks_data.demo.js", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png", "./icon-maskable-192.png", "./icon-maskable-512.png", "./apple-touch-icon.png"];
// Na lošem signalu zahtjev često visi umjesto da padne; nakon ovoliko čekanja koristi se cache.
const NET_WAIT_MS = 3000;
const NET_WAIT_STALLED_MS = 500;
let stalledUntil = 0;
const CDN_HOSTS = ["unpkg.com"];
const TILE_HOSTS = [
  "mt0.google.com", "mt1.google.com", "mt2.google.com", "mt3.google.com",
  "server.arcgisonline.com",
  "a.tile.opentopomap.org", "b.tile.opentopomap.org", "c.tile.opentopomap.org",
  "a.tile-cyclosm.openstreetmap.fr", "b.tile-cyclosm.openstreetmap.fr", "c.tile-cyclosm.openstreetmap.fr",
  "gps-a.tile.openstreetmap.org", "gps-b.tile.openstreetmap.org", "gps-c.tile.openstreetmap.org",
  "tile.waymarkedtrails.org"
];

// Bez mreže vrijedi i pločica spremljena na drugom jeziku ili prije uvođenja parametra hl.
async function matchTileInAnyLang(cache, url) {
  if (!url.hostname.endsWith(".google.com")) return undefined;
  for (const hl of ["", "&hl=hr", "&hl=en"]) {
    const hit = await cache.match(url.href.replace(/&hl=\w+/, "").replace("&x=", `${hl}&x=`), { ignoreVary: true });
    if (hit) return hit;
  }
  return undefined;
}

// Mreža ima prednost, ali se ne čeka unedogled: kad zapne, vrijedi spremljena verzija. Bez nje se i dalje čeka mreža.
function networkFirst(event, req, { store, fallback, staleOnError = true, patient = false }) {
  const net = fetch(req);
  event.waitUntil(net.then((res) => {
    stalledUntil = 0;
    return res && res.ok && store ? store(res.clone()) : undefined;
  }).catch(() => {}));
  const fromNet = net.then(
    async (res) => (res && !res.ok && staleOnError && (await fallback())) || res,
    async () => (await fallback()) || Response.error()
  );
  if (patient) return fromNet;
  let timer;
  const wait = Date.now() < stalledUntil ? NET_WAIT_STALLED_MS : NET_WAIT_MS;
  const stalled = new Promise((resolve) => { timer = setTimeout(resolve, wait); }).then(async () => {
    stalledUntil = Date.now() + 30000;
    return (await fallback()) || fromNet;
  });
  return Promise.race([fromNet, stalled]).finally(() => clearTimeout(timer));
}

// ?v= je početak SHA-256 sadržaja (tools/bump_sw_version.py). Usred deploya nova adresa može kratko vratiti
// staru datoteku; takva se ne smije trajno spremiti.
async function matchesVersion(url, res) {
  const v = new URL(url, self.location.href).searchParams.get("v");
  if (!v) return true;
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", await res.arrayBuffer()));
  return Array.from(sum.slice(0, 4), (b) => b.toString(16).padStart(2, "0")).join("") === v;
}

async function pruneCache(cache, maxEntries) {
  try {
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((k) => cache.delete(k)));
  } catch (_) {}
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then((cache) =>
        // Prvo dohvati sve, pa tek onda spremi: neuspjela instalacija ne smije dirati cache stare verzije.
        Promise.all(
          STATIC_ASSETS.map((u) =>
            fetch(new Request(u, { cache: "reload" })).then(async (r) => {
              if (!r || !r.ok) throw new Error(`Asset fetch failed: ${u} (${r ? r.status : 0})`);
              if (!(await matchesVersion(u, r.clone()))) throw new Error(`Asset version mismatch: ${u}`);
              return r;
            })
          )
        ).then((all) => Promise.all(all.map((r, i) => cache.put(STATIC_ASSETS[i], r))))
          // Postoji samo na javnoj instalaciji, pa ne smije srušiti instalaciju.
          .then(() => fetch(new Request("./cloud-config.js", { cache: "reload" })).then((r) => (r && r.ok ? cache.put("./cloud-config.js", r) : undefined)).catch(() => {}))
      ),
      caches
        .open(DATA_CACHE)
        .then((cache) =>
          fetch(new Request("./tracks_data.js", { cache: "reload" })).then((r) =>
            r && r.ok ? cache.put("./tracks_data.js", r) : undefined
          )
        )
        .catch(() => {})
    ])
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      const oldAppKeys = keys.filter((k) => k !== CACHE_NAME && k !== DATA_CACHE && k !== TILE_CACHE && k !== SHARE_CACHE);
      const removedOldAppCache = oldAppKeys.length > 0;
      return Promise.all([
        Promise.all(oldAppKeys.map((k) => caches.delete(k))),
        caches.open(TILE_CACHE).then((cache) => pruneCache(cache, MAX_TILE_CACHE_ENTRIES)),
        caches.open(CACHE_NAME).then((cache) => pruneCache(cache, MAX_APP_CACHE_ENTRIES))
      ])
        .then(() => self.clients.claim())
        .then(async () => {
          if (!removedOldAppCache) return;
          const cls = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
          for (const c of cls) c.postMessage({ type: "SW_UPDATED", cache: CACHE_NAME });
        });
    })
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "PRUNE_TILES") {
    event.waitUntil(caches.open(TILE_CACHE).then((cache) => pruneCache(cache, MAX_TILE_CACHE_ENTRIES)));
  }
});

// Web Share Target (Android): datoteke se samo spremaju lokalno i predaju appu.
// Ništa se ne šalje na mrežu; uvoz potvrđuje korisnik u prozoru Učitaj.
async function handleShareTarget(event) {
  const base = new URL("./", self.registration.scope);
  let fileCount = 0;
  try {
    const form = await event.request.formData();
    const files = form.getAll("files").filter((f) => f && typeof f === "object" && typeof f.name === "string" && f.size > 0).slice(0, SHARE_MAX_FILES);
    await caches.delete(SHARE_CACHE);
    const cache = await caches.open(SHARE_CACHE);
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      await cache.put(new URL(`__share/${i}`, base).href, new Response(f, {
        headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(f.name.slice(0, 200)), "X-File-Modified": String(f.lastModified || 0) }
      }));
    }
    fileCount = files.length;
    await cache.put(new URL("__share/meta", base).href, new Response(JSON.stringify({
      // Poveznice i tekst se ne spremaju i ne dohvaćaju; dovoljan je broj datoteka.
      count: fileCount, at: Date.now()
    }), { headers: { "Content-Type": "application/json" } }));
  } catch (_) {
    fileCount = -1;
  }
  const dest = new URL("./", base);
  dest.searchParams.set("app", "1");
  dest.searchParams.set("share", fileCount < 0 ? "error" : "1");
  return Response.redirect(dest.href, 303);
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === "POST" && url.origin === self.location.origin && url.searchParams.has("share-target")) {
    event.respondWith(handleShareTarget(event));
    return;
  }
  if (req.method !== "GET") return;

  if (TILE_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(req, { ignoreVary: true }).then((cached) => {
          if (cached) return cached;
          return fetch(req)
            .then((res) => {
              if (res && res.ok) {
                cache.put(req, res.clone()).then(() => pruneCache(cache, MAX_TILE_CACHE_ENTRIES)).catch(() => {});
              }
              return res;
            })
            .catch(async () => (await matchTileInAnyLang(cache, url)) || Response.error());
        })
      )
    );
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const netFetch = fetch(req)
            .then((res) => {
              if (res && res.ok) {
                cache.put(req, res.clone()).then(() => pruneCache(cache, MAX_APP_CACHE_ENTRIES)).catch(() => {});
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || netFetch;
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.endsWith("/tracks_data.js")) {
    event.respondWith(
      caches.open(DATA_CACHE).then((cache) =>
        networkFirst(event, req, {
          store: (res) => cache.put("./tracks_data.js", res),
          fallback: () => cache.match("./tracks_data.js"),
          // ?t= šalje aplikacija nakon spremanja ili synca: tada stari podaci nisu prihvatljivi.
          patient: url.searchParams.has("t")
        })
      )
    );
    return;
  }
  if (url.pathname.endsWith("/tracks_data.demo.js")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        networkFirst(event, new Request(req, { cache: "no-cache" }), {
          store: (res) => cache.put("./tracks_data.demo.js", res),
          fallback: () => cache.match("./tracks_data.demo.js")
        })
      )
    );
    return;
  }

  const isAppScript = /(?:^|\/)app(?:-[a-z0-9]+)?\.js$/.test(url.pathname) || url.pathname.endsWith("/cloud-account.js") || url.pathname.endsWith("/cloud-config.js");
  if (isAppScript) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        // Adresa s ?v= jednoznačno određuje sadržaj, pa mreža nije potrebna.
        if (cached && url.searchParams.has("v")) return cached;
        const isConfig = url.pathname.endsWith("/cloud-config.js");
        return networkFirst(event, new Request(req, { cache: "no-cache" }), {
          store: async (res) => {
            if (!(await matchesVersion(req.url, res.clone()))) return;
            await cache.put(req, res);
            await pruneCache(cache, MAX_APP_CACHE_ENTRIES);
          },
          // Bez cloud-config.js aplikacija radi, samo bez Google prijave; ne smije zaustaviti pokretanje.
          fallback: async () => cached || (isConfig ? new Response("", { headers: { "Content-Type": "text/javascript" } }) : undefined),
          staleOnError: !isConfig || Boolean(cached)
        });
      })
    );
    return;
  }

  if (req.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith("/") || url.pathname.endsWith(".html") || url.pathname.endsWith("/primjeri.zip")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        networkFirst(event, new Request(req, { cache: "no-cache" }), {
          // HTML sprema samo instalacija, zajedno sa svojim dijelovima; inače offline ostane nova stranica bez app.js.
          store: url.pathname.endsWith("/primjeri.zip")
            ? (res) => cache.put(req, res).then(() => pruneCache(cache, MAX_APP_CACHE_ENTRIES))
            : undefined,
          fallback: () => cache.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === "navigate" ? caches.match("./index.html") : undefined)),
          staleOnError: false
        })
      )
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone()).then(() => pruneCache(cache, MAX_APP_CACHE_ENTRIES)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached || Response.error());
        return cached || net;
      })
    )
  );
});
