---
description: "Upute za korištenje Moje Rute korak po korak: prijava, uvoz cijele povijesti sa Strave i Garmina, karta, kartica rute, navigacija, statistika i privatnost, jednostavnim riječima."
---

# Upute za korištenje (korak po korak)

Ove upute su za tebe ako koristiš Stravu, Garmin Connect ili Komoot, a ne zanimaju te tehnički detalji. Ne trebaš ništa instalirati ni postavljati: aplikacija radi u pregledniku na računalu i mobitelu. Iz dokumentacije se u aplikaciju vraćaš klikom na gumb **Otvori aplikaciju** u gornjoj traci zaglavlja.

!!! tip "Ukratko: od nule do karte svih ruta za deset minuta"
    1. [Otvori aplikaciju](../../app/?app=1) i klikni **Prijavi se s Googleom**.
    2. Na Stravi ili Garminu zatraži izvoz svih podataka i preuzmi ZIP datoteku.
    3. U aplikaciji klikni **Učitaj**, ubaci cijeli ZIP i klikni **Učitaj u aplikaciju**.
    4. Gledaj sve svoje rute na jednoj karti, rekorde i statistiku.

## Po čemu se razlikuje od Strave

Moje Rute **ne snima** aktivnosti i nije društvena mreža. Vožnje i ture snimaš kao i dosad (sat, biciklističko računalo, Strava na mobitelu), a ovdje ih uvoziš kao datoteke. Zauzvrat dobiješ osobnu arhivu cijele povijesti na jednoj karti, bez pretplate, reklama i pratitelja.

| Na Stravi znaš | U Mojim rutama |
| :--- | :--- |
| Feed aktivnosti | **Pregled**: zadnje rute, sažetak tjedna, mjeseca i godine |
| Snimanje aktivnosti | Nema snimanja. Snimaš kao i dosad, ovdje uvoziš datoteke |
| Kudos, komentari, pratitelji | Nema ih. Tvoje rute vidiš samo ti |
| Osobna heatmapa | Gumb **Heatmapa**, besplatno, izračunata na tvom uređaju |
| Segmenti | Nema segmenata. Kad istu trasu prođeš više puta, kartica rute pokaže najbrži prolaz i usporedbu svih prolazaka |
| Fitness & Freshness | Statistika, tab **Trening & Puls**: Fitness, Umor i Forma |
| Oprema (Gear) | Oprema iz Strava izvoza s kilometražom, u kartici **Ciljevi & Oprema** |
| Rute za navigaciju | **Planirane rute** iz GPX datoteka (npr. Komoot) i **Prati rutu** na mobitelu |
| Pretplata | Sve je besplatno |

## 1. Prvo otvaranje: gdje će stajati tvoje rute

Kad prvi put otvoriš aplikaciju, pita te **Gdje želiš spremati svoje rute?**

* **Prijavi se s Googleom (preporučeno):** rute se spremaju u skrivenu mapu aplikacije na tvom Google Driveu i vidiš ih na svim uređajima na kojima se prijaviš istim računom. Aplikacija vidi samo tu svoju mapu, ne tvoje ostale datoteke, a ti tu mapu ne vidiš među svojim datotekama na Driveu.
* **Nastavi bez prijave:** rute ostaju samo u ovom pregledniku na ovom uređaju. Ako obrišeš podatke preglednika ili promijeniš uređaj, rute nestaju, osim ako si napravio kopiju (**Izvoz JSON**, vidi poglavlje 10).
* **Predomislio si se?** Prijaviti se možeš kad god želiš, u kartici **Baza ruta** klikom na **Prijavi se s Googleom**. Ako u pregledniku već imaš rute, aplikacija pita želiš li ih spremiti na svoj račun (**Spremi postojeće rute na ovaj račun**).
* **Sljedeći put:** tvoje rute se odmah prikažu iz preglednika. Da bi se uskladile s Google Driveom, u kartici **Baza ruta** klikni **Sinkroniziraj s Driveom** (iznad piše *Google Drive povezan (lokalni prikaz)*). To je jedan klik i ne traži lozinku ni ponovno odobrenje ako si u pregledniku već prijavljen u Google.
* **Samo razgledavaš?** [Demo](../../app/?demo=1) prikazuje ogledne rute bez prijave i ne dira tvoje podatke.

