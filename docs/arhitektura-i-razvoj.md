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

* **CSP i SRI:** stroga *Content-Security-Policy* meta oznaka bez `'unsafe-inline'` u `script-src` (JS je izdvojen u `www/app.js`) i `sha384` Subresource Integrity provjera za vanjske CDN biblioteke (`unpkg.com` sužen na točne putanje).
* **Fail-closed API, Host allowlist & CSRF:** `api_server.py` zahtijeva `MOJE_RUTE_API_TOKEN` (`>= 32` znaka, osim uz `--insecure-no-auth`), odbija nepoznati `Host` (DNS rebinding zaštita), ignorira `X-Forwarded-Host` bez `MOJE_RUTE_TRUST_PROXY=1` te provjerava `Origin` i `Sec-Fetch-Site`.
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
