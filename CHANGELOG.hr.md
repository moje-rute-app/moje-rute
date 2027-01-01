# Changelog — Moje Rute

> **English:** [CHANGELOG.md](CHANGELOG.md)

Sve bitne izmjene projekta **Moje Rute** dokumentirane su u ovoj datoteci.

## [Neobjavljeno]

### Dodano
- **Odabir spajanja za višetragovni GPX:** pri uvozu GPX datoteke s više ruta (i u pregledniku i na self-hosted poslužitelju) aplikacija nudi popis ruta za odabir, a kad označiš 2 ili više pita želiš li svaku uvesti zasebno (zadano) ili spojiti u jednu rutu.
- **Brisanje planiranih ruta s Garmin Connecta (self-hosted):** kad je Garmin povezan, planirane rute (`course_<id>`) mogu se trajno obrisati i iz Mojih Ruta i s Garmin Connecta uz izričitu potvrdu. Lokalni GPX sprema se kao kopija u `courses_gpx/trash/`, ako Garmin vrati grešku, kopija ne uspije ili se konfiguracija ne može pročitati, ništa se ne briše, a rute iz `mtb_planning_course_ids` ostaju zaštićene.
- **Odabir ruta za višetragovni GPX (self-hosted):** pri uvozu GPX datoteke s više `<trk>`/`<rte>` zapisa na poslužitelj aplikacija prikazuje popis ruta za odabir jedne ili više njih, uz ispravno praćenje Garmin grešaka i djelomičnog uspjeha.
- **Self-hosted sesijski kolačić (sučelje, D2):** aplikacija automatski zamjenjuje `MOJE_RUTE_API_TOKEN` za `HttpOnly` kolačić `moje_rute_session` (zadano 30 dana, ne produžuje se) i uklanja token iz `localStorage` tek nakon potvrde `/api/health` bez zaglavlja; demo način (`?demo=1`) šalje `credentials: "omit"` na `/api/`. Na `http://` adresi koja nije lokalna token ostaje u `localStorage`; za lokalni Docker na `http://127.0.0.1:8080` treba `MOJE_RUTE_SESSION_COOKIE_INSECURE=1`.
- **Self-hosted sesijski kolačić (server, D1):** dodani `POST /api/session`, `POST /api/session/logout`, značajka `"session"` u `/api/health` te varijable `MOJE_RUTE_SESSION_HOURS` (zadano `720`, raspon `1`–`720`) i `MOJE_RUTE_SESSION_COOKIE_INSECURE` (zadano `0`). Kolačić `moje_rute_session` (`HttpOnly; SameSite=Strict; Path=/api/`, zadano `Secure`) nosi HMAC-SHA256 potpisanu vrijednost bez tokena i uz strogu provjeru izvora (`Sec-Fetch-Site: same-origin` / točan `Origin` host i port).

### Izmjene
- **Karta i Planirano u jednom pogledu:** navigacija ima tri kartice (Pregled, Karta, Statistika). Planirane rute biraš gumbima **Odrađene**, **Planirane** i **+ Planirane** na samoj karti.
- **Mobitel, gornja traka:** km / mi, HR / EN, tema i **Instaliraj** preseljeni su u izbornik **☰**, a gumb **Filtri** ima ikonu lijevka i natpis.
- **Mobitel, podloga karte:** na uskom ekranu gumb **Karte** prikazuje samo ikonu, da ne prekriva filtere.
- **Ikona aplikacije:** instalirana aplikacija, kartica preglednika, dokumentacija te zaglavlja aplikacije i naslovnice imaju novi znak: bicikl ispod planine, jer je aplikacija i za planinarenje. Već instalirana aplikacija novu ikonu može dobiti sa zakašnjenjem ili tek nakon ponovne instalacije.
- **Planer ruta na računalu:** kad je lijeva traka zatvorena, alati planera su ispod gumba na karti.
- **Brži prvi start:** 3D biblioteke (MapLibre, Three.js) učitavaju se tek kad otvoriš **3D Kocku** ili **Flyover**. Za prvo otvaranje 3D prikaza zato treba mreža.

