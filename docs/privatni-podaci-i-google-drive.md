---
description: "Kako Moje Rute čuva privatnost: rute ostaju u pregledniku ili na vašem Google Driveu, bez našeg servera, uz Privacy zone za dom i posao."
---

# Privatni podaci i Google Drive Sync

**Moje Rute** je projektirana kao *privacy-first* aplikacija bez praćenja korisnika, bez analitičkih kolačića i bez središnjeg servera koji prikuplja tvoje rute.

## 1. Lokalna pohrana u pregledniku (`IndexedDB`)

Kada aplikaciju koristiš na **GitHub Pagesu bez poslužitelja** (*Otvori aplikaciju*, `?app=1`):

* Sve datoteke učitane putem **+ Učitaj** spremaju se lokalno u preglednik u `IndexedDB` (`moje_rute_local_db`).
* Tvoje rute nikada se ne šalju na tuđi poslužitelj — sve parsiranje (`.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.zip`, `.json`) odvija se lokalno u JavaScriptu.
* Kroz izbornik možeš u bilo kojem trenutku napraviti JSON backup (**Izvoz JSON**) ili obrisati lokalne podatke (**Očisti lokalno** — briše samo lokalni preglednik, ne dira Google Drive backup).
* **Automatsko prepoznavanje sporta:** GPX oznaka `<type>` (`road_biking`, `gravel`, `mountain_biking`, `hiking` itd.) čita se za svaku datoteku, i unutar `.zip` arhiva. GPX datoteke bez vremenskih oznaka zadano se uvoze kao *Planinarenje* uz mogućnost upisa datuma.

### Uvoz arhive iz Garmina, Strave i Komoota (bez dijeljenja lozinki)

* **Garmin Connect:** *Account → Data Management → Export Your Data* (`.zip`) ili pojedinačni `.fit`/`.gpx`.
* **Strava:** *Settings → My Account → Download Archive* (`.zip`), bez API ograničenja.
* **Komoot:** Otvori turu → *Export GPS File* (`.gpx`) i povuci datoteku u prozor za uvoz.

### Privacy zone i mjesta za vožnju na posao

* U kartici **Baza ruta** klikni **Privacy zone & Posao** i definiraj kružne zone oko kuće ili posla (zadani radijus `300 m`, dopušteno `50`–`5000 m`; **Uzmi centar karte** upisuje koordinate središta karte).
* **Automatsko rezanje:** novim uvozima prije spremanja se režu točke na početku i kraju traga koje su unutar zone. Ruta koja je cijela unutar zone zadržava udaljenost i uspon, ali bez traga na karti (`p: ""`). **Planer ruta** prije spremanja upozori na rezanje, a rutu koja je cijela unutar zone ne sprema.
* **Naknadno rezanje:** **Primijeni privacy zone** reže već spremljene rute u `IndexedDB`-u i, ako si prijavljen, šalje odrezane verzije na Google Drive.
* **Mjesta za posao:** lokacija označena kao *Mjesto za posao (+ privacy zona)* automatski je i privacy zona **i** označava vožnje koje tamo počinju ili završavaju kao vožnje na posao.
* Zone i mjesta spremaju se samo u ovom pregledniku (`localStorage`: `moje_rute_privacy_zones`, `moje_rute_commute_places`) i ne sinkroniziraju se preko Google Drivea; na drugom uređaju ih treba ponovno postaviti.

## 2. Rute na svim uređajima: prijava s Googleom

Na službenoj aplikaciji dovoljno je kliknuti **Prijavi se s Googleom**. Ništa ne treba postavljati.

* Rute se spremaju u **skrivenu mapu aplikacije na tvom Google Driveu**. Aplikacija ne vidi tvoje ostale datoteke, a ti tu mapu ne vidiš među svojim datotekama.
* Koristi se samo dozvola `https://www.googleapis.com/auth/drive.appdata`. Ne tražimo tvoj e-mail ni pristup ostatku Drivea.
* **Nemamo poslužitelj.** Rute idu izravno iz tvog preglednika na tvoj Google Drive i natrag.
* Pristupni ključ (token) postoji samo dok je stranica otvorena i nikad se ne sprema. Kad istekne, aplikacija ga tiho obnovi ili zatraži **Prijavi se ponovno**.
* Na uređaju pamtimo samo neprozirni identifikator Google računa, da znamo čije su lokalne rute. Tvoje ime vidiš u aplikaciji dok si prijavljen, ali se ne sprema.

