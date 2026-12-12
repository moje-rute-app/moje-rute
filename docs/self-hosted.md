# Self-Hosted instalacija (Docker & systemd)

Self-hosted način namijenjen je korisnicima koji žele automatsku sinkronizaciju s **Garmin Connecta**, trajnu lokalnu arhivu sirovih `.gpx` datoteka, povijesno vrijeme za aktivnosti i dvosmjerno spremanje planiranih ruta.

## 1. Pokretanje putem Docker Composea

```bash
cp config/routes.example.json config/routes.local.json
MOJE_RUTE_API_TOKEN="jaki-nasumicni-token" docker compose up --build -d
```

Primjer konfiguracije u repozitoriju: [`compose.yml`](https://github.com/moje-rute-app/moje-rute/blob/main/compose.yml) / [`Dockerfile`](https://github.com/moje-rute-app/moje-rute/blob/main/Dockerfile) i `deploy/nginx_docker.conf`.

## 2. Pokretanje u Python okruženju (`systemd` + Nginx/Caddy)

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt

# Opcionalno: prilagodi konfiguraciju ruta
cp config/routes.example.json config/routes.local.json

# Inicijalna sinkronizacija i generiranje www/tracks_data.js
.venv/bin/python sync_garmin_map.py --base-dir /opt/garmin-map --incremental

# Pokretanje HTTP API poslužitelja
MOJE_RUTE_BASE_DIR=/opt/garmin-map \
MOJE_RUTE_API_TOKEN="jaki-nasumicni-token" \
.venv/bin/python api_server.py
```

Predlošci za Linux produkciju nalaze se u mapi `deploy/` i koriste zasebnog neprivilegiranog korisnika (`garmin-map`):

```bash
sudo useradd -r -s /usr/sbin/nologin -d /opt/garmin-map garmin-map
sudo chown -R garmin-map:garmin-map /opt/garmin-map
sudo chmod 700 /opt/garmin-map/.garminconnect
sudo usermod -aG garmin-map www-data   # omogucuje Nginxu citanje 0640 tracks_data.js
```

* `deploy/garmin-map-api.service` — `api_server.py` na `127.0.0.1:8089` (`User=garmin-map`, `MemoryMax=512M`)
* `deploy/garmin-map-sync.service` i `deploy/garmin-map-sync.timer` — periodički inkrementalni sync (`--no-osrm` / `--no-weather` opcije po želji)
* `deploy/nginx_rute.conf` i `deploy/Caddyfile.example` — HTTPS reverse proxy s `Basic Auth` zaštitom **cijelog vhosta** (uključujući `/` i `tracks_data.js`, ne samo `/api/`).

## 3. Varijable okruženja

| Varijabla | Zadana vrijednost | Opis |
| :--- | :--- | :--- |
| `MOJE_RUTE_BASE_DIR` | `/opt/garmin-map` | Bazna mapa podataka (`archive_gpx/`, `planned_gpx/`, `courses_gpx/`, `.garminconnect/`, `www/`) |
| `MOJE_RUTE_API_TOKEN` | *(obavezno, ≥ 32 znaka)* | Token za zaštitu `/api/*` (`X-API-Token` / `Bearer`). Server odbija start bez snažnog tokena (osim uz `--insecure-no-auth`). |
| `MOJE_RUTE_ALLOWED_HOSTS` | `127.0.0.1,localhost,::1` | Allowlista dopuštenih `Host` zaglavlja za zaštitu od DNS rebindinga |
| `MOJE_RUTE_TRUST_PROXY` | `0` | Postavi `1` samo iza lokalnog reverse proxyja koji čisti `X-Forwarded-Host` |
| `MOJE_RUTE_DATA_FILE_MODE` | `0640` | Dozvole za generirani `tracks_data.js` (`0644` u Docker predlošku) |
| `MOJE_RUTE_OSRM_URL` | `https://router.project-osrm.org` | URL OSRM poslužitelja za MTB gap-routing (`MOJE_RUTE_DISABLE_OSRM=1` isključuje) |
| `MOJE_RUTE_DISABLE_WEATHER` | `0` | Postavi `1` za isključivanje Open-Meteo dohvata (`--no-weather`) |
| `MOJE_RUTE_API_HOST` | `127.0.0.1` | Adresa na kojoj sluša API |
| `MOJE_RUTE_API_PORT` | `8089` | Port API poslužitelja |
| `MOJE_RUTE_PYTHON` | *(venv/sys)* | Putanja do Python interpretera |
| `MOJE_RUTE_SYNC_SCRIPT` | `./sync_garmin_map.py` | Putanja do skripte za sinkronizaciju |
| `MOJE_RUTE_ROUTES_CONFIG` | `./routes_config.json` | Putanja do osobne konfiguracije poznatih ruta i `privacy_zones` |

!!! warning "Sigurnost pri izlaganju na internet"
    `tracks_data.js` sadrži cjelovitu GPS povijest. Uvijek zaštiti **cijeli vhost** (Basic Auth ili forward-auth poput Tailscale/Authelia/Cloudflare Access, a dodatno možeš uključiti `privacy_zones` u `routes_config.json`), koristi TLS i snažan `MOJE_RUTE_API_TOKEN` (`chmod 600 .env`).
