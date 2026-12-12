# Moje Rute — GPS Karta, Analitika i 3D Navigacija za Bicikliste i Planinare

**Moje Rute** je brza **Progressive Web App (PWA)** aplikacija za prikaz svih biciklističkih i planinarskih ruta na jednoj karti, naprednu sportsku analitiku, 3D vizualizaciju terena i real-time terensku navigaciju.

Može raditi na tri načina:
1. **Bez servera i instalacije (*Zero-Backend* / GitHub Pages Demo):** otvori statičku web aplikaciju, pregledaj ugrađenih **10** demo aktivnosti i **2** planirane rute ili učitaj vlastite `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip` (Garmin/Strava) i `.json` datoteke izravno u svoj preglednik (**IndexedDB** — podaci nikad ne napuštaju tvoj uređaj).
2. **Osobni Cloud bez servera (`Google Drive appDataFolder`):** sinkronizacija lokalnih ruta između više uređaja pomoću skrivene aplikacijske mape tvog osobnog Google Drivea (uz unos vlastitog OAuth `Client ID`-a).
3. **Samohostano (`Docker Compose` / `systemd` + Garmin Connect Sync):** automatsko preuzimanje arhive aktivnosti s Garmin Connecta, dvosmjerno spremanje planiranih ruta i puna GPX telemetrija (brzina i HR zone po točkama).

> **Javni portal i Live Demo:** [moje-rute-app.github.io/moje-rute](https://moje-rute-app.github.io/moje-rute/) · **Dokumentacija:** [moje-rute-app.github.io/moje-rute/docs](https://moje-rute-app.github.io/moje-rute/docs/) · **Izvorni kod:** [github.com/moje-rute-app/moje-rute](https://github.com/moje-rute-app/moje-rute) (`site/index.html`, `docs/`, `mkdocs.yml`).

---

## Ključne funkcionalnosti

### 1. Pregled, Feed i 2D Karta svih ruta
* **Garmin Connect inspirirana tema (Tamna i Svijetla):** čista tamnoplavo-ugljena podloga (`#10141a`) s Garmin plavim naglaskom (`#007cc3` / `#29a9f8`) i brzim prebacivanjem na svijetlu temu.
* **Brzo renderiranje tisuća tragova:** prilagođeni Leaflet `Canvas` `L.GridLayer` s `Float32Array` Web Mercator LOD keširanjem i prostornom mrežom.
* **Prava osobna termalna heatmapa (`Heatmapa`):** aditivni akumulator gustoće na canvas pločicama s 256-stupanjskom paletom (*indigo → plava → cijan → narančasta → crvena → žuto-bijela*), bez šavova među pločicama i uz poštivanje aktivnih filtera.
* **Podloge i javni slojevi:** Google Karta/Satelit/Teren, **CyclOSM (Bicikl/MTB)**, Esri Tamna/Topografska/Satelit, OpenTopoMap, **Waymarked Trails** (`MTB staze`, `Planinarske`, `Ciklo`) te **Javni GPS tragovi (OpenStreetMap)**.
* **Pretraga i filteri:** po nazivu, mjestu (radijus 10 km), datumu, opremi, kategoriji i sačuvanoj lokaciji/zoomu karte.

### 2. 3D Kocka terena & 3D Flyover
* **3D Kocka (CubeTrek stil):** Three.js 3D blok terena s AWS Terrarium DEM reljefom, `2048 px` čistom satelitskom/topografskom teksturom bez POI ikonica smještaja, prilagodljivim naglaskom reljefa (`1.5×`..`3.0×`) i analizom strmina (`>30°`, `35°`, `40°`, `45°`, `50°+`).
* **3D Flyover:** animirana 3D kamera u MapLibre GL JS s dinamičnom ikonom aktivnosti (bicikl za biciklizam/MTB, pješak za planinarenje/hodanje), HUD-om brzine i nagiba, klikabilnim visinskim profilom i Relive markerima najviše točke (`▲ Vrh`) i najveće brzine (`Maks. km/h`).

### 3. ClimbPro, Analiza podloge & Terenska navigacija
* **Kategorizacija uspona (`ClimbPro`):** automatsko prepoznavanje i kategorizacija uspona (**`HC`**, **`Kat. 1`–`Kat. 4`**) s obojenim profilom, klikabilnim zoomom i live obavijestima tijekom vožnje.
* **Analiza podloge duž rute (`Podloga (OSM)`):** on-demand procjena udjela podloge (*Asfalt / Beton*, *Makadam / Šljunak*, *Šumski / Zemljani put*, *Staza / Singletrack*) iz OpenStreetMap podataka.
* **Live Turn-by-Turn navigacija (`Prati rutu`):** strelice skretanja uživo, smjer kretanja (`heading`), upozorenje pri skretanju s trase (`>50 m`), Wake Lock, okretanje smjera (`⇄ Obrni`) i offline cache pločica duž rute.
* **Osvojeni kvadrati (`Kvadrati` / Explorer Tiles Z14):** ukupni kvadrati, povezani klaster i *Max kvadrat (`N×N`)* po regijama (s obalnom korekcijom bez penalizacije otvorenog mora).

### 4. Analitika i Statistike (7 tabova)
1. **Sažetak:** tjedni/mjesečni/godišnji/sveukupni sažetak s **Dinamikom** po danima/mjesecima, raščlambom po tipu i paginacijom.
2. **Godine & Mjeseci:** složeni godišnji i mjesečni stupčasti grafikoni uz **interaktivno filtriranje klikom na kartice** *Biciklizam* / *Pješačenje*.
3. **Kalendar:** godišnja matrica aktivnosti s filterom po aktivnosti i brzim pregledom rute.
4. **Rekordi & YTD:** najdulje/najbrže/najviše aktivnosti, najdulji dnevni niz, **Eddingtonov broj (`E`)** i **YTD usporedba** po godinama s filterom po sportu.
5. **Analiza & Trendovi:** aktivnost po danima u tjednu, sezonalnost, distribucija duljina, vremenski ekstremi (`Open-Meteo`) i **Top 10 najzahtjevnijih tura**.
6. **Trening & Puls:** podesivi `HRmax` / `HRrest`, Banister **TRIMP**, krivulja forme **Fitness (CTL)**, **Umor (ATL)**, **Forma (TSB)** i raspodjela u **Z1–Z5** zonama pulsa (na kartici rute čita i točne GPX `<ns3:hr>` / `<gpxtpx:hr>` sekunde).
7. **Oprema (Gear):** kilometraža po biciklima i obući uz servisne intervale po komponentama u `localStorage`.

---

## Pokretanje bez servera (Demo & GitHub Pages)

Najbrži način za isprobavanje lokalno:

```bash
cp www/tracks_data.example.js www/tracks_data.js   # opcionalno, sprječava 404 ako nema vlastitih ruta
python3 -m http.server 8000 -d www
# Otvori http://127.0.0.1:8000
```

Aplikacija automatski učitava sintetičke zakrivljene demo rute iz `www/tracks_data.demo.js` (10 odrađenih + 2 planirane rute), a putem gumba **+ Učitaj** svaki korisnik može spremiti vlastite GPX/FIT/TCX/KML/ZIP (Garmin/Strava izvoz) datoteke lokalno u preglednik (**IndexedDB**) te ih opcionalno sinkronizirati kroz **Google Drive `appDataFolder`**.

Za objavu vlastitog portala (Landing stranica + Live Demo na `/demo/` + MkDocs dokumentacija na `/docs/`) na **GitHub Pages**, repozitorij uključuje spreman workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) — dovoljno je uključiti *Settings → Pages → Source: GitHub Actions*.

