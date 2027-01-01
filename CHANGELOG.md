# Changelog — Moje Rute

> **Hrvatski:** [CHANGELOG.hr.md](CHANGELOG.hr.md)

All notable changes to **Moje Rute** are documented in this file.

## [Unreleased]

### Added
- **Multi-track GPX merge or separate choice:** when importing a GPX file with multiple routes (both in the browser and on self-hosted upload), the picker lets you choose which routes to import, and when 2 or more are selected asks whether to import each separately (default) or merge them into a single route.
- **Delete Garmin Connect planned routes (self-hosted):** when Garmin is connected, planned routes (`course_<id>`) can be permanently deleted from both Moje Rute and Garmin Connect via an explicit confirmation dialog. A local GPX backup is saved to `courses_gpx/trash/`, nothing is deleted if Garmin returns an error, the backup fails, or the configuration cannot be read, and routes listed in `mtb_planning_course_ids` remain protected.
- **Multi-track GPX selection (self-hosted):** when uploading a GPX file with multiple `<trk>`/`<rte>` entries to the server, the app displays a picker to import one or more routes, properly reporting Garmin errors and partial success.
- **Self-hosted session cookie (UI, D2):** the app automatically exchanges `MOJE_RUTE_API_TOKEN` for the `HttpOnly` cookie `moje_rute_session` (30 days by default, not renewed by use) and removes the token from `localStorage` only after confirming `/api/health` without the header; demo mode (`?demo=1`) sends `credentials: "omit"` on `/api/`. On a non-local `http://` address the token stays in `localStorage`; local Docker on `http://127.0.0.1:8080` requires `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`.
- **Self-hosted session cookie (server, D1):** added `POST /api/session`, `POST /api/session/logout`, the `"session"` feature in `/api/health`, and environment variables `MOJE_RUTE_SESSION_HOURS` (default `720`, range `1`–`720`) and `MOJE_RUTE_SESSION_COOKIE_INSECURE` (default `0`). The `moje_rute_session` cookie (`HttpOnly; SameSite=Strict; Path=/api/`, `Secure` by default) carries an HMAC-SHA256 signed value without the token and requires strict origin checks (`Sec-Fetch-Site: same-origin` / exact `Origin` host and port).

### Changed
- **Map and Planned in one view:** the navigation has three tabs (Overview, Map, Stats). Pick planned routes with the **Completed**, **Planned** and **+ Planned** buttons on the map itself.
- **Phone, top bar:** km / mi, HR / EN, theme and **Install** moved to the **☰** menu, and the **Filters** button has a funnel icon and a label.
- **Phone, basemap:** on a narrow screen the **Maps** button shows only its icon, so it does not cover the filters.
- **App icon:** the installed app, the browser tab, the documentation and the app and home page headers have a new mark: a bicycle below a mountain, because the app is for hiking too. An app that is already installed may get the new icon with a delay or only after reinstalling.
- **Route planner on a computer:** with the left panel closed, the planner tools sit below the buttons on the map.
- **Faster first start:** the 3D libraries (MapLibre, Three.js) load only when you open the **3D Cube** or **Flyover**. Opening a 3D view for the first time therefore needs a connection.

### Fixed
- **Multi-track GPX import in browser:** a GPX file with multiple `<trk>` or `<rte>` entries and no timestamps now imports as separate routes (with their own `<name>` or numbered file name) instead of merging them with a straight jump between tracks. Files with timestamps and multiple `<trkseg>` inside a single `<trk>` keep the existing behavior. A planned route imported again is now recognised by its track, so a later import no longer duplicates it, and different routes of equal length are not skipped.
- **Garmin planned routes (`courses`) sync:** quick sync (`--latest`) now also refreshes planned routes from Garmin Connect (added, deleted, and renamed, compared against the published `tracks_data.js`), tolerates unexpected or empty responses from Garmin, and keeps routes listed in `mtb_planning_course_ids` from the local archive even if deleted on Garmin Connect (until their ID is removed from the config).
- **Weak signal:** when the network hangs instead of failing, the app opens from its saved version after a few seconds at most. Before, it waited forever.
- **English translation:** messages that stayed in Croatian in the English interface are now translated: loading and changing the basemap in the 3D Cube, the Garmin sync, GPS errors during navigation, heart rate zones, and sign-in and Google Drive errors.
- **Route planner and privacy zones:** before saving in the browser the app warns that a start or end inside a zone will be cut off. A straight segment is cut only inside the zone (before, a two-point route was left without a track), and a route entirely inside a zone is not saved.

---

## [v1.0.1] — 2026-12-29

### Fixed
- **Route planner, changing the profile and deleting a point:** the route is recalculated. In v1.0.0 the old line stayed on the map while **Save planned** and **GPX** did nothing.
- **Route planner, drawing over existing routes:** a click adds a point and no longer opens the card of the route under the cursor.
- **Route planner, fast clicks:** a late router response after **Undo** or inserting a point no longer puts a deleted segment back into the route.
- **Route planner, straight segments:** they stay straight when other points are moved or deleted.
- **Route planner, Overview and phone:** clicking the small map in Overview no longer adds points; on a phone the tools sit at the bottom of the map and do not cover the **Maps** button, and **Plan route** closes the side panel.
- **Route planner, units:** elevation gain and the elevation profile follow the km / mi setting.

