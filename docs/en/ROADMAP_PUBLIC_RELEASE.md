---
description: "Roadmap for the public free release of My Routes: what is done, what comes next and how to follow the project."
---

# Roadmap for the Public (Free) Release

The goal of **My Routes (Moje Rute)** is to offer a free, fast and private app for cyclists and hikers in two modes: *zero-backend* in the browser (with optional Google sign-in) and *self-hosted* on your own server.

---

## Done in the Current Version
- [x] Personal settings moved to external configuration (`config/routes.example.json` / `routes_config.json`).
- [x] Packaging for public self-hosting: `Dockerfile`, `compose.yml`, `deploy/nginx_*`, `deploy/Caddyfile.example`, `deploy/*.service` and `deploy/preflight.sh`.
- [x] *Zero-backend* import of GPX, FIT, TCX, KML, KMZ and ZIP (Strava and Garmin bulk export) files directly into the browser in **IndexedDB (`moje_rute_local_db`)** + JSON export/backup.
- [x] One-click **Sign in with Google** and sync via a hidden Google Drive folder (`appDataFolder`, `drive.appdata` scope), with local routes bound to the account.
- [x] Synthetic **Demo pack (`www/tracks_data.demo.js`)** with **12** completed and **2** planned routes (up to 240 points per route, 80 speed points) and the `primjeri.zip` sample pack with 3 routes.
- [x] **Multilingual (HR + EN)** and metric/imperial units in the app and documentation.
- [x] Installation as a PWA (**Install** button).
- [x] Public landing page (`site/index.html`), **MkDocs Material** documentation (`mkdocs.yml` + `docs/`, `mkdocs.en.yml` + `docs/en/`), GitHub Actions CI (`ci.yml`) and an automatic **GitHub Pages** deploy workflow (`pages.yml`).
- [x] Advanced analytics: personal heatmap, CyclOSM and OSM public GPS layers, climb categorization (`HC / Cat. 1–4`), OSM surface analysis, heart-rate zones (`Z1–Z5`) and the training load curve (`CTL / ATL / TSB`).

---

## Future Extensions (Roadmap)
- [ ] **Database export/backup as a single ZIP package** directly from IndexedDB storage.
- [ ] **Optional tile/Overpass caching proxy** for instances with many public users (protection against third-party rate limits).
- [ ] **Interactive route planner on the map** (clicking points with auto-routing and surface preview before the ride).
- [ ] **Multi-user OAuth2 sync** (Strava / Garmin API) for shared cloud instances.
