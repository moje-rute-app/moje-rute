---
description: "Documentation for My Routes: a free open-source PWA map of all your cycling, walking and hiking routes. Modes of operation, first steps and links."
---

# My Routes — Documentation

**My Routes (Moje Rute)** is a fast **Progressive Web App (PWA)** for displaying all your cycling, walking and hiking routes on a single map — featuring a local GPX heatmap, 3D GPX flyover &amp; terrain visualization, Explorer squares without a Strava account, climb analysis and on-trail navigation.

## Choose Your Path

* **I just want to use the app:** [open the app](../../app/?app=1&lang=en) and click **Sign in with Google**. Your routes are on your Google Drive and on all your devices, with zero setup. You import activities from Garmin, Strava or Komoot as files. First time? Start with the step-by-step guide [How to use the app](upute-za-koristenje.md). See also [Privacy & Google Drive](privatni-podaci-i-google-drive.md).
* **I want my own server and automated Garmin sync:** [Self-Hosted Setup](self-hosted.md) (Docker or systemd, Basic Auth + API token).

## Three Modes of Operation

| Mode | Server Needed? | Storage & Data Visibility | Who Is It For? |
| :--- | :---: | :--- | :--- |
| **Demo & Browser** | No | `IndexedDB` (`moje_rute_local_db`) — **isolated per browser** | Everyone — works immediately on GitHub Pages or locally |
| **Sign in with Google** | No | `IndexedDB` + hidden folder on your Google Drive — **isolated per Google account** | Most users: one click, all devices |
| **Self-Hosted** | Yes | Own Python API + `tracks_data.js` — **single shared database per instance** | Users with their own Linux server / Docker host |

!!! info "Who sees what data?"
    * **Demo & Google Drive:** demo view (`?demo=1`) shows only the built-in demo routes and does not read your data. In the app (`?app=1`) each visitor sees **only their own** routes from their browser and personal Google Drive, without demo routes. Nobody else can access your routes.
    * **Self-Hosted (Docker / `systemd`):** the app does not isolate multiple users within one instance — anyone with access to the instance (HTTP Basic Auth / API token) sees the **same shared archive** in `tracks_data.js`. For separate accounts, run a separate instance (separate `data/` volume) or use personal Google Drive sync.

## Quick Start Without a Server

1. Open the static app: [Demo](../../app/?demo=1&lang=en) with built-in demo routes or [Open app](../../app/?app=1&lang=en) for an empty workspace (locally: `python3 -m http.server 8000 -d www`).
2. Browse the built-in **12 demo activities** and **2 planned routes** with elevation profiles and 3D terrain.
3. Click **+ Upload** to import your own `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json` files or a full Garmin/Strava `.zip` export — or use the 3-route sample pack (`primjeri.zip`) if you don't have a file on hand. Everything stays local in your browser.

## Install as an App (PWA)

When the app is served over **HTTPS** (e.g. on GitHub Pages or behind a reverse proxy on your own server) and the browser supports installation (Chrome, Edge on desktop or Android), an **Install** button appears on the far right of the top bar.

* Clicking **Install** adds the app to your desktop or home screen as a standalone app without an address bar (it opens its own `./?app=1` view). After installation the button hides automatically.
* On iOS (Safari), install via **Share → Add to Home Screen**.
* On Android, the installed app accepts `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz` and `.zip` files from other apps' **Share** menu (see the [User Guide](korisnicki-vodic.md)).

## Documentation Contents

* [How to use the app](upute-za-koristenje.md) — step by step and in plain words: sign-in, importing your full Strava and Garmin history, the map, route card, navigation, stats, privacy and FAQ.
* [User Guide](korisnicki-vodic.md) — all routes on one map, personal heatmap, 3D Cube, Flyover, ClimbPro, OSM surface analysis, on-trail navigation, Explorer squares, metric/imperial units and 7 analytics tabs.
* [Privacy & Google Drive](privatni-podaci-i-google-drive.md) — exporting data without passwords, `IndexedDB` storage, privacy zones and connecting your personal Google Drive `appDataFolder`.
* [Self-Hosted Setup](self-hosted.md) — Docker Compose, systemd services, Nginx/Caddy and Garmin Connect sync.
* [Architecture & Development](arhitektura-i-razvoj.md) — code structure, tests and security measures.
* [Google Sign-in Maintenance](odrzavanje-google-oauth.md) — for the project owner: OAuth client, build integration and incidents.
* [Release Roadmap](ROADMAP_PUBLIC_RELEASE.md) — what is done and what comes next.

## Support the Project

Moje Rute is free and will stay free, with no ads, no subscription and no locked features. If you find it useful, you can buy the author a drink via [Revolut](https://revolut.me/igorzzvc){target="_blank" rel="noopener noreferrer"}: the link opens Revolut's page in a new tab, where you can pay with a Revolut account, a card or Apple/Google Pay. The app itself loads nothing from Revolut and does not know whether anyone donated. The recipient on Revolut's page must be **Igor M**; if it shows a different name, do not pay and report it via a [private report](https://github.com/moje-rute-app/moje-rute/security/advisories/new). The only official address is the one in this repository and in the app.