## 2. Prebaci svoje aktivnosti

Sve datoteke obrađuju se na tvom uređaju. Ne šalju se na naš poslužitelj (nemamo ga), a ako si prijavljen, spremaju se na tvoj Google Drive.

### Cijela povijest sa Strave

1. Na računalu otvori *strava.com* (izvoz ne radi u mobilnoj aplikaciji Strave).
2. Klikni svoje ime gore desno, zatim *Settings → My Account*, pa pod *Download your account* klikni *Get Started* i *Request download*.
3. Strava ti e-mailom pošalje poveznicu (zna potrajati nekoliko sati). Preuzmi ZIP datoteku (`export_….zip`) i **nemoj je raspakirati**.
4. U Mojim rutama klikni **Učitaj** (gumb **+** u gornjoj traci), povuci ZIP u prozor ili klikni okvir i odaberi datoteku.
5. Klikni **Učitaj u aplikaciju** i pričekaj poruku o broju uvezenih ruta. Kod velike arhive to traje nekoliko minuta; ne zatvaraj karticu.

Iz Strava arhive čuvaju se nazivi aktivnosti, sport (cesta, gravel, MTB, planinarenje, hodanje), oznaka *Commute* (vožnja na posao) i oprema. Trčanje, plivanje i druge nepodržane aktivnosti preskaču se same.

### Cijela povijest s Garmin Connecta

1. Na računalu otvori Garmin račun (*Account → Data Management → Export Your Data*) i klikni *Request Data Export*.
2. Garmin ti e-mailom pošalje poveznicu. Obično stigne za dan-dva, ali kod dugih povijesti zna potrajati i dulje.
3. Preuzmi ZIP i ubaci ga u **Učitaj** kao i Strava arhivu.
4. Ako je Garminova arhiva veća od 4 GB i preglednik je ne može otvoriti, raspakiraj je na računalu i u **Učitaj** odaberi odjednom sve datoteke `UploadedFiles_…_Part….zip` iz mape `DI_CONNECT/DI-Connect-Uploaded-Files`.

### Jedna aktivnost ili ruta

* **Strava:** na webu otvori aktivnost, klikni *⋯* pa *Export GPX* ili *Export Original*.
* **Garmin Connect:** na webu otvori aktivnost, klikni zupčanik pa *Export to GPX* ili *Export Original*.
* **Komoot:** otvori turu pa *Export GPS File* (`.gpx`).
* **Bilo koji uređaj:** `.gpx`, `.fit`, `.tcx`, `.kml` i `.kmz` datoteke ubaci u **Učitaj**.

### S mobitela

* **Android:** kad aplikaciju instaliraš (gumb **Instaliraj**), u izborniku **Dijeli** drugih aplikacija (Datoteke, Gmail, WhatsApp, Komoot) pojavi se **Moje Rute**. Dijeljena datoteka otvori se u prozoru **Učitaj**, a ti klikneš **Učitaj u aplikaciju**.
* **Strava i Garmin Connect na mobitelu** dijele samo poveznicu, ne datoteku. GPX izvezi na njihovom webu (vidi gore), pa ga podijeli u **Moje Rute** ili odaberi u **Učitaj**.
* **iPhone i iPad:** datoteku spremi u aplikaciju *Datoteke* (*Spremi u Datoteke*), pa je odaberi u **Učitaj**.

### Što znače polja u prozoru Učitaj