### Popravci
- **Uvoz višetragovnog GPX-a u preglednik:** GPX datoteka s više `<trk>` ili `<rte>` zapisa bez vremenskih oznaka sada se uvozi kao zasebne rute (s vlastitim `<name>` ili nazivom datoteke i rednim brojem) umjesto spajanja u jednu rutu s ravnim skokom između tragova. Datoteke s vremenskim oznakama i više `<trkseg>` unutar istog `<trk>` zadržavaju postojeće ponašanje. Ponovni uvoz iste planirane rute sada se prepoznaje po trasi, pa je kasniji uvoz više ne udvostruči, a različite rute jednake duljine se ne preskaču.
- **Sinkronizacija Garmin planiranih ruta (`courses`):** brzi sync (`--latest`) sada osvježava i planirane rute s Garmin Connecta (dodane, obrisane i preimenovane, usporedbom s objavljenim `tracks_data.js`), ne ruši se na neočekivanom ili praznom odgovoru Garmina, a rute navedene u `mtb_planning_course_ids` ostaju u Planirano iz lokalne arhive i ako ih obrišeš na Garmin Connectu (dok ne ukloniš ID iz konfiguracije).
- **Loš signal:** kad mreža visi umjesto da padne, aplikacija se nakon najviše nekoliko sekundi otvori iz spremljene verzije. Prije je čekala bez kraja.
- **Engleski prijevod:** poruke koje su i na engleskom sučelju ostajale na hrvatskom sada su prevedene: učitavanje i promjena podloge u 3D Kocki, sinkronizacija s Garminom, GPS greške u navigaciji, zone pulsa te greške prijave i Google Drivea.
- **Planer ruta i privacy zone:** prije spremanja u pregledniku aplikacija upozori da će početak ili kraj u zoni biti odrezan. Ravna dionica reže se samo unutar zone (prije je ruta od dvije točke ostala bez trase), a ruta koja je cijela u zoni ne sprema se.

---

## [v1.0.1] — 2026-12-29

### Popravci
- **Planer ruta, promjena profila i brisanje točke:** ruta se ponovno izračuna. U v1.0.0 stara linija je ostala na karti, a **Spremi u Planirane** i **GPX** nisu napravili ništa.
- **Planer ruta, crtanje preko postojećih ruta:** klik dodaje točku i više ne otvara karticu rute ispod kursora.
- **Planer ruta, brzi klikovi:** kasni odgovor routera nakon **Poništi** ili umetanja točke više ne vraća obrisanu dionicu u rutu.
- **Planer ruta, ravne dionice:** ostaju ravne kad se pomiču ili brišu druge točke.
- **Planer ruta, Pregled i mobitel:** klik na malu kartu u Pregledu više ne dodaje točke; na mobitelu su alati na dnu karte i ne prekrivaju gumb **Karte**, a **Planiraj rutu** zatvori bočnu traku.
- **Planer ruta, jedinice:** uspon i visinski profil prate odabir km / mi.

---

## [v1.0.0] — 2026-12-29

### Dodano
- **Ugrađeni Planer ruta (`Planiraj rutu`):** crtanje i uređivanje ruta izravno iznad osobnih ruta, heatmape i Explorer kvadrata koristeći FOSSGIS Valhallu (`mtb`, `gravel`, `road`, `hike`, uz podešen `use_roads`) i BRouter kao rezervu, s opcijom **Ravna** linija, umetanjem međutočaka klikom na liniju, povlačenjem/brisanjem točaka, SVG visinskim profilom s lebdećom visinom i markerom na karti, izvozom u **GPX** te spremanjem u **Planirane** (i po izboru na **Garmin Connect** na self-hosted instanci).