---

## [v1.0.0] — 2026-12-29

### Added
- **Built-in Route Planner (`Plan route`):** plan and edit routes directly over your personal routes, heatmap, and Explorer squares using FOSSGIS Valhalla (`mtb`, `gravel`, `road`, `hike`, with tuned `use_roads`) and BRouter fallback, with **Straight** line mode, click-on-line via-point insertion, marker dragging/removal, SVG elevation profile with cursor tooltip and map marker, **GPX** export, and saving to **Planned** (plus optional **Garmin Connect** sync on self-hosted instances).

### Changed
- **Floating basemap picker on map (WikiLoc style):** moved the map basemap selector out of the top navigation bar into a floating **Maps** / **Karte** pill button with a popover menu in the top-right corner of the map (`#mapFullHost`), freeing space in the top bar on desktop and mobile; the selected basemap is persisted in `localStorage`.

### Fixed
- **Version shown in the app:** the footer and the Help dialog show v0.9.7 instead of v0.9.6. `tools/sync_version.py` and the test now cover `www/app.js` too.
- **Self-hosted, editing a route:** if `activity_overrides.json` is corrupt, the API returns an error and changes nothing (Garmin Connect included). It used to overwrite the file with only the new edit, losing all earlier ones.
- **Self-hosted, deleting a planned route:** if map regeneration fails, the GPX and its `meta.json` entry are restored instead of the route being lost.
- **Telemetry without identifiers:** the app no longer sends a random ID (`moje_rute_cohort`) and deletes it from the browser. Active users are counted per day, week and month by having the browser itself report the first visit in each period (`app_active`), and the Worker discards any ID coming from a browser.

---

## [v0.9.7] — 2026-12-22

### Added
- **Route direction arrows:** selected routes at zoom `>= 12` display direction arrows along visible viewport segments (`~90 px` fixed spacing, phase anchored to segment start, reversed with **Reverse**).
- **Single-source `VERSION`:** added root `VERSION` file and `tools/sync_version.py` (`--check`) so `site/index.html`, `site/en/index.html`, `www/index.html`, and changelogs always read from one place.

### Changed
- **Landing page (`mojerute.app`):** mobile-first hero with interactive demo (`?demo=1`) as primary CTA, real app screenshots (`site/img/app-*-{hr,en}.webp`), and unified Croatian tone.
- **Breaking — self-hosted `MOJE_RUTE_ALLOWED_HOSTS=*` & proxy env cleanup:** `api_server.py` now refuses to start with `MOJE_RUTE_ALLOWED_HOSTS=*` unless `--insecure-no-auth` is enabled (explicit hosts are required in production), and removes the legacy `MOJE_RUTE_TRUST_PROXY` alias in favor of `MOJE_RUTE_TRUSTED_PROXY=1`.
- **Privacy & tooling:** aligned `PRIVACY.md` / `PRIVACY.hr.md` with per-page-load metric deduplication and labels, removed hardcoded `DEFAULT_ACCOUNT_ID` from `tools/cf_metrics_report.py`, and preserved the existing `sw.js` version prefix (`v70`) in `tools/bump_sw_version.py`.

### Fixed
- **Demo route data:** the Velebit — Master Road route now shows its real ascent (+934 m, previously +313 m).
- **Map label language:** Google basemaps now follow the app language (HR/EN) instead of mixing Cyrillic, Hungarian, and English names. Tiles already saved for offline use keep working.
- **Elevation profile:** short routes with dense points no longer show "max 0.0%".
- **Importing files into the browser:** Upload (GPX/FIT/TCX/KML/ZIP) no longer ends with "files is not defined". Since the usage counters were added, routes were saved, but the view was not refreshed and Google Drive sync was skipped until the next page load.
- **Deleting a local route in Overview:** Google Drive sync now runs right after the delete; an undefined variable used to stop it.
- **Privacy zones & Work:** "Use map center" fills in the coordinates again when opened from Overview.
- **Demo map:** opens on all demo routes instead of zoomed in on the start of the first one, and "Fit view" works again.
- **Overview after Planned:** the map and its counter return to completed routes.
- **CI:** ESLint `no-undef` check for `www/*.js`, which catches undefined variables before deploy.
- **SEO after moving to `mojerute.app`:** the old `moje-rute-app.github.io/moje-rute/` redirect pages no longer carry `noindex` and now exist for every sitemap URL, so Google moves the landing page and docs to the new address instead of keeping the old one as canonical. Old English doc URLs on `mojerute.app` redirect with a real 301 (`_redirects`) and their canonical points to `mojerute.app`; the issue template links to the new docs.
- **Self-hosted sign-in (Basic Auth):** `deploy/nginx_rute.conf` and `deploy/nginx_docker.conf` now send signed-out users from the home page to `/api/prijava`, which the service worker skips. Previously, a browser with the service worker installed showed an error instead of the password prompt. Icons, `sw.js`, and the PWA manifest no longer trigger a second password prompt.