* **Način pohrane:** *Odrađena aktivnost* za nešto što si već prošao, *Planirana ruta* za trasu koju tek planiraš proći (npr. iz Komoota). Kad odabereš jednu `.gpx` ili `.kml` datoteku bez vremenskih oznaka (tipično isplanirana trasa), aplikacija sama predloži *Planirana ruta*. Ako si način pohrane već sam odabrao, prijedlog ga ne mijenja. Želiš je ipak kao odrađenu? Odaberi *Odrađena aktivnost* i upiši datum.
* **Naziv rute:** upisuješ ga samo kad uvoziš jednu datoteku s jednom rutom. Ako ostane prazno, uzima se naziv iz datoteke. GPX datoteka s više ruta bez vremenskih oznaka u preglednik se uvozi uz popis ruta za odabir; kad označiš dvije ili više, biraš želiš li svaku zasebno ili spojiti u jednu rutu. Spajaju se redom iz datoteke; ako su dijelovi udaljeni više od 3 km, aplikacija te prije spajanja upozori i možeš odustati. Takvi dijelovi ostaju odvojeni na karti, a razmak između njih ne ulazi u duljinu; ako rutu šalješ i na Garmin, Garmin ih spoji ravnom crtom.
* **Tip aktivnosti:** aplikacija sama prepozna sport iz datoteke. Ako ga ručno promijeniš, odabrani sport vrijedi za sve datoteke u tom uvozu, zato za cijelu arhivu ostavi ponuđeni.
* **Nemaš datoteku pri ruci?** Klikni **Učitaj 3 ogledne rute** da isprobaš aplikaciju. Ogledne rute se ne spremaju na Google Drive, a ukloniš ih gumbom **Ukloni ogledne rute** u kartici **Baza ruta**.

!!! note "Smiješ uvesti istu arhivu dvaput"
    Aplikacija prepozna rute koje već ima i preskoči ih. Zato kasnije možeš uvesti noviji izvoz sa Strave ili Garmina bez straha od duplikata.

## 3. Snalaženje u aplikaciji

Aplikacija ima tri glavna pogleda. Na računalu su u gornjoj traci, a na mobitelu u donjoj traci.

* **Pregled:** tvoja početna stranica, slično feedu na Stravi.
* **Karta ruta** (na mobitelu **Karta**): sve rute na velikoj karti, s filtrima i slojevima. Ovdje su i rute koje tek planiraš proći.
* **Statistika:** detaljni grafikoni, rekordi i trening.

Gumbi u gornjoj traci (na užim ekranima vidi se samo ikona):

* **Heatmapa** (ikona plamena) i **Kvadrati** (ikona mreže): posebni prikazi karte, opisani u poglavlju 5.
* **Učitaj** (gumb **+**): uvoz datoteka.
* **Moja lokacija** (ikona nišana): centrira kartu na tvoj položaj.
* **km / mi** i **HR / EN**: jedinice i jezik. Podaci se ne mijenjaju, mijenja se samo prikaz.
* **Tema** (ikona sunca) i **?** (Pomoć s kratkim vodičem i poveznicom na prijavu greške).
* **Instaliraj**: pojavi se u Chromeu i Edgeu na računalu i Androidu. Aplikacija se tada otvara kao zasebna aplikacija, bez adresne trake. Na iPhoneu u Safariju koristi **Dijeli → Dodaj na početni zaslon**.

Na mobitelu se gornja traka mijenja ovisno o pogledu: **Heatmapa** i **Kvadrati** su u pogledu **Karta** (dok je izbor podloge **Karte** plutajući gumb na samoj karti), a **?** u **Pregledu** i **Statistici**. Gumbi **km / mi**, **HR / EN**, **Tema** i **Instaliraj** te kartice **Baza ruta**, **Sažetak aktivnosti** i **Ciljevi & Oprema** otvaraš gumbom **☰** (Izbornik) gore lijevo u **Pregledu** i **Statistici**.

## 4. Pregled: tvoja početna stranica

