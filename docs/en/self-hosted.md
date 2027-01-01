---
description: "Installing your own My Routes server with Docker or systemd: Basic Auth, API token and automatic sync with Garmin Connect."
---

# Self-Hosted Setup (Docker & systemd)

Self-hosted mode enables automatic synchronization from **Garmin Connect**, a permanent local archive of raw `.gpx` files, historical weather, and saving planned routes — and with `--planned-only`, browser upload also works **without a Garmin account**.

!!! warning "Security first (entire vhost and shared database)"
    * `tracks_data.js` contains the full GPS history (including start/finish, heart rate, and gear). HTTP Basic Auth or forward-auth **must protect the entire vhost (`/` and `/tracks_data.js`)**, not only `/api/*`!
    * **Single-tenant architecture (one person = one instance):** all users who sign in to the same self-hosted instance see **the same routes** in `tracks_data.js`. Do not share your Basic Auth password with others — spin up a separate instance for another person (or use Browser / personal Google Drive mode).

## 1. Running with Docker Compose

```bash
# 1. Clone the repository and prepare data directories with exact ownership and permissions:
#    - the api container runs as uid/gid 10001 with umask 0027 (planned_gpx and meta.json -> 0640)
#    - data/www has setgid (2750) and gid 101 (nginx worker), so nginx reads 0640 tracks_data.js without world-read
git clone https://github.com/moje-rute-app/moje-rute.git moje-rute
cd moje-rute
mkdir -p data/www
sudo chown -R 10001:10001 data
sudo chown 10001:101 data/www
sudo chmod 751 data
sudo chmod 2750 data/www

# 2. (Optional) Customize routes and privacy_zones
cp config/routes.example.json config/routes.local.json

# 3. Create .htpasswd for HTTP Basic Auth across the entire web UI
#    (htpasswd comes from apache2-utils on Debian/Ubuntu or httpd-tools on RHEL)
htpasswd -B -c deploy/.htpasswd user
#    Alternative without installing host packages:
#    docker run --rm httpd:2.4-alpine htpasswd -nbB user 'strong-password' > deploy/.htpasswd

# 4. Save the API token (>= 32 chars) into .env next to compose.yml (chmod 600; already in .gitignore & .dockerignore)
printf 'MOJE_RUTE_API_TOKEN=%s\n' "$(openssl rand -hex 32)" > .env
chmod 600 .env

# 5. REQUIRED: run preflight before docker compose up (without deploy/.htpasswd the web container fails while api starts):
./deploy/preflight.sh
docker compose up --build -d
# If you previously ran compose without .htpasswd or with wrong permissions, clean up containers first:
# docker compose down

# 6. (Optional) One-time Garmin Connect login and FIRST FULL SYNC
#    The first full sync takes a few minutes per hundred activities (GPX downloads, OSRM, and DEM);
#    later "Sync Connect" and "Sync" (latest activity) from the UI are fast and run asynchronously (POST /api/sync-garmin -> 202 + GET /api/sync-status).
docker compose run --rm -it api python /app/sync_garmin_map.py --login --base-dir /data
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
```

Open the app at `http://127.0.0.1:8080/` (or behind your TLS reverse proxy such as Caddy/Nginx). Thanks to `.env`, all subsequent commands (`docker compose logs`, `docker compose ps`, `docker compose down`) work directly in a new shell without re-exporting variables. If you skip step 6 (`--login`), the app still works for uploading and viewing local planned routes in `data/planned_gpx/`.

