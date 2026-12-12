# Arhitektura i razvoj

Projekt je namjerno građen bez teških frontend build alata (*no-bundler Vanilla JS + Python stdlib HTTP backend*) kako bi održavanje i samohostanje bilo jednostavno i dugotrajno.

## Struktura repozitorija

```text
├── site/index.html              # Javna landing stranica (GitHub Pages root)
├── docs/                        # MkDocs Material dokumentacija
├── www/
│   ├── index.html               # PWA školjka, stilovi i strogi CSP
│   ├── app.js                   # Logika aplikacije (Canvas mapa, 3D, IndexedDB, Drive Sync)
│   ├── sw.js                    # Service Worker (app + tile + data cache)
│   ├── manifest.webmanifest     # PWA manifest s relativnim putanjama
│   ├── tracks_data.demo.js      # Sintetičke demo rute (10+2) za Zero-Backend demo
│   └── tracks_data.example.js   # Prazan stub za statički deploy bez 404
├── api_server.py                # Python HTTP API i siguran GPX/FIT/TCX/KML/KMZ upload
├── sync_garmin_map.py           # Garmin Connect sync, gap-bridging, OSRM & Open-Meteo
├── tools/diagnose_gaps.py       # Dijagnostika GPS skokova i prekida u tragovima
├── deploy/                      # Primjeri za systemd, Nginx, Caddy
├── Dockerfile / compose.yml     # Kontejnerski deploy
└── tests/                       # Jedinični i integracijski testovi (Python + Node)
```

## Sigurnosne mjere u kodu

* **CSP i SRI:** stroga *Content-Security-Policy* meta oznaka bez `'unsafe-inline'` u `script-src` (JS je izdvojen u `www/app.js`), `unpkg.com` sužen na točne putanje (`leaflet@1.9.4/`, `maplibre-gl@4.7.1/`, `three@0.147.0/`), bez `cloudflareinsights.com` unutar same aplikacije (`/demo/` i *self-hosted* — Cloudflare Web Analytics beacon svjesno se učitava isključivo na landing stranici `/` i u `/docs/`, uz preporuku budućeg izdvajanja `/demo/` na zasebnu poddomenu), te `sha384` Subresource Integrity (SRI) za sve vanjske CDN resurse.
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
* **Docker izolacija (`.dockerignore`):** kontejner radi kao neprivilegirani `10001:10001`, a `.dockerignore` sprječava ulazak osobnih podataka (`tracks_data.js`, `.garminconnect/`, `.env`, `routes.local.json`, `deploy/.htpasswd`) u image.
* **XXE i Path Traversal zaštita:** blokiranje XML vanjskih entiteta (`DOCTYPE` / `ENTITY`), sigurno raspakiravanje `.kmz` / `.zip` arhiva s ograničenjem veličine i provjera putanja unutar dopuštenih direktorija.
* **Sanitizacija podataka:** uvoz u `IndexedDB` i spajanje kroz `mergeRouteVaults()` filtriraju dopuštena polja i ne koriste neprovjereni HTML u popupovima/tooltipovima.

## Pokretanje testova

Svi testovi moraju proći prije svakog commita (krajevi redaka moraju ostati **LF**, bez CRLF):

```bash
python3 -m py_compile api_server.py sync_garmin_map.py
python3 -m unittest discover -s tests -v
node --test tests/test_frontend.mjs
```

Automatski GitHub Actions CI definiran je u `.github/workflows/ci.yml`, a automatski deploy demo stranice i dokumentacije na GitHub Pages u `.github/workflows/pages.yml`.