* **Baza ruta:** koliko ruta imaš i gdje su spremljene, gumb za uvoz, prijava s Googleom te alati **Izvoz JSON**, **Očisti lokalno** i **Privacy zone & Posao**.
* **Sažetak aktivnosti:** ovaj tjedan, ovaj mjesec i ova godina po vrsti aktivnosti. Prekidačem biraš **Udaljenost**, **Vrijeme** ili **Kalorije**, a **Detaljnije** otvara Statistiku.
* **Karta na vrhu:** sve rute odjednom. **Sve** prikazuje sve rute, **Bez vožnji na posao** skriva vožnje na posao, **Commuting** prikazuje samo njih (crtaju se ljubičasto), a **Puna karta** otvara pogled **Karta ruta**. Ovi gumbi i gumbi iznad popisa ruta uvijek su usklađeni.
* **Popis ruta:** gumbi iznad popisa (**Bez vožnji na posao**, **Sve**, **Commuting**, **Cesta**, **Gravel**, **MTB**, **Biciklizam**, **Planinarenje**, **Hodanje**, **Planirano**) filtriraju popis i kartu iznad njega, a na početku je odabrano **Sve**. U tražilicu možeš upisati dio naziva, mjesta, opreme ili datum, a datumima ograničiti razdoblje.
* **Mjesto (10 km):** upiši mjesto u tražilicu (npr. *Samobor*) i klikni gumb. Prikažu se rute koje prolaze unutar 10 km od tog mjesta. **Na kartu** prikaže i zumira pronađene rute na karti na vrhu.
* **Kartica rute u popisu:** naziv, oprema, vrijeme i glavne brojke. Na biciklističkim rutama kvačica **Commuting** jednim klikom dodaje ili uklanja oznaku vožnje na posao (ne mijenja vrstu aktivnosti). Ikone desno otvaraju rutu na karti, u **3D Kocki** ili u **Flyoveru**, a **Podijeli** odmah otvara PNG karticu te rute, bez prelaska na kartu.
* **Moja statistika:** ukupan broj aktivnosti, kilometri, uspon i sati te najnovije rute.
* **Ciljevi & Oprema:** godišnji cilj kilometara (olovkom ga mijenjaš), biciklistički Eddingtonov broj i aktivna oprema. Eddingtonov broj **E8** znači da imaš 8 dana s barem 8 km na biciklu; što je veći, teže ga je podići.

## 5. Karta ruta

* **Brzi filtri** (gumbi gore lijevo na karti): **Odrađene** prikazuje prijeđene rute, **Planirane** one koje tek planiraš, a **+ Planirane** dodaje planirane rute na kartu uz odrađene.
* **Lijeva traka** (na mobitelu gumb **Filtri**): **Odrađene** ili **Planirane** rute, uključivanje vrste aktivnosti klikom na pločicu (**Cesta**, **Gravel**, **MTB**…), brzi izbor **Sve**, **Samo bicikl** ili **Samo pješačenje**, tražilica, godine i datumi. **Očisti** briše pretragu, a **Prilagodi prikaz** zumira kartu na sve prikazane rute.
* **Podloga karte:** plutajući gumb **Karte** u gornjem desnom kutu karte (uz `+`/`-` kontrole; na uskom mobitelu vidi se samo ikona slojeva) otvara izbornik podloga (**Google Karta**, satelit, teren, **CyclOSM** za biciklističke staze, topografske i tamnu kartu) te pamti zadnji odabir.
* **Planer ruta:** gumb **Planiraj rutu** u lijevoj traci otvara ugrađeni planer izravno iznad tvojih ruta, heatmape i kvadrata.
* **Javni slojevi:** gumbi **MTB staze**, **Planinarske** i **Ciklo** prikazuju službeno markirane staze, a **Javni GPS** anonimne tragove drugih ljudi s OpenStreetMapa, korisne za otkrivanje neoznačenih staza.
* **Heatmapa:** gustoća tvojih prolazaka. Što je boja jača, to češće onuda voziš ili hodaš. Poštuje filtre, pa možeš npr. gledati samo MTB.
* **Kvadrati:** karta podijeljena na kvadrate od 1,5 do 2 km (kao *Explorer* kvadrati u VeloViewer ili StatsHunters). Vidiš koliko si kvadrata posjetio, najveću povezanu skupinu i **Max Kvadrat**, najveći puni kvadrat od posjećenih kvadrata.
* **Klik na rutu** na karti ili u popisu otvara karticu rute.

