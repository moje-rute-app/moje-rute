---
description: "Arhitektura aplikacije Moje Rute za developere: PWA frontend, parseri GPS datoteka, Google Drive sync, self-hosted backend, testovi i doprinos projektu."
---

# Arhitektura i razvoj

Projekt je namjerno građen bez teških frontend build alata (*no-bundler Vanilla JS + Python stdlib HTTP backend*) kako bi održavanje i samohostanje bilo jednostavno i dugotrajno.

## Struktura repozitorija

```text
├── site/                        # Javna landing stranica (GitHub Pages root) + snimke zaslona
├── docs/                        # MkDocs Material dokumentacija (HR u docs/, EN u docs/en/)
├── www/
│   ├── index.html               # PWA školjka, stilovi i strogi CSP
│   ├── app-core.js              # Jezgra: verzija, konstante, demo/app način rada, jezik (učitava se prvi)
│   ├── app-import.js            # IndexedDB baza i parseri (GPX / TCX / KML / FIT / ZIP / JSON)
│   ├── app-map.js               # SVG sprite ikone, 2D Canvas slojevi karte, heatmapa i Explorer
│   ├── app-planner.js           # Planer ruta (Valhalla / BRouter, visinski profil, GPX)
│   ├── app-routes.js            # Pretraživanje, filtriranje, profil visine i detalj rute
│   ├── app-stats.js             # Statistika, grafikoni, kalendar, rekordi i HR/TRIMP trening
│   ├── app-nav.js               # Live Route Navigation (turn-by-turn), oprema i usporedba prolazaka
│   ├── app-upload.js            # Upload i uvoz ruta (lokalno i na self-hosted poslužitelj)
│   ├── app-3d.js                # 3D Flyover (MapLibre GL JS) i 3D Kocka terena (Three.js)
│   ├── app-home.js              # Tema, View Router i Home Dashboard
│   ├── app.js                   # Google prijava, inicijalizacija i pokretanje aplikacije
│   ├── cloud-account.js         # Google Identity Services i sync Drive appDataFolder trezora
│   ├── cloud-config.example.js  # Predložak; stvarni cloud-config.js generira pages.yml (nije u repou)
│   ├── sw.js                    # Service Worker (network-first za app i primjeri.zip, cache pločica)
│   ├── manifest.webmanifest     # PWA manifest (start_url: ./?app=1)
│   ├── primjeri.zip             # Ogledni paket s 3 GPX rute
│   ├── tracks_data.demo.js      # 11 demo aktivnosti + 2 planirane rute
│   └── tracks_data.example.js   # Prazan stub za statički deploy bez 404
├── api_server.py                # Python stdlib HTTP API (127.0.0.1:8089, samo /api/*) i siguran GPX/FIT/TCX/KML/KMZ upload
├── sync_garmin_map.py           # Garmin Connect sync, parseri, privacy zone, gap-bridging, OSRM & Open-Meteo
├── tools/                       # diagnose_gaps.py (GPS skokovi), bump_sw_version.py, gen_sitemap.py
├── deploy/                      # Docker nginx, systemd jedinice, Caddy primjer, preflight.sh
├── Dockerfile / compose.yml     # Kontejnerski deploy
└── tests/                       # Python unittest + Node.js frontend testovi + Playwright E2E prijave
```

## Sigurnosne mjere u kodu

* **CSP i SRI:** stroga *Content-Security-Policy* meta oznaka bez `'unsafe-inline'` u `script-src` (JS je izdvojen u `www/app-core.js`, `www/app-*.js` i `www/app.js`), `unpkg.com` sužen na točne putanje (`leaflet@1.9.4/`, `maplibre-gl@5.24.2/`, `three@0.147.0/`), bez `cloudflareinsights.com` unutar same aplikacije (`/app/` i *self-hosted* — Cloudflare Web Analytics beacon svjesno se učitava isključivo na landing stranici `/` i u `/docs/`, uz preporuku budućeg izdvajanja `/app/` na zasebnu poddomenu), te `sha384` Subresource Integrity (SRI) za sve vanjske CDN resurse.
* **Asinkroni sync i slanje ruta na Garmin (`Course` payload):** `POST /api/sync-garmin` vraća `202 Accepted` s `job_id`, dok `GET /api/sync-status` vraća živi napredak (`running` / `done` / `error`). Kod slanja planirane rute (`push_to_garmin_connect`), iz `import_course()` odgovora uklanjaju se sva `None` polja i dopunjuju obavezna Garmin Connect polja:

```json
{
  "courseName": "Sintetička ruta",
  "activityTypePk": 5,
  "rulePK": 2,
  "distanceMeter": 1358.4,
  "elevationGainMeter": 60.0,
  "elevationLossMeter": 0.0,
  "coordinateSystem": "WGS84",
  "sourceTypeId": 3,
  "startPoint": { "latitude": 45.0, "longitude": 15.0, "elevation": 100.0, "distance": 0.0 },
  "boundingBox": {
    "lowerLeft": { "latitude": 45.0, "longitude": 15.0 },
    "upperRight": { "latitude": 45.01, "longitude": 15.01 }
  },
  "geoPoints": [{ "latitude": 45.0, "longitude": 15.0, "elevation": 100.0, "distance": 0.0 }]
}
```
* **Fail-closed API, Host/Origin provjera & CSRF:** `api_server.py` zahtijeva `MOJE_RUTE_API_TOKEN` (`≥ 32` znaka, blokira zadane slabe stringove; `--insecure-no-auth` samo na `127.0.0.1`/`::1`), provjerava `Host` i `Origin` (`host:port`) protiv `MOJE_RUTE_ALLOWED_HOSTS` (DNS rebinding zaštita), ignorira `X-Forwarded-Host` bez `MOJE_RUTE_TRUSTED_PROXY=1` te provjerava `Sec-Fetch-Site`.
* **Sesijski kolačić:** sučelje zamijeni token za potpisani `HttpOnly; SameSite=Strict` kolačić `moje_rute_session` (`POST /api/session`), koji ne sadrži sam token. Zahtjevi s kolačićem prolaze strožu provjeru: `Sec-Fetch-Site: same-origin` i točan host i port iz `Origin`, a bez oba zaglavlja se odbijaju. Pojedinosti su u [Self-Hosted uputi](self-hosted.md).
* **Docker izolacija (`.dockerignore`):** kontejner radi kao neprivilegirani `10001:10001`, a `.dockerignore` sprječava ulazak osobnih podataka (`tracks_data.js`, `.garminconnect/`, `.env`, `routes.local.json`, `deploy/.htpasswd`) u image.
* **XXE i Path Traversal zaštita:** `defusedxml`, blokiranje XML vanjskih entiteta (`DOCTYPE` / `ENTITY`), sigurno raspakiravanje `.kmz` / `.zip` arhiva s ograničenjem veličine i provjera putanja unutar dopuštenih direktorija.
* **Sanitizacija podataka:** uvoz u `IndexedDB` i spajanje kroz `mergeRouteVaultState()` filtriraju dopuštena polja i ne koriste neprovjereni HTML u popupovima/tooltipovima.

## Pokretanje testova

Svi testovi moraju proći prije svakog commita (krajevi redaka moraju ostati **LF**, bez CRLF):

```bash
python3 -m py_compile api_server.py sync_garmin_map.py
python3 -m unittest discover -s tests -v
node --test tests/test_frontend.mjs
```

Automatski GitHub Actions CI definiran je u `.github/workflows/ci.yml`, a automatski deploy demo stranice i dokumentacije na GitHub Pages u `.github/workflows/pages.yml`.
