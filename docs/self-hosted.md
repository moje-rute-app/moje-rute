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

Predlošci za Linux produkciju nalaze se u mapi `deploy/`:

* `deploy/garmin-map-api.service` — `api_server.py` na `127.0.0.1:8089`
* `deploy/garmin-map-sync.service` i `deploy/garmin-map-sync.timer` — periodički inkrementalni sync
* `deploy/nginx_rute.conf` i `deploy/Caddyfile.example` — HTTPS reverse proxy konfiguracija.

## 3. Varijable okruženja

| Varijabla | Zadana vrijednost | Opis |
| :--- | :--- | :--- |
| `MOJE_RUTE_BASE_DIR` | `/opt/garmin-map` | Bazna mapa podataka (`archive_gpx/`, `planned_gpx/`, `courses_gpx/`, `.garminconnect/`, `www/`) |
| `MOJE_RUTE_API_TOKEN` | *(prazno)* | Token za zaštitu svih `/api/*` endpointa (`X-API-Token` ili `Authorization: Bearer`) |
| `MOJE_RUTE_API_HOST` | `127.0.0.1` | Adresa na kojoj sluša API |
| `MOJE_RUTE_API_PORT` | `8089` | Port API poslužitelja |
| `MOJE_RUTE_PYTHON` | *(venv/sys)* | Putanja do Python interpretera |
| `MOJE_RUTE_SYNC_SCRIPT` | `./sync_garmin_map.py` | Putanja do skripte za sinkronizaciju |
| `MOJE_RUTE_ROUTES_CONFIG` | `./routes_config.json` | Putanja do osobne konfiguracije poznatih ruta |

!!! warning "Sigurnost pri izlaganju na internet"
    Ako API izlažeš izvan lokalne mreže, **obavezno** koristi TLS reverse proxy (Nginx ili Caddy), postavi snažan `MOJE_RUTE_API_TOKEN` i ograniči pristup u `.env` datoteci (`chmod 600`).