## 6. Kartica rute

Kartica rute je ono što je na Stravi stranica jedne aktivnosti. Na računalu je desno, a na mobitelu se otvara odozdo i spuštaš je povlačenjem prema dolje.

* **Zaglavlje i brojke:** datum, oprema, vrijeme toga dana, udaljenost, trajanje, brzina (za pješačenje tempo), uspon, puls i kalorije.
* **Visinski profil i usponi:** usponi su kategorizirani kao u biciklističkim utrkama (**Kat. 4** najlakši, **Kat. 1** i **HC** najteži). Klik na uspon zumira kartu na njega.
* **Ponovljene trase:** ako si istu trasu prošao barem dvaput, kartica pokaže koliko puta, najbrži prolaz i gumb **Usporedi sve**. Klik na redak u tablici ili točku na grafu označava prolaz i otvara oblačić s detaljima (klik izvan oblačića ga zatvara), gumb **Otvori na karti ↗** vraća na kartu, a ako postoje vožnje u obrnutom smjeru, u zaglavlju možeš uključiti **Oba smjera**.
* **Prati rutu:** navigacija po ruti na terenu (vidi poglavlje 7).
* **3D Kocka:** blok terena oko rute koji možeš okretati, pomicati (desni klik ili gumb **Pomakni**) i zumirati, uz isticanje strmina. Gumb **Podijeli** u zaglavlju šalje trenutni 3D kadar u PNG karticu. Za **3D Kocku** i **Flyover** treba internetska veza.
* **Flyover:** animirani prelet kamere preko rute, s brzinom, nagibom i oznakama vrha i najveće brzine.
* **Podijeli:** izrađuje PNG sliku rute u pregledniku (bez slanja na poslužitelj): karta s trasom, glavne brojke i visinski profil s oznakama uspona. Biraš podlogu (**OSM**, **Topo**, **Satelit**, **Tamna** ili **3D Kocka**; ako 3D kadar te rute još nije snimljen, otvara se 3D Kocka) i format (**16:9** ili **1:1**), pa sliku preuzmeš ili podijeliš. Početak i kraj rute unutar privacy zone ne prikazuju se na slici.
* **Otkrij mjesta i zanimljivosti** i **Podloga (OSM):** zanimljivosti uz rutu i procjena koliko je rute asfalt, makadam, šumski put ili staza. Rade samo kad ih klikneš.
* **Zone pulsa:** vrijeme u zonama Z1–Z5, ako ruta ima puls.
* **Start:** otvara Google Karte s uputama do početka rute.
* **Preuzmi GPX:** datoteka za sat, biciklističko računalo ili drugu aplikaciju.
* **Offline karta:** sprema kartu duž rute za mjesta bez signala.
* **Uredi:** promjena naziva, vrste aktivnosti i oznake **Commute** (vožnja na posao). Rutu spremljenu u pregledniku ili na Google Driveu možeš prebaciti u *Planirana ruta* (nestaje iz statistike i ide u **Planirano**) i natrag u odrađenu odabirom vrste aktivnosti. Ogledne rute u demo prikazu ne mogu se uređivati.
* **⇄ Obrni**, **Slične rute** i **Zoom:** obrnuti smjer rute, Google pretraga sličnih ruta i zumiranje karte na rutu.
* **Obriši:** briše rutu iz preglednika i, ako si prijavljen, s Google Drivea.

## 7. Planirane rute i navigacija na terenu

