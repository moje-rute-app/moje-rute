# Privacy Policy — My Routes (Moje Rute)

> **English:** [PRIVACY.md](PRIVACY.md) · **Hrvatski:** [PRIVACY.hr.md](PRIVACY.hr.md)

**My Routes (Moje Rute)** is designed as a *privacy-first* application with no user tracking, no analytics cookies and no third-party central server.

## What stays locally on your device / server
- **Demo view (`?demo=1`):** shows only the built-in demo routes and never reads or writes your data (`IndexedDB`, Google Drive, privacy zones, work places, saved map viewport, device location).
- **Browser import (GitHub Pages, `?app=1`):** files imported via **+ Upload** are stored locally in **IndexedDB (`moje_rute_local_db`)** and are never sent to third-party servers; export is available via **Export JSON**.
- **Google Sign-In (optional):** see the *Google Sign-In and Google Drive* section below.
- **Browser geolocation:** on open and when clicking the locate button, the app may request `navigator.geolocation` (only with browser permission) to center the map and power trail navigation; your current position is used strictly locally in the browser and never sent to our server.
- **Self-hosted archive and routes:** `www/tracks_data.js`, `planned_gpx/`, `courses_gpx/`, `archive_gpx/` stay exclusively on your own server (`tracks_data.js` is written with `0640` permissions by default).
- **Garmin Connect OAuth tokens** (`.garminconnect/` with `0700`/`0600` permissions) and personal configs (`routes_config.json`, `activity_overrides.json`, including optional `privacy_zones` for trimming route starts/ends around your home) are stored locally and excluded from Git.
- **Browser settings:** gear, heart rate thresholds (`HRmax`/`HRrest`), and last viewport are stored locally in `localStorage` / `sessionStorage`, and offline map tiles in `Cache API` (`moje-rute-tiles-v1`). On a self-hosted instance that supports session cookies, `MOJE_RUTE_API_TOKEN` is exchanged for the `HttpOnly` cookie `moje_rute_session` (30 days by default, not renewed by use) and removed from `localStorage`; on a non-local `http://` address the token stays in `localStorage` (local Docker on `http://127.0.0.1:8080` requires `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`).

## Google Sign-In and Google Drive

In short: your routes go directly from your browser to **your** Google Drive. We have no server that sees them.

- **What is stored and where:** routes in your browser (`IndexedDB`) and in the app's hidden folder on your Google Drive (`moje_rute_vault_v1.json`). On the device we only remember an opaque Google account identifier (`permissionId`) so local routes never merge onto another account. Your account display name is shown while signed in, never saved. We never request your email address.
- **Scope:** only `https://www.googleapis.com/auth/drive.appdata`. The app only sees its own hidden folder, never your other files, and cannot share anything.
- **Access token** exists only in memory while the page is open. It is never stored in browser storage, cookies or the URL.
- **Sign out** revokes access (`revoke`) and offers to delete local routes from the device.
- **Deletion:** the **Delete all routes from Google Drive** button deletes everything the app stored. You can also revoke access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
- **Google API Services User Data Policy & Limited Use:** data obtained through Google APIs is used solely to store and sync your routes across your devices. We do not transfer it to third parties, use it for advertising, sell it, use it for model training, and nobody on our side reads it. Usage complies with the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including *Limited Use* requirements.
- **Which third parties see traffic:** Google (sign-in and Drive) and map tile servers (listed below). On `mojerute.app` we use only our own anonymous aggregate usage counters (described below), with no cookies, IP logging, GPS data, or user tracking.

