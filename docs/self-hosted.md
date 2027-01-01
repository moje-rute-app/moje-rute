---
description: "Instalacija vlastitog Moje Rute poslužitelja uz Docker ili systemd: Basic Auth, API token i automatska sinkronizacija s Garmin Connectom."
---

# Self-Hosted instalacija (Docker & systemd)

Self-hosted način omogućuje automatsku sinkronizaciju s **Garmin Connecta**, trajnu lokalnu arhivu sirovih `.gpx` datoteka, povijesno vrijeme i spremanje planiranih ruta — a uz `--planned-only` i upload iz preglednika radi i **bez Garmin računa**.

!!! warning "Sigurnost na prvom mjestu (čitavi vhost i jedinstvena baza)"
    * `tracks_data.js` sadrži cjelovitu GPS povijest (uključujući start/cilj, puls i opremu). HTTP Basic Auth ili forward-auth **mora štititi cijeli vhost (`/` i `/tracks_data.js`)**, ne samo `/api/*`!
    * **Jednokorisnička (*single-tenant*) arhitektura (jedna osoba = jedna instanca):** svi korisnici koji se prijave na istu self-hosted instancu vide **zajedničke rute** u `tracks_data.js`. Ne dijeli Basic Auth lozinku s drugima — za drugu osobu podigni zasebnu instancu (ili koristi preglednik + osobni Google Drive).

## 1. Pokretanje putem Docker Composea

```bash
# 1. Kloniraj repozitorij i pripremi mape podataka s točnim vlasništvom i dozvolama:
#    - api kontejner radi kao uid/gid 10001 s umask 0027 (planned_gpx i meta.json -> 0640)
#    - data/www ima setgid (2750) i gid 101 (nginx worker), pa nginx čita 0640 tracks_data.js bez world-read prava
git clone https://github.com/moje-rute-app/moje-rute.git moje-rute
cd moje-rute
mkdir -p data/www
sudo chown -R 10001:10001 data
sudo chown 10001:101 data/www
sudo chmod 751 data
sudo chmod 2750 data/www

# 2. (Opcionalno) Prilagodi rute i privacy_zones
cp config/routes.example.json config/routes.local.json

# 3. Kreiraj .htpasswd za HTTP Basic Auth cijelog web sučelja
#    (alat htpasswd dolazi iz paketa apache2-utils na Debian/Ubuntu ili httpd-tools na RHEL)
htpasswd -B -c deploy/.htpasswd korisnik
#    Alternativa bez instalacije paketa na host:
#    docker run --rm httpd:2.4-alpine htpasswd -nbB korisnik 'jaka-lozinka' > deploy/.htpasswd

# 4. Spremi API token (>= 32 znaka) u .env pokraj compose.yml (chmod 600; već je u .gitignore i .dockerignore)
printf 'MOJE_RUTE_API_TOKEN=%s\n' "$(openssl rand -hex 32)" > .env
chmod 600 .env

# 5. OBAVEZNO pokreni preflight prije docker compose up (bez deploy/.htpasswd web kontejner pada, a api kreće):
./deploy/preflight.sh
docker compose up --build -d
# Ako si ranije pokrenuo compose bez .htpasswd ili s krivim dozvolama, očisti kontejnere prije novog starta:
# docker compose down

# 6. (Opcionalno) Jednokratna prijava na Garmin Connect i PRVI PUNI SYNC
#    Prvi puni sync traje nekoliko minuta po stotinu aktivnosti (skidanje GPX-ova, OSRM i DEM);
#    kasniji "Sync Connect" i "Sync" (zadnja aktivnost) iz UI-ja su brzi i rade asinkrono (POST /api/sync-garmin -> 202 + GET /api/sync-status).
docker compose run --rm -it api python /app/sync_garmin_map.py --login --base-dir /data
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
```

Aplikaciju otvori na `http://127.0.0.1:8080/` (ili preko svog TLS reverse proxyja poput Caddyja/Nginxa). Zbog `.env` datoteke sve naknadne naredbe (`docker compose logs`, `docker compose ps`, `docker compose down`) rade izravno u novoj ljusci bez ponovnog izvoza varijable. Ako preskočiš korak 6 (`--login`), aplikacija i dalje radi za upload i prikaz lokalnih planiranih ruta u `data/planned_gpx/`.