1. Trasu možeš izraditi izravno u ugrađenom **Planeru ruta** (**Karta ruta → Planiraj rutu**) ili u vanjskom alatu (Komoot, RideWithGPS, Strava rute) pa je uvesti kao `.gpx`.
   - U **Planeru ruta** biraš profil (**MTB**, **Gravel / Trekking**, **Cesta**, **Planinarenje**) ili **Ravna** za dionice bez ucrtanih puteva. Klikom na kartu dodaješ točke, klikom na već nacrtanu liniju umećeš međutočku, povlačenjem je premještaš, a desnim klikom brišeš. Promjena profila ponovno izračuna sve dionice osim ravnih. Prelaskom preko visinskog profila vidiš točnu nadmorsku visinu iznad kursora i položaj na karti. Gumb **Spremi u Planirane** sprema rutu u preglednik/Google Drive (a na self-hosted instanci po izboru i u **Garmin Connect**), ili je preuzmi kao **GPX**. Ako početak ili kraj leži u tvojoj privacy zoni, aplikacija prije spremanja u preglednik upozori da će taj dio biti odrezan; cijelu rutu tada preuzmi kao **GPX**.
2. Ako uvoziš gotovu datoteku, u **Učitaj** odaberi način pohrane *Planirana ruta* (za `.gpx` ili `.kml` bez vremenskih oznaka aplikacija to predloži sama).
3. Ruta se pojavi na karti kad odabereš **Planirane**, odvojeno od odrađenih aktivnosti.
4. Dok imaš Wi-Fi, otvori rutu i klikni **Offline karta**, da karta radi i bez signala.
5. Na terenu otvori rutu i klikni **Prati rutu**. Dopusti pristup lokaciji kad preglednik pita.
6. Aplikacija prati tvoj položaj, pokazuje strelice skretanja i upozori te kad se od trase udaljiš više od 50 m. Zaslon za to vrijeme ostaje upaljen. Navigaciju završavaš gumbom **Zaustavi navigaciju** (kvadratić).

!!! warning "Prati rutu ne snima aktivnost"
    Navigacija samo pokazuje gdje si u odnosu na rutu. Aktivnost i dalje snimaj satom, biciklističkim računalom ili Stravom, pa je poslije uvezi. Na dužim turama računaj s većom potrošnjom baterije mobitela.

## 8. Statistika

Statistika ima sedam tabova:

1. **Sažetak:** tjedan, mjesec, godina ili sve ukupno, s tablicom po danima ili mjesecima i hijerarhijskim pregledom po tipu aktivnosti (**Biciklizam (sve)** s potkategorijama *MTB*, *Gravel*, *Cesta*, *Opći / Gradski* te odvojeno **Planinarenje** i **Hodanje**, uz opciju **Bez commutinga**). Strelicama ideš kroz razdoblja.
2. **Godine & Mjeseci:** grafikoni kilometara po godinama i mjesecima s odvojenim karticama i bojama za *Biciklizam (sve)* (s pod-filtrima po vrsti biciklizma), *Planinarenje* i *Hodanje*. Klik na karticu filtrira grafikone.
3. **Kalendar:** cijela godina kao mreža dana, da vidiš kad si bio aktivan.
4. **Rekordi & YTD:** odvojeni rekordi za biciklizam (po svim ili pojedinačnim vrstama: *MTB*, *Gravel*, *Cesta*, *Opći / Gradski*), planinarenje i hodanje, plus najdulji niz dana zaredom, Eddingtonov broj i usporedba ove godine s prošlima do istog datuma.
5. **Analiza & Trendovi:** koji dani u tjednu i mjeseci su ti najaktivniji, duljine tura, vremenski ekstremi i 10 najzahtjevnijih tura.
6. **Trening & Puls:** slično Stravinom *Fitness & Freshness*. **Fitness** pokazuje dugoročnu formu, **Umor** opterećenje zadnjih dana, a **Forma** razliku (pozitivno znači odmoran). Za točnije zone upiši svoj maksimalni puls i puls u mirovanju.
7. **Oprema (Gear):** kilometraža po biciklu i obući te servisni intervali dijelova.

## 9. Privatnost: sakrij kuću i posao