---

## [v0.9.6] — 2026-12-19

### Security
- **MapLibre GL JS `4.7.1` → `5.24.2`:** upgraded the UMD bundle, CSP allowlist, and `sha384` SRI hashes to fix **GHSA-jrc7-96c5-q579 / CVE-2026-85061** (critical XSS via attribution), alongside automated OSV/GHSA CDN advisory checks (`tools/check_cdn_advisories.py`).

### Fixed
- **3D views i18n (`HR / EN`):** `Flyover` and `3D Cube` buttons (`Pause`, `Relief 2.0×`) and elevation/error labels now follow `tr()` and keep `data-en` / `dataset.hrText` synchronized across language switches.

---

## [v0.9.5] — 2026-12-18

### Changed
- **Custom domain & Cloudflare Pages (`mojerute.app`):** migrated the public portal (`/`), English landing (`/en/`), PWA app (`/app/`), documentation (`/docs/`, `/docs/en/`), `sitemap.xml`, `robots.txt`, and `moje-rute-analytics` allowed origin from `moje-rute-app.github.io/moje-rute/` to `https://mojerute.app/`.
- **Deployment & Redirects:** `pages.yml` now deploys `_pages` to Cloudflare Pages (`moje-rute`) and publishes lightweight canonical/meta-refresh redirects from `moje-rute-app.github.io/moje-rute/*` to `https://mojerute.app/*`.
- **Runtime detection:** `isStaticHostedRuntime()` recognizes `mojerute.app` alongside `github.io` and `pages.dev`.

---

## [v0.9.4] — 2026-12-17

### Fixed
- **3D Cube Share (`#cubeShareBtn`):** fixed `ReferenceError` on undeclared `activeTrack` in `captureCubeShareSnapshot()` using `cubeTrackId`, so sharing directly from the 3D Cube works reliably.
- **Privacy zones in 3D Cube:** `openCube3D()` now trims route start/end points inside browser privacy zones (except in demo mode) before rendering, matching the 2D card and Share PNG.
- **Mobile 3D Share & UI:** 3D snapshot in Share PNG uses `contain` instead of `cover` (portrait mobile canvases no longer crop half the route), basemap buttons stay on one line, and the weather badge remains visible on *Commuting* rides.

---

## [v0.9.3] — 2026-12-17

### Added
- **1-click "Share" PNG route card (`#shareCardModal`):** generates a shareable route image locally in the browser (`16:9` or `1:1`) with a map (**OSM**, **Topo**, **Satellite**, **Dark**, or a custom **3D Cube** angle), key metrics (`km/h` or pace `/km`), heart rate and gear badges, and an elevation profile with `HC` / `Cat. 1–3` climb labels. Respects privacy zones and supports native mobile *Share*.
- **Share from 3D Cube (`#cubeShareBtn`):** after adjusting the camera angle, relief, and basemap in the 3D Cube, one click sends that exact 3D view straight into the Share PNG card.
- **Commuting system:** purple commute track color (`#a855f7`) on the map and mini-cards, quick `Commuting` checkbox on cycling feed cards (without changing the activity type), *All / No commutes / Commuting* filters on Overview, and a `Commute` checkbox in *Edit*.
- **Step-by-step user guide (HR/EN 1:1):** new `docs/upute-za-koristenje.md` and `docs/en/how-to-use.md` pages with a direct way back to the app from the documentation header.
- **SEO & Landing (EN/HR):** dedicated English landing page `/en/`, `robots.txt`, deduplicated `sitemap.xml`, `FAQPage` JSON-LD, and new app icons (`icon-192.png`, `icon-512.png`, maskable).
- **Garmin Drive inbox bridge:** automatic merging of new and planned activities from self-hosted Garmin sync via the hidden Google Drive `appDataFolder` (`tools/drive_inbox_push.py`).

### Fixed
- Category filter buttons on Overview (`#homeFeedPills`) now immediately filter the map above the list as well and reset any active *Commuting* map filter.
- Mini-maps in Recent activities draw the route line and start/end markers again.
- Isolated `?demo=1` from user data (IndexedDB, Google Drive, and privacy zones are never mixed with demo data).
- Mobile fixes: landing hamburger menu breakpoint (`1240px`), bottom app navigation, `40 px` 3D close buttons, and icon-only app button in narrow docs headers (`<380px`).
- Local *Gear* tab now populates from browser-imported routes as well (e.g. Strava ZIP).

---

## [v0.9.2] — 2026-12-16
- English `README.md` and `PRIVACY.md` (1:1 with Croatian).
- International demo routes (11+2 real GPX/OSRM tracks with bilingual names).
- 3D Cube: pan support and balanced ACES lighting for light topographic basemaps.
- Switching local routes between completed and planned in the *Edit* modal.

---

## [v0.9.0] — 2026-12-12
- First public release of **Moje Rute** (*Zero-Backend* browser PWA + optional Google Drive `appDataFolder` sync + self-hosted Docker / Python backend with Garmin Connect sync).
