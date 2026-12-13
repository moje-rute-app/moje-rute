# Public (Free) Release Roadmap

The goal of **Moje Rute** is to offer a free, fast, and private application for cyclists and hikers in two modes: *zero-backend* in the browser and *self-hosted* on your own server.

---

## Completed in the Current Release
- [x] Separated personal settings into external configuration (`config/routes.example.json` / `routes_config.json`).
- [x] Packaged for public self-hosting: `Dockerfile`, `compose.yml`, `deploy/nginx_*`, `deploy/Caddyfile.example`, and `deploy/*.service`.
- [x] *Zero-backend* import of GPX, FIT, TCX, KML, KMZ, and ZIP (Garmin/Strava) files directly in the browser via **IndexedDB (`MojeRuteDB`)** + JSON export/backup + **Google Drive `appDataFolder` sync**.
- [x] Rich synthetic **Demo pack (`www/tracks_data.demo.js`)** with **12** routes (including road, gravel, MTB, hiking, walking, and planned routes), heart-rate data, and 80-point speeds for Flyover, 3D Cube, Thermal Heatmap, and Training Analytics.
- [x] Public landing page (`site/index.html`), **MkDocs Material** documentation (`mkdocs.yml` + `docs/`), GitHub Actions CI (`ci.yml`), and automatic **GitHub Pages** deploy workflow (`pages.yml`).
- [x] Advanced analytics: personal thermal heatmap, CyclOSM and OSM public GPS layers, climb grading (`HC / Cat. 1–4`), OSM surface analysis, heart-rate zones (`Z1–Z5`), and training load curve (`CTL / ATL / TSB`).

---

## Future Extensions (Roadmap)
- [ ] **Multi-language UI (i18n HR + EN):** completed in the live app, with ongoing polish.
- [ ] **One-click full database ZIP export** directly from IndexedDB storage.
- [ ] **Optional tile/Overpass caching proxy** for high-traffic public instances (protection against third-party rate limits).
- [ ] **Interactive route planner on the map** (point-clicking with auto-routing and surface preview before riding).
- [ ] **Multi-user OAuth2 sync** (Strava / Garmin API) for shared cloud instances.
