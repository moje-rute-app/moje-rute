---
description: "My Routes user guide: importing GPX, FIT, TCX, KML and Garmin/Strava ZIP files, filters, heatmap, 3D terrain, climbs, statistics and navigation."
---

# User Guide

## Getting Started

* **Open app (`?app=1`):** starts the app without the built-in demo routes — you can sign in with your Google account (your routes are kept in a hidden folder on your Google Drive) or continue locally in the browser (`IndexedDB`). The chosen mode is remembered in the browser (`moje_rute_mode`).
* **Demo (`?demo=1`):** shows **only** the built-in sample routes for browsing without signing in. Demo view does not read or change your data: it does not show your routes, restore your last map view or your location, read privacy zones, accept uploads or connect to Google Drive. The *Open app* button takes you to your own workspace (`?app=1`).
* **Units & language:** the `km / mi` and `HR / EN` toggles in the top bar (in the **☰** menu on a phone) work at any time. All stored data remains metric; conversion is applied on display only (`mi`, `ft`, `mph`, `min/mi`, `°F`).

The app is split into three main views: **Overview**, **Route Map** and **Stats** (with dark and light themes and mobile navigation).

## 1. Overview & Search

* **Activity summary & My stats:** a quick weekly/monthly overview, total routes, distance, elevation gain, hours and latest routes (including the **No commutes** and **Commuting** filters).
* **Cycling categories & commuting:** cycling routes are classified by activity type (`Road`, `Gravel`, `MTB`, `Cycling`), regardless of distance. The **Commuting** tag (`cm`) is a separate flag: it can be set manually when editing a route (**Commute**), with the **Commuting** checkbox on a route card in the list or automatically by defining places (e.g. *Home* and *Work*, default radius 300 m) in `commute_places` / `localStorage` (`moje_rute_commute_places`). A manual tag always wins.
* **Commute place privacy:** every place defined in `commute_places` (and `moje_rute_commute_places`) is automatically added to the effective *privacy zones* (union with `privacy_zones`, using the larger radius), so the start and end of a route inside the radius are trimmed before the public track is written, while `cm` is still computed on the full track. Because the public demo shares an origin, it is advisable to set these places on a *self-hosted* instance (on the demo, `moje_rute_commute_places` is also cleared by *Clear local*). Setting them up in the browser is described in [Privacy & Google Drive](privacy-and-google-drive.md#privacy-zones-work-places).
* **Goals & Gear:** yearly distance goal, cycling Eddington number (`E`) and gear wear.
* **Map on top:** in Overview you can scroll the cards below while the map stays at the top.

## 2. Route Map & Layers

* **All routes on one map:** your entire cycling, walking and hiking history is drawn at once with a fast 2D Canvas renderer.
* **Quick filters on the map:** **Completed**, **Planned** and **+ Planned** (planned alongside completed).
* **Base maps:** Google Map / Satellite / Terrain, **CyclOSM** (bike trails), Esri Dark / Topographic / Satellite and OpenTopoMap.
* **Route planner (Plan route button in the left panel):** draw a route along trails and roads or as a straight line, with an elevation profile, saving to **Planned** and GPX export.
* **Personal Heatmap (Heatmap button in the top bar):** additive 256-step density of your passes, computed locally from your own routes, respecting the active sport, date and search filters.
* **Public layers (left sidebar):** *MTB trails*, *Hiking* and *Cycling* (official marked routes from `Waymarked Trails`) and **Public GPS** (anonymous public GPS traces from OpenStreetMap, useful for discovering unmarked trails).
* **Squares (Explorer Tiles Z14):** the **Squares** button in the top bar shows total visited squares, the largest connected cluster and your **Max Square (`N×N`)**.
* **Filters:** category (`Road`, `Gravel`, `MTB`, `Cycling`, `Hiking`, `Walking`, `Planned`), search by name, gear, date/year range and a 10 km radius around a searched place, with the map location and zoom remembered.

## 3. Route Card, ClimbPro & Surface Analysis
Clicking any route opens a detailed card (on mobile with *swipe down* support):

* **ClimbPro climb categorization:** automatic climb detection (`HC`, `Cat. 1`–`Cat. 4`), showing length, elevation difference and average gradient on a clickable profile (a click zooms the map onto the climb).
* **Surface (OSM):** share of surface types along the route (*Paved / Asphalt*, *Gravel*, *Forest / Dirt road*, *Trail / Singletrack*) using the public Overpass API with automatic failover.
* **Route heart-rate zones:** time distribution across `Z1–Z5` heart-rate zones.
* **Pass comparison:** if you have ridden the same route several times, the card compares average speed and duration across all repeats.

## 4. 3D Terrain Cube & 3D Flyover
Available for all cycling, hiking and planned routes:

* **3D Cube (CubeTrek style):** Three.js 3D relief terrain block with a clean satellite/topographic texture without lodging icons, adjustable relief (`1.5×`–`3.0×`), steepness analysis (`>30°` to `50°+`) plus rotate, pan (right-click or the `Pan` button) and zoom.
* **3D Flyover:** animated MapLibre GL JS camera above the terrain with a dynamic activity icon (bike or hiker), speed and gradient HUD, clickable elevation profile, and markers for the highest point (`▲ Summit`) and top speed (`Max`).

## 5. On-Trail Navigation (`Follow route`)

* Live GPS position tracking along a planned or completed route, with *heading* orientation, turn arrows (*Turn-by-Turn*), an off-route warning (`>50 m`) and the **⇄ Reverse** button.
* **Offline map:** pre-caches map tiles along the route in the `Cache API`.

## 6. Stats (7 Tabs)

1. **Summary:** weekly, monthly, yearly and all-time overview with the **Breakdown** table and pagination.
2. **Years & Months:** stacked bar charts with **interactive filtering by clicking the KPI cards** (*Cycling (all)* with *MTB*, *Gravel*, *Road*, *General / City* sub-filters, plus separate *Hiking* and *Walking*).
3. **Calendar:** activity matrix through the year with a sport filter.
4. **Records & YTD:** personal records, longest daily streak, Eddington number and year-to-date comparison.
5. **Analysis & Trends:** activity by weekday, seasonality, route lengths, weather extremes and the Top 10 hardest routes.
6. **Training & HR:** Banister **TRIMP**, **Fitness (CTL)**, **Fatigue (ATL)**, **Form (TSB)** and **Z1–Z5** distribution with adjustable `HRmax`/`HRrest` values.
7. **Gear:** distance and service intervals for your gear.

## 7. Exporting & Importing Routes (Strava, Garmin, Files)

All files are processed locally in your browser (without uploading to our server). When signed in with Google, imported routes automatically sync to the hidden `appDataFolder` on your Google Drive.

- **Supported formats:** `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json`, gzipped files (`.fit.gz`, `.gpx.gz`, `.tcx.gz`), and `.zip` archives (up to 50,000 entries and 4 GB unpacked, 25 MB per GPS file, nested `.zip` archives up to 1 GB and 2 levels deep). Larger files are skipped and shown separately in the message after import.
- **Strava bulk export:** in Strava, go to *Settings → My Account → Download your account → Get Started → Request download*, then download from the email your `export_*.zip`. Drop the entire ZIP into **Upload** — the app decompresses `.fit.gz` / `.gpx.gz` / `.tcx.gz` tracks and reads **`activities.csv`** to preserve your activity names, sport types (`Road`, `Gravel`, `MTB`, `Hiking`, `Walking`), `Commute` flags, and gear. Unsupported sports (e.g. running, swimming) are skipped automatically.
- **Garmin Connect bulk export (GDPR):** request your data export (*Export Your Data*) in Garmin Account Management and download the ZIP. Drop the whole ZIP or the individual `DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip` files into **Upload**. Nested ZIP archives are extracted automatically, and cycling, hiking and walking activities are imported. The sport is read from the FIT file. If the export is in ZIP64 format (larger than 4 GB) or the file is larger than 1.8 GB, extract it on your computer and select all `UploadedFiles_*_Part*.zip` files at once.
- **Individual files:** import `.gpx`, `.fit`, `.tcx`, or `.kml`/`.kmz` files from any device or platform (Garmin, Komoot, RideWithGPS, Suunto).
- **Sharing from other apps (Android):** once the app is installed (**Install**), **Moje Rute** appears in the **Share** menu of other apps (Files, Gmail, WhatsApp, Komoot, etc.). A shared file opens in the **Upload** window, and you start the import by clicking **Import into app**. Files are not sent to any server. If you installed the app before this feature and **Moje Rute** does not appear in the **Share** menu, uninstall it and install it again.
- **Strava and Garmin Connect on mobile:** their mobile apps share only a link, not a file. If you share a link, the app does not open it but explains what to do. Export the GPX on the web (*strava.com*: activity → *⋯* → *Export GPX*; *connect.garmin.com*: activity → *⚙* → *Export to GPX*), then share the file to **Moje Rute** or choose it in **Upload**.
- **iOS (iPhone, iPad):** Safari does not support sharing to web apps. Save the file to the *Files* app (*Save to Files*), then choose it in **Upload**.
- **Garmin Connect sync** (the **Sync** button, the *Server* destination in **Upload** and *Sync change to Garmin Connect* in **Edit route**) exists only on a [self-hosted installation](self-hosted.md). Without your own server these options are not shown.
- **Automatic deduplication:** re-importing a newer export or overlapping archive safely skips routes that are already saved.
- **Demo routes:** they are never saved to your browser or Google Drive and are never shown next to your routes. On `/app/` without parameters they are visible only until you have routes of your own and hide automatically after your first import. Demo view (`?demo=1`) always shows demo routes only; to upload, click *Open app*.
- **Google Drive:** the route vault on Drive can hold up to ~29 MB (JSON). Above 5 MB, resumable upload is used automatically.
