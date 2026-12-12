# Self-Hosted Setup

For advanced users who want automated incremental **Garmin Connect** syncing and full file archiving on their own Linux/Docker host.

> **Security notice:** `www/tracks_data.js` contains your full GPS history. Always protect the **entire vhost (`/` and `/tracks_data.js`)** with HTTP Basic Auth or forward-auth — never protect only `/api/*`. Self-hosted instances are single-tenant (all authenticated users share the same `tracks_data.js`).

## Option 1: Docker Compose (Recommended)

```bash
git clone https://github.com/moje-rute-app/moje-rute.git
cd moje-rute

# 1. Create API token (.env) and Basic Auth user (deploy/.htpasswd)
printf 'MOJE_RUTE_API_TOKEN=%s\n' "$(openssl rand -hex 32)" > .env && chmod 600 .env
htpasswd -B -c deploy/.htpasswd your_user
# Alternative without apache2-utils:
# docker run --rm httpd:2.4-alpine htpasswd -nbB your_user 'strong-password' > deploy/.htpasswd

# 2. Prepare data directories with correct permissions (api uid 10001, nginx gid 101)
mkdir -p data/www
sudo chown -R 10001:10001 data && chmod 750 data
sudo chown 10001:101 data/www && chmod 2750 data/www

# 3. Verify prerequisites and start containers
./deploy/preflight.sh
docker compose up -d --build
```

### Initial Garmin Connect Login & First Full Sync
```bash
docker compose run --rm -T api python /app/sync_garmin_map.py --login --base-dir /data
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
```
*(Or run with `--planned-only` if you don't use Garmin Connect.)*

## Option 2: Systemd + Nginx / Caddy
1. Create a dedicated system user `garmin-map`, `.env` (`0600`), and `/var/lib/garmin-map` (`0750`).
2. Install `deploy/garmin-map-api.service`, `deploy/garmin-map-sync.service`, and `deploy/garmin-map-sync.timer`.
3. Configure Nginx (`deploy/nginx_rute.conf`, using `location ^~ /api/` and server-wide `auth_basic`) or Caddy (`deploy/Caddyfile.example`).

## Updating Self-Hosted
```bash
git pull --ff-only
docker compose up -d --build
```

**Pin to a release (recommended for a stable setup).** Instead of tracking `main`, check out a tagged version from [Releases](https://github.com/moje-rute-app/moje-rute/releases):

```bash
git fetch --tags
git checkout v0.9.0          # or a newer tag from Releases
./deploy/preflight.sh
docker compose up -d --build
```

To upgrade, repeat with the new tag. To go back to tracking development: `git switch main && git pull --ff-only`.

## Server-Side Privacy Zones (`routes_config.json`)
Copy `config/routes.example.json` to `config/routes.local.json` and define `privacy_zones` and `commute_places`. Points inside those radii are stripped from `tracks_data.js` while raw GPX files in `archive_gpx/` remain untouched.