!!! note "Napomena za `gid 101` na hostu, pristup s LAN-a / domene i promjenu porta"
    * **`ls -l data/www` na hostu:** `gid 101` na Linux hostu često već pripada nekoj sistemskoj grupi (npr. `ssl-cert`, `_ssh` ili `systemd-journal`), pa `ls -l` ispisuje njezino ime. To je čista kozmetika prikaza na hostu i nije sigurnosni problem, jer pristup čitanju daje primarni `gid 101` (`nginx` workera) unutar kontejnera.
    * **Prvi unos API tokena u pregledniku:** nakon prijave kroz Basic Auth otvori karticu **Baza ruta** i klikni **Unesi API token** (ili će te aplikacija sama pitati pri prvoj API radnji) te zalijepi vrijednost `MOJE_RUTE_API_TOKEN` iz `.env`. Ako poslužitelj podržava sesijski kolačić (`"session"` u `/api/health`), aplikacija token zamjenjuje za `HttpOnly` kolačić `moje_rute_session` (zadano 30 dana, ne produžuje se korištenjem) i ne čuva ga u `localStorage`. Na `http://` adresi koja nije lokalna (`localhost`, `127.0.0.1`, `[::1]`) token i dalje ostaje u `localStorage`. Za lokalni Docker na `http://127.0.0.1:8080` postavi `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`.
    * **Pristup preko LAN IP-a ili domene:** `compose.yml` veže web samo na `127.0.0.1:8080`, a `MOJE_RUTE_ALLOWED_HOSTS` zadano dopušta samo loopback (inače `/api/*` vraća `403`). Za pristup preko LAN-a ili domene u `.env` dodaj npr.:
      `MOJE_RUTE_ALLOWED_HOSTS=localhost,127.0.0.1,127.0.0.1:8080,localhost:8080,moje-rute.example.com` (ili `<LAN-IP>:8080`, npr. `10.0.1.50:8080`).
    * **Promjena porta (`compose.override.yml`):** umjesto uređivanja `compose.yml`, napravi `compose.override.yml` uz preporuku da ispred njega ostaviš TLS reverse proxy:
      ```yaml
      services:
        web:
          ports: !override
            - "127.0.0.1:8443:80"
      ```

