# Privatni podaci i Google Drive Sync

**Moje Rute** je projektirana kao *privacy-first* aplikacija bez praćenja korisnika, bez analitičkih kolačića i bez središnjeg servera koji prikuplja tvoje rute.

## 1. Lokalna pohrana u pregledniku (`IndexedDB`)

Kada aplikaciju koristiš u **Demo / GitHub Pages načinu**:

* Sve datoteke učitane putem **+ Učitaj** spremaju se lokalno u preglednik u `IndexedDB` (`MojeRuteDB`).
* Tvoje rute nikada se ne šalju na tuđi poslužitelj — sve parsiranje (`.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip`, `.json`) odvija se lokalno u JavaScriptu.
* Kroz izbornik možeš u bilo kojem trenutku napraviti JSON backup (`Izvezi lokalne rute`) ili obrisati lokalne podatke (`Očisti lokalno`).

### Uvoz arhive iz Garmina, Strave i Komoota (bez dijeljenja lozinki)

* **Garmin Connect:** *Account → Data Management → Export Your Data* (`.zip`) ili pojedinačni `.fit`/`.gpx`.
* **Strava:** *Settings → My Account → Download Archive* (`.zip`), bez API ograničenja.
* **Komoot:** Otvori turu → *Export GPS File* (`.gpx`) i povuci datoteku u prozor za uvoz.

## 2. Osobni Cloud bez servera (`Google Drive appDataFolder`)

Želiš li imati iste rute sinkronizirane na mobitelu i računalu bez podizanja vlastitog backend servera, možeš uključiti **Osobni Cloud (Google Drive)** izravno na kartici *Pregled*:

* Koristi se isključivo scope `https://www.googleapis.com/auth/drive.appdata`.
* Aplikacija pohranjuje jednu datoteku (`moje_rute_vault_v1.json`) u skrivenu aplikacijsku mapu tvog osobnog Google Drivea i **nema pristup** nijednoj drugoj datoteci na tvom Driveu.
* Podaci se pri sinkronizaciji sigurno spajaju funkcijom `mergeRouteVaults()` bez duplikata i bez prepisivanja novijih lokalnih ruta.

### Kako postaviti vlastiti Google OAuth Client ID

1. U [Google Cloud Console](https://console.cloud.google.com/) otvori novi projekt i omogući **Google Drive API**.
2. Na ekranu **OAuth consent screen** dodaj scope `.../auth/drive.appdata` i svoju adresu kao *Test user* (dok je aplikacija u *Testing* modu za osobnu upotrebu).
3. Pod **Credentials → Create Credentials → OAuth client ID** odaberi **Web application** i dodaj domenu na kojoj otvaraš aplikaciju (npr. `https://<korisnik>.github.io`) pod *Authorized JavaScript origins*.
4. Kopiraj dobiveni `Client ID` (`...apps.googleusercontent.com`), klikni **Postavi Google Client ID** u aplikaciji i spremi ga lokalno u preglednik.

## 3. Koje se vanjske usluge pozivaju iz preglednika

* **Cloudflare Web Analytics (samo na javnom GitHub Pages portalu):** agregirani broj posjeta stranicama bez kolačića i bez osobnih ili GPS podataka. Self-hosted instalacije ne pozivaju Cloudflare.
* **Kartografske pločice i javni slojevi:** Google Maps, Esri, OpenTopoMap, CyclOSM, Waymarked Trails i OpenStreetMap javni GPS tragovi primaju isključivo HTTP zahtjeve za pločice vidljivog dijela karte.
* **Visinski podaci (3D Kocka / Flyover):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
* **Analiza podloge i zanimljivosti (isključivo na klik korisnika):** Overpass API, Nominatim i Wikipedia GeoSearch primaju uzorkovane koordinate odabrane rute tek kad klikneš **Podloga (OSM)** ili **Otkrij mjesta**.

## 4. Vanjski pozivi kod Self-Hosted sinkronizacije i privatnost origina

* **Povijesno vrijeme (Open-Meteo):** `sync_garmin_map.py` šalje geografsku **sredinu rute** zaokruženu na 2 decimale (`~1.1 km`) i datum; može se potpuno isključiti zastavicom `--no-weather` ili varijablom `MOJE_RUTE_DISABLE_WEATHER=1`.
* **OSRM spajanje GPS prekida:** za MTB vožnje s prekidima > 350 m koristi se javni OSRM (`router.project-osrm.org`, zadano uključen); može se preusmjeriti na vlastiti poslužitelj (`MOJE_RUTE_OSRM_URL`) ili potpuno isključiti (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1`).
* **Privacy zone:** u `routes_config.json` možeš definirati `privacy_zones` (koordinate i radijus u metrima) koje automatski režu početak i kraj aktivnosti oko kućne adrese prije generiranja `tracks_data.js`.
* **Dijeljeni origin na GitHub Pagesu:** ako samostalno hostaš na `<org>.github.io`, zapamti da svi Pages projekti iste organizacije dijele `IndexedDB`/`localStorage` — za produkcijsko samohostanje koristi vlastitu domenu ili jedan Pages repo po organizaciji.
