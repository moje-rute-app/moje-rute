# Moje Rute — GPS Karta, Analitika i 3D Navigacija za Bicikliste i Planinare

[![As seen on Open Source Alternatives](https://www.opensourcealternatives.to/badge-osa.svg)](https://www.opensourcealternatives.to)

> **English:** [README.md](README.md) · **Hrvatski:** [README.hr.md](README.hr.md) · **Dokumentacija (HR):** [mojerute.app/docs](https://mojerute.app/docs/)

**Moje Rute** je brza **Progressive Web App (PWA)** aplikacija za prikaz svih biciklističkih i planinarskih ruta na jednoj karti, detaljnu analizu vožnji, pješačenja i uspona, 3D vizualizaciju terena i real-time terensku navigaciju.

**Odaberi svoj put:**
* **Želim samo koristiti aplikaciju:** otvori aplikaciju i klikni **Prijavi se s Googleom**. Rute su na tvom Google Driveu i na svim uređajima, bez postavljanja i bez našeg poslužitelja. Garmin, Strava i Komoot aktivnosti uvoziš kao datoteke.
* **Želim vlastiti poslužitelj i automatski Garmin sync:** [Self-Hosted](#pokretanje-na-vlastitom-poslužitelju-self-hosted), prijava Basic Auth + API token.

Može raditi na tri načina:
1. **Bez servera i instalacije (*Zero-Backend* / GitHub Pages Demo):** otvori statičku web aplikaciju, pregledaj ugrađenih **11** demo aktivnosti i **2** planirane rute ili učitaj vlastite `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip` (Garmin/Strava) i `.json` datoteke izravno u svoj preglednik (**IndexedDB** — podaci nikad ne napuštaju tvoj uređaj).
2. **Prijava s Googleom (`Google Drive appDataFolder`):** jedan klik, rute u skrivenoj mapi tvog Google Drivea na svim uređajima. Službena instalacija ima ugrađen Client ID (vidi [docs/odrzavanje-google-oauth.md](docs/odrzavanje-google-oauth.md)); forkovi mogu upisati vlastiti.
3. **Samohostano (`Docker Compose` / `systemd` + Garmin Connect Sync):** automatsko preuzimanje arhive aktivnosti s Garmin Connecta, dvosmjerno spremanje planiranih ruta i puna GPX telemetrija (brzina i HR zone po točkama).

> **Javni portal i Live Demo:** [mojerute.app](https://mojerute.app/) · **Dokumentacija:** [mojerute.app/docs](https://mojerute.app/docs/) · **Izvorni kod:** [github.com/moje-rute-app/moje-rute](https://github.com/moje-rute-app/moje-rute) (`site/index.html`, `docs/`, `mkdocs.yml`). · **Prijavi grešku / prijedlog:** [Issues](https://github.com/moje-rute-app/moje-rute/issues) · **Verzije:** [Releases](https://github.com/moje-rute-app/moje-rute/releases)

---

## Ključne funkcionalnosti

### 1. Pregled, Feed i 2D Karta svih ruta
* **Tamna i Svijetla tema:** čista tamnoplava podloga (`#10141a`) s plavim naglaskom (`#007cc3` / `#29a9f8`) i brzim prebacivanjem na svijetlu temu.
* **Brzo renderiranje tisuća tragova:** prilagođeni Leaflet `Canvas` `L.GridLayer` s `Float32Array` Web Mercator LOD keširanjem i prostornom mrežom.
* **Prava osobna termalna heatmapa (`Heatmapa`):** aditivni akumulator gustoće na canvas pločicama s 256-stupanjskom paletom (*indigo → plava → cijan → narančasta → crvena → žuto-bijela*), bez šavova među pločicama i uz poštivanje aktivnih filtera.
* **Podloge i javni slojevi:** Google Karta/Satelit/Teren, **CyclOSM (Bicikl/MTB)**, Esri Tamna/Topografska/Satelit, OpenTopoMap, **Waymarked Trails** (`MTB staze`, `Planinarske`, `Ciklo`) te **Javni GPS tragovi (OpenStreetMap)**.
* **Planer ruta:** crtanje rute po stazama i cestama (MTB, Gravel, Cesta, Planinarenje) ili ravnom linijom, visinski profil, spremanje u **Planirane** i izvoz u GPX.
* **Pretraga i filteri:** po nazivu, mjestu (radijus 10 km), datumu, opremi, kategoriji i sačuvanoj lokaciji/zoomu karte.

### 2. 3D Kocka terena & 3D Flyover
* **3D Kocka (CubeTrek stil):** Three.js 3D blok terena s AWS Terrarium DEM reljefom, `2048 px` čistom satelitskom/topografskom teksturom bez POI ikonica smještaja, prilagodljivim naglaskom reljefa (`1.5×`..`3.0×`), rotacijom, pomicanjem (**Pomakni**) i analizom strmina (`>30°`, `35°`, `40°`, `45°`, `50°+`).
* **3D Flyover:** animirana 3D kamera u MapLibre GL JS s dinamičnom ikonom aktivnosti (bicikl za biciklizam/MTB, pješak za planinarenje/hodanje), HUD-om brzine i nagiba, klikabilnim visinskim profilom i Relive markerima najviše točke (`▲ Vrh`) i najveće brzine (`Maks. km/h`).

### 3. ClimbPro, Analiza podloge & Terenska navigacija
* **Kategorizacija uspona (`ClimbPro`):** automatsko prepoznavanje i kategorizacija uspona (**`HC`**, **`Kat. 1`–`Kat. 4`**) s obojenim profilom, klikabilnim zoomom i live obavijestima tijekom vožnje.
* **Analiza podloge duž rute (`Podloga (OSM)`):** on-demand procjena udjela podloge (*Asfalt / Beton*, *Makadam / Šljunak*, *Šumski / Zemljani put*, *Staza / Singletrack*) iz OpenStreetMap podataka.
* **Live Turn-by-Turn navigacija (`Prati rutu`):** strelice skretanja uživo, smjer kretanja (`heading`), upozorenje pri skretanju s trase (`>50 m`), Wake Lock, okretanje smjera (`⇄ Obrni`) i offline cache pločica duž rute.
* **Osvojeni kvadrati (`Kvadrati` / Explorer Tiles Z14):** ukupni kvadrati, povezani klaster i *Max kvadrat (`N×N`)* po regijama (s obalnom korekcijom bez penalizacije otvorenog mora).

### 4. Analitika i Statistike (7 tabova)
1. **Sažetak:** tjedni/mjesečni/godišnji/sveukupni sažetak s **Dinamikom** po danima/mjesecima, raščlambom po tipu i paginacijom.
2. **Godine & Mjeseci:** složeni godišnji i mjesečni stupčasti grafikoni uz **interaktivno filtriranje klikom na kartice** *Biciklizam (sve)* (s pod-filtrima *MTB* / *Gravel* / *Cesta* / *Opći / Gradski*) te odvojeno *Planinarenje* i *Hodanje*.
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

Aplikacija automatski učitava sintetičke demo rute iz `www/tracks_data.demo.js` (11 odrađenih + 2 planirane rute), a putem gumba **+ Učitaj** svaki korisnik može spremiti vlastite GPX/FIT/TCX/KML/ZIP (Garmin/Strava izvoz) datoteke lokalno u preglednik (**IndexedDB `moje_rute_local_db`**, uz izvoz preko **Izvoz JSON**) te ih opcionalno sinkronizirati kroz **Google Drive `appDataFolder`**. Frontend je u `www/index.html` + `www/app.js` bez bundlera.

Za objavu vlastitog portala (Landing stranica + Live Demo na `/app/` + MkDocs dokumentacija na `/docs/`) na **GitHub Pages**, repozitorij uključuje spreman workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) — dovoljno je uključiti *Settings → Pages → Source: GitHub Actions*.

---

## Pokretanje na vlastitom poslužitelju (Self-Hosted)

> **Sigurnost:** `www/tracks_data.js` sadrži cjelovitu GPS povijest (start/cilj, opremu, puls). U produkciji **uvijek zaštiti cijeli vhost** (`/` i `/tracks_data.js`, ne samo `/api/`) pomoću `Basic Auth` ili forward-autha (Nginx/Caddy/Tailscale/Authelia) te po želji definiraj `privacy_zones` u konfiguraciji ruta.

### Python + systemd (`/opt/garmin-map` + `/var/lib/garmin-map`)

`api_server.py` (`127.0.0.1:8089`) poslužuje **isključivo `/api/*`** krajnje točke — za web sučelje (`www/`) u produkciji služe Nginx/Caddy (`deploy/nginx_rute.conf`, `deploy/Caddyfile.example`) ili Docker Compose, a za čisto statičko lokalno isprobavanje bez backend API-ja koristi `python3 -m http.server 8000 -d www` (`http://127.0.0.1:8000/`).

```bash
# 1. Pripremi kod i Python okruženje (u produkciji root:root 755)
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# 2. (Opcionalno) Kopiraj predložak konfiguracije poznatih ruta i privacy_zones
cp config/routes.example.json config/routes.local.json

# 3. (Opcionalno) Jednokratna prijava na Garmin Connect (bez nje rade lokalne planirane rute)
.venv/bin/python sync_garmin_map.py --login --base-dir .
.venv/bin/python sync_garmin_map.py --base-dir . --incremental

# 4. Lokalno pokretanje API poslužitelja (obavezan MOJE_RUTE_API_TOKEN >= 32 znaka)
export MOJE_RUTE_API_TOKEN="$(openssl rand -hex 32)"
MOJE_RUTE_BASE_DIR=. .venv/bin/python api_server.py
```

Za sustavno pokretanje pod korisnikom `garmin-map` koristi jedinice iz `deploy/` (`StateDirectory=garmin-map` za podatke u `/var/lib/garmin-map`, `systemctl enable --now garmin-map-api.service garmin-map-sync.timer`) uz `chmod 600 /opt/garmin-map/.env` i `.htpasswd` zaštitu cijelog vhosta.

### Docker Compose

```bash
mkdir -p data/www && sudo chown -R 10001:10001 data && sudo chown 10001:101 data/www && sudo chmod 751 data && sudo chmod 2750 data/www
htpasswd -B -c deploy/.htpasswd korisnik   # ili: docker run --rm httpd:2.4-alpine htpasswd -nbB korisnik 'lozinka' > deploy/.htpasswd
printf 'MOJE_RUTE_API_TOKEN=%s\n' "$(openssl rand -hex 32)" > .env && chmod 600 .env
./deploy/preflight.sh && docker compose up --build -d

# Opcionalno jednokratno povezivanje Garmin Connecta i prvi puni sync (traje nekoliko minuta po 100 aktivnosti):
docker compose run --rm -it api python /app/sync_garmin_map.py --login --base-dir /data
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
# Kasniji "Sync Connect" i "Sync" (zadnja aktivnost) u UI-ju su brzi. Ako preflight javi grešku nakon krivog starta, očisti s: docker compose down
```

Aplikacija se otvara na `http://127.0.0.1:8080/` (ili tvojoj HTTPS domeni iza reverse proxyja) uz obaveznu HTTP Basic autentifikaciju (`deploy/.htpasswd`). Napomena o vidljivosti podataka: **self-hosted instanca je jednokorisnička (*single-tenant*)** — svi prijavljeni korisnici vide zajedničke rute u `tracks_data.js`, dok u App / Google Drive načinu (`?app=1`) svaki korisnik vidi isključivo svoje rute, a demo prikaz (`?demo=1`) samo ugrađene demo rute. Za pristup s LAN-a ili domene u `.env` dodaj `MOJE_RUTE_ALLOWED_HOSTS` s tim hostom (npr. `moje-rute.example.com` ili `<LAN-IP>:8080`, npr. `10.0.1.50:8080`), a port po želji promijeni preko `compose.override.yml`.

### Redoslijed konfiguracije ruta i varijable okruženja
Konfiguracija ruta (`routes_config`) učitava se iz prve pronađene datoteke: `MOJE_RUTE_ROUTES_CONFIG` → `<base_dir>/routes_config.json` → `config/routes.local.json`.

* `MOJE_RUTE_BASE_DIR` — bazna mapa podataka (zadano `/opt/garmin-map`; sadrži `planned_gpx/`, `courses_gpx/`, `archive_gpx/`, `.garminconnect/`, `www/`).
* `MOJE_RUTE_API_TOKEN` — **obavezan** token (`>= 32` znaka, `X-API-Token` ili `Authorization: Bearer`) za sve `/api/*` endpointe; preglednik ga preko HTTPS-a zamijeni za `HttpOnly` sesijski kolačić (`MOJE_RUTE_SESSION_HOURS`, zadano 30 dana) (`--insecure-no-auth` dopušten samo na `127.0.0.1`/`::1`).
* `MOJE_RUTE_ALLOWED_HOSTS` — lista dopuštenih `Host`/`Origin` unosa (`host` ili `host:port`, zadano loopback + bind host; `*` nije dopušten bez `--insecure-no-auth`).
* `MOJE_RUTE_TRUSTED_PROXY` — `1` samo iza pouzdanog lokalnog proxyja koji čisti `X-Forwarded-Host`.
* `MOJE_RUTE_SYNC_TIMEOUT` — maksimalno trajanje sync skripte u sekundama (zadano `900` za puni/--incremental, `180` za `MOJE_RUTE_SHORT_SYNC_TIMEOUT`).
* `MOJE_RUTE_ROUTES_CONFIG` — eksplicitna putanja do JSON konfiguracije ruta i `privacy_zones`.
* `MOJE_RUTE_API_HOST` / `MOJE_RUTE_API_PORT` — adresa i port API-ja (zadano `127.0.0.1:8089`).
* `MOJE_RUTE_PYTHON` / `MOJE_RUTE_SYNC_SCRIPT` — putanje do Python interpretera i `sync_garmin_map.py`.

### API endpointi (`api_server.py`)
* `GET /api/health` — provjera stanja servisa
* `GET /api/sync-status` — stanje i napredak (`running` / `done` / `error`) asinkronog sync posla
* `GET /api/track-telemetry?id=<id>` — brzina po udaljenosti, vršna brzina i HR distribucija (`hr_dist`) iz GPX zapisa
* `POST /api/upload-planned` — parsiranje GPX/KML/KMZ/TCX/FIT i spremanje (+ Garmin Course)
* `POST /api/sync-garmin` / `POST /api/sync-latest` — asinkroni (`202` + `job_id`) Garmin sync ili dohvat zadnje aktivnosti
* `POST /api/delete-planned` — brisanje lokalnih planiranih ruta (`plan_*`)
* `POST /api/update-activity` — preimenovanje rute i promjena kategorije uz Garmin Connect sync

---

## O projektu

Moje Rute je osobni projekt koji je autor, Igor Mihevc ([LinkedIn](https://www.linkedin.com/in/igor-m-233625a/) · [GitHub](https://github.com/igormihevc)), napravio jer nijedna postojeća aplikacija nije pokazivala sve njegove GPS tragove kroz godine na jednoj karti, a da ih pritom ne šalje na tuđi poslužitelj.

**Arhitektura.** Statička PWA bez backenda (vanilla JS, Leaflet, MapLibre, Three.js), podaci u IndexedDB-u u pregledniku. Sinkronizacija među uređajima ide preko korisnikovog Google Drivea (`appDataFolder`, scope `drive.appdata`), bez našeg poslužitelja. Za napredne korisnike postoji self-hosted varijanta: Python API i Garmin Connect sync iza nginxa, u Dockeru ili kao systemd servis. Landing, demo i dokumentacija deployaju se na GitHub Pages kroz GitHub Actions.

**Privatnost kao zahtjev, ne dodatak.** Privacy zone režu početak i kraj tragova oko zadanih lokacija, OAuth token postoji samo u memoriji (ništa u `localStorage`), stroga CSP sa SRI za vanjske biblioteke, bez analitike trećih strana i identifikatora korisnika u aplikaciji (samo anonimni agregatni brojači na `mojerute.app`, uz opt-out). Detalji u [PRIVACY.hr.md](PRIVACY.hr.md) / [PRIVACY.md](PRIVACY.md).

**Rad s AI alatima.** Implementacija je rađena uz Antigravity, a Claude je služio kao sigurnosni i code reviewer, za E2E testove (Playwright, Docker) i pisanje uputa po rundama. Autor je vodio arhitekturu, odluke o privatnosti i prihvaćanje svake izmjene. Testovi: Python `unittest`, `node --test` i CI na svakom pushu.

**Podrška.** Moje Rute je besplatan i takav ostaje, bez reklama, pretplate i zaključanih funkcija. Ako ti je koristan, autora možeš častiti preko [Revoluta](https://revolut.me/igorzzvc) (Revolut račun, kartica ili Apple/Google Pay). Primatelj na Revolutovoj stranici mora biti **Igor M**; ako piše drugo ime, ne plaćaj i [javi nam](https://github.com/moje-rute-app/moje-rute/security/advisories/new). Jedina službena adresa je ova u repozitoriju.

---

## Prijava grešaka, prijedlozi i verzije

* **Greška ili prijedlog:** otvori [Issue](https://github.com/moje-rute-app/moje-rute/issues) (predlošci na HR/EN). Ne prilaži GPX/FIT datoteke s tragovima oko kuće ili posla: odreži ih privacy zonom ili pošalji isječak bez početka i kraja.
* **Sigurnosni propust:** ne otvaraj javni Issue. Koristi [privatnu prijavu ranjivosti](https://github.com/moje-rute-app/moje-rute/security/advisories/new) (vidi [`SECURITY.md`](SECURITY.md)).
* **Verzije:** stabilne točke su označene tagom i opisane u [Releases](https://github.com/moje-rute-app/moje-rute/releases). Self-hosted instalacija može se zaključati na verziju s `git checkout <tag>` (vidi [Ažuriranje](https://mojerute.app/docs/self-hosted/#5-azuriranje-postojece-instalacije)).

---

## Testovi i sigurnost

```bash
python3 -m py_compile api_server.py sync_garmin_map.py
python3 -m unittest discover -s tests -v
node --test tests/test_frontend.mjs
```

* Osobni GPS podaci, `.garminconnect/` sesije, `.env`, `routes_config.json` i `www/tracks_data.js` isključeni su u `.gitignore`.
* Detalji privatnosti opisani su u [`PRIVACY.hr.md`](PRIVACY.hr.md) / [`PRIVACY.md`](PRIVACY.md).
* Licenca: [`LICENSE`](LICENSE) (MIT).
