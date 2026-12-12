# Self-Hosted instalacija (Docker & systemd)

Self-hosted način omogućuje automatsku sinkronizaciju s **Garmin Connecta**, trajnu lokalnu arhivu sirovih `.gpx` datoteka, povijesno vrijeme i spremanje planiranih ruta — a uz `--planned-only` i upload iz preglednika radi i **bez Garmin računa**.

!!! warning "Sigurnost na prvom mjestu (čitavi vhost)"
    `tracks_data.js` sadrži cjelovitu GPS povijest (uključujući start/cilj, puls i opremu). HTTP Basic Auth ili forward-auth **mora štititi cijeli vhost (`/` i `/tracks_data.js`)**, ne samo `/api/*`! Uz to možeš u `routes_config.json` postaviti `privacy_zones` za automatsko rezanje početka i kraja ruta oko kućne adrese.

## 1. Pokretanje putem Docker Composea

```bash
# 1. Kloniraj repozitorij i pripremi mapu podataka (kontejner api radi kao uid/gid 10001)
git clone https://github.com/moje-rute-app/moje-rute.git moje-rute
cd moje-rute
mkdir -p data
sudo chown -R 10001:10001 data

# 2. (Opcionalno) Prilagodi rute i privacy_zones
cp config/routes.example.json config/routes.local.json

# 3. Kreiraj .htpasswd za HTTP Basic Auth cijelog web sučelja i generiraj API token (>= 32 znaka)
htpasswd -B -c deploy/.htpasswd korisnik
export MOJE_RUTE_API_TOKEN="$(openssl rand -hex 32)"

# 4. Pokreni servise (sluša na http://127.0.0.1:8080 iza TLS reverse proxyja)
docker compose up --build -d

# 5. (Opcionalno) Jednokratna prijava na Garmin Connect (sprema tokene u data/.garminconnect)
docker compose run --rm -it api python /app/sync_garmin_map.py --login --base-dir /data
```

Aplikaciju otvori na `http://127.0.0.1:8080/` (ili preko svog TLS reverse proxyja poput Caddyja/Nginxa). Ako preskočiš korak 5 (`--login`), aplikacija i dalje radi za upload i prikaz lokalnih planiranih ruta u `data/planned_gpx/`.

