---
description: "Korisnički vodič za Moje Rute: uvoz GPX, FIT, TCX, KML i Garmin/Strava ZIP datoteka, filteri, heatmapa, 3D teren, usponi, statistika i navigacija."
---

# Korisnički vodič

## Kako početi

* **Otvori aplikaciju (`?app=1`):** pokreće aplikaciju bez ugrađenih demo ruta — možeš se prijaviti Google računom (tvoje rute se čuvaju u skrivenoj mapi tvog Google Drivea) ili nastaviti lokalno u pregledniku (`IndexedDB`). Izbor načina pamti se u pregledniku (`moje_rute_mode`).
* **Demo (`?demo=1`):** prikazuje **samo** ugrađene ogledne rute za razgledavanje bez prijave. Demo prikaz ne čita i ne mijenja tvoje podatke: ne prikazuje tvoje rute, ne vraća zadnji pogled karte ni tvoju lokaciju, ne čita privacy zone, ne prima uvoz i ne spaja se na Google Drive. Gumb *Otvori aplikaciju* vodi u tvoj prostor (`?app=1`).
* **Jedinice i jezik:** prekidači `km / mi` i `HR / EN` u gornjoj traci (na mobitelu u izborniku **☰**) rade u svakom trenutku. Svi spremljeni podaci ostaju metrički, a pretvorba se primjenjuje samo na prikazu (`mi`, `ft`, `mph`, `min/mi`, `°F`).

Sučelje aplikacije podijeljeno je na tri glavna pogleda: **Pregled**, **Karta ruta** i **Statistika** (uz tamnu i svijetlu temu te mobilnu navigaciju).

## 1. Pregled i pretraga

