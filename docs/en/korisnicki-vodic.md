# User Guide

## 1. Overview & Route Map
- **All routes on one map:** displays your entire cycling, walking, and hiking history simultaneously using a fast 2D Canvas renderer.
- **Instant filtering:** filter by category (`Road`, `Gravel`, `MTB`, `Cycling`, `Hiking`, `Walking`, `Planned`), year, date range, text search, **10 km radius around a place**, or **No commute** (`Long` / non-commute filter).
- **Metric / Imperial & Language:** use the `km / mi` and `HR / EN` toggles in the top bar at any time. All stored data remains metric; conversion is applied on display (`mi`, `ft`, `mph`, `min/mi`, `°F`).

## 2. Personal Heatmap & Public Map Layers
- **Personal Heatmap (flame icon in top bar):** additive thermal heatmap rendered locally from your own routes (1× blue to 15×+ red).
- **Public Layers (left sidebar):**
  - *MTB trails*, *Hiking*, *Cycle* (Waymarked Trails official marked routes)
  - *Public GPS* (anonymous OpenStreetMap public GPS traces — useful for discovering unmarked trails).

## 3. Route Details, ClimbPro & Surface Analysis
Clicking any route opens the detail panel:
- **Elevation profile & ClimbPro:** automatically detects climbs and grades them (`HC`, `Cat. 1–4` for cycling), clickable to zoom directly onto the climb.
- **Surface (OSM):** estimates paved, gravel, dirt, and singletrack percentages along the route using OpenStreetMap Overpass data.
- **Turn-by-turn navigation:** live GPS tracking along planned or completed routes.

## 4. 3D Terrain Cube & 3D Flyover
- **3D Cube:** interactive Three.js terrain block with elevation exaggeration, steepness coloring (`>30°` to `50°+`), and clean satellite/topo textures.
- **3D Flyover:** smooth MapLibre 3D camera flight along the route showing live speed, elevation profile sync, highest point, and peak speed markers.

## 5. Explorer Squares (Z14)
- Click **Squares** in the top bar to see visited Z14 map tiles, your **Max Square** (`N×N`), and your largest connected cluster.

## 6. Analytics & Training Load (7 Tabs)
- **Summary, Years & Months, Calendar, Records & YTD, Analysis & Trends, Training & HR (Banister TRIMP, CTL/ATL/TSB fitness curve, Z1–Z5 heart-rate zones), and Gear.**

## 7. Exporting & Importing Routes (Strava, Garmin, Files)
All files are processed locally in your browser (nothing is uploaded to our server). When signed in with Google, imported routes automatically sync to your personal hidden Google Drive `appDataFolder`.

- **Supported formats:** `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json`, gzipped files (`.fit.gz`, `.gpx.gz`, `.tcx.gz`), and `.zip` archives (up to 50,000 entries / 4 GB unpacked, 25 MB per GPS file, nested `.zip` archives up to 1 GB and 2 levels deep).
- **Strava bulk export:** in Strava, go to *Settings → My Account → Download or Delete Your Account → Get Started* and download your `export_*.zip`. Drop the entire ZIP into **Upload** — the app decompresses `.fit.gz` / `.gpx.gz` / `.tcx.gz` tracks and reads **`activities.csv`** to preserve your activity names, sport types (`Road`, `Gravel`, `MTB`, `Hiking`, `Walking`), `Commute` flags, and gear. Unsupported sports (e.g. running, swimming) are skipped automatically.
- **Garmin Connect bulk export:** request your data export (*Export Your Data*) in Garmin Account Management and download the ZIP. Drop the full ZIP (or `DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip`) directly into **Upload** — nested ZIP archives are extracted automatically. If your export is in ZIP64 format (larger than 4 GB or >1.8 GB file), extract it first and select all `UploadedFiles_*_Part*.zip` files at once.
- **Individual files:** import `.gpx`, `.fit`, `.tcx`, or `.kml`/`.kmz` files from any device or platform (Garmin, Komoot, RideWithGPS, Suunto).
- **Automatic deduplication:** re-importing a newer export or overlapping archive safely skips routes that are already saved.
- **Demo routes:** demo routes never mix with yours — after your first import they hide automatically (or click *Remove demo routes* / *Show only my routes*).
- **Google Drive limit:** the Drive vault supports up to ~29 MB of compressed route data (uploads over 5 MB automatically use resumable transfer).
