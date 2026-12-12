# Moje Rute — Dokumentacija

**Moje Rute** je brza **Progressive Web App (PWA)** aplikacija za prikaz svih biciklističkih i planinarskih ruta na jednoj karti, naprednu sportsku analitiku, 3D vizualizaciju terena i terensku navigaciju.

## Tri načina rada

| Način rada | Server potreban? | Pohrana podataka | Za koga je? |
| :--- | :---: | :--- | :--- |
| **Demo & Preglednik** | Ne | `IndexedDB` (`moje_rute_local_db`) | Svakoga — radi odmah na GitHub Pages ili lokalno |
| **Osobni Cloud** | Ne | `IndexedDB` + Google Drive `appDataFolder` | Korisnike na više uređaja bez vlastitog servera |
| **Self-Hosted** | Da | Vlastiti Python API + Garmin Connect Sync | Korisnike s vlastitim Linux poslužiteljem / Dockerom |

## Brzi start bez servera

1. Otvori statičku aplikaciju (npr. `../demo/?demo=1` na GitHub Pages ili lokalno putem `python3 -m http.server 8000 -d www`).
2. Pregledaj ugrađenih **10 demo aktivnosti** i **2 planirane rute** sa stvarnim krivuljama staza i visinskim profilima.
3. Klikni **+ Učitaj** za uvoz vlastitih `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json` datoteka ili cijele izvozne `.zip` arhive iz Garmina i Strave — sve ostaje lokalno u tvom pregledniku.

## Sadržaj dokumentacije

* [Korisnički vodič](korisnicki-vodic.md) — karta svih ruta, termalna heatmapa, 3D Kocka, Flyover, ClimbPro, podloga iz OSM-a, navigacija, Explorer kvadrati i 7 tabova statistike.
* [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md) — upute za izvoz podataka bez lozinki, `IndexedDB` pohrana i povezivanje osobnog Google Drive `appDataFolder`-a.
* [Self-Hosted instalacija](self-hosted.md) — Docker Compose, systemd servisi, Nginx/Caddy i sinkronizacija s Garmin Connectom.
* [Arhitektura i razvoj](arhitektura-i-razvoj.md) — struktura koda, testovi i sigurnosni model.
