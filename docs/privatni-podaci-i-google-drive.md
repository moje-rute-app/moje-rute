# Privatni podaci i Google Drive Sync

**Moje Rute** je projektirana kao *privacy-first* aplikacija bez praćenja korisnika, bez analitičkih kolačića i bez središnjeg servera koji prikuplja tvoje rute.

## 1. Lokalna pohrana u pregledniku (`IndexedDB`)

Kada aplikaciju koristiš u **Demo / GitHub Pages načinu**:

* Sve datoteke učitane putem **+ Učitaj** spremaju se lokalno u preglednik u `IndexedDB` (`moje_rute_local_db`).
* Tvoje rute nikada se ne šalju na tuđi poslužitelj — sve parsiranje (`.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip`, `.json`) odvija se lokalno u JavaScriptu.
* Kroz izbornik možeš u bilo kojem trenutku napraviti JSON backup (**Izvoz JSON**) ili obrisati lokalne podatke (**Očisti lokalno** — briše samo lokalni preglednik, ne dira Google Drive backup).

### Uvoz arhive iz Garmina, Strave i Komoota (bez dijeljenja lozinki)

* **Garmin Connect:** *Account → Data Management → Export Your Data* (`.zip`) ili pojedinačni `.fit`/`.gpx`.
* **Strava:** *Settings → My Account → Download Archive* (`.zip`), bez API ograničenja.
* **Komoot:** Otvori turu → *Export GPS File* (`.gpx`) i povuci datoteku u prozor za uvoz.

## 2. Osobni Cloud bez servera (`Google Drive appDataFolder`)

Želiš li imati iste rute sinkronizirane na mobitelu i računalu bez podizanja vlastitog backend servera, možeš uključiti **Osobni Cloud (Google Drive)** izravno na kartici *Pregled*:

* Koristi se isključivo scope `https://www.googleapis.com/auth/drive.appdata`.
* Aplikacija pohranjuje jednu datoteku (`moje_rute_vault_v1.json`) u skrivenu aplikacijsku mapu tvog osobnog Google Drivea i **nema pristup** nijednoj drugoj datoteci na tvom Driveu.
* Pri svakoj lokalnoj promjeni ili ručnoj sinkronizaciji najprije se izvršava **pull + merge** (`mergeRouteVaultState()`) s *tombstone* zapisima brisanja (`{id, deleted: true, updated_at}`), a sigurnosna provjera (`canPushRouteVault()`) sprječava prepisivanje postojećeg Drive vaulta praznom ili manjom listom.
* **Očisti lokalno** uklanja rute samo iz tvog preglednika; za trajno uklanjanje backupa s Drivea koristi poseban gumb **Obriši Drive backup** s vlastitom potvrdom.

### Javni demo vs vlastiti fork (`Google OAuth Client ID`)

* Možeš koristiti javni demo na `https://moje-rute-app.github.io` ako u svom Google Cloud projektu (u *Testing* modu sa svojom adresom kao *Test user*) pod **Authorized JavaScript origins** upišeš `https://moje-rute-app.github.io`, a svoj `Client ID` spremiš lokalno u preglednik (**Postavi Google Client ID**).
* Ako želiš potpunu kontrolu nad originom, domenom ili objavu za više korisnika, napravi **vlastiti fork** (ili deploy na vlastitu domenu / Cloudflare Pages) i u njega upiši svoj `Client ID`.

### Kako postaviti vlastiti Google OAuth Client ID