## External services called directly from the browser
- **CDN libraries (`unpkg.com`):** JavaScript and CSS libraries (`leaflet@1.9.4`, `maplibre-gl@5.24.2`, `three@0.147.0`) are loaded from `unpkg.com` with strict `sha384` Subresource Integrity (SRI) checks.
- **Cloudflare Web Analytics (landing page and docs on GitHub Pages only):** cookie-less aggregate visit counting without cross-site tracking or personal data / GPS collection (`static.cloudflareinsights.com` / `cloudflareinsights.com`). The beacon is never loaded inside `/app/` or self-hosted setups, though on `mojerute.app` the landing (`/`) and docs (`/docs/`) share the origin (and therefore `IndexedDB` / `localStorage`) with `/app/`, so a script on the same origin could in theory also attempt the GIS token flow.
- **Landing & public app aggregate counters (own Cloudflare Worker on `mojerute.app/metrics/event` and `moje-rute-analytics.moje-rute.workers.dev`):**
  - On the landing page, clicking the main CTA links sends one anonymous event (event name, language, page path, button label, and coarse screen class `mobile`/`desktop`).
  - Inside `/app/` **only on `https://mojerute.app`** (never on self-hosted or local setups), key usage milestones are counted at most once per page load per event/label pair (plus a lightweight `app_heartbeat` every 5 min while the tab is visible). The event name, interface language, path `/app/`, coarse screen class (`mobile` for `< 640px`, `desktop` for `>= 640px`), short label (`new`, `returning`, `gpx`, `fit`, `zip`, `stats`, `compare`, `2d`, `cube`, `grid`, `completed`, `planned`, `webgl_flyover`, `webgl_cube`, `day`, `week`, `month`) are sent. **No user or device identifier is sent.** To count active users, the browser keeps only the date of the last visit locally (`moje_rute_last_visit`) and tells the server only that this is the first visit of that day, week or month (`app_active`); the date itself is not sent. The events are (`app_session_demo`, `app_session_own`, `app_active`, `app_heartbeat`, `app_route_open`, `app_import_file`, `app_import_zip`, `app_drive_connected`, `app_explorer`, `app_3d_flyover`, `app_3d_cube`, `app_share_card`, `app_stats_or_compare`, `app_error_cat`). No cookies, no route/GPS data, and the Worker does not log IP addresses or User-Agent (`observability.enabled = false`). Enabling opt-out under *Privacy zones & Work* immediately deletes `moje_rute_last_visit` and stops all sending.
  - **Self-hosted instances:** by default **never** send telemetry. Only if an administrator explicitly sets `MOJE_RUTE_TELEMETRY_PING=1`, the server sends `selfhosted_heartbeat` once every 24h (random `instance_id` and version, no IP, domain, or routes).
- **Google Sign-In and Drive (only if you sign in):** `accounts.google.com` (sign-in) and `www.googleapis.com` (hidden app Drive folder).
- **Map tiles and public layers:** default basemap is **Google Map** (`gmap`), alongside Google Satellite/Terrain, Esri, OpenTopoMap, CyclOSM (`tile-cyclosm.openstreetmap.fr`), Waymarked Trails and OpenStreetMap public GPS traces (`gps-*.tile.openstreetmap.org`), receiving standard HTTP tile requests for the current viewport.
- **Elevation and terrain (3D Cube / Flyover / DEM):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
- **Historical weather (during self-hosted server sync):** Open-Meteo (`archive-api.open-meteo.com`, `api.open-meteo.com`) receives only the route midpoint rounded to 2 decimal places (`~1.1 km`) and date (can be disabled with `--no-weather` or `MOJE_RUTE_DISABLE_WEATHER=1`).
- **GPS gap routing (during self-hosted server sync):** public OSRM server (`router.project-osrm.org`, enabled by default) receives start/end coordinates of gaps longer than 350 m on MTB rides; can be replaced with your own instance (`MOJE_RUTE_OSRM_URL`) or disabled (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1`).
- **POIs and surface analysis (on user click):** Nominatim, Overpass API (`overpass.openstreetmap.fr`, `overpass-api.de`, `overpass.private.coffee`) and Wikipedia GeoSearch receive sampled route coordinates only when you click the corresponding button.
- **Route planner (on user action):** FOSSGIS Valhalla (`valhalla1.openstreetmap.de`, for routing and elevation) and BRouter (`brouter.de`, as fallback) receive only the waypoint coordinates you place while using the built-in route planner, and for elevation Valhalla also receives the track calculated between them. Segments drawn as **Straight** are not sent.

## Note for the public GitHub Pages deployment
- When using the public deployment on `https://mojerute.app`, `IndexedDB` (`moje_rute_local_db`) and `localStorage` share the organization's origin — therefore no unrelated Pages projects are allowed under the same GitHub organization (or use your own fork/custom domain). The Cloudflare Web Analytics beacon is deliberately loaded only on the landing (`/`) and docs (`/docs/`), never in `/app/`; moving `/app/` to a separate subdomain/origin is recommended for full origin isolation.

## Recommendation for public self-hosting
If you expose your own instance on the internet, **always** use an HTTPS reverse proxy with authentication on the **entire vhost** (including `/` and `tracks_data.js`, not just `/api/`), set a strong `MOJE_RUTE_API_TOKEN` (`>= 32` chars) and configure `MOJE_RUTE_ALLOWED_HOSTS`.
