# My Routes (Moje Rute) — GPS Map, Analytics & 3D Navigation for Cyclists and Hikers

[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

> **English:** [README.md](README.md) · **Hrvatski:** [README.hr.md](README.hr.md) · **Docs (EN):** [mojerute.app/docs/en](https://mojerute.app/docs/en/)

**My Routes (Moje Rute)** is a fast **Progressive Web App (PWA)** for viewing all your cycling and hiking tracks on one map, analysing rides, hikes and climbs, rendering 3D terrain and navigating live on the trail.

**Choose your path:**
* **I just want to use the app:** open the app and click **Sign in with Google**. Your routes stay in your personal Google Drive across all your devices, with zero setup and no server of ours. Import Garmin, Strava and Komoot activities as files.
* **I want my own server and automatic Garmin sync:** [Self-Hosted](#self-hosted-setup), secured with Basic Auth + API token.

It works in three modes:
1. **Zero-Backend / GitHub Pages Demo:** open the static web app, browse the built-in **11** demo activities and **2** planned routes, or drop your own `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip` (Garmin/Strava bulk exports) and `.json` files straight into your browser (**IndexedDB** — data never leaves your device).
2. **Sign in with Google (`Google Drive appDataFolder`):** one click, synced via the hidden app folder on your own Google Drive across all devices. The official deployment includes a built-in Client ID (see [docs/en/google-oauth-maintenance.md](docs/en/google-oauth-maintenance.md)); forks can enter their own.
3. **Self-Hosted (`Docker Compose` / `systemd` + Garmin Connect Sync):** automatic archive sync from Garmin Connect, two-way planned route sync and full GPX telemetry (per-point speed and HR zones).

> **Public Portal & Live Demo:** [mojerute.app/en/](https://mojerute.app/en/) · **Documentation:** [mojerute.app/docs/en/](https://mojerute.app/docs/en/) · **Source Code:** [github.com/moje-rute-app/moje-rute](https://github.com/moje-rute-app/moje-rute) (`site/`, `docs/`, `mkdocs.yml`). · **Report a bug / idea:** [Issues](https://github.com/moje-rute-app/moje-rute/issues) · **Releases:** [Releases](https://github.com/moje-rute-app/moje-rute/releases)

---

## Key Features

### 1. Overview, Feed & 2D Map of All Routes
* **Dark and Light themes:** clean dark slate palette (`#10141a`) with blue accents (`#007cc3` / `#29a9f8`) and instant theme toggle.
* **Fast rendering of thousands of tracks:** custom Leaflet `Canvas` `L.GridLayer` with `Float32Array` Web Mercator LOD caching and a spatial grid.
* **True personal heatmap (`Heatmap`):** additive density accumulator on canvas tiles with a 256-step palette (*indigo → blue → cyan → orange → red → yellow-white*), seamless across tiles and respecting active filters.
* **Basemaps & public layers:** Google Map/Satellite/Terrain, **CyclOSM (Bike/MTB)**, Esri Dark/Topographic/Satellite, OpenTopoMap, **Waymarked Trails** (`MTB`, `Hiking`, `Cycling`) and **Public GPS tracks (OpenStreetMap)**.
* **Route planner:** draw a route along trails and roads (MTB, Gravel, Road, Hiking) or as a straight line, with an elevation profile, saving to **Planned** and GPX export.
* **Search & filters:** by name, place (10 km radius), date range, gear, category and saved map viewport.

### 2. 3D Terrain Cube & 3D Flyover
* **3D Cube (CubeTrek style):** Three.js 3D terrain block with AWS Terrarium DEM elevation, crisp `2048 px` satellite/topographic texture without POI clutter, adjustable vertical exaggeration (`1.5×`–`3.0×`), rotate/pan (**Pan** button or right-click) and slope shading (`>30°`, `35°`, `40°`, `45°`, `50°+`).
* **3D Flyover:** animated MapLibre GL JS camera over 3D terrain with a dynamic activity icon (bike or hiker), speed and gradient HUD, clickable elevation profile and markers for the highest point (`▲ Summit`) and top speed (`Max`).

### 3. ClimbPro, Surface Breakdown & Trail Navigation
* **Climb categorisation (`ClimbPro`):** automatic climb detection and grading (**`HC`**, **`Cat. 1`–`Cat. 4`**) with a colour-coded profile, click-to-zoom and live alerts during navigation.
* **Surface breakdown (`Surface (OSM)`):** on-demand estimate of *Asphalt / Concrete*, *Gravel / Unpaved*, *Forest / Dirt road*, *Trail / Singletrack* from OpenStreetMap data.
* **Live Turn-by-Turn navigation (`Follow route`):** live turn arrows, heading, off-route alert (`>50 m`), Wake Lock, direction reverse (`⇄ Reverse`) and offline tile caching along the route.
* **Explorer Tiles (`Squares` Z14):** total tiles, connected cluster and *Max Square (`N×N`)* per region (with coastal correction without open-sea penalties).

### 4. Analytics & Stats (7 Tabs)
1. **Overview:** weekly/monthly/yearly/all-time summary with **Breakdown** by day/month, sport split and pagination.
2. **Years & Months:** stacked annual and monthly bar charts with **interactive card filtering** (*Cycling (all)* with *MTB* / *Gravel* / *Road* / *General / City* sub-filters, plus separate *Hiking* and *Walking*).
3. **Calendar:** annual activity matrix with sport filter and quick route inspection.
4. **Records & YTD:** longest/fastest/highest activities, longest daily streak, **Eddington number (`E`)** and **YTD comparison** across years.
5. **Analysis & Trends:** weekday distribution, seasonality, distance buckets, weather extremes (`Open-Meteo`) and **Top 10 hardest rides/hikes**.
6. **Training & HR:** configurable `HRmax` / `HRrest`, Banister **TRIMP**, **Fitness (CTL)**, **Fatigue (ATL)**, **Form (TSB)** and **Z1–Z5** heart rate zone distribution (also reads exact GPX `<ns3:hr>` / `<gpxtpx:hr>` seconds on the route card).
7. **Gear:** distance per bike and shoes with component service intervals stored in `localStorage`.

---

## Running Without a Server (Demo & GitHub Pages)

Fastest way to try locally:

```bash
cp www/tracks_data.example.js www/tracks_data.js   # optional, avoids 404 when no server routes exist
python3 -m http.server 8000 -d www
# Open http://127.0.0.1:8000
```

The app automatically loads synthetic demo routes from `www/tracks_data.demo.js` (11 completed + 2 planned routes). With **+ Upload**, any user can store their own GPX/FIT/TCX/KML/ZIP (Garmin/Strava export) files locally in the browser (**IndexedDB `moje_rute_local_db`**, with **Export JSON**) and optionally sync them via **Google Drive `appDataFolder`**. The frontend lives in `www/index.html` + `www/app.js` with no bundler.

To publish your own portal (Landing page + Live App on `/app/` + MkDocs docs on `/docs/`) on **GitHub Pages**, the repository includes [`.github/workflows/pages.yml`](.github/workflows/pages.yml) — enable *Settings → Pages → Source: GitHub Actions*.

---

## Self-Hosted Setup

> **Security:** `www/tracks_data.js` contains your full GPS history (start/finish, gear, heart rate). In production, **always protect the entire vhost** (`/` and `/tracks_data.js`, not just `/api/`) with `Basic Auth` or forward-auth (Nginx/Caddy/Tailscale/Authelia) and optionally define `privacy_zones`.

### Python + systemd (`/opt/garmin-map` + `/var/lib/garmin-map`)

`api_server.py` (`127.0.0.1:8089`) serves **only `/api/*`** endpoints — static files (`www/`) are served by Nginx/Caddy (`deploy/nginx_rute.conf`, `deploy/Caddyfile.example`) or Docker Compose, and for a purely static local try-out without the backend API use `python3 -m http.server 8000 -d www` (`http://127.0.0.1:8000/`).

```bash
# 1. Prepare code and Python virtualenv (in production root:root 755)
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. (Optional) Copy routes and privacy_zones config template
cp config/routes.example.json config/routes.local.json

# 3. (Optional) One-time Garmin Connect sign-in (local planned routes work without it)
.venv/bin/python sync_garmin_map.py --login --base-dir .
.venv/bin/python sync_garmin_map.py --base-dir . --incremental

# 4. Run API server locally (MOJE_RUTE_API_TOKEN >= 32 chars required)
export MOJE_RUTE_API_TOKEN="$(openssl rand -hex 32)"
MOJE_RUTE_BASE_DIR=. .venv/bin/python api_server.py
```

For systemd deployment under `garmin-map`, use the units in `deploy/` (`StateDirectory=garmin-map` for `/var/lib/garmin-map`, `systemctl enable --now garmin-map-api.service garmin-map-sync.timer`) with `chmod 600 /opt/garmin-map/.env` and `.htpasswd` on the entire vhost.

### Docker Compose

```bash
mkdir -p data/www && sudo chown -R 10001:10001 data && sudo chown 10001:101 data/www && sudo chmod 751 data && sudo chmod 2750 data/www
htpasswd -B -c deploy/.htpasswd user   # or: docker run --rm httpd:2.4-alpine htpasswd -nbB user 'password' > deploy/.htpasswd
printf 'MOJE_RUTE_API_TOKEN=%s\n' "$(openssl rand -hex 32)" > .env && chmod 600 .env
./deploy/preflight.sh && docker compose up --build -d

# Optional one-time Garmin Connect login and initial full sync (takes a few minutes per 100 activities):
docker compose run --rm -it api python /app/sync_garmin_map.py --login --base-dir /data
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
# Later "Sync Connect" and "Sync" (latest activity) in the UI are fast. To clean up after a failed start: docker compose down
```

Open `http://127.0.0.1:8080/` (or your HTTPS domain behind a reverse proxy) with HTTP Basic authentication (`deploy/.htpasswd`). **Single-tenant note:** all authenticated users on a self-hosted instance see the shared `tracks_data.js`, whereas in App / Google Drive mode (`?app=1`) every user sees only their own routes, and demo mode (`?demo=1`) shows only built-in demo routes. For LAN or domain access, add the host to `MOJE_RUTE_ALLOWED_HOSTS` in `.env` (e.g. `moje-rute.example.com` or `<LAN-IP>:8080`).

### Route Config Precedence & Environment Variables
`routes_config` is loaded from the first file found: `MOJE_RUTE_ROUTES_CONFIG` → `<base_dir>/routes_config.json` → `config/routes.local.json`.

* `MOJE_RUTE_BASE_DIR` — base data directory (default `/opt/garmin-map`; holds `planned_gpx/`, `courses_gpx/`, `archive_gpx/`, `.garminconnect/`, `www/`).
* `MOJE_RUTE_API_TOKEN` — **required** token (`>= 32` chars, `X-API-Token` or `Authorization: Bearer`) for all `/api/*` endpoints; over HTTPS the browser exchanges it for an `HttpOnly` session cookie (`MOJE_RUTE_SESSION_HOURS`, 30 days by default) (`--insecure-no-auth` allowed only on `127.0.0.1`/`::1`).
* `MOJE_RUTE_ALLOWED_HOSTS` — allowed `Host`/`Origin` entries (`host` or `host:port`, default loopback + bind host; `*` is rejected unless `--insecure-no-auth` is set).
* `MOJE_RUTE_TRUSTED_PROXY` — `1` only behind a trusted local proxy that strips `X-Forwarded-Host`.
* `MOJE_RUTE_SYNC_TIMEOUT` — sync script timeout in seconds (default `900` for full/--incremental, `180` for `MOJE_RUTE_SHORT_SYNC_TIMEOUT`).
* `MOJE_RUTE_ROUTES_CONFIG` — explicit path to JSON routes & `privacy_zones` config.
* `MOJE_RUTE_API_HOST` / `MOJE_RUTE_API_PORT` — API bind address and port (default `127.0.0.1:8089`).
* `MOJE_RUTE_PYTHON` / `MOJE_RUTE_SYNC_SCRIPT` — paths to Python interpreter and `sync_garmin_map.py`.

### API Endpoints (`api_server.py`)
* `GET /api/health` — service health check
* `GET /api/sync-status` — status and progress (`running` / `done` / `error`) of async sync jobs
* `GET /api/track-telemetry?id=<id>` — speed-by-distance, peak speed and HR distribution (`hr_dist`) from GPX
* `POST /api/upload-planned` — parse GPX/KML/KMZ/TCX/FIT and save (+ Garmin Course)
* `POST /api/sync-garmin` / `POST /api/sync-latest` — async (`202` + `job_id`) Garmin sync or latest activity fetch
* `POST /api/delete-planned` — delete local planned routes (`plan_*`)
* `POST /api/update-activity` — rename route and update category with Garmin Connect sync

---

## About the Project

My Routes (Moje Rute) is a personal project by Igor Mihevc ([LinkedIn](https://www.linkedin.com/in/igor-m-233625a/) · [GitHub](https://github.com/igormihevc)), built because no existing app showed all his GPS tracks across years on one map without sending them to a third-party server.

**Architecture.** Static PWA with no backend (vanilla JS, Leaflet, MapLibre, Three.js), data in browser IndexedDB. Cross-device sync runs directly through the user's Google Drive (`appDataFolder`, `drive.appdata` scope), with no server of ours. For advanced users there is a self-hosted option: Python API and Garmin Connect sync behind nginx, in Docker or systemd. Landing, demo and docs are deployed to GitHub Pages via GitHub Actions.

**Privacy as a requirement, not an add-on.** Privacy zones trim the start and end of tracks around configured locations, the OAuth token exists only in memory (never in `localStorage`), strict CSP with SRI for external libraries, and no third-party analytics or user identifiers inside the app (only anonymous aggregate counters on `mojerute.app`, with opt-out). Details in [PRIVACY.md](PRIVACY.md) / [PRIVACY.hr.md](PRIVACY.hr.md).

**Working with AI tools.** Implementation was done with Antigravity, and Claude served as security and code reviewer, for E2E tests (Playwright, Docker) and round-by-round specs. The author led the architecture, privacy decisions and acceptance of every change. Tests: Python `unittest`, `node --test` and CI on every push.

**Support.** My Routes is free and will stay free, with no ads, subscription or locked features. If you find it useful, you can buy the author a drink via [Revolut](https://revolut.me/igorzzvc) (Revolut account, card or Apple/Google Pay). The recipient on Revolut's page must be **Igor M**; if it shows another name, do not pay and [report it](https://github.com/moje-rute-app/moje-rute/security/advisories/new). The only official address is the one in this repository.

---

## Bugs, Suggestions & Releases

* **Bug or idea:** open an [Issue](https://github.com/moje-rute-app/moje-rute/issues) (HR/EN templates). Never attach GPX/FIT files with tracks around your home or work: trim them with a privacy zone or send a snippet without start/end.
* **Security vulnerability:** do not open a public Issue. Use [private vulnerability reporting](https://github.com/moje-rute-app/moje-rute/security/advisories/new) (see [`SECURITY.md`](SECURITY.md)).
* **Releases:** stable milestones are tagged and documented in [Releases](https://github.com/moje-rute-app/moje-rute/releases). Self-hosted setups can pin a version with `git checkout <tag>` (see [Updating](https://mojerute.app/docs/en/self-hosted/#5-updating-an-existing-installation)).

---

## Tests & Security

```bash
python3 -m py_compile api_server.py sync_garmin_map.py
python3 -m unittest discover -s tests -v
node --test tests/test_frontend.mjs
```

* Personal GPS data, `.garminconnect/` sessions, `.env`, `routes_config.json` and `www/tracks_data.js` are excluded in `.gitignore`.
* Privacy details are documented in [`PRIVACY.md`](PRIVACY.md) / [`PRIVACY.hr.md`](PRIVACY.hr.md).
* License: [`LICENSE`](LICENSE) (MIT).