* **Sažetak aktivnosti i Moja statistika:** brzi uvid u tjedni/mjesečni pregled, ukupan broj ruta, kilometre, uspon, sate i najnovije rute (uključujući filtre **Bez vožnji na posao** i **Commuting**).
* **Kategorije biciklizma i vožnja na posao:** biciklističke rute razvrstavaju se po tipu aktivnosti (`Cesta`, `Gravel`, `MTB`, `Biciklizam`), neovisno o kilometraži. Oznaka **Commuting** (`cm`) odvojena je zastavica: može se postaviti ručno u uređivanju rute (**Commute**), kvačicom **Commuting** na kartici rute u popisu ili automatski definiranjem mjesta (npr. *Kuća* i *Posao*, zadani radijus 300 m) u `commute_places` / `localStorage` (`moje_rute_commute_places`). Ručna oznaka uvijek ima prednost.
* **Privatnost mjesta za vožnju na posao:** svako mjesto definirano u `commute_places` (i `moje_rute_commute_places`) automatski se dodaje u efektivne *privacy zone* (unija s `privacy_zones`, uz veći radijus), pa se početak i kraj rute unutar radijusa režu prije zapisa javnog traga dok se `cm` i dalje računa na punom tragu. Zbog dijeljenog origina na javnom demou, mjesta je preporučljivo postavljati na *self-hosted* instanci (na demou se `moje_rute_commute_places` briše i pri akciji *Očisti lokalno*). Postavljanje u pregledniku opisano je u [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md#privacy-zone-i-mjesta-za-voznju-na-posao).
* **Ciljevi & Oprema:** godišnji cilj kilometara, biciklistički Eddingtonov broj (`E`) i potrošnja opreme.
* **Karta na vrhu:** u pregledu možeš skrolati donje kartice dok karta ostaje pri vrhu.

## 2. Karta ruta i slojevi

* **Sve rute na jednoj karti:** cijela povijest biciklizma, hodanja i planinarenja crta se odjednom brzim 2D Canvas prikazom.
* **Brzi filtri na karti:** **Odrađene**, **Planirane** i **+ Planirane** (planirane uz odrađene).
* **Podloge karte:** Google Karta / Satelit / Teren, **CyclOSM** (biciklističke staze), Esri Tamna / Topografska / Satelit i OpenTopoMap.
* **Planer ruta (gumb Planiraj rutu u lijevoj traci):** crtanje rute po stazama i cestama ili ravnom linijom, uz visinski profil, spremanje u **Planirane** i izvoz u GPX.
* **Osobna Heatmapa (gumb Heatmapa u gornjoj traci):** aditivni 256-stupanjski prikaz gustoće prolazaka, izračunat lokalno iz tvojih ruta, koji poštuje aktivne filtere po sportu, datumu i tražilici.
* **Javni slojevi (lijeva bočna traka):** *MTB staze*, *Planinarske* i *Ciklo* (službeno markirane rute iz `Waymarked Trails`) te **Javni GPS** (anonimni javni GPS tragovi s OpenStreetMapa, korisni za otkrivanje neoznačenih staza).
* **Kvadrati (Explorer Tiles Z14):** gumb **Kvadrati** u gornjoj traci prikazuje ukupno posjećene kvadrate, najveći povezani klaster i **Max Kvadrat (`N×N`)**.
* **Filteri:** kategorija (`Cesta`, `Gravel`, `MTB`, `Biciklizam`, `Planinarenje`, `Hodanje`, `Planirano`), pretraga po nazivu, opremi, rasponu datuma/godina i radijusu od 10 km oko traženog mjesta uz pamćenje lokacije i zooma karte.

## 3. Kartica rute, ClimbPro i analiza podloge
Klikom na bilo koju rutu otvara se detaljna kartica (na mobitelu s podrškom za *swipe down*):

* **ClimbPro kategorizacija uspona:** automatsko otkrivanje uspona (`HC`, `Kat. 1`–`Kat. 4`), prikaz duljine, visinske razlike i prosječnog nagiba na klikabilnom profilu (klik zumira kartu na uspon).
* **Podloga (OSM):** analiza udjela podloge duž rute (*Asfalt / Beton*, *Makadam / Šljunak*, *Šumski / Zemljani put*, *Staza / Singletrack*) pomoću javnog Overpass API-ja s automatskim failoverom.
* **Zone pulsa rute:** raspodjela vremena u `Z1–Z5` zonama pulsa.
* **Usporedba prolazaka:** ako si istu trasu prošao više puta, kartica uspoređuje prosječnu brzinu i trajanje kroz sva ponavljanja.

## 4. 3D Kocka terena i 3D Flyover
Dostupno za sve biciklističke, planinarske i planirane rute:

* **3D Kocka (CubeTrek stil):** Three.js 3D reljefni blok terena s čistom satelitskom/topografskom teksturom bez ikona smještaja, prilagodljivim reljefom (`1.5×`–`3.0×`), analizom strmina (`>30°` do `50°+`) te rotacijom, pomicanjem (desni klik ili gumb `Pomakni`) i zoomom.
* **3D Flyover:** animirana MapLibre GL JS kamera iznad reljefa uz dinamičnu ikonu aktivnosti (bicikl ili pješak), HUD brzine i nagiba, klikabilni visinski profil te oznake najviše točke (`▲ Vrh`) i najveće brzine (`Maks`).

## 5. Terenska navigacija (`Prati rutu`)

* Praćenje GPS položaja uživo po planiranoj ili odrađenoj ruti, s *heading* orijentacijom, strelicama skretanja (*Turn-by-Turn*), upozorenjem kod skretanja s trase (`>50 m`) i gumbom **⇄ Obrni**.
* **Offline karta:** unaprijed sprema kartografske pločice duž rute u `Cache API`.

## 6. Statistika (7 tabova)

1. **Sažetak:** tjedni, mjesečni, godišnji i sveukupni pregled s tablicom **Dinamika** i paginacijom.
2. **Godine & Mjeseci:** složeni stupčasti grafikoni uz **interaktivno filtriranje klikom na KPI kartice** (*Biciklizam (sve)* s pod-filtrima *MTB*, *Gravel*, *Cesta*, *Opći / Gradski*, te odvojeno *Planinarenje* i *Hodanje*).
3. **Kalendar:** matrica aktivnosti kroz godinu s filterom po sportu.
4. **Rekordi & YTD:** osobni rekordi, najdulji dnevni niz, Eddingtonov broj i YTD godišnja usporedba.
5. **Analiza & Trendovi:** dinamika po danima u tjednu, sezonalnost, duljine tura, vremenski ekstremi i Top 10 najzahtjevnijih tura.
6. **Trening & Puls:** Banister **TRIMP**, **Fitness (CTL)**, **Umor (ATL)**, **Forma (TSB)** i **Z1–Z5** raspodjela uz podesive `HRmax`/`HRrest` vrijednosti.
7. **Oprema (Gear):** kilometraža i servisni intervali opreme.

## 7. Export i uvoz ruta (Strava, Garmin, datoteke)

Sve datoteke obrađuju se lokalno u pregledniku (bez slanja na naš poslužitelj). Ako si prijavljen Google računom, uvezene rute automatski se spremaju u skrivenu `appDataFolder` mapu tvog Google Drivea.

* **Podržani formati:** `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json`, komprimirane `.gz` datoteke (`.fit.gz`, `.gpx.gz`, `.tcx.gz`) te `.zip` arhive (do 50.000 stavki i 4 GB raspakirano, pojedinačna GPS datoteka do 25 MB, ugniježđeni `.zip` do 1 GB i 2 razine dubine). Veće datoteke se preskaču i u poruci nakon uvoza prikazuju zasebno.
* **Strava bulk export:** na Stravi otvori *Settings → My Account → Download your account → Get Started → Request download*, pa iz e-maila preuzmi ZIP arhivu (`export_*.zip`). Ubaci cijeli ZIP izravno u **Učitaj** — aplikacija automatski raspakirava `.fit.gz` / `.gpx.gz` / `.tcx.gz` datoteke i čita **`activities.csv`** radi očuvanja izvornih naziva ruta, sporta (`Cesta`, `Gravel`, `MTB`, `Planinarenje`, `Hodanje`), zastavice *Vožnja na posao* (`Commute`) i opreme. Nepodržani sportovi (npr. trčanje, plivanje) automatski se preskaču.
* **Garmin Connect bulk export (GDPR):** na Garmin Account Managementu zatraži izvoz podataka (*Export Your Data*) i preuzmi ZIP arhivu. Ubaci cijeli ZIP ili pojedinačne `DI_CONNECT/DI-Connect-Uploaded-Files/UploadedFiles_*_Part*.zip` datoteke u **Učitaj**. Ugniježđene ZIP arhive raspakiraju se automatski, a uvoze se biciklističke, planinarske i pješačke aktivnosti. Sport se čita iz FIT datoteke. Ako je export u ZIP64 formatu (veći od 4 GB) ili je datoteka veća od 1,8 GB, raspakiraj ga na računalu i odaberi sve `UploadedFiles_*_Part*.zip` datoteke odjednom.
* **Pojedinačne rute:** možeš uvesti pojedinačne `.gpx`, `.fit`, `.tcx` ili `.kml`/`.kmz` datoteke s bilo kojeg uređaja ili servisa (Garmin, Komoot, RideWithGPS, Suunto).
* **Dijeljenje iz drugih aplikacija (Android):** kad je aplikacija instalirana (**Instaliraj**), u izborniku **Dijeli** drugih aplikacija (Datoteke, Gmail, WhatsApp, Komoot i sl.) pojavljuje se **Moje Rute**. Dijeljena datoteka otvara se u prozoru **Učitaj**, a uvoz pokrećeš klikom na **Učitaj u aplikaciju**. Datoteke ne idu ni na jedan poslužitelj. Ako si aplikaciju instalirao prije ove mogućnosti, a **Moje Rute** se ne pojavljuje u izborniku **Dijeli**, deinstaliraj je i instaliraj ponovno.
* **Strava i Garmin Connect na mobitelu:** njihove mobilne aplikacije dijele samo poveznicu, ne datoteku. Ako podijeliš poveznicu, aplikacija je ne otvara nego objašnjava što napraviti. GPX izvezi na webu (*strava.com*: aktivnost → *⋯* → *Export GPX*; *connect.garmin.com*: aktivnost → *⚙* → *Export to GPX*), pa datoteku podijeli u **Moje Rute** ili je odaberi u **Učitaj**.
* **iOS (iPhone, iPad):** Safari ne podržava dijeljenje u web aplikacije. Spremi datoteku u aplikaciju *Datoteke* (*Spremi u Datoteke*), pa je odaberi u **Učitaj**.
* **Sinkronizacija s Garmin Connectom** (gumb **Sync**, odredište *Poslužitelj* u **Učitaj** i *Sinkroniziraj promjenu na Garmin Connect* u **Uredi rutu**) postoji samo na [self-hosted instalaciji](self-hosted.md). Bez vlastitog poslužitelja te se opcije ne prikazuju.
* **Automatska deduplikacija:** ako ponovno uvezeš noviji export ili istu arhivu, već postojeće rute se automatski prepoznaju i preskaču bez stvaranja duplikata.
* **Demo rute:** nikad se ne spremaju u preglednik ni na Google Drive i nikad se ne prikazuju uz tvoje rute. Na `/app/` bez parametara vidljive su samo dok nemaš vlastitih ruta i nakon prvog uvoza automatski se sakriju. Demo prikaz (`?demo=1`) uvijek prikazuje samo demo rute; za uvoz klikni *Otvori aplikaciju*.
* **Google Drive:** trezor ruta na Driveu može imati najviše ~29 MB (JSON). Za više od 5 MB automatski se koristi *resumable* prijenos.
