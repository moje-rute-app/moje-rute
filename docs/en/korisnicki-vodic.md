# User Guide

## Getting Started

* **Open App (`?app=1`):** launches the app without built-in demo routes — you can sign in with Google (your routes are stored in a hidden folder on your Google Drive) or continue locally in your browser (`IndexedDB`). Your choice is remembered in the browser (`moje_rute_mode`).
* **Demo (`?demo=1`):** displays built-in sample routes for exploring without signing in.

The app interface is divided into four main views: **Overview**, **Route Map**, **Planned**, and **Analytics** (with dark and light themes plus mobile navigation).

## 1. Overview & Search

* **Activity Summary & My Stats:** quick weekly/monthly overview, total route count, distance, elevation gain, hours, and recent routes (including the **No commute** filter).
* **Cycling Categories & Commutes:** cycling routes are classified by activity type (`Road`, `Gravel`, `MTB`, `Cycling`), independent of distance. The **Commute** flag (`cm`) is a separate marker: it can be set manually in route editing or automatically by defining places (e.g. *Home* and *Work*, default radius 300 m) in `commute_places` / `localStorage` (`moje_rute_commute_places`). Manual flags always take precedence.
* **Privacy of Commute Places:** every place defined in `commute_places` (and `moje_rute_commute_places`) is automatically added to effective *privacy zones* (merged with `privacy_zones`, keeping the larger radius), so the start and end of a route inside the radius are trimmed before storing the public track while `cm` is still evaluated on the full track. Because of shared origins on the public demo, setting places is recommended on a *self-hosted* instance (on the demo, `moje_rute_commute_places` is also cleared by *Clear local*).
* **Goals & Gear:** annual distance goal (`km` / `mi`), cycling Eddington number (`E`), and gear wear.
* **Pinned Map:** in Overview, you can scroll the lower cards while the map stays pinned at the top.
* **Metric / Imperial & Language:** use the `km / mi` and `HR / EN` toggles in the top bar at any time. All stored data remains metric; conversion applies on display.

## 2. Route Map & Layers

* **Map Basemaps:** Google Map / Satellite / Terrain, **CyclOSM** (cycling paths), Esri Dark / Topographic / Satellite, and OpenTopoMap.
* **Personal Heatmap:** additive 256-level route density display that respects active sport, date, and search filters.
* **Public Layers:** *MTB trails*, *Hiking*, and *Cycle* (`Waymarked Trails`) plus **Public GPS traces (OpenStreetMap)**.
* **Squares (Explorer Tiles Z14):** total visited squares, largest connected cluster, and **Max Square (`N×N`)**.
* **Filters:** search by name, gear, date/year range, and 10 km radius around a searched place with remembered location and map zoom.

## 3. Route Details, ClimbPro & Surface Analysis
Clicking any route opens the detail card (supporting *swipe down* on mobile):

* **ClimbPro Climb Grading:** automatic climb detection (`HC`, `Cat. 1`–`Cat. 4`), showing length, elevation gain, and average gradient on a clickable profile.
* **Surface (OSM):** surface breakdown along the route (*Paved / Concrete*, *Gravel*, *Dirt / Forest road*, *Singletrack*) via the public Overpass API with automatic failover.
* **Route Heart-Rate Zones:** time distribution across `Z1–Z5` heart-rate zones.
* **Repeat Comparison:** if you rode or hiked the same route multiple times, the card compares average speed and duration across all repeats.

## 4. 3D Terrain Cube & 3D Flyover
Available for all cycling, hiking, and planned routes:

* **3D Cube (CubeTrek style):** Three.js 3D terrain relief block with clean satellite/topographic texture without accommodation icons, adjustable relief (`1.5×`–`3.0×`), steepness shading (`>30°` to `50°+`), and rotation/zoom.
* **3D Flyover:** animated MapLibre GL JS camera over terrain with a dynamic activity icon (bike or hiker), live speed and gradient HUD, clickable elevation profile, and markers for the highest point (`▲ Peak`) and top speed (`Max`).

## 5. Live Field Navigation (`Follow Route`)

* Live GPS tracking with *heading* orientation, turn-by-turn arrows, off-route alert (`>50 m`), and a **⇄ Reverse** button.
* **Offline Map:** pre-caches map tiles along the route into the browser `Cache API`.

## 6. Analytics (7 Tabs)

1. **Summary:** weekly, monthly, yearly, and all-time overview with the **Dynamics** table and pagination.
2. **Years & Months:** stacked bar charts with **interactive filtering by clicking KPI cards** (*Cycling* / *Hiking*).
3. **Calendar:** year-round activity matrix with sport filter.
4. **Records & YTD:** personal records, longest daily streak, Eddington number, and YTD year-over-year comparison.
5. **Analysis & Trends:** day-of-week breakdown, seasonality, ride distance distribution, weather extremes, and Top 10 hardest routes.
6. **Training & HR:** Banister **TRIMP**, **Fitness (CTL)**, **Fatigue (ATL)**, **Form (TSB)**, and **Z1–Z5** distribution with configurable `HRmax`/`HRrest`.
7. **Gear:** gear mileage and service intervals.

## 7. Exporting & Importing Routes (Strava, Garmin, Files)

All files are processed locally in your browser (without uploading to our server). When signed in with Google, imported routes automatically sync to the hidden `appDataFolder` on your Google Drive.

- **Supported formats:** `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json`, gzipped files (`.fit.gz`, `.gpx.gz`, `.tcx.gz`), and `.zip` archives (up to 50,000 entries and 4 GB unpacked, 25 MB per GPS file, nested `.zip` archives up to 1 GB and 2 levels deep).
- **Strava bulk export:** in Strava, go to *Settings → My Account → Download or Delete Your Account → Get Started* and download your `export_*.zip`. Drop the entire ZIP into **Upload** — the app decompresses `.fit.gz` / `.gpx.gz` / `.tcx.gz` tracks and reads **`activities.csv`** to preserve your activity names, sport types (`Road`, `Gravel`, `MTB`, `Hiking`, `Walking`), `Commute` flags, and gear. Unsupported sports (e.g. running, swimming) are skipped automatically.
- **Garmin Connect bulk export (GDPR):** request your data export (*Export Your Data*) in Garmin Account Management and download the ZIP. Drop the whole ZIP or the individual `DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip` files into **Upload**. Nested ZIP archives are extracted automatically, and cycling, hiking and walking activities are imported. The sport is read from the FIT file. If the export is in ZIP64 format (larger than 4 GB) or the file is larger than 1.8 GB, extract it on your computer and select all `UploadedFiles_*_Part*.zip` files at once.
- **Individual files:** import `.gpx`, `.fit`, `.tcx`, or `.kml`/`.kmz` files from any device or platform (Garmin, Komoot, RideWithGPS, Suunto).
- **Automatic deduplication:** re-importing a newer export or overlapping archive safely skips routes that are already saved.
- **Demo routes:** they are never saved to your browser or Google Drive. On `/demo/` they hide automatically after your first import (or click *Remove demo routes*). In demo view (`?demo=1`) they stay next to your routes until you click *Show only my routes*, which switches you to your own workspace (`?app=1`).
- **Google Drive:** the route vault on Drive can hold up to ~29 MB (JSON). Above 5 MB, resumable upload is used automatically.