### Izmjene
- **Izbornik podloge karte na karti (WikiLoc stil):** odabir podloge karte premješten je iz gornje navigacijske trake u plutajući gumb **Karte** / **Maps** s padajućim izbornikom u gornjem desnom kutu karte (`#mapFullHost`), čime se oslobađa prostor u gornjem izborniku na desktopu i mobitelu; zadnja odabrana podloga pamti se u `localStorage`.

### Popravci
- **Prikaz verzije u aplikaciji:** podnožje i prozor pomoći pokazuju v0.9.7 umjesto v0.9.6. `tools/sync_version.py` i test sada pokrivaju i `www/app.js`.
- **Self-hosted, izmjena rute:** ako je `activity_overrides.json` oštećen, API vraća grešku i ne dira ništa (ni Garmin Connect). Prije je datoteku prepisao samo novom izmjenom i sve ranije su nestale.
- **Self-hosted, brisanje planirane rute:** ako regeneracija karte ne uspije, GPX i njegov zapis u `meta.json` vraćaju se umjesto da ruta nestane.
- **Telemetrija bez identifikatora:** aplikacija više ne šalje nasumični ID (`moje_rute_cohort`) i briše ga iz preglednika. Aktivni korisnici broje se po danu, tjednu i mjesecu tako da preglednik sam javi prvi posjet u razdoblju (`app_active`), a Worker odbacuje svaki ID iz preglednika.

---

## [v0.9.7] — 2026-12-22

### Dodano
- **Strelice smjera na odabranoj ruti:** odabrane rute na zoomu `>= 12` prikazuju strelice smjera samo u vidljivom prozoru karte (`~90 px` razmak, faza vezana uz početak segmenta, okreću se uz **Obrni**).
- **Jedinstveni izvor verzije (`VERSION`):** dodana datoteka `VERSION` u korijenu i skripta `tools/sync_version.py` (`--check`) kako bi se verzija u `site/index.html`, `site/en/index.html`, `www/index.html` i changelogu uvijek čitala s jednog mjesta.

### Izmjene
- **Naslovnica (`mojerute.app`):** sažetiji hero za mobitel s interaktivnim demoom (`?demo=1`) kao primarnim CTA-om, stvarnim snimkama aplikacije (`site/img/app-*-{hr,en}.webp`) i usklađenim obraćanjem („vi”).
- **Breaking — self-hosted `MOJE_RUTE_ALLOWED_HOSTS=*` i čišćenje proxy varijable:** `api_server.py` sada odbija pokretanje s `MOJE_RUTE_ALLOWED_HOSTS=*` bez `--insecure-no-auth` (u produkciji su obavezni eksplicitni hostovi), te uklanja stari alias `MOJE_RUTE_TRUST_PROXY` u korist kanonskog `MOJE_RUTE_TRUSTED_PROXY=1`.
- **Privatnost i alati:** usklađen opis u `PRIVACY.hr.md` / `PRIVACY.md` s deduplikacijom po učitavanju stranice i kratkim oznakama, uklonjen `DEFAULT_ACCOUNT_ID` iz `tools/cf_metrics_report.py`, a `tools/bump_sw_version.py` sada čuva postojeći broj verzije u `www/sw.js` (`v70`).

