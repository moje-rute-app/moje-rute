# Politika privatnosti — Moje Rute

> **English:** [PRIVACY.md](PRIVACY.md) · **Hrvatski:** [PRIVACY.hr.md](PRIVACY.hr.md)

**Moje Rute** je dizajnirana kao *privacy-first* aplikacija bez praćenja korisnika, analitičkih kolačića i centralnog poslužitelja treće strane.

## Što ostaje lokalno na vašem uređaju / poslužitelju
- **Demo prikaz (`?demo=1`):** prikazuje samo ugrađene demo rute i ne čita ni ne piše tvoje podatke (`IndexedDB`, Google Drive, privacy zone, mjesta za posao, spremljeni pogled karte, lokacija uređaja).
- **Uvoz u pregledniku (GitHub Pages, `?app=1`):** datoteke učitane putem **+ Učitaj** spremaju se lokalno u **IndexedDB (`moje_rute_local_db`)** i nikad se ne šalju na treće poslužitelje; izvoz je moguć preko **Izvoz JSON**.
- **Prijava s Googleom (opcionalno):** vidi odjeljak *Google prijava i Google Drive* niže.
- **Geolokacija preglednika:** pri otvaranju i na gumb lokacije aplikacija može zatražiti `navigator.geolocation` (samo uz dozvolu preglednika) za centriranje karte i terensku navigaciju; trenutna pozicija koristi se isključivo lokalno u pregledniku i nikad se ne šalje na naš poslužitelj.
- **Self-hosted arhiva i rute:** `www/tracks_data.js`, `planned_gpx/`, `courses_gpx/`, `archive_gpx/` nalaze se isključivo na vašem vlastitom poslužitelju (`tracks_data.js` se piše s `0640` po defaultu).
- **Garmin Connect OAuth tokeni** (`.garminconnect/` s `0700`/`0600` dozvolama) i osobne konfiguracije (`routes_config.json`, `activity_overrides.json`, uključujući opcijske `privacy_zones` za rezanje početka/kraja oko kućne adrese) spremaju se lokalno i isključeni su iz Gita.
- **Postavke u pregledniku:** oprema, pragovi pulsa (`HRmax`/`HRrest`), zadnji viewport i `MOJE_RUTE_API_TOKEN` spremaju se lokalno u `localStorage` / `sessionStorage`, a offline pločice u `Cache API` (`moje-rute-tiles-v1`).

## Google prijava i Google Drive

Kratko: tvoje rute idu iz tvog preglednika izravno na **tvoj** Google Drive. Mi nemamo poslužitelj koji ih vidi.

