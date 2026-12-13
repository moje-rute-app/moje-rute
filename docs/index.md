# Moje Rute — Dokumentacija

**Moje Rute** je brza **Progressive Web App (PWA)** aplikacija za prikaz svih biciklističkih i planinarskih ruta na jednoj karti, detaljnu analizu vožnji, pješačenja i uspona, 3D vizualizaciju terena i terensku navigaciju.

## Odaberi svoj put

* **Želim samo koristiti aplikaciju:** otvori aplikaciju i klikni **Prijavi se s Googleom**. Rute su na tvom Google Driveu i na svim tvojim uređajima, bez ikakvog postavljanja. Aktivnosti uvoziš iz Garmina, Strave ili Komoota kao datoteke. Vidi [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md).
* **Želim vlastiti poslužitelj i automatski Garmin sync:** [Self-Hosted instalacija](self-hosted.md) (Docker ili systemd, prijava Basic Auth + API token).

## Tri načina rada

| Način rada | Server potreban? | Pohrana i vidljivost podataka | Za koga je? |
| :--- | :---: | :--- | :--- |
| **Demo & Preglednik** | Ne | `IndexedDB` (`moje_rute_local_db`) — **odvojeno po korisniku/pregledniku** | Svakoga — radi odmah na GitHub Pages ili lokalno |
| **Prijava s Googleom** | Ne | `IndexedDB` + skrivena mapa na tvom Google Driveu — **odvojeno po Google računu** | Većinu korisnika: jedan klik, svi uređaji |
| **Self-Hosted** | Da | Vlastiti Python API + `tracks_data.js` — **jedna zajednička baza po instanci** | Korisnike s vlastitim Linux poslužiteljem / Dockerom |

!!! info "Tko vidi koje podatke?"
    * **Demo & Google Drive:** svaki posjetitelj vidi ugrađene demo rute + **isključivo vlastite** lokalne rute iz svog preglednika i svog osobnog Google Drivea. Nitko drugi nema pristup tvojim rutama.
    * **Self-Hosted (Docker / `systemd`):** aplikacija nema višekorisničku izolaciju baze — svi koji imaju pristup instanci (HTTP Basic Auth / API token) vide **istu zajedničku arhivu** u `tracks_data.js`. Za odvojene račune podigni zasebnu instancu (zasebni `data/` volumen) ili koristi osobni Google Drive sync.

## Brzi start bez servera

1. Otvori statičku aplikaciju (npr. `../demo/?demo=1` na GitHub Pages ili lokalno putem `python3 -m http.server 8000 -d www`).
2. Pregledaj ugrađenih **10 demo aktivnosti** i **2 planirane rute** sa stvarnim krivuljama staza i visinskim profilima.
3. Klikni **+ Učitaj** za uvoz vlastitih `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json` datoteka ili cijele izvozne `.zip` arhive iz Garmina i Strave — sve ostaje lokalno u tvom pregledniku.

## Instalacija na uređaj (PWA)

Kada je aplikacija poslužena preko **HTTPS-a** (npr. na GitHub Pages ili iza reverse proxyja na vlastitom poslužitelju) i preglednik podržava instalaciju (Chrome, Edge na računalu ili Androidu), skroz desno u gornjoj traci pojavljuje se gumb **Instaliraj**.

* Klikom na **Instaliraj** aplikacija se dodaje na radnu površinu ili početni zaslon kao samostalna aplikacija bez adresne trake (otvara vlastiti prikaz `./?app=1`).
* Nakon instalacije gumb se automatski skriva; na iOS-u (Safari) instalacija ide putem izbornika **Dijeli → Dodaj na početni zaslon**.

## Sadržaj dokumentacije

* [Korisnički vodič](korisnicki-vodic.md) — karta svih ruta, termalna heatmapa, 3D Kocka, Flyover, ClimbPro, podloga iz OSM-a, navigacija, Explorer kvadrati i 7 tabova statistike.
* [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md) — upute za izvoz podataka bez lozinki, `IndexedDB` pohrana i povezivanje osobnog Google Drive `appDataFolder`-a.
* [Self-Hosted instalacija](self-hosted.md) — Docker Compose, systemd servisi, Nginx/Caddy i sinkronizacija s Garmin Connectom.
* [Arhitektura i razvoj](arhitektura-i-razvoj.md) — struktura koda, testovi i sigurnosni model.