### Popravci
- **Podaci demo rute:** Velebit — Majstorska cesta prikazuje stvarni uspon (+934 m umjesto +313 m).
- **Jezik natpisa na karti:** Google podloge sada prate jezik aplikacije (HR/EN) umjesto miješanja ćirilice, mađarskih i engleskih naziva. Pločice već spremljene za offline i dalje vrijede.
- **Visinski profil:** kratke rute s gustim točkama više ne prikazuju "maks. 0.0%".
- **Uvoz datoteka u preglednik:** Učitaj (GPX/FIT/TCX/KML/ZIP) više ne završava greškom "files is not defined". Otkad su dodani brojači korištenja, rute su se spremile, ali se prikaz nije osvježio, a sinkronizacija na Google Drive preskočila se do idućeg učitavanja stranice.
- **Brisanje lokalne rute u Pregledu:** sinkronizacija na Google Drive sada kreće odmah nakon brisanja; prije ju je zaustavila nedefinirana varijabla.
- **Privacy zone & Posao:** "Uzmi centar karte" ponovno upisuje koordinate kad se otvori iz Pregleda.
- **Demo karta:** otvara se na svim demo rutama umjesto zumirana na početak prve, a "Prilagodi prikaz" ponovno radi.
- **Pregled nakon Planirano:** karta i brojač vraćaju se na odrađene rute.
- **CI:** ESLint provjera `no-undef` za `www/*.js`, koja hvata nedefinirane varijable prije objave.
- **SEO nakon prelaska na `mojerute.app`:** stare stranice za preusmjeravanje na `moje-rute-app.github.io/moje-rute/` više nemaju `noindex` i postoje za svaki URL iz sitemapa, pa Google landing i dokumentaciju seli na novu adresu umjesto da staru drži kao kanonsku. Stari engleski URL-ovi dokumentacije na `mojerute.app` preusmjeravaju pravim 301 (`_redirects`), a canonical im pokazuje na `mojerute.app`; predložak za Issues vodi na novu dokumentaciju.
- **Self-hosted prijava (Basic Auth):** `deploy/nginx_rute.conf` i `deploy/nginx_docker.conf` neprijavljenog korisnika s početne stranice vode na `/api/prijava`, koju *service worker* preskače. Prije je preglednik s instaliranim *service workerom* umjesto upita za lozinku prikazao grešku. Ikone, `sw.js` i PWA manifest više ne izazivaju drugi upit za lozinku.

---

## [v0.9.6] — 2026-12-19

### Sigurnost
- **MapLibre GL JS `4.7.1` → `5.24.2`:** nadograđen UMD paket, CSP pravila i `sha384` SRI hashovi kao zakrpa za **GHSA-jrc7-96c5-q579 / CVE-2026-85061** (kritični XSS kroz *attribution*), uz automatsku OSV/GHSA provjeru CDN biblioteka (`tools/check_cdn_advisories.py`).

### Popravci
- **Prijevodi u 3D prikazima (`HR / EN`):** gumbi u `Flyoveru` i `3D Kocki` (`Pause` / `Pauza`, `Relief 2.0×` / `Reljef 2.0×`) te podnaslovi i poruke grešaka sada prate `tr()` i usklađuju `data-en` / `dataset.hrText` pri promjeni jezika.

---

## [v0.9.5] — 2026-12-18

### Izmjene
- **Vlastita domena i Cloudflare Pages (`mojerute.app`):** javni portal (`/`), engleski landing (`/en/`), PWA aplikacija (`/app/`), dokumentacija (`/docs/`, `/docs/en/`), `sitemap.xml`, `robots.txt` i dopušteni origin za `moje-rute-analytics` prebačeni su s `moje-rute-app.github.io/moje-rute/` na `https://mojerute.app/`.
- **Deploy i preusmjeravanje:** `pages.yml` sada objavljuje `_pages` na Cloudflare Pages (`moje-rute`), dok na `moje-rute-app.github.io/moje-rute/*` ostavlja lagane *canonical / meta-refresh* redirect stranice prema `https://mojerute.app/*`.
- **Detekcija okruženja:** `isStaticHostedRuntime()` prepoznaje `mojerute.app` uz `github.io` i `pages.dev`.

---

## [v0.9.4] — 2026-12-17

### Popravci
- **Podijeli iz 3D Kocke (`#cubeShareBtn`):** ispravljen `ReferenceError` na nepostojeću varijablu `activeTrack` u `captureCubeShareSnapshot()` pomoću `cubeTrackId`, pa dijeljenje izravno iz 3D Kocke radi pouzdano.
- **Privacy zone u 3D Kocki:** `openCube3D()` sada reže početak i kraj rute unutar privacy zona (osim u demo prikazu) prije crtanja, usklađeno s 2D karticom i Share PNG-om.
- **Mobilni 3D Share i UI:** 3D kadar u Share PNG-u koristi `contain` umjesto `cover` (uspravno mobilno platno više ne reže pola rute), gumbi podloge ostaju u jednom redu, a ikona vremena ostaje vidljiva i na *Commuting* vožnjama.