Primjer konfiguracije u repozitoriju: [`compose.yml`](https://github.com/moje-rute-app/moje-rute/blob/main/compose.yml), [`Dockerfile`](https://github.com/moje-rute-app/moje-rute/blob/main/Dockerfile) i `deploy/nginx_docker.conf`.

## 2. Pokretanje na Linux poslužitelju (`systemd` + Nginx/Caddy)

```bash
# 1. Kloniraj u /opt/garmin-map i kreiraj Python okruženje
sudo git clone https://github.com/moje-rute-app/moje-rute.git /opt/garmin-map
cd /opt/garmin-map
sudo python3 -m venv .venv
sudo .venv/bin/pip install -r requirements.txt

# 2. Kreiraj neprivilegiranog korisnika i .env s tajnim API tokenom
sudo useradd -r -s /usr/sbin/nologin -d /opt/garmin-map garmin-map
sudo usermod -aG garmin-map www-data
printf 'MOJE_RUTE_API_TOKEN=%s\nMOJE_RUTE_ALLOWED_HOSTS=moje-rute.example.com,127.0.0.1,localhost\n' "$(openssl rand -hex 32)" | sudo tee /opt/garmin-map/.env >/dev/null
sudo chmod 600 /opt/garmin-map/.env

# 3. (Opcionalno) Prilagodi config/routes.local.json i jednokratno poveži Garmin Connect
sudo cp config/routes.example.json config/routes.local.json
sudo chown -R garmin-map:garmin-map /opt/garmin-map
sudo -u garmin-map .venv/bin/python sync_garmin_map.py --login --base-dir /opt/garmin-map
sudo -u garmin-map .venv/bin/python sync_garmin_map.py --base-dir /opt/garmin-map --incremental
# Bez Garmin računa dovoljno je: sudo -u garmin-map .venv/bin/python sync_garmin_map.py --base-dir /opt/garmin-map --planned-only

# 4. Instaliraj systemd jedinice i Nginx/Caddy Basic Auth
sudo htpasswd -B -c /etc/nginx/.htpasswd korisnik
sudo cp deploy/garmin-map-api.service deploy/garmin-map-sync.service deploy/garmin-map-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now garmin-map-api.service garmin-map-sync.timer
```

Predlošci za Linux produkciju nalaze se u mapi `deploy/`:

* `deploy/garmin-map-api.service` — `api_server.py` na `127.0.0.1:8089` (`User=garmin-map`, `MemoryMax=512M`)
* `deploy/garmin-map-sync.service` i `deploy/garmin-map-sync.timer` — periodički inkrementalni sync (`MemoryMax=1G`)
* `deploy/nginx_rute.conf` i `deploy/Caddyfile.example` — HTTPS reverse proxy s `Basic Auth` zaštitom **cijelog vhosta** (servira `/opt/garmin-map/www` + `/api/` na `https://moje-rute.example.com/`).

## 3. Redoslijed učitavanja konfiguracije ruta i varijable okruženja

`sync_garmin_map.py` traži konfiguraciju ruta (`known_routes`, `privacy_zones`, `skip_course_substrings`...) ovim redoslijedom i učitava **prvu** pronađenu datoteku:

1. putanja iz `MOJE_RUTE_ROUTES_CONFIG`
2. `<base_dir>/routes_config.json`
3. `<repo>/config/routes.local.json`

| Varijabla | Zadana vrijednost | Opis |
| :--- | :--- | :--- |
| `MOJE_RUTE_BASE_DIR` | `/opt/garmin-map` | Bazna mapa podataka (`archive_gpx/`, `planned_gpx/`, `courses_gpx/`, `.garminconnect/`, `www/`) |
| `MOJE_RUTE_API_TOKEN` | *(obavezno, ≥ 32 znaka)* | Obavezan token za `/api/*` (`X-API-Token` / `Authorization: Bearer`). Server odbija start bez snažnog tokena (osim s `--insecure-no-auth` na `127.0.0.1`/`::1`). |
| `MOJE_RUTE_ALLOWED_HOSTS` | `127.0.0.1,localhost,::1` | Allowlista dopuštenih `Host`/`Origin` unosa (`host` ili `host:port`, npr. `moje-rute.example.com,127.0.0.1:8080`) protiv DNS rebindinga |
| `MOJE_RUTE_TRUSTED_PROXY` | `0` | Postavi `1` samo iza lokalnog reverse proxyja koji pouzdano postavlja `X-Forwarded-Host` (podržan i `MOJE_RUTE_TRUST_PROXY`) |
| `MOJE_RUTE_ROUTES_CONFIG` | *(vidi redoslijed iznad)* | Eksplicitna putanja do JSON konfiguracije poznatih ruta i `privacy_zones` |
| `MOJE_RUTE_SINCE` | *(zadnjih 60 dana)* | Početni `YYYY-MM-DD` datum za inkrementalni sync (`--since`) |
| `MOJE_RUTE_DATA_FILE_MODE` | `0640` | Dozvole za generirani `tracks_data.js` (`0644` u Docker predlošku) |
| `MOJE_RUTE_OSRM_URL` | `https://router.project-osrm.org` | URL OSRM poslužitelja za MTB gap-routing (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1` isključuje) |
| `MOJE_RUTE_DISABLE_WEATHER` | `0` | Postavi `1` za isključivanje Open-Meteo dohvata (`--no-weather`) |
| `MOJE_RUTE_API_HOST` | `127.0.0.1` | Adresa na kojoj sluša API |
| `MOJE_RUTE_API_PORT` | `8089` | Port API poslužitelja |
| `MOJE_RUTE_PYTHON` | *(venv/sys)* | Putanja do Python interpretera |
| `MOJE_RUTE_SYNC_SCRIPT` | `./sync_garmin_map.py` | Putanja do skripte za sinkronizaciju |