---

## Pokretanje na vlastitom poslužitelju (Self-Hosted)

```bash
# 1. Pripremi Python okruženje
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. (Opcionalno) Kopiraj predložak konfiguracije poznatih ruta
cp config/routes.example.json config/routes.local.json

# 3. Inicijalna sinkronizacija s Garmin Connecta i generiranje www/tracks_data.js
.venv/bin/python sync_garmin_map.py --base-dir . --incremental

# 4. Pokreni API poslužitelj (iza TLS reverse proxyja s tokenom)
MOJE_RUTE_BASE_DIR=. MOJE_RUTE_API_TOKEN="tajni-token" .venv/bin/python api_server.py
```

### Docker Compose

```bash
MOJE_RUTE_API_TOKEN="tajni-token" docker compose up --build -d
```

### Varijable okruženja
* `MOJE_RUTE_BASE_DIR` — bazna mapa podataka (zadano `/opt/garmin-map`; sadrži `planned_gpx/`, `courses_gpx/`, `archive_gpx/`, `.garminconnect/`, `www/`).
* `MOJE_RUTE_API_TOKEN` — opcijski bearer/header token (`X-API-Token` ili `Authorization: Bearer`) za sve `/api/*` endpointe.
* `MOJE_RUTE_API_HOST` / `MOJE_RUTE_API_PORT` — adresa i port API-ja (zadano `127.0.0.1:8089`).
* `MOJE_RUTE_PYTHON` / `MOJE_RUTE_SYNC_SCRIPT` — putanje do Python interpretera i `sync_garmin_map.py`.

### API endpointi (`api_server.py`)
* `GET /api/health` — provjera stanja servisa
* `GET /api/track-telemetry?id=<id>` — brzina po udaljenosti, vršna brzina i HR distribucija (`hr_dist`) iz GPX zapisa
* `POST /api/upload-planned` — parsiranje GPX/KML/KMZ/TCX/FIT i spremanje (+ Garmin Course)
* `POST /api/sync-garmin` / `POST /api/sync-latest` — inkrementalna sinkronizacija ili dohvat zadnje aktivnosti
* `POST /api/delete-planned` — brisanje lokalnih planiranih ruta (`plan_*`)
* `POST /api/update-activity` — preimenovanje rute i promjena kategorije uz Garmin Connect sync

---

## Testovi i sigurnost

```bash
python3 -m py_compile api_server.py sync_garmin_map.py
python3 -m unittest discover -s tests -v
node --test tests/test_frontend.mjs
```

* Osobni GPS podaci, `.garminconnect/` sesije, `.env`, `routes_config.json` i `www/tracks_data.js` isključeni su u `.gitignore`.
* Detalji privatnosti opisani su u [`PRIVACY.md`](PRIVACY.md).
* Licenca: [`LICENSE`](LICENSE) (MIT).