---

## [v0.9.3] — 2026-12-17

### Novo
- **1-klik „Podijeli” PNG kartica rute (`#shareCardModal`):** lokalno u pregledniku generira sliku rute (`16:9` ili `1:1`) s kartom (**OSM**, **Topo**, **Satelit**, **Tamna**, ili **3D Kocka** kadar pod vlastitim kutom), ključnim brojkama (`km/h` ili tempo `/km`), bedževima za puls i opremu te visinskim profilom s `HC` / `Kat. 1–3` oznakama uspona. Poštuje *privacy zone* i na mobitelu podržava nativni *Share* izbornik.
- **Podijeli iz 3D Kocke (`#cubeShareBtn`):** nakon podešavanja kuta, reljefa i podloge u 3D Kocki, jedan klik prenosi 3D prikaz izravno u Share PNG karticu.
- **Commuting sustav:** ljubičasta boja vožnji na posao (`#a855f7`) na karti i mini-kartama, brza kvačica `Commuting` na karticama biciklističkih ruta (bez promjene vrste aktivnosti), filtri *Sve / Bez vožnji na posao / Commuting* na Pregledu te oznaka `Commute` u prozoru *Uredi*.
- **Korisničke upute korak po korak (HR/EN 1:1):** nove stranice `docs/upute-za-koristenje.md` i `docs/en/how-to-use.md` s povratkom u aplikaciju iz zaglavlja dokumentacije.
- **SEO & Landing (EN/HR):** zasebna engleska početna stranica `/en/`, `robots.txt`, `sitemap.xml` bez duplih unosa, FAQPage JSON-LD i nove ikone aplikacije (`icon-192.png`, `icon-512.png`, maskable).
- **Garmin Drive inbox most:** automatsko spajanje novih i planiranih aktivnosti iz self-hosted Garmin sinkronizacije preko skrivene `appDataFolder` mape na Google Driveu (`tools/drive_inbox_push.py`).

### Popravci
- Gumbi za odabir kategorije na Pregledu (`#homeFeedPills`) sada odmah filtriraju i kartu iznad popisa te poništavaju *Commuting* filtar karte.
- Mini-karte u Nedavnim aktivnostima ponovno ispravno crtaju trasu i start/cilj točke.
- Izolacija `?demo=1` od korisničkih podataka (IndexedDB, Google Drive i privacy zone nikad se ne miješaju s demo podacima).
- Mobilni popravci: hamburger izbornik na landingu (`1240px`), donja navigacija u aplikaciji, `40 px` visina gumba za zatvaranje 3D prikaza i ikona gumba aplikacije u uskom zaglavlju docsa (`<380px`).
- Lokalni tab *Oprema (Gear)* sada se puni i iz uvezenih ruta u pregledniku (npr. Strava ZIP).

---

## [v0.9.2] — 2026-12-16
- Engleski `README.md` i `PRIVACY.md` (1:1 s hrvatskim).
- Međunarodne demo rute (11+2 stvarnih GPX/OSRM trasa s dvojezičnim nazivima).
- 3D Kocka: podrška za pomicanje (*Pan*) i uravnoteženo ACES osvjetljenje za svijetle topografske podloge.
- Prebacivanje lokalnih ruta između odrađenih i planiranih u prozoru *Uredi*.

---

## [v0.9.0] — 2026-12-12
- Prvo javno izdanje aplikacije **Moje Rute** (*Zero-Backend* PWA u pregledniku + opcionalni Google Drive `appDataFolder` sync + self-hosted Docker / Python backend s Garmin Connect sinkronizacijom).