### Dijeljeno računalo

* Ako se na uređaju na kojem su rute drugog Google računa prijaviš svojim računom, aplikacija ih **nikad ne spaja automatski**. Pita te želiš li ih obrisati s uređaja ili odustati.
* Rute koje si uvezao bez prijave spremaju se na tvoj račun tek kad klikneš **Spremi postojeće rute na ovaj račun**.
* **Odjava** opoziva pristup aplikacije tvom Driveu i nudi **Obriši rute s ovog uređaja**. Na tuđem ili dijeljenom računalu to preporučujemo.

### Brisanje i opoziv

* **Obriši sve rute s Google Drivea** trajno briše sve što je aplikacija spremila na tvoj Drive. Rute u pregledniku ostaju dok ih ne obrišeš s **Očisti lokalno**.
* Pristup možeš opozvati i sam na [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
* Sinkronizacija uvijek prvo povuče i spoji stanje s Drivea (`mergeRouteVaultState()`, s *tombstone* zapisima brisanja), a `canPushRouteVault()` sprječava da prazna ili manja lista prepiše postojeći Drive. Ako se Drive ne može pročitati, ništa se ne zapisuje.

### Garmin Connect u cloud varijanti

Cloud varijanta **nema** automatski Garmin sync (to bi zahtijevalo naš poslužitelj koji drži tvoje Garmin podatke). Aktivnosti izvezi iz Garmina, Strave ili Komoota (vidi gore) i uvezi ih preko **+ Učitaj**. Za automatski Garmin sync postoji [Self-Hosted instalacija](self-hosted.md). Ako imaš vlastiti poslužitelj, on može slati nove Garmin aktivnosti u skrivenu mapu aplikacije na tvom Driveu, a aplikacija ih spoji pri prijavi ili klikom na **Sinkroniziraj** ([Garmin most](self-hosted.md#6-garmin-most-prema-cloud-aplikaciji-google-drive)). Taj poslužitelj je tvoj, ne naš.

### Napredno: vlastiti Google Client ID (forkovi i self-hosted)

Ako pokrećeš vlastitu kopiju bez ugrađene prijave, pod **Napredno: vlastiti Google Client ID** možeš upisati svoj OAuth Client ID:

1. U [Google Cloud Console](https://console.cloud.google.com/) napravi projekt i uključi **Google Drive API**.
2. Na **OAuth consent screen** dodaj scope `.../auth/drive.appdata` i svoju adresu kao *Test user*.
3. **Credentials → Create Credentials → OAuth client ID → Web application**, origin na kojem otvaraš aplikaciju pod *Authorized JavaScript origins*.
4. Kopiraj `Client ID` (`...apps.googleusercontent.com`) i spremi ga u aplikaciji.

Vlasnici službene instalacije: [Održavanje Google prijave](odrzavanje-google-oauth.md).

## 3. Koje se vanjske usluge pozivaju iz preglednika

* **CDN biblioteke (`unpkg.com`):** Leaflet, MapLibre GL JS i Three.js učitavaju se s `unpkg.com` uz strogi `sha384` Subresource Integrity (SRI) i suženi CSP; MapLibre i Three.js tek pri otvaranju 3D prikaza.
* **Cloudflare Web Analytics (isključivo landing i dokumentacija na GitHub Pagesu):** agregirani broj posjeta stranicama bez kolačića i bez osobnih ili GPS podataka. Beacon se ne učitava izravno u `/app/` niti na self-hosted instalacijama, ali na `moje-rute-app.github.io` landing (`/`) i `/docs/` dijele origin (i time `IndexedDB` / `localStorage`) s `/app/`.
* **Agregatni brojači na landingu i javnoj aplikaciji (vlastiti Cloudflare Worker na `mojerute.app/metrics/event` i `moje-rute-analytics.moje-rute.workers.dev`):** klik na glavne poveznice landinga i ključni koraci u `/app/` **isključivo na `https://mojerute.app`** (nikad na *self-hosted* ni lokalnim instalacijama) šalju anonimni događaj: naziv događaja, jezik, putanju, kratku oznaku (`new`/`returning`, format uvoza, `stats`/`cube`) i grubu klasu ekrana (`mobile`/`desktop`), bez ikakvog identifikatora korisnika. Preglednik lokalno pamti samo datum zadnjeg posjeta (`moje_rute_last_visit`) i javlja jedino prvi posjet tog dana, tjedna ili mjeseca (`app_active`, uz `app_heartbeat` svakih 5 min dok je kartica aktivna). Bez kolačića i bez GPS podataka, a Worker ne sprema IP adresu ni User-Agent (`observability.enabled = false`). U `/app/` se može isključiti u *Privacy zone & Posao* (čime se odmah briše i lokalni datum). Self-hosted instance šalju `selfhosted_heartbeat` isključivo uz eksplicitni `MOJE_RUTE_TELEMETRY_PING=1`.
* **Google (samo ako se prijaviš):** `accounts.google.com` za prijavu i `www.googleapis.com` za tvoju skrivenu Drive mapu.
* **Kartografske pločice i javni slojevi:** zadana podloga je **Google Karta**, a dostupni su još Esri, OpenTopoMap, CyclOSM, Waymarked Trails i OpenStreetMap javni GPS tragovi; primaju isključivo HTTP zahtjeve za pločice vidljivog dijela karte.
* **Geolokacija preglednika (`navigator.geolocation`):** pri otvaranju (ako preglednik dopusti) i pri navigaciji koristi se za centriranje karte i izračun udaljenosti; podaci nikad ne napuštaju tvoj uređaj.
* **Visinski podaci (3D Kocka / Flyover):** AWS Elevation Tiles (`s3.amazonaws.com/elevation-tiles-prod/terrarium`).
* **Analiza podloge i zanimljivosti (isključivo na klik korisnika):** Overpass API, Nominatim i Wikipedia GeoSearch primaju uzorkovane koordinate odabrane rute tek kad klikneš **Podloga (OSM)** ili **Otkrij mjesta**. Nominatim prima i naziv mjesta koji upišeš kad klikneš **Mjesto (10 km)**.
* **Planer ruta (samo dok ga koristiš):** FOSSGIS Valhalla (`valhalla1.openstreetmap.de`) prima koordinate točaka koje postaviš, a za visine i trasu izračunatu između njih. Ako ne odgovori, iste točke prima BRouter (`brouter.de`). Dionice nacrtane kao **Ravna** ne šalju se nikamo. Tvoje postojeće rute ne šalju se.
* **Podrška preko Revoluta (isključivo na klik korisnika):** link „Podrži projekt (Revolut)” samo otvara `revolut.me` u novoj kartici (`rel="noopener noreferrer"`, bez slanja adrese stranice). Nikakva Revolutova skripta, slika ni kolačić ne učitavaju se u landing, aplikaciju ni dokumentaciju; plaćanje i podatke o uplatitelju obrađuje isključivo Revolut prema svojim pravilima privatnosti.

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

* **Izolacija korisnika (Demo vs Self-Hosted):** u App (`?app=1`) načinu svaki korisnik u svom pregledniku (`IndexedDB`) i svom Google Drive `appDataFolder`-u vidi **isključivo svoje rute**, bez demo ruta. Demo prikaz (`?demo=1`) pokazuje samo ugrađene demo rute i ne čita ni ne piše `IndexedDB`, Google Drive, privacy zone, mjesta za posao ni spremljeni pogled karte, pa ga je sigurno dijeliti ili snimiti zaslon. Demo ture se nikad ne spremaju na Google Drive. Nasuprot tome, Self-Hosted instalacija nema višekorisničku izolaciju baze — svi prijavljeni korisnici na istoj instanci dijele zajednički `tracks_data.js`.
* **Dijeljeni origin na GitHub Pagesu:** ako samostalno hostaš na `<org>.github.io`, zapamti da svi Pages projekti iste organizacije dijele `IndexedDB`/`localStorage` — za produkcijsko samohostanje koristi vlastitu domenu ili jedan Pages repo po organizaciji. Na javnom portalu Cloudflare Web Analytics svjesno ostaje samo na landingu (`/`) i dokumentaciji (`/docs/`), nikad u `/app/`, uz preporuku izdvajanja `/app/` na zasebnu poddomenu/origin za potpunu izolaciju origina.
