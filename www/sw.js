const CACHE_NAME = "moje-rute-v70-d6664b97";
const DATA_CACHE = "moje-rute-data-v1";
const TILE_CACHE = "moje-rute-tiles-v1";
// Datoteke dijeljene iz drugih aplikacija (Web Share Target) čekaju ovdje dok ih app ne preuzme.
const SHARE_CACHE = "moje-rute-share-v1";
const SHARE_MAX_FILES = 20;
const MAX_TILE_CACHE_ENTRIES = 1200;
const MAX_APP_CACHE_ENTRIES = 80;
const STATIC_ASSETS = ["./", "./index.html", "./app-core.js?v=9e22e094", "./app-import.js?v=08de6ce7", "./app-map.js?v=379c4cca", "./app-planner.js?v=4cfb2033", "./app-routes.js?v=6947cc54", "./app-stats.js?v=55dd3d21", "./app-nav.js?v=b6906ce4", "./app-upload.js?v=73a4df1a", "./app-3d.js?v=5cea8821", "./app-home.js?v=2ca2e795", "./app.js?v=23e8bac2", "./cloud-account.js?v=803db6dd", "./tracks_data.demo.js", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png", "./icon-maskable-192.png", "./icon-maskable-512.png", "./apple-touch-icon.png"];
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
            fetch(new Request(u, { cache: "reload" })).then((r) => {
              if (!r || !r.ok) throw new Error(`Asset fetch failed: ${u} (${r ? r.status : 0})`);
              return r;
            })
          )
        ).then((all) => Promise.all(all.map((r, i) => cache.put(STATIC_ASSETS[i], r))))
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
        fetch(req)
          .then((res) => {
            if (res && res.ok) {
              cache.put("./tracks_data.js", res.clone()).catch(() => {});
              return res;
            }
            return cache.match("./tracks_data.js").then((cached) => cached || res);
          })
          .catch(() => cache.match("./tracks_data.js"))
      )
    );
    return;
  }
  if (url.pathname.endsWith("/tracks_data.demo.js")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(new Request(req, { cache: "no-cache" }))
          .then((res) => {
            if (res && res.ok) {
              cache.put("./tracks_data.demo.js", res.clone()).catch(() => {});
              return res;
            }
            return cache.match("./tracks_data.demo.js").then((cached) => cached || res);
          })
          .catch(() => cache.match("./tracks_data.demo.js"))
      )
    );
    return;
  }

  const isAppScript = /(?:^|\/)app(?:-[a-z0-9]+)?\.js$/.test(url.pathname) || url.pathname.endsWith("/cloud-account.js") || url.pathname.endsWith("/cloud-config.js");
  if (isAppScript) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(new Request(req, { cache: "no-cache" }))
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone()).then(() => pruneCache(cache, MAX_APP_CACHE_ENTRIES)).catch(() => {});
              return res;
            }
            return cache.match(req).then((r) => r || res);
          })
          .catch(() => cache.match(req).then((r) => r || Response.error()))
      )
    );
    return;
  }

  if (req.mode === "navigate" || url.pathname === "/" || url.pathname.endsWith("/") || url.pathname.endsWith(".html") || url.pathname.endsWith("/primjeri.zip")) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        fetch(new Request(req, { cache: "no-cache" }))
          .then((res) => {
            // HTML sprema samo instalacija, zajedno sa svojim dijelovima; inače offline ostane nova stranica bez app.js.
            if (res && res.ok && url.pathname.endsWith("/primjeri.zip")) {
              cache.put(req, res.clone()).then(() => pruneCache(cache, MAX_APP_CACHE_ENTRIES)).catch(() => {});
            }
            return res;
          })
          .catch(() => cache.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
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
