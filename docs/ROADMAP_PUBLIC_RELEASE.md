---
description: "Roadmap javne besplatne objave aplikacije Moje Rute: što je gotovo, što slijedi i kako pratiti razvoj projekta."
---

# Roadmap za javnu (besplatnu) objavu aplikacije

Cilj projekta **Moje Rute** jest ponuditi besplatnu, brzu i privatnu aplikaciju za bicikliste i planinare u dva načina rada: *zero-backend* u pregledniku (uz opcionalnu prijavu s Googleom) i *self-hosted* na vlastitom poslužitelju.

---

## Dovršeno u trenutnoj verziji
- [x] Odvajanje osobnih postavki u vanjsku konfiguraciju (`config/routes.example.json` / `routes_config.json`).
- [x] Pakiranje za javno samohostanje: `Dockerfile`, `compose.yml`, `deploy/nginx_*`, `deploy/Caddyfile.example`, `deploy/*.service` i `deploy/preflight.sh`.
- [x] *Zero-backend* uvoz GPX, FIT, TCX, KML, KMZ i ZIP (Strava i Garmin bulk export) datoteka izravno u preglednik u **IndexedDB (`moje_rute_local_db`)** + JSON izvoz/backup.
- [x] **Prijava s Googleom** jednim klikom i sync preko skrivene mape Google Drivea (`appDataFolder`, scope `drive.appdata`), uz vezanje lokalnih ruta uz račun.
- [x] Sintetički **Demo paket (`www/tracks_data.demo.js`)** s **12** dovršenih i **2** planirane rute (do 240 točaka po ruti, 80 točaka brzine) te ogledni paket `primjeri.zip` s 3 rute.
- [x] **Višejezičnost (HR + EN)** i metričke/imperijalne jedinice u aplikaciji i dokumentaciji.
- [x] Instalacija kao PWA (gumb **Instaliraj**).
- [x] Javna landing stranica (`site/index.html`), **MkDocs Material** dokumentacija (`mkdocs.yml` + `docs/`, `mkdocs.en.yml` + `docs/en/`), GitHub Actions CI (`ci.yml`) i automatski **GitHub Pages** deploy workflow (`pages.yml`).
- [x] Napredna analitika: osobna heatmapa, CyclOSM i OSM javni GPS slojevi, kategorizacija uspona (`HC / Kat. 1–4`), analiza podloge iz OSM-a, zone pulsa (`Z1–Z5`) i krivulja opterećenja (`CTL / ATL / TSB`).

---

## Buduća proširenja (Roadmap)
- [ ] **Izvoz/backup baze u jednom ZIP paketu** izravno iz IndexedDB pohrane.
- [ ] **Opcionalni tile/Overpass caching proxy** za instance s velikim brojem javnih korisnika (zaštita od rate-limita trećih strana).
- [ ] **Interaktivni planer ruta na karti** (klikanje točaka uz auto-routing i prikaz podloge prije vožnje).
- [ ] **Multi-user OAuth2 sinkronizacija** (Strava / Garmin API) za zajedničke cloud instance.