- **Što se sprema i gdje:** rute u pregledniku (IndexedDB) i u skrivenoj mapi aplikacije na tvom Google Driveu (`moje_rute_vault_v1.json`). Na uređaju pamtimo još samo neprozirni identifikator Google računa (`permissionId`), da lokalne rute ne bi završile na tuđem računu. Ime računa prikazujemo dok si prijavljen, ali ga ne spremamo. E-mail ne tražimo.
- **Dozvola:** samo `https://www.googleapis.com/auth/drive.appdata`. Aplikacija vidi isključivo vlastitu skrivenu mapu, ne tvoje datoteke, i ne može ništa dijeliti.
- **Pristupni token** postoji samo u memoriji otvorene stranice. Ne sprema se u preglednik, kolačiće ni URL.
- **Odjava** opoziva pristup (`revoke`) i nudi brisanje ruta s uređaja.
- **Brisanje:** gumb **Obriši sve rute s Google Drivea** briše sve što je aplikacija spremila. Pristup možeš opozvati i na [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
- **Google API Services User Data Policy i Limited Use:** podatke dobivene preko Google API-ja koristimo isključivo za spremanje i sinkronizaciju tvojih ruta na tvoje uređaje. Ne prenosimo ih trećim stranama, ne koristimo ih za oglase, ne prodajemo ih, ne koristimo ih za treniranje modela i nitko ih od nas ne čita. Upotreba je u skladu s [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), uključujući zahtjeve *Limited Use*.
- **Koje treće strane vide promet:** Google (prijava i Drive) i poslužitelji kartografskih pločica (popis niže). Koristimo isključivo vlastite anonimne agregatne brojače na `mojerute.app` (opisani niže), bez kolačića, IP adresa, GPS podataka i praćenja korisnika.

## Vanjski servisi koji se pozivaju izravno iz preglednika
- **CDN biblioteke (`unpkg.com`):** JavaScript i CSS biblioteke (`leaflet@1.9.4`, `maplibre-gl@5.24.2`, `three@0.147.0`) učitavaju se s `unpkg.com` uz strogu `sha384` Subresource Integrity (SRI) provjeru.
- **Cloudflare Web Analytics (isključivo landing stranica i dokumentacija na GitHub Pagesu):** anonimno mjerenje broja posjeta bez kolačića (*cookie-less*), bez praćenja korisnika između stranica i bez prikupljanja osobnih podataka ili GPS tragova (`static.cloudflareinsights.com` / `cloudflareinsights.com`). Beacon se ne učitava izravno unutar `/app/` niti na *self-hosted* instalacijama, ali na `mojerute.app` landing (`/`) i dokumentacija (`/docs/`) dijele origin (pa time i `IndexedDB` / `localStorage`) s `/app/`, te bi skripta na istom originu teoretski mogla pokušati i GIS token flow.
- **Agregatni brojači na landingu i javnoj aplikaciji (vlastiti Cloudflare Worker na `mojerute.app/metrics/event` i `moje-rute-analytics.moje-rute.workers.dev`):**
  - Na landingu klik na glavne CTA poveznice šalje jedan anonimni događaj (naziv događaja, jezik, putanja stranice, oznaka gumba i gruba klasa ekrana `mobile`/`desktop`).
  - Unutar `/app/` **isključivo na `https://mojerute.app`** (nikad na *self-hosted* ni lokalnim instalacijama), ključni događaji korištenja broje se najviše jednom po učitavanju stranice za svaku kombinaciju događaja i oznake (uz lagani `app_heartbeat` svakih 5 min dok je kartica aktivna). Šalju se naziv događaja, jezik sučelja, putanja `/app/`, gruba klasa ekrana (`mobile` za `< 640px`, `desktop` za `>= 640px`), kratka oznaka (`new`, `returning`, `gpx`, `fit`, `zip`, `stats`, `compare`, `2d`, `cube`, `grid`, `completed`, `planned`, `webgl_flyover`, `webgl_cube`, `day`, `week`, `month`). **Ne šalje se nikakav identifikator korisnika ili uređaja.** Za broj aktivnih korisnika preglednik lokalno pamti samo datum zadnjeg posjeta (`moje_rute_last_visit`), a poslužitelju javlja jedino da je ovo prvi posjet tog dana, tjedna ili mjeseca (`app_active`); sam datum se ne šalje. Događaji su (`app_session_demo`, `app_session_own`, `app_active`, `app_heartbeat`, `app_route_open`, `app_import_file`, `app_import_zip`, `app_drive_connected`, `app_explorer`, `app_3d_flyover`, `app_3d_cube`, `app_share_card`, `app_stats_or_compare`, `app_error_cat`). Bez kolačića, bez podataka o rutama/GPS-u, a Worker ne bilježi IP adrese ni User-Agent (`observability.enabled = false`). Uključenjem opt-outa u *Privacy zone & Posao* odmah se briše `moje_rute_last_visit` i zaustavlja svako slanje.
  - **Self-hosted instalacije:** po defaultu **nikad** ne šalju telemetriju. Tek ako administrator sam postavi `MOJE_RUTE_TELEMETRY_PING=1`, poslužitelj 1× dnevno šalje `selfhosted_heartbeat` (nasumični `instance_id` i broj verzije, bez IP-a, domene ili ruta).
- **Google prijava i Drive (samo ako se prijavite):** `accounts.google.com` (prijava) i `www.googleapis.com` (skrivena Drive mapa aplikacije).
- **Kartografske pločice i javni slojevi:** zadana podloga je **Google Karta** (`gmap`), a podržani su još Google Satelit/Teren, Esri, OpenTopoMap, CyclOSM (`tile-cyclosm.openstreetmap.fr`), Waymarked Trails i OpenStreetMap javni GPS tragovi (`gps-*.tile.openstreetmap.org`); oni primaju standardne HTTP zahtjeve za pločice unutar trenutnog prikaza.
- **Visine i reljef (3D Kocka / Flyover / DEM):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
- **Povijesno vrijeme (pri sinkronizaciji na poslužitelju):** Open-Meteo (`archive-api.open-meteo.com`, `api.open-meteo.com`) prima isključivo geografsku sredinu rute zaokruženu na 2 decimale (`~1.1 km`) i datum (može se isključiti s `--no-weather` ili `MOJE_RUTE_DISABLE_WEATHER=1`).
- **Rekonstrukcija GPS prekida (pri sinkronizaciji na poslužitelju):** javni OSRM poslužitelj (`router.project-osrm.org`, zadano uključen) prima par točaka početka/kraja prekida dužeg od 350 m za MTB vožnje; može se zamijeniti vlastitom instancom (`MOJE_RUTE_OSRM_URL`) ili isključiti (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1`).
- **Zanimljivosti i analiza podloge (na zahtjev korisnika):** Nominatim, Overpass API (`overpass.openstreetmap.fr`, `overpass-api.de`, `overpass.private.coffee`) i Wikipedia GeoSearch primaju uzorkovane koordinate rute tek klikom na pripadni gumb.
- **Planer ruta (na zahtjev korisnika):** FOSSGIS Valhalla (`valhalla1.openstreetmap.de`, za rutiranje i visine) i BRouter (`brouter.de`, kao rezerva) primaju samo koordinate točaka koje korisnik postavi dok koristi ugrađeni planer ruta, a Valhalla za visine i trasu izračunatu između njih. Dionice nacrtane kao **Ravna** ne šalju se.

## Napomena za javni GitHub Pages demo
- Ako koristiš javni demo na `https://mojerute.app`, `IndexedDB` (`moje_rute_local_db`) i `localStorage` dijele origin organizacije — stoga unutar iste GitHub organizacije nije dopušteno objavljivati druge nepovezane Pages projekte (ili koristi vlastiti fork/domenu). Cloudflare Web Analytics beacon svjesno se učitava samo na landingu (`/`) i dokumentaciji (`/docs/`), nikad u `/app/`, uz preporuku izdvajanja `/app/` na zasebnu poddomenu/origin za potpunu izolaciju origina.

## Preporuka za javno samohostanje
Ako izlažete vlastitu instancu na internetu, **obavezno** koristite HTTPS reverse proxy s autentifikacijom na **cijelom vhostu** (uključujući `/` i `tracks_data.js`, ne samo `/api/`), postavite snažan `MOJE_RUTE_API_TOKEN` (`>= 32` znaka) te `MOJE_RUTE_ALLOWED_HOSTS`.
