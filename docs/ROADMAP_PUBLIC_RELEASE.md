# Roadmap za javnu (besplatnu) objavu aplikacije

Cilj projekta **Moje Rute** jest ponuditi besplatnu, brzu i privatnu aplikaciju za bicikliste i planinare u dva načina rada: *zero-backend* u pregledniku i *self-hosted* na vlastitom poslužitelju.

---

## Dovršeno u trenutnoj verziji
- [x] Odvajanje osobnih postavki u vanjsku konfiguraciju (`config/routes.example.json` / `routes_config.json`).
- [x] Pakiranje za javno samohostanje: `Dockerfile`, `compose.yml`, `deploy/nginx_*`, `deploy/Caddyfile.example` i `deploy/*.service`.
- [x] *Zero-backend* uvoz GPX, FIT, TCX, KML, KMZ i ZIP (Garmin/Strava) datoteka izravno u preglednik putem **IndexedDB (`MojeRuteDB`)** + JSON izvoz/backup + **Google Drive `appDataFolder` sync**.
- [x] Bogati sintetički **Demo paket (`www/tracks_data.demo.js`)** s **10** dovršenih i **2** planirane zakrivljene rute (240 točaka po ruti), HR podacima i 80-točkovnim brzinama za Flyover, 3D Kocku, Termalnu heatmapu i Trening analitiku.
- [x] Javna landing stranica (`site/index.html`), **MkDocs Material** dokumentacija (`mkdocs.yml` + `docs/`), GitHub Actions CI (`ci.yml`) i automatski **GitHub Pages** deploy workflow (`pages.yml`).
- [x] Napredna analitika: osobna termalna heatmapa, CyclOSM i OSM javni GPS slojevi, kategorizacija uspona (`HC / Kat. 1–4`), analiza podloge iz OSM-a, zone pulsa (`Z1–Z5`) i krivulja opterećenja (`CTL / ATL / TSB`).

---

## Buduća proširenja (Roadmap)
- [ ] **Višejezičnost (i18n HR + EN):** izdvajanje UI tekstova u rječnik za međunarodne korisnike.
- [ ] **Izvoz/backup baze u jednom ZIP paketu** izravno iz IndexedDB pohrane.
- [ ] **Opcionalni tile/Overpass caching proxy** za instance s velikim brojem javnih korisnika (zaštita od rate-limita trećih strana).
- [ ] **Interaktivni planer ruta na karti** (klikanje točaka uz auto-routing i prikaz podloge prije vožnje).
- [ ] **Multi-user OAuth2 sinkronizacija** (Strava / Garmin API) za zajedničke cloud instance.