1. U [Google Cloud Console](https://console.cloud.google.com/) otvori novi projekt i omogući **Google Drive API**.
2. Na ekranu **OAuth consent screen** dodaj scope `.../auth/drive.appdata` i svoju adresu kao *Test user* (dok je aplikacija u *Testing* modu za osobnu upotrebu).
3. Pod **Credentials → Create Credentials → OAuth client ID** odaberi **Web application** i dodaj origin na kojem otvaraš aplikaciju (`https://moje-rute-app.github.io` ili svoju domenu) pod *Authorized JavaScript origins*.
4. Kopiraj dobiveni `Client ID` (`...apps.googleusercontent.com`), klikni **Postavi Google Client ID** u aplikaciji i spremi ga lokalno u preglednik.

## 3. Koje se vanjske usluge pozivaju iz preglednika

* **CDN biblioteke (`unpkg.com`):** Leaflet, MapLibre GL JS i Three.js učitavaju se s `unpkg.com` uz strogi `sha384` Subresource Integrity (SRI) i suženi CSP.
* **Cloudflare Web Analytics (isključivo landing i dokumentacija na GitHub Pagesu):** agregirani broj posjeta stranicama bez kolačića i bez osobnih ili GPS podataka. Beacon se ne učitava izravno u `/demo/` niti na self-hosted instalacijama, ali na `moje-rute-app.github.io` landing (`/`) i `/docs/` dijele origin (i time `IndexedDB` / `localStorage`) s `/demo/`.
* **Kartografske pločice i javni slojevi:** zadana podloga je **Google Karta**, a dostupni su još Esri, OpenTopoMap, CyclOSM, Waymarked Trails i OpenStreetMap javni GPS tragovi; primaju isključivo HTTP zahtjeve za pločice vidljivog dijela karte.
* **Geolokacija preglednika (`navigator.geolocation`):** pri otvaranju (ako preglednik dopusti) i pri navigaciji koristi se za centriranje karte i izračun udaljenosti; podaci nikad ne napuštaju tvoj uređaj.
* **Visinski podaci (3D Kocka / Flyover):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
* **Analiza podloge i zanimljivosti (isključivo na klik korisnika):** Overpass API, Nominatim i Wikipedia GeoSearch primaju uzorkovane koordinate odabrane rute tek kad klikneš **Podloga (OSM)** ili **Otkrij mjesta**.

## 4. Vanjski pozivi kod Self-Hosted sinkronizacije i privatnost origina

* **Povijesno vrijeme (Open-Meteo):** `sync_garmin_map.py` šalje geografsku **sredinu rute** zaokruženu na 2 decimale (`~1.1 km`) i datum; može se potpuno isključiti zastavicom `--no-weather` ili varijablom `MOJE_RUTE_DISABLE_WEATHER=1`.
* **OSRM spajanje GPS prekida:** za MTB vožnje s prekidima > 350 m koristi se javni OSRM (`router.project-osrm.org`, zadano uključen); može se preusmjeriti na vlastiti poslužitelj (`MOJE_RUTE_OSRM_URL`) ili potpuno isključiti (`--no-osrm` / `MOJE_RUTE_DISABLE_OSRM=1`).
* **Privacy zone (`privacy_zones`):** u `routes_config.json` možeš definirati kružne zone privatnosti (`lat`, `lon`, `radius_m`) koje automatski režu početak i kraj **i odrađenih aktivnosti i planiranih ruta (`planned_gpx/` i Garmin `courses`)** prije zapisa u `tracks_data.js`, dok sirove GPX datoteke ostaju netaknute:

```json
{
  "privacy_zones": [
    { "name": "Kuća", "lat": 45.8150, "lon": 15.9819, "radius_m": 400 }
  ]
}
```

* **Izolacija korisnika (Demo vs Self-Hosted):** u Demo načinu svaki korisnik u svom pregledniku (`IndexedDB`) i svom Google Drive `appDataFolder`-u vidi **isključivo svoje rute**. Nasuprot tome, Self-Hosted instalacija nema višekorisničku izolaciju baze — svi prijavljeni korisnici na istoj instanci dijele zajednički `tracks_data.js`.
* **Dijeljeni origin na GitHub Pagesu:** ako samostalno hostaš na `<org>.github.io`, zapamti da svi Pages projekti iste organizacije dijele `IndexedDB`/`localStorage` — za produkcijsko samohostanje koristi vlastitu domenu ili jedan Pages repo po organizaciji. Na javnom portalu Cloudflare Web Analytics svjesno ostaje samo na landingu (`/`) i dokumentaciji (`/docs/`), nikad u `/demo/`, uz preporuku izdvajanja `/demo/` na zasebnu poddomenu/origin za potpunu izolaciju origina.