Kao Stravino skrivanje početka i kraja aktivnosti, ovdje postavljaš **privacy zone**: krugove oko kuće ili posla unutar kojih se dio traga odreže prije spremanja.

1. Na karti u **Pregledu** pomakni i zumiraj kartu tako da je mjesto koje želiš sakriti (npr. tvoja kuća) točno u sredini.
2. U kartici **Baza ruta** klikni **Privacy zone & Posao**.
3. Klikni **Uzmi centar karte** (ili upiši koordinate) i odaberi *Samo privacy zona* ili *Mjesto za posao (+ privacy zona)*.
4. Upiši naziv, po želji promijeni radijus (zadano 300 m) i klikni **Dodaj lokaciju**.
5. Za rute koje si uvezao prije toga klikni **Primijeni privacy zone** u kartici **Baza ruta**. Nove rute se režu same.

* **Mjesto za posao** je ujedno privacy zona i automatski označava vožnje koje tamo počinju ili završavaju kao **Commuting**.
* Zone se pamte samo u ovom pregledniku. Na drugom uređaju postavi ih ponovno prije uvoza.
* Tvoje rute ionako vidiš samo ti. Zone su dodatna zaštita, npr. kad snimku zaslona dijeliš s drugima.

## 10. Više uređaja, kopija i brisanje

* **Usklađivanje:** kad si prijavljen, svaki uvoz, izmjena i brisanje sami se spreme na Google Drive. Gumb **Sinkroniziraj** u kartici **Baza ruta** ručno povuče najnovije stanje.
* **Novi uređaj:** otvori aplikaciju i prijavi se istim Google računom. Rute se povuku s Drivea.
* **Odjava:** na dijeljenom ili tuđem računalu klikni **Odjava**, pa **Obriši rute s ovog uređaja**. Rute na Google Driveu ostaju.
* **Kopija:** **Izvoz JSON** sprema sve rute iz preglednika u jednu datoteku koju poslije možeš ponovno uvesti.
* **Brisanje:** **Očisti lokalno** briše rute samo iz preglednika, a **Obriši sve rute s Google Drivea** trajno briše sve što je aplikacija spremila na tvoj Drive.

Više o tome što se gdje sprema: [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md).

## 11. Česta pitanja

* **Ne vidim rute na drugom uređaju.** Provjeri jesi li prijavljen istim Google računom, pa klikni **Sinkroniziraj**.
* **Uvoz je preskočio neke aktivnosti.** Preskaču se trčanje, plivanje i drugi nepodržani sportovi, aktivnosti bez GPS-a (npr. trenažer u zatvorenom) i rute koje već imaš. Broj preskočenih vidiš u poruci nakon uvoza.
* **Ruta je u krivoj kategoriji.** Otvori je, klikni **Uredi**, odaberi vrstu aktivnosti i **Spremi promjene**.
* **Nakon uvoza karta ili popis su prazni.** Vjerojatno je uključen neki filtar ili pretraga. Klikni **Sve** i **Očisti**.
* **Aplikacija opet traži prijavu.** To je namjerno: pristup tvom Driveu ne pamti se trajno. Nakon ponovnog otvaranja stranice klikni **Sinkroniziraj s Driveom** u kartici **Baza ruta**, a ako piše **Prijavi se ponovno**, klikni taj gumb.
* **Mogu li dobiti automatski Garmin sync?** U ovoj aplikaciji ne, jer bi za to trebao poslužitelj koji drži tvoje Garmin podatke. Novije aktivnosti povremeno uvezi kao datoteke. Tko ima vlastiti poslužitelj, može koristiti [Self-Hosted instalaciju](self-hosted.md).
* **Je li stvarno besplatno?** Da. Nema reklama, pretplate ni zaključanih funkcija.
* **Našao sam grešku ili imam prijedlog.** Klikni **?** pa **Prijavi grešku ili prijedlog**.

Za popis svih funkcija na jednom mjestu vidi [Korisnički vodič](korisnicki-vodic.md).
