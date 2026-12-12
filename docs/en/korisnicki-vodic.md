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