!!! note "Note on `gid 101` on the host, LAN/domain access, and changing the port"
    * **`ls -l data/www` on the host:** `gid 101` on a Linux host often belongs to a system group (e.g. `ssl-cert`, `_ssh`, or `systemd-journal`), so `ls -l` prints that group name. This is purely cosmetic on the host and not a security issue, as read access comes from the primary `gid 101` (`nginx` worker) inside the container.
    * **First API token entry in the browser:** after signing in through Basic Auth, open the **Route database** card and click **Enter API token** (or the app will prompt on the first API action) and paste the `MOJE_RUTE_API_TOKEN` value from `.env`. When the server supports session cookies (`"session"` in `/api/health`), the app exchanges the token for the `HttpOnly` cookie `moje_rute_session` (30 days by default, not renewed by use) and does not store it in `localStorage`. On a non-local `http://` address (anything other than `localhost`, `127.0.0.1`, `[::1]`), the token stays in `localStorage`. For local Docker on `http://127.0.0.1:8080`, set `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`.
    * **Access over LAN IP or domain:** `compose.yml` binds web only to `127.0.0.1:8080`, and `MOJE_RUTE_ALLOWED_HOSTS` defaults to loopback only (otherwise `/api/*` returns `403`). For LAN or domain access, add to `.env`, e.g.:
      `MOJE_RUTE_ALLOWED_HOSTS=localhost,127.0.0.1,127.0.0.1:8080,localhost:8080,my-routes.example.com` (or `<LAN-IP>:8080`, e.g. `10.0.1.50:8080`).
    * **Changing the port (`compose.override.yml`):** instead of editing `compose.yml`, create `compose.override.yml` and keep a TLS reverse proxy in front of it:
      ```yaml
      services:
        web:
          ports: !override
            - "127.0.0.1:8443:80"
      ```

