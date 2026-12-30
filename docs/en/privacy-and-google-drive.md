---
description: "How My Routes protects your privacy: routes stay in your browser or on your own Google Drive, with no server of ours, plus privacy zones for home and work."
---

# Privacy & Google Drive Sync

**Moje Rute** is designed as a *privacy-first* application with no user tracking, no analytics cookies, and no central server collecting your routes.

## 1. Local Storage in the Browser (`IndexedDB`)

When using the app on **GitHub Pages without a server** (*Open app*, `?app=1`):

* All files imported via **+ Upload** are stored locally in your browser in `IndexedDB` (`moje_rute_local_db`).
* Your routes are never sent to a third-party server — all parsing (`.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip`, `.json`) runs locally in JavaScript.
* Through the menu, you can create a JSON backup (**Export JSON**) or delete local data (**Clear local** — clears only the local browser, leaving your Google Drive backup untouched) at any time.
* **Automatic sport detection:** the GPX `<type>` tag (`road_biking`, `gravel`, `mountain_biking`, `hiking`, etc.) is read for every file, also inside `.zip` archives. GPX files without timestamps are imported as *Hiking* by default, with the option to enter a date.

### Importing Archives from Garmin, Strava, and Komoot (No Password Sharing)

* **Garmin Connect:** *Account → Data Management → Export Your Data* (`.zip`) or individual `.fit`/`.gpx` files.
* **Strava:** *Settings → My Account → Download Archive* (`.zip`), without API limits.
* **Komoot:** Open a tour → *Export GPS File* (`.gpx`) and drop the file into the upload dialog.

### Privacy Zones & Work Places

* In the **Route database** card click **Privacy zones & Work** and define circular zones around your home or workplace (default radius `300 m`, allowed `50`–`5000 m`; **Use map center** fills in the coordinates of the map center).
* **Automatic trimming:** for new imports, points at the start and end of the track that fall inside a zone are removed before saving. A route that lies entirely inside a zone keeps its distance and elevation but has no track on the map (`p: ""`). The **Route planner** warns about trimming before it saves, and does not save a route that lies entirely inside a zone.
* **Retroactive trimming:** **Apply privacy zones** trims routes already saved in `IndexedDB` and, if you are signed in, sends the trimmed versions to Google Drive.
* **Work places:** a location marked as *Work place (+ privacy zone)* automatically acts as a privacy zone **and** tags rides starting or ending there as commutes.
* Zones and places are stored only in this browser (`localStorage`: `moje_rute_privacy_zones`, `moje_rute_commute_places`) and are not synced via Google Drive; on another device you need to set them up again.

## 2. Routes Across All Devices: Sign in with Google

On the official app, simply click **Sign in with Google**. Nothing needs to be configured.

* Routes are saved in a **hidden app folder on your Google Drive**. The app cannot see your other files, and you do not see this folder among your regular Drive files.
* Only the `https://www.googleapis.com/auth/drive.appdata` permission is used. We do not request your email address or access to the rest of your Drive.
* **We have no server.** Routes travel directly from your browser to your Google Drive and back.
* The access token exists only while the page is open and is never persisted. When it expires, the app silently refreshes it or prompts **Sign in again**.
* On the device we store only an opaque Google account identifier to know whose local routes are stored. Your display name is shown in the app while signed in, but is not saved.

### Shared Computer

* If you sign in with your account on a device that already has routes from another Google account, the app **never merges them automatically**. It asks whether you want to remove them from the device or cancel.
* Routes imported while signed out are saved to your account only after you click **Save existing routes to this account**.
* **Sign out** revokes the app's access to your Drive and offers **Delete routes from this device**. We recommend doing this on a shared or public computer.

### Deletion and Revocation

* **Delete all routes from Google Drive** permanently removes everything the app stored on your Drive. Routes in the browser remain until you delete them with **Clear local**.
* You can also revoke access yourself at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
* Sync always pulls and merges remote Drive state first (`mergeRouteVaultState()`, with deletion *tombstones*), and `canPushRouteVault()` prevents an empty or smaller list from overwriting an existing Drive vault. If Drive cannot be read, nothing is written.

### Garmin Connect in Cloud Mode

The cloud version does **not** include automatic Garmin sync (that would require our server to hold your Garmin credentials). Export activities from Garmin, Strava, or Komoot (see above) and import them via **+ Upload**. For automatic Garmin sync, see [Self-Hosted Setup](self-hosted.md). If you run your own server, it can send new Garmin activities to the app's hidden folder on your Drive, and the app merges them when you sign in or click **Sync** ([Garmin bridge](self-hosted.md#6-garmin-bridge-to-the-cloud-app-google-drive)). That server is yours, not ours.

### Advanced: Custom Google Client ID (Forks & Self-Hosted)

If you run your own copy without built-in sign-in, you can enter your own OAuth Client ID under **Advanced: custom Google Client ID**:

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable **Google Drive API**.
2. On the **OAuth consent screen**, add the `.../auth/drive.appdata` scope and your email address as a *Test user*.
3. **Credentials → Create Credentials → OAuth client ID → Web application**, add the origin where you open the app under *Authorized JavaScript origins*.
4. Copy the `Client ID` (`...apps.googleusercontent.com`) and save it in the app.

