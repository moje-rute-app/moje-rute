---
description: "Dokumentacija za Moje Rute: besplatnu open-source PWA kartu svih biciklističkih, pješačkih i planinarskih ruta. Načini rada, prvi koraci i poveznice."
---

# Moje Rute — Dokumentacija

**Moje Rute** je brza **Progressive Web App (PWA)** aplikacija za prikaz svih biciklističkih, pješačkih i planinarskih ruta na jednoj karti — uz lokalnu GPX heatmapu, animirani 3D GPX prelet (Flyover) i reljef terena, Explorer kvadrate bez Strava računa, analizu uspona i terensku navigaciju.

## Odaberi svoj put

* **Želim samo koristiti aplikaciju:** [otvori aplikaciju](../app/?app=1) i klikni **Prijavi se s Googleom**. Rute su na tvom Google Driveu i na svim tvojim uređajima, bez ikakvog postavljanja. Aktivnosti uvoziš iz Garmina, Strave ili Komoota kao datoteke. Prvi put? Kreni od [Uputa za korištenje](upute-za-koristenje.md) korak po korak. Vidi i [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md).
* **Želim vlastiti poslužitelj i automatski Garmin sync:** [Self-Hosted instalacija](self-hosted.md) (Docker ili systemd, prijava Basic Auth + API token).

## Tri načina rada

| Način rada | Server potreban? | Pohrana i vidljivost podataka | Za koga je? |
| :--- | :---: | :--- | :--- |
| **Demo & Preglednik** | Ne | `IndexedDB` (`moje_rute_local_db`) — **odvojeno po pregledniku** | Svakoga — radi odmah na GitHub Pages ili lokalno |
| **Prijava s Googleom** | Ne | `IndexedDB` + skrivena mapa na tvom Google Driveu — **odvojeno po Google računu** | Većinu korisnika: jedan klik, svi uređaji |
| **Self-Hosted** | Da | Vlastiti Python API + `tracks_data.js` — **jedna zajednička baza po instanci** | Korisnike s vlastitim Linux poslužiteljem / Dockerom |

!!! info "Tko vidi koje podatke?"
    * **Demo & Google Drive:** demo prikaz (`?demo=1`) pokazuje samo ugrađene demo rute i ne čita tvoje podatke. U aplikaciji (`?app=1`) svaki posjetitelj vidi **isključivo vlastite** rute iz svog preglednika i svog osobnog Google Drivea, bez demo ruta. Nitko drugi nema pristup tvojim rutama.
    * **Self-Hosted (Docker / `systemd`):** aplikacija nema višekorisničku izolaciju baze — svi koji imaju pristup instanci (HTTP Basic Auth / API token) vide **istu zajedničku arhivu** u `tracks_data.js`. Za odvojene račune podigni zasebnu instancu (zasebni `data/` volumen) ili koristi osobni Google Drive sync.

## Brzi start bez servera

1. Otvori statičku aplikaciju: [Demo](../app/?demo=1) s ugrađenim demo rutama ili [Otvori aplikaciju](../app/?app=1) za prazan prostor (lokalno: `python3 -m http.server 8000 -d www`).
2. Pregledaj ugrađenih **11 demo aktivnosti** i **2 planirane rute** s visinskim profilima i 3D terenom.
3. Klikni **+ Učitaj** za uvoz vlastitih `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json` datoteka ili cijele izvozne `.zip` arhive iz Garmina i Strave — ili upotrijebi ogledni paket s 3 rute (`primjeri.zip`) ako nemaš datoteku pri ruci. Sve ostaje lokalno u tvom pregledniku.

## Instalacija na uređaj (PWA)

Kada je aplikacija poslužena preko **HTTPS-a** (npr. na GitHub Pages ili iza reverse proxyja na vlastitom poslužitelju) i preglednik podržava instalaciju (Chrome, Edge na računalu ili Androidu), u gornjoj traci (na mobitelu u izborniku **☰**) pojavljuje se gumb **Instaliraj**.

* Klikom na **Instaliraj** aplikacija se dodaje na radnu površinu ili početni zaslon kao samostalna aplikacija bez adresne trake (otvara vlastiti prikaz `./?app=1`). Nakon instalacije gumb se automatski skriva.
* Na iOS-u (Safari) instalacija ide putem izbornika **Dijeli → Dodaj na početni zaslon**.
* Na Androidu instalirana aplikacija prima `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz` i `.zip` datoteke iz izbornika **Dijeli** drugih aplikacija (vidi [Korisnički vodič](korisnicki-vodic.md)).

## Sadržaj dokumentacije

* [Upute za korištenje](upute-za-koristenje.md) — korak po korak i jednostavnim riječima: prijava, uvoz cijele povijesti sa Strave i Garmina, karta, kartica rute, navigacija, statistika, privatnost i česta pitanja.
* [Korisnički vodič](korisnicki-vodic.md) — karta svih ruta, osobna heatmapa, 3D Kocka, Flyover, ClimbPro, analiza podloge iz OSM-a, terenska navigacija, Explorer kvadrati, metričke/imperijalne jedinice i 7 tabova statistike.
* [Privatni podaci i Google Drive](privatni-podaci-i-google-drive.md) — izvoz podataka bez lozinki, `IndexedDB` pohrana, privacy zone i povezivanje osobnog Google Drive `appDataFolder`-a.
* [Self-Hosted instalacija](self-hosted.md) — Docker Compose, systemd servisi, Nginx/Caddy i sinkronizacija s Garmin Connectom.
* [Arhitektura i razvoj](arhitektura-i-razvoj.md) — struktura koda, testovi i sigurnosne mjere.
* [Održavanje Google prijave](odrzavanje-google-oauth.md) — za vlasnika projekta: OAuth klijent, ugradnja u build i incidenti.
* [Roadmap objave](ROADMAP_PUBLIC_RELEASE.md) — što je dovršeno i što slijedi.

## Podrška projektu

Moje Rute je besplatan i takav ostaje, bez reklama, pretplate i zaključanih funkcija. Ako ti je koristan, autora možeš častiti preko [Revoluta](https://revolut.me/igorzzvc){target="_blank" rel="noopener noreferrer"}: link otvara Revolutovu stranicu u novoj kartici, a platiti možeš Revolut računom, karticom ili Apple/Google Payom. Aplikacija pritom ne učitava ništa od Revoluta i ne zna je li itko donirao. Primatelj na Revolutovoj stranici mora biti **Igor M**; ako piše drugo ime, ne plaćaj i prijavi to [privatnom prijavom](https://github.com/moje-rute-app/moje-rute/security/advisories/new). Jedina službena adresa je ona u ovom repozitoriju i u aplikaciji.