Example configuration in the repository: [`compose.yml`](https://github.com/moje-rute-app/moje-rute/blob/main/compose.yml), [`Dockerfile`](https://github.com/moje-rute-app/moje-rute/blob/main/Dockerfile), [`deploy/preflight.sh`](https://github.com/moje-rute-app/moje-rute/blob/main/deploy/preflight.sh), and `deploy/nginx_docker.conf`.

## 2. Running on a Linux Server (`systemd` + Nginx/Caddy)

Code and the Python virtual environment in `/opt/garmin-map` belong to `root:root` (`0755`, read-only for the service), while mutable data (`www/tracks_data.js`, `planned_gpx/`, `courses_gpx/`, `archive_gpx/`, `archive_catalog/`, `extra_gpx/`, `.garminconnect/`, cache files) lives in `/var/lib/garmin-map` via systemd's `StateDirectory=garmin-map` (`StateDirectoryMode=0750`, no manual `ReadWritePaths=` needed).

`api_server.py` (`127.0.0.1:8089`) serves **only `/api/*`** endpoints — static files from `/opt/garmin-map/www` and the generated `/var/lib/garmin-map/www/tracks_data.js` are served by **Nginx** or **Caddy**. (For quick local static testing without the API, run `python3 -m http.server 8000 -d www` and open `http://127.0.0.1:8000/`.)

```bash
# 1. Clone into /opt/garmin-map (root:root 755) and create Python venv
sudo git clone https://github.com/moje-rute-app/moje-rute.git /opt/garmin-map
cd /opt/garmin-map
sudo python3 -m venv .venv
sudo .venv/bin/pip install -r requirements.txt

# 2. Create unprivileged user, .env (600, owned by root), and state directory /var/lib/garmin-map
sudo useradd -r -s /usr/sbin/nologin -d /var/lib/garmin-map garmin-map
sudo usermod -aG garmin-map www-data
printf 'MOJE_RUTE_API_TOKEN=%s\nMOJE_RUTE_ALLOWED_HOSTS=my-routes.example.com,127.0.0.1,localhost\nMOJE_RUTE_BASE_DIR=/var/lib/garmin-map\n' "$(openssl rand -hex 32)" | sudo tee /opt/garmin-map/.env >/dev/null
sudo chmod 600 /opt/garmin-map/.env
sudo mkdir -p /var/lib/garmin-map
sudo chown garmin-map:garmin-map /var/lib/garmin-map
sudo chmod 750 /var/lib/garmin-map

# 3. (Optional) Customize routes_config.json, connect Garmin Connect once, and run FIRST FULL SYNC
#    The first full sync takes a few minutes per hundred activities; later UI "Sync Connect" and "Sync" (latest activity) are fast.
sudo cp config/routes.example.json /var/lib/garmin-map/routes_config.json
sudo chown garmin-map:garmin-map /var/lib/garmin-map/routes_config.json
sudo chmod 640 /var/lib/garmin-map/routes_config.json
sudo -u garmin-map .venv/bin/python sync_garmin_map.py --login --base-dir /var/lib/garmin-map
sudo -u garmin-map .venv/bin/python sync_garmin_map.py --base-dir /var/lib/garmin-map --incremental
# Without a Garmin account, this is enough:
# sudo -u garmin-map .venv/bin/python sync_garmin_map.py --base-dir /var/lib/garmin-map --planned-only

# 4. Install systemd units and Nginx/Caddy Basic Auth
sudo htpasswd -B -c /etc/nginx/.htpasswd user
sudo cp deploy/garmin-map-api.service deploy/garmin-map-sync.service deploy/garmin-map-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now garmin-map-api.service garmin-map-sync.timer
```

Linux production templates are in `deploy/`:

* `deploy/garmin-map-api.service` — `api_server.py` on `127.0.0.1:8089` (`User=garmin-map`, `StateDirectory=garmin-map`, `MemoryMax=512M`)
* `deploy/garmin-map-sync.service` and `deploy/garmin-map-sync.timer` — periodic incremental sync (`StateDirectory=garmin-map`, `MemoryMax=1G`)
* `deploy/nginx_rute.conf` and `deploy/Caddyfile.example` — HTTPS reverse proxy with `Basic Auth` protecting **the entire vhost** (serves `/opt/garmin-map/www` + `/var/lib/garmin-map/www/tracks_data.js` + `/api/` at `https://my-routes.example.com/`).

## 3. Privacy Zones (`privacy_zones`) & Route Configuration

In `routes_config.json`, define one or more circular privacy zones (`privacy_zones`). All GPS points within the radius are trimmed when generating the public `tracks_data.js` **for both completed activities and planned routes (`planned_gpx/` and Garmin `courses`)**, while raw `.gpx` files remain untouched:

```json
{
  "privacy_zones": [
    {
      "name": "Home",
      "lat": 45.8150,
      "lon": 15.9819,
      "radius_m": 400
    }
  ],
  "known_routes": []
}
```

* `lat` / `lon` — latitude and longitude of the privacy zone center (decimal degrees)
* `radius_m` — hiding radius in meters (recommended `300`–`500` m)
* Total distance (`km`) and elevation profile (`ep`, `ele`) remain calculated from the full track, while the public polyline starts/ends outside the zone.

## 4. Configuration Load Order & Environment Variables

`sync_garmin_map.py` searches for route configuration (`known_routes`, `privacy_zones`, `skip_course_substrings`...) in this order and loads the **first** file found:

1. path from `MOJE_RUTE_ROUTES_CONFIG`
2. `<base_dir>/routes_config.json`
3. `<repo>/config/routes.local.json`

Quick sync (`--latest`) refreshes planned routes (`courses`) from Garmin Connect alongside new activities. A Garmin Connect planned route (`course_<id>`) can also be permanently deleted from the app when Garmin is connected (with explicit confirmation; a backup GPX is saved to `courses_gpx/trash/`, and if Garmin returns an error, the backup fails, or the configuration cannot be read, nothing is deleted). A route listed in `mtb_planning_course_ids` stays protected from in-app deletion and visible from the local archive (`courses_gpx/`) even if deleted on Garmin Connect, until you remove its ID from the configuration. If the same track already exists in `planned_gpx/`, it is shown only once.

When uploading a GPX file with multiple routes (`<trk>`/`<rte>`) to the server, the app shows a picker to import one or more routes.

| Variable | Default | Description |
| :--- | :--- | :--- |
| `MOJE_RUTE_BASE_DIR` | `/opt/garmin-map` | Base data directory (`archive_gpx/`, `planned_gpx/`, `courses_gpx/`, `.garminconnect/`, `www/`). Set to `/var/lib/garmin-map` in systemd units. |
| `MOJE_RUTE_API_TOKEN` | *(required, ≥ 32 chars)* | Required token for `/api/*` (`X-API-Token` / `Authorization: Bearer`). Server refuses to start without a strong token (except with `--insecure-no-auth` on `127.0.0.1`/`::1`). |
| `MOJE_RUTE_SESSION_HOURS` | `720` | Lifetime of the `HttpOnly` session cookie (`moje_rute_session`) in hours (range `1`–`720`, default 30 days). An invalid value prevents server startup. |
| `MOJE_RUTE_SESSION_COOKIE_INSECURE` | `0` | By default the cookie always includes `Secure`. Set `1` only for local HTTP development on `localhost`, `127.0.0.1`, or `::1` (otherwise an `http` `Origin` on `POST /api/session` is rejected with `400`). |
| `MOJE_RUTE_ALLOWED_HOSTS` | `127.0.0.1,localhost,::1` | Allowlist of permitted `Host`/`Origin` entries (`host` or `host:port`, e.g. `my-routes.example.com,127.0.0.1:8080`) against DNS rebinding (`*` is rejected without `--insecure-no-auth`) |
| `MOJE_RUTE_TRUSTED_PROXY` | `0` | Set `1` only behind a local reverse proxy that reliably sets `X-Forwarded-Host` |
| `MOJE_RUTE_TELEMETRY_PING` | `0` | Optional opt-in: set `1` to send an anonymous `selfhosted_heartbeat` once every 24h (random `instance_id` and version, no IP, domain, or routes) |
| `MOJE_RUTE_SYNC_TIMEOUT` | `900` | Sync script timeout in seconds (`900` s for full/`--incremental`; `180` s for `MOJE_RUTE_SHORT_SYNC_TIMEOUT`) |
| `MOJE_RUTE_ROUTES_CONFIG` | *(see order above)* | Explicit path to JSON config of known routes and `privacy_zones` |
| `MOJE_RUTE_SINCE` | *(last 60 days)* | Start `YYYY-MM-DD` date for incremental sync (`--since`) |
| `MOJE_RUTE_DATA_FILE_MODE` | `0640` | Permissions for generated `tracks_data.js` (`0640` also in Docker via `umask 0027` + `setgid 101` on `data/www`) |
| `MOJE_RUTE_OSRM_URL` | `https://router.project-osrm.org` | OSRM server URL for MTB gap-routing (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1` disables) |
| `MOJE_RUTE_DISABLE_WEATHER` | `0` | Set `1` to disable Open-Meteo fetching (`--no-weather`) |
| `MOJE_RUTE_API_HOST` | `127.0.0.1` | Address the API listens on |
| `MOJE_RUTE_API_PORT` | `8089` | API server port |
| `MOJE_RUTE_PYTHON` | *(venv/sys)* | Path to Python interpreter |
| `MOJE_RUTE_SYNC_SCRIPT` | `./sync_garmin_map.py` | Path to sync script |

### Session cookie (`POST /api/session`, `POST /api/session/logout`)

Alongside `X-API-Token` / `Authorization: Bearer`, the server supports an `HttpOnly` session cookie `moje_rute_session` (`SameSite=Strict; Path=/api/; Max-Age=<duration>`, `Secure` by default, 30 days). The UI automatically exchanges the token for this cookie when available (`"session"` in `/api/health`) and removes the token from `localStorage` only after verifying cookie auth without the token. Sessions are not renewed by use; on a non-local `http://` address the token stays in `localStorage`, and local Docker on `http://127.0.0.1:8080` requires `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`.

* **`POST /api/session`** — accepts **only** a valid token from `X-API-Token` or `Authorization: Bearer` (a cookie-only request gets `401` so a session cannot renew itself), returns `{"ok": true, "expires_at": <unix>}`, and sets `Set-Cookie`. The cookie holds an HMAC-SHA256 signed value, never the raw token.
* **`POST /api/session/logout`** — does not require a valid session, enforces `Host` and strict origin checks (`Sec-Fetch-Site: same-origin` / exact `Origin` host and port), clears the cookie (`Max-Age=0`), and returns no data (`204`).
* **`GET /api/health`** includes `"session"` in `features`.
* The cookie applies to all ports on the same host (so cookie-authenticated requests strictly check `Sec-Fetch-Site: same-origin` and the exact `Origin` host+port). Changing `MOJE_RUTE_API_TOKEN` immediately invalidates all sessions, while logout clears the cookie only in that browser.

## 5. Updating an Existing Installation

Data (`.env`, `deploy/.htpasswd`, `data/`, `/var/lib/garmin-map`, `.garminconnect/`, and routes) is preserved untouched during upgrades.

### Docker Compose

```bash
git pull --ff-only
./deploy/preflight.sh
docker compose up -d --build
```

**Pinning to a release (recommended for stability).** Instead of tracking `main`, you can check out a tagged version from [Releases](https://github.com/moje-rute-app/moje-rute/releases):

```bash
git fetch --tags
git checkout v0.9.0          # or a newer tag from Releases
./deploy/preflight.sh
docker compose up -d --build
```

To upgrade to the next release, repeat with the new tag. To switch back to `main`: `git switch main && git pull --ff-only`.

If an upgrade changes route processing or categorization, refresh `tracks_data.js` once:

```bash
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
```

> **Browser:** on HTTPS, the Service Worker automatically offers a **Refresh** toast; on local HTTP, do a *hard refresh* (`Ctrl+F5`).

### `systemd` + Nginx/Caddy

```bash
cd /opt/garmin-map
sudo git pull --ff-only
sudo /opt/garmin-map/.venv/bin/pip install -r requirements.txt   # if requirements.txt changed
sudo systemctl restart garmin-map-api.service
```

If unit files or web server configs in `deploy/` changed, copy them and reload the daemons:

```bash
sudo cp deploy/garmin-map-api.service deploy/garmin-map-sync.service deploy/garmin-map-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl restart garmin-map-api.service
sudo nginx -t && sudo systemctl reload nginx
```

If needed, trigger a one-time sync (`sudo systemctl start garmin-map-sync.service`). Data in `/var/lib/garmin-map` remains untouched.

## 6. Garmin Bridge to the Cloud App (Google Drive)

If you use the cloud app on GitHub Pages with Google sign-in every day, your own server can stay the source of automatic Garmin sync. After every sync, `tools/drive_inbox_push.py` sends **only new** completed activities and planned routes to the hidden app folder on your Google Drive, as separate `moje_rute_inbox_<time>.json` files. The app merges them into your routes when you sign in or click **Sync**, then deletes them.

* The server **never reads or changes** your existing routes on Drive; it only writes new inbox files.
* The permission is only `drive.appdata` (hidden app folder), same as in the browser. The server cannot see the rest of your Drive.
* Tracks are sent already trimmed by the privacy zones from `routes_config.json`, and the app also applies your browser privacy zones. Raw GPX, the Garmin login and gear never leave the server.
* The same activity from a Garmin bulk import and from the server is recognised by start time, distance and duration (and planned routes by name and distance or polyline), so it is not duplicated. Routes you deleted in the app do not come back.
* The first run covers the last 30 days of completed activities (`--since YYYY-MM-DD` for another range) and active planned routes; later runs send only new items.

One-time setup:

1. In the Google Cloud project that holds the cloud app's Client ID, create an OAuth client of type **Desktop app** and download its JSON. It must be the same project because the hidden folder belongs to the project.
2. On a computer with a browser, run `python tools/drive_login.py client_secret_....json drive_token.json`, sign in with the same Google account as in the app and confirm. The script checks that it can see the app's existing routes.
3. Copy `drive_token.json` to the server as `/opt/garmin-map/.google/drive_token.json` (owner `garmin-map`, mode `0600`) and delete both local copies.
4. Update `deploy/garmin-map-sync.service` (it contains `ExecStartPost` for `drive_inbox_push.py`) and run `sudo systemctl daemon-reload`.

```bash
sudo -u garmin-map /opt/garmin-map/.venv/bin/python /opt/garmin-map/tools/drive_inbox_push.py --base-dir /var/lib/garmin-map --dry-run
sudo systemctl start garmin-map-sync.service && journalctl -u garmin-map-sync.service -n 20 | grep drive-inbox
```

**One-time transfer of Commuting tags.** Rides you tagged manually as Commuting on the server (`cm: 1`, `cm_src: "manual"`) that already exist in the cloud are not sent again by the bridge. For those, run once:

```bash
sudo -u garmin-map /opt/garmin-map/.venv/bin/python /opt/garmin-map/tools/drive_inbox_push.py --base-dir /var/lib/garmin-map --commute-patch --dry-run
sudo -u garmin-map /opt/garmin-map/.venv/bin/python /opt/garmin-map/tools/drive_inbox_push.py --base-dir /var/lib/garmin-map --commute-patch
```

The script sends a `moje_rute_patch_commute_<time>.json` file with only the ID, date, start time, distance and duration of each such ride (no track, name or type). On the next **Sync** the app matches it to a route by ID or as the same ride and sets only the Commuting tag. The same ride means the same day and start time (up to 5 minutes apart, allowing a time zone shift in whole hours) and a distance within 5 %. Duration is not compared because a FIT file from the bulk import records total time while Garmin records moving time. If more than one route fits, the tag is skipped. A route you already tagged or untagged manually in the cloud stays as it is, and the name and activity type are not changed. The notification shows how many tags were transferred, how many were already tagged, how many routes were untagged manually in the cloud (these stay) and how many rides were not matched. It is safe to run the script again because tags already transferred are skipped.

Revocation: delete `/opt/garmin-map/.google/drive_token.json` and remove access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions). Without a token the script does nothing.