Owners of the official deployment: see [Google Sign-In Maintenance](google-oauth-maintenance.md).

## 3. External Services Called from the Browser

* **CDN libraries (`unpkg.com`):** Leaflet, MapLibre GL JS, and Three.js load from `unpkg.com` with strict `sha384` Subresource Integrity (SRI) and a narrow CSP; MapLibre and Three.js only when a 3D view is opened.
* **Cloudflare Web Analytics (landing page and documentation on GitHub Pages only):** aggregated page visit counts without cookies and without personal or GPS data. The beacon is never loaded in `/app/` or on self-hosted instances, though on `moje-rute-app.github.io` the landing (`/`) and `/docs/` share an origin (and therefore `IndexedDB` / `localStorage`) with `/app/`.
* **Landing & public app aggregate counters (own Cloudflare Worker on `mojerute.app/metrics/event` and `moje-rute-analytics.moje-rute.workers.dev`):** clicking main landing links and key milestones in `/app/` **only on `https://mojerute.app`** (never on self-hosted or local setups) send an anonymous event: event name, language, path, short label (`new`/`returning`, import format, `stats`/`cube`) and coarse screen class (`mobile`/`desktop`), without any user identifier. The browser keeps only the date of the last visit locally (`moje_rute_last_visit`) and reports only the first visit of that day, week or month (`app_active`, plus `app_heartbeat` every 5 min while the tab is active). No cookies and no GPS data; the Worker does not store IP addresses or User-Agent (`observability.enabled = false`). Can be disabled in `/app/` under *Privacy zones & Work* (which immediately deletes the local date). Self-hosted instances send `selfhosted_heartbeat` only when `MOJE_RUTE_TELEMETRY_PING=1` is explicitly enabled.
* **Google (only when signed in):** `accounts.google.com` for sign-in and `www.googleapis.com` for your hidden Drive folder.
* **Map tiles and public layers:** the default basemap is **Google Map**, alongside Esri, OpenTopoMap, CyclOSM, Waymarked Trails, and OpenStreetMap public GPS traces; they receive only HTTP requests for tiles in the visible viewport.
* **Browser geolocation (`navigator.geolocation`):** used on open (if permitted) and during live navigation to center the map and compute distance; coordinates never leave your device.
* **Elevation tiles (3D Cube / Flyover):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
* **Surface & points of interest (only on user click):** Overpass API, Nominatim, and Wikipedia GeoSearch receive sampled coordinates of the selected route only when you click **Surface (OSM)** or **Discover places**. Nominatim also receives the place name you type when you click **Place (10 km)**.
* **Route planner (only while you use it):** FOSSGIS Valhalla (`valhalla1.openstreetmap.de`) receives the coordinates of the points you place, and for elevation also the track calculated between them. If it does not respond, BRouter (`brouter.de`) receives the same points. Segments drawn as **Straight** are not sent anywhere. Your existing routes are not sent.
* **Support via Revolut (only on user click):** the "Support the project (Revolut)" link only opens `revolut.me` in a new tab (`rel="noopener noreferrer"`, no page address is sent). No Revolut script, image or cookie is loaded into the landing page, the app or the documentation; the payment and the payer's data are handled solely by Revolut under its own privacy policy.

## 4. External Calls in Self-Hosted Sync & Origin Privacy

* **Historical weather (Open-Meteo):** `sync_garmin_map.py` sends the route's **midpoint** rounded to 2 decimal places (`~1.1 km`) and date; can be disabled completely via `--no-weather` or `MOJE_RUTE_DISABLE_WEATHER=1`.
* **OSRM gap routing:** for MTB rides with GPS gaps > 350 m, public OSRM (`router.project-osrm.org`, enabled by default) is used; can be pointed to your own server (`MOJE_RUTE_OSRM_URL`) or disabled (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1`).
* **Privacy zones (`privacy_zones`):** in `routes_config.json`, define circular privacy zones (`lat`, `lon`, `radius_m`) that automatically trim the start and end of **both completed activities and planned routes (`planned_gpx/` and Garmin `courses`)** before writing `tracks_data.js`, while raw GPX files remain untouched:

```json
{
  "privacy_zones": [
    { "name": "Home", "lat": 45.8150, "lon": 15.9819, "radius_m": 400 }
  ]
}
```

* **User isolation (Demo vs Self-Hosted):** in App (`?app=1`) mode, each user sees **only their own routes** in their browser (`IndexedDB`) and their Google Drive `appDataFolder`, without demo routes. Demo view (`?demo=1`) shows only the built-in demo routes and never reads or writes `IndexedDB`, Google Drive, privacy zones, work places or the saved map view, so it is safe to share or screenshot. Demo routes are never saved to Google Drive. In contrast, a Self-Hosted instance has no multi-user database isolation — all authenticated users on the same instance share `tracks_data.js`.
* **Shared origin on GitHub Pages:** if self-hosting on `<org>.github.io`, remember that all Pages projects under the same organization share `IndexedDB`/`localStorage` — for production self-hosting, use a custom domain or one Pages repository per organization. On the public portal, Cloudflare Web Analytics intentionally stays only on the landing page (`/`) and docs (`/docs/`), never in `/app/`, with the recommendation to separate `/app/` onto its own subdomain/origin for full origin isolation.
