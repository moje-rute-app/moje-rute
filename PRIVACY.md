# Politika privatnosti — Moje Rute

**Moje Rute** je dizajnirana kao *privacy-first* aplikacija bez praćenja korisnika, analitičkih kolačića i centralnog poslužitelja treće strane.

## Što ostaje lokalno na vašem uređaju / poslužitelju
- **Uvoz u pregledniku (Demo / GitHub Pages način):** datoteke učitane preko *Spremi lokalno u preglednik* spremaju se isključivo u lokalni **IndexedDB (`MojeRuteDB`)** i nikad se ne šalju na treće poslužitelje.
- **Osobni Cloud (opcionalni Google Drive sync):** ako uključite Google Drive sinkronizaciju s vlastitim Google OAuth `Client ID`-em (`https://www.googleapis.com/auth/drive.appdata`), datoteka `moje_rute_vault_v1.json` pohranjuje se u skrivenu aplikacijsku mapu vašeg Google Drivea; aplikacija nema pristup ostalim datotekama na vašem Driveu.
- **Self-hosted arhiva i rute:** `www/tracks_data.js`, `planned_gpx/`, `courses_gpx/`, `archive_gpx/` nalaze se isključivo na vašem vlastitom poslužitelju.
- **Garmin Connect OAuth tokeni** (`.garminconnect/`) i osobne konfiguracije (`routes_config.json`, `activity_overrides.json`) spremaju se lokalno i isključeni su iz Gita.
- **Postavke u pregledniku:** oprema, pragovi pulsa (`HRmax`/`HRrest`), zadnji viewport i opcijski API token spremaju se lokalno u `localStorage` / `sessionStorage`, a offline pločice u `Cache API` (`moje-rute-tiles-v1`).

## Vanjski servisi koji se pozivaju izravno iz preglednika
- **Google OAuth & Drive (`appDataFolder`, samo ako uključite Cloud Sync):** `accounts.google.com`, `oauth2.googleapis.com` i `www.googleapis.com` koriste se isključivo za prijavu i pohranu rute u vašu privatnu aplikacijsku mapu.
- **Kartografske pločice i javni slojevi:** Google Maps, Esri, OpenTopoMap, CyclOSM (`tile-cyclosm.openstreetmap.fr`), Waymarked Trails i OpenStreetMap javni GPS tragovi (`gps-*.tile.openstreetmap.org`) primaju standardne HTTP zahtjeve za pločice unutar trenutnog prikaza.
- **Visine i reljef (3D Kocka / Flyover / DEM):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
- **Povijesno vrijeme (pri sinkronizaciji na poslužitelju):** Open-Meteo (`archive-api.open-meteo.com`).
- **Zanimljivosti i analiza podloge (na zahtjev korisnika):** Nominatim, Overpass API (`overpass.openstreetmap.fr`, `overpass-api.de`, `overpass.private.coffee`) i Wikipedia GeoSearch primaju uzorkovane koordinate rute tek klikom na pripadni gumb.

## Preporuka za javno samohostanje
Ako izlažete vlastiti Python API na internetu, **obavezno** koristite HTTPS reverse proxy s autentifikacijom (`MOJE_RUTE_API_TOKEN` ili Basic Auth u Nginx/Caddy konfiguraciji) i ograničenjem broja zahtjeva.