Primjer konfiguracije u repozitoriju: [`compose.yml`](https://github.com/moje-rute-app/moje-rute/blob/main/compose.yml), [`Dockerfile`](https://github.com/moje-rute-app/moje-rute/blob/main/Dockerfile), [`deploy/preflight.sh`](https://github.com/moje-rute-app/moje-rute/blob/main/deploy/preflight.sh) i `deploy/nginx_docker.conf`.

## 2. Pokretanje na Linux poslužitelju (`systemd` + Nginx/Caddy)

Kod i Python virtualno okruženje u `/opt/garmin-map` pripadaju korisniku `root:root` (`0755`, read-only za servis), dok promjenjivi podaci (`www/tracks_data.js`, `planned_gpx/`, `courses_gpx/`, `archive_gpx/`, `archive_catalog/`, `extra_gpx/`, `.garminconnect/`, cache datoteke) žive u `/var/lib/garmin-map` putem systemd direktive `StateDirectory=garmin-map` (`StateDirectoryMode=0750`, bez potrebe za `ReadWritePaths=`).

`api_server.py` (`127.0.0.1:8089`) poslužuje **isključivo `/api/*`** krajnje točke — statičke datoteke iz `/opt/garmin-map/www` i generirani `/var/lib/garmin-map/www/tracks_data.js` poslužuju **Nginx** ili **Caddy**. (Za čisto lokalno statičko isprobavanje bez API-ja možeš pokrenuti `python3 -m http.server 8000 -d www` i otvoriti `http://127.0.0.1:8000/`.)

```bash
# 1. Kloniraj u /opt/garmin-map (root:root 755) i kreiraj Python okruženje
sudo git clone https://github.com/moje-rute-app/moje-rute.git /opt/garmin-map
cd /opt/garmin-map
sudo python3 -m venv .venv
sudo .venv/bin/pip install -r requirements.txt

# 2. Kreiraj neprivilegiranog korisnika, .env (600, vlasnik root) i mapu stanja /var/lib/garmin-map
sudo useradd -r -s /usr/sbin/nologin -d /var/lib/garmin-map garmin-map
sudo usermod -aG garmin-map www-data
printf 'MOJE_RUTE_API_TOKEN=%s\nMOJE_RUTE_ALLOWED_HOSTS=moje-rute.example.com,127.0.0.1,localhost\nMOJE_RUTE_BASE_DIR=/var/lib/garmin-map\n' "$(openssl rand -hex 32)" | sudo tee /opt/garmin-map/.env >/dev/null
sudo chmod 600 /opt/garmin-map/.env
sudo mkdir -p /var/lib/garmin-map
sudo chown garmin-map:garmin-map /var/lib/garmin-map
sudo chmod 750 /var/lib/garmin-map

# 3. (Opcionalno) Prilagodi routes_config.json, jednokratno poveži Garmin Connect i pokreni PRVI PUNI SYNC
#    Prvi puni sync traje nekoliko minuta po stotinu aktivnosti; kasniji UI "Sync Connect" i "Sync" (zadnja aktivnost) su brzi.
sudo cp config/routes.example.json /var/lib/garmin-map/routes_config.json
sudo chown garmin-map:garmin-map /var/lib/garmin-map/routes_config.json
sudo chmod 640 /var/lib/garmin-map/routes_config.json
sudo -u garmin-map .venv/bin/python sync_garmin_map.py --login --base-dir /var/lib/garmin-map
sudo -u garmin-map .venv/bin/python sync_garmin_map.py --base-dir /var/lib/garmin-map --incremental
# Bez Garmin računa dovoljno je:
# sudo -u garmin-map .venv/bin/python sync_garmin_map.py --base-dir /var/lib/garmin-map --planned-only

# 4. Instaliraj systemd jedinice i Nginx/Caddy Basic Auth
sudo htpasswd -B -c /etc/nginx/.htpasswd korisnik
sudo cp deploy/garmin-map-api.service deploy/garmin-map-sync.service deploy/garmin-map-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now garmin-map-api.service garmin-map-sync.timer
```

Predlošci za Linux produkciju nalaze se u mapi `deploy/`:

* `deploy/garmin-map-api.service` — `api_server.py` na `127.0.0.1:8089` (`User=garmin-map`, `StateDirectory=garmin-map`, `MemoryMax=512M`)
* `deploy/garmin-map-sync.service` i `deploy/garmin-map-sync.timer` — periodički inkrementalni sync (`StateDirectory=garmin-map`, `MemoryMax=1G`)
* `deploy/nginx_rute.conf` i `deploy/Caddyfile.example` — HTTPS reverse proxy s `Basic Auth` zaštitom **cijelog vhosta** (poslužuje `/opt/garmin-map/www` + `/var/lib/garmin-map/www/tracks_data.js` + `/api/` na `https://moje-rute.example.com/`).

## 3. Privacy zone (`privacy_zones`) i konfiguracija ruta

U `routes_config.json` možeš definirati jednu ili više kružnih zona privatnosti (`privacy_zones`). Sve GPS točke unutar zadanog radijusa režu se pri generiranju javnog `tracks_data.js` **i za odrađene aktivnosti i za planirane rute (`planned_gpx/` i Garmin `courses`)**, dok sirove `.gpx` datoteke u arhivi ostaju netaknute:

```json
{
  "privacy_zones": [
    {
      "name": "Kuća",
      "lat": 45.8150,
      "lon": 15.9819,
      "radius_m": 400
    }
  ],
  "known_routes": []
}
```

* `lat` / `lon` — geografska širina i dužina središta zone privatnosti (decimalni stupnjevi)
* `radius_m` — polumjer skrivanja u metrima (preporuka `300`–`500` m)
* Ukupna duljina (`km`) i visinski profil (`ep`, `ele`) ostaju izračunati iz potpunog traga, a javni polyline počinje/završava izvan zone.

## 4. Redoslijed učitavanja konfiguracije ruta i varijable okruženja

`sync_garmin_map.py` traži konfiguraciju ruta (`known_routes`, `privacy_zones`, `skip_course_substrings`...) ovim redoslijedom i učitava **prvu** pronađenu datoteku:

1. putanja iz `MOJE_RUTE_ROUTES_CONFIG`
2. `<base_dir>/routes_config.json`
3. `<repo>/config/routes.local.json`

Brzi sync (`--latest`) osim novih aktivnosti osvježava i planirane rute (`courses`) s Garmin Connecta. Planiranu rutu s Garmin Connecta (`course_<id>`) možeš i trajno obrisati iz aplikacije kad je Garmin povezan (uz izričitu potvrdu; kopija GPX-a sprema se u `courses_gpx/trash/`, a ako Garmin vrati grešku, kopija ne uspije ili se konfiguracija ne može pročitati, ništa se ne briše). Ruta navedena u `mtb_planning_course_ids` ostaje zaštićena od brisanja iz aplikacije i prikazana iz lokalne arhive (`courses_gpx/`) i ako je obrišeš na Garmin Connectu, sve dok njezin ID ne ukloniš iz konfiguracije. Ako ista trasa već postoji u `planned_gpx/`, prikazuje se samo jednom.

Pri uvozu GPX datoteke s više ruta (`<trk>`/`<rte>`) na poslužitelj aplikacija nudi popis za odabir jedne ili više ruta.

| Varijabla | Zadana vrijednost | Opis |
| :--- | :--- | :--- |
| `MOJE_RUTE_BASE_DIR` | `/opt/garmin-map` | Bazna mapa podataka (`archive_gpx/`, `planned_gpx/`, `courses_gpx/`, `.garminconnect/`, `www/`). U systemd jedinicama postavljena je na `/var/lib/garmin-map`. |
| `MOJE_RUTE_API_TOKEN` | *(obavezno, ≥ 32 znaka)* | Obavezan token za `/api/*` (`X-API-Token` / `Authorization: Bearer`). Server odbija start bez snažnog tokena (osim s `--insecure-no-auth` na `127.0.0.1`/`::1`). |
| `MOJE_RUTE_SESSION_HOURS` | `720` | Trajanje sesijskog `HttpOnly` kolačića (`moje_rute_session`) u satima (raspon `1`–`720`, zadano 30 dana). Neispravna vrijednost sprječava start servera. |
| `MOJE_RUTE_SESSION_COOKIE_INSECURE` | `0` | Zadano kolačić uvijek ima atribut `Secure`. Postavi `1` samo za lokalni HTTP rad na `localhost`, `127.0.0.1` ili `::1` (inače se `http` `Origin` na `POST /api/session` odbija s `400`). |
| `MOJE_RUTE_ALLOWED_HOSTS` | `127.0.0.1,localhost,::1` | Allowlista dopuštenih `Host`/`Origin` unosa (`host` ili `host:port`, npr. `moje-rute.example.com,127.0.0.1:8080`) protiv DNS rebindinga (`*` nije dopušten bez `--insecure-no-auth`) |
| `MOJE_RUTE_TRUSTED_PROXY` | `0` | Postavi `1` samo iza lokalnog reverse proxyja koji pouzdano postavlja `X-Forwarded-Host` |
| `MOJE_RUTE_TELEMETRY_PING` | `0` | Opcijski opt-in: postavi `1` ako želiš 1× dnevno poslati anonimni `selfhosted_heartbeat` (nasumični `instance_id` i verzija, bez IP-a, domene ili ruta) |
| `MOJE_RUTE_SYNC_TIMEOUT` | `900` | Timeout sync skripte u sekundama (`900` s za puni/`--incremental`; `180` s za `MOJE_RUTE_SHORT_SYNC_TIMEOUT`) |
| `MOJE_RUTE_ROUTES_CONFIG` | *(vidi redoslijed iznad)* | Eksplicitna putanja do JSON konfiguracije poznatih ruta i `privacy_zones` |
| `MOJE_RUTE_SINCE` | *(zadnjih 60 dana)* | Početni `YYYY-MM-DD` datum za inkrementalni sync (`--since`) |
| `MOJE_RUTE_DATA_FILE_MODE` | `0640` | Dozvole za generirani `tracks_data.js` (`0640` i u Dockeru putem `umask 0027` + `setgid 101` na `data/www`) |
| `MOJE_RUTE_OSRM_URL` | `https://router.project-osrm.org` | URL OSRM poslužitelja za MTB gap-routing (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1` isključuje) |
| `MOJE_RUTE_DISABLE_WEATHER` | `0` | Postavi `1` za isključivanje Open-Meteo dohvata (`--no-weather`) |
| `MOJE_RUTE_API_HOST` | `127.0.0.1` | Adresa na kojoj sluša API |
| `MOJE_RUTE_API_PORT` | `8089` | Port API poslužitelja |
| `MOJE_RUTE_PYTHON` | *(venv/sys)* | Putanja do Python interpretera |
| `MOJE_RUTE_SYNC_SCRIPT` | `./sync_garmin_map.py` | Putanja do skripte za sinkronizaciju |

### Sesijski kolačić (`POST /api/session`, `POST /api/session/logout`)

Poslužitelj uz `X-API-Token` / `Authorization: Bearer` podržava i `HttpOnly` sesijski kolačić `moje_rute_session` (`SameSite=Strict; Path=/api/; Max-Age=<trajanje>`, zadano `Secure`, 30 dana). Korisničko sučelje automatski zamjenjuje token za taj kolačić kad je dostupan (`"session"` u `/api/health`) i uklanja token iz `localStorage` tek nakon provjere bez tokena. Sesija se ne produžuje korištenjem; na `http://` adresi koja nije lokalna token i dalje ostaje u `localStorage`, a za lokalni Docker na `http://127.0.0.1:8080` treba `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`.

* **`POST /api/session`** — prima **samo** valjani token iz `X-API-Token` ili `Authorization: Bearer` (zahtjev samo s kolačićem dobiva `401`, da se sesija ne može sama produživati), vraća `{"ok": true, "expires_at": <unix>}` i postavlja `Set-Cookie`. Vrijednost kolačića je potpisana HMAC-SHA256 vrijednost bez samog tokena.
* **`POST /api/session/logout`** — ne traži valjanu sesiju, ali traži provjeru `Host` i strogi izvor (`Sec-Fetch-Site: same-origin` / točan `Origin` host i port), briše kolačić (`Max-Age=0`) i ne vraća nikakve podatke (`204`).
* **`GET /api/health`** uključuje `"session"` u popisu `features`.
* Kolačić vrijedi za sve portove istog hosta (zato zahtjevi s kolačićem strogo provjeravaju `Sec-Fetch-Site: same-origin` i točan host+port iz `Origin`). Promjena `MOJE_RUTE_API_TOKEN` odmah poništava sve postojeće sesije, dok odjava briše kolačić samo u tom pregledniku.

## 5. Ažuriranje postojeće instalacije

Podaci (`.env`, `deploy/.htpasswd`, `data/`, `/var/lib/garmin-map`, `.garminconnect/` i rute) ne diraju se prilikom nadogradnje.

### Docker Compose

```bash
git pull --ff-only
./deploy/preflight.sh
docker compose up -d --build
```

**Zaključavanje na verziju (preporučeno za stabilan rad).** Umjesto praćenja `main` grane možeš koristiti označenu verziju s popisa [Releases](https://github.com/moje-rute-app/moje-rute/releases):

```bash
git fetch --tags
git checkout v0.9.0          # ili novija oznaka s popisa Releases
./deploy/preflight.sh
docker compose up -d --build
```

Za nadogradnju na sljedeću verziju ponovi isto s novom oznakom. Povratak na praćenje razvoja: `git switch main && git pull --ff-only`.

Ako nadogradnja mijenja način obrade ili kategorizacije ruta, jednokratno osvježi `tracks_data.js`:

```bash
docker compose run --rm -T api python /app/sync_garmin_map.py --base-dir /data --incremental
```

> **Preglednik:** na HTTPS-u Service Worker automatski nudi toast **Osvježi**; na lokalnom HTTP-u napravi *hard refresh* (`Ctrl+F5`).

### `systemd` + Nginx/Caddy

```bash
cd /opt/garmin-map
sudo git pull --ff-only
sudo /opt/garmin-map/.venv/bin/pip install -r requirements.txt   # ako se promijenio requirements.txt
sudo systemctl restart garmin-map-api.service
```

Ako su se mijenjale unit datoteke ili konfiguracija web poslužitelja u `deploy/`, kopiraj ih i osvježi demone:

```bash
sudo cp deploy/garmin-map-api.service deploy/garmin-map-sync.service deploy/garmin-map-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl restart garmin-map-api.service
sudo nginx -t && sudo systemctl reload nginx
```

Po potrebi pokreni jednokratni sync (`sudo systemctl start garmin-map-sync.service`). Podaci u `/var/lib/garmin-map` ostaju netaknuti.

## 6. Garmin most prema cloud aplikaciji (Google Drive)

Ako svakodnevno koristiš cloud aplikaciju na GitHub Pagesu s prijavom s Googleom, vlastiti poslužitelj može ostati izvor automatskog Garmin synca. Nakon svakog synca `tools/drive_inbox_push.py` pošalje **samo nove** odrađene aktivnosti i planirane rute u skrivenu mapu aplikacije na tvom Google Driveu, kao zasebne datoteke `moje_rute_inbox_<vrijeme>.json`. Aplikacija ih pri prijavi ili klikom na **Sinkroniziraj** spoji u tvoje rute i obriše.

* Poslužitelj **nikad ne čita ni ne mijenja** tvoje postojeće rute na Driveu; piše samo nove inbox datoteke.
* Dozvola je samo `drive.appdata` (skrivena mapa aplikacije), kao i u pregledniku. Ostatak Drivea poslužitelj ne vidi.
* Šalju se trase već obrezane privacy zonama iz `routes_config.json`, a aplikacija na njih primijeni i privacy zone iz preglednika. Sirovi GPX, Garmin prijava i oprema ne napuštaju poslužitelj.
* Ista aktivnost iz Garmin bulk uvoza i s poslužitelja prepoznaje se po početku, udaljenosti i trajanju (a planirana ruta po nazivu i udaljenosti ili trasi), pa se ne udvostručuje. Rute koje si obrisao u aplikaciji ne vraćaju se.
* Prvo slanje obuhvaća zadnjih 30 dana odrađenih aktivnosti (`--since YYYY-MM-DD` za drugi raspon) i aktivne planirane rute; kasnije samo nove stavke.

Jednokratno postavljanje:

1. U Google Cloud projektu u kojem je Client ID cloud aplikacije napravi OAuth klijent tipa **Desktop app** i preuzmi njegov JSON. Isti projekt je nužan jer je skrivena mapa vezana uz projekt.
2. Na računalu s preglednikom pokreni `python tools/drive_login.py client_secret_....json drive_token.json`, prijavi se istim Google računom kao u aplikaciji i potvrdi. Skripta provjeri da vidi postojeće rute aplikacije.
3. Prenesi `drive_token.json` na poslužitelj u `/opt/garmin-map/.google/drive_token.json` (vlasnik `garmin-map`, prava `0600`) i obriši obje lokalne kopije.
4. Osvježi `deploy/garmin-map-sync.service` (sadrži `ExecStartPost` za `drive_inbox_push.py`) i pokreni `sudo systemctl daemon-reload`.

```bash
sudo -u garmin-map /opt/garmin-map/.venv/bin/python /opt/garmin-map/tools/drive_inbox_push.py --base-dir /var/lib/garmin-map --dry-run
sudo systemctl start garmin-map-sync.service && journalctl -u garmin-map-sync.service -n 20 | grep drive-inbox
```

**Jednokratni prijenos Commuting oznaka.** Vožnje koje si na poslužitelju ručno označio kao Commuting (`cm: 1`, `cm_src: "manual"`), a u cloudu već postoje, most ne šalje ponovno. Za njih jednom pokreni:

```bash
sudo -u garmin-map /opt/garmin-map/.venv/bin/python /opt/garmin-map/tools/drive_inbox_push.py --base-dir /var/lib/garmin-map --commute-patch --dry-run
sudo -u garmin-map /opt/garmin-map/.venv/bin/python /opt/garmin-map/tools/drive_inbox_push.py --base-dir /var/lib/garmin-map --commute-patch
```

Skripta pošalje datoteku `moje_rute_patch_commute_<vrijeme>.json` samo s ID-em, datumom, vremenom početka, udaljenošću i trajanjem svake takve vožnje (bez trase, naziva i vrste). Aplikacija je pri idućem **Sinkroniziraj** upari s rutom po ID-u ili po istoj vožnji i postavi samo oznaku Commuting. Ista vožnja znači isti dan i sat početka (do 5 minuta razlike, uz pomak vremenske zone u punim satima) i udaljenost unutar 5 %. Trajanje se ne uspoređuje jer FIT datoteka iz bulk uvoza bilježi ukupno vrijeme, a Garmin vrijeme kretanja. Ako odgovara više ruta, oznaka se preskače. Ruta koju si u cloudu već ručno označio ili odznačio ostaje kakva jest, a naziv i vrsta aktivnosti se ne mijenjaju. Obavijest pokaže koliko je oznaka preneseno, koliko ih je već bilo označeno, koliko je ruta u cloudu ručno odznačeno (te ostaju) i koliko vožnji nije upareno. Skriptu je sigurno pokrenuti ponovno jer se već prenesene oznake preskaču.

Opoziv: obriši `/opt/garmin-map/.google/drive_token.json` i ukloni pristup na [myaccount.google.com/permissions](https://myaccount.google.com/permissions). Bez tokena skripta ne radi ništa.
