---
description: "Za vlasnika projekta Moje Rute: postavljanje Google OAuth klijenta sa scopeom drive.appdata, consent screen i održavanje prijave za cloud korisnike."
---

# Održavanje: Google prijava za cloud korisnike

Ova stranica je za **vlasnika projekta**, ne za korisnike. Korisnik nikad ne vidi Google Cloud Console ni Client ID: samo klikne **Prijavi se s Googleom**.

## Kako to radi

* Aplikacija je statična (nema našeg poslužitelja). Prijava koristi Google Identity Services (GIS) *token flow* izravno u pregledniku.
* Jedini scope je `https://www.googleapis.com/auth/drive.appdata`: aplikacija vidi samo vlastitu skrivenu mapu na korisnikovom Driveu.
* Access token živi **samo u memoriji** stranice. Ne sprema se u `localStorage`, `sessionStorage`, IndexedDB, cookie ni URL. Kad istekne, aplikacija tiho traži novi; ako to ne uspije, korisnik vidi **Prijavi se ponovno**.
* Lokalne rute su vezane uz Google račun (`permissionId` iz Drive `about`). Rute drugog računa se nikad ne spajaju bez potvrde.
* **Client ID nije tajna** i ugrađuje se u build. **Client secret se ne koristi** i ne smije postojati u repozitoriju ni u GitHub secretsima.

## Jednokratno postavljanje (vlasnik)

1. **Google račun vlasnika.** Vlasnik projekta, s obavezno uključenom 2FA.
2. **GCP projekt** `moje-rute-prod`. Pod *APIs & Services → Library* uključi samo **Google Drive API**.
3. **OAuth consent screen** (*Google Auth Platform → Branding / Audience*):
    * User type: **External**
    * naziv aplikacije i support e-mail
    * Privacy/Terms URL i logo **nisu obavezni** za `drive.appdata`. Bez njih se ne radi brand verifikacija, pa Google na ekranu prijave umjesto naziva "Moje Rute" prikazuje domenu aplikacije. Prijava normalno radi.
    * Ako kasnije želiš naziv i logo na ekranu prijave: Privacy URL može biti postojeća stranica dokumentacije *Privatni podaci i Google Drive*, a domena mora biti verificirana u Google Search Consoleu.
4. **Data access (scopes)**: dodaj samo `.../auth/drive.appdata`. To je *non-sensitive* scope, pa je dovoljna brand verifikacija, bez sigurnosne procjene (CASA). Ne dodavati `drive`, `drive.file`, `openid`, `email` ni `profile`.
5. **Clients → Create client → Web application**:
    * **Authorized JavaScript origins**: samo produkcijski origin aplikacije, npr. `https://app.<domena>`. Bez `localhost`, bez `github.io` ako aplikacija ima vlastitu domenu.
    * **Authorized redirect URIs**: prazno (token flow ih ne koristi).
6. **Dev klijent odvojeno**: drugi GCP projekt (npr. `moje-rute-dev`) u *Testing* modu, origin `http://localhost:8000`, tvoja adresa kao *Test user*. Dev i prod Client ID se nikad ne miješaju.
7. **Publish app → In production.** Bez toga (Testing mod) se mogu prijaviti samo ručno dodani test korisnici, najviše 100. Brand verifikacija je opcionalna (vidi korak 3).

## Ugradnja u build

1. GitHub repo → *Settings → Secrets and variables → Actions → **Variables*** → `GOOGLE_CLIENT_ID` = produkcijski Client ID. Varijabla, ne secret, jer nije tajna.
2. Workflow `pages.yml` provjerava format i generira `cloud-config.js` samo uz aplikaciju:

    ```js
    window.MOJE_RUTE_CLOUD_CONFIG = { googleClientId: "…apps.googleusercontent.com" };
    ```

3. U repozitoriju je samo `www/cloud-config.example.js`. Stvarni `www/cloud-config.js` je u `.gitignore`.
4. Bez varijable aplikacija radi kao prije: korisnik može pod **Napredno: vlastiti Google Client ID** upisati svoj ID (forkovi i self-hosted).

**Self-hosted** instalacije nemaju `cloud-config.js` i ostaju na Basic Auth + API token. Na njima nema Google prijave ispred instance.

## Analitika

U aplikaciji nema analitike trećih strana: Cloudflare Web Analytics beacon ostaje samo na landingu i dokumentaciji. Aplikacija na `mojerute.app` šalje vlastite agregatne brojače bez identifikatora korisnika (popis je u `PRIVACY.hr.md`), a izvještaj se dobiva s `tools/cf_metrics_report.py`.

## Lokalni razvoj

```bash
cp www/tracks_data.example.js www/tracks_data.js
cp www/cloud-config.example.js www/cloud-config.js   # upiši DEV Client ID
python3 -m http.server 8000 -d www
```

`www/cloud-config.js` se ne commita.

## Testovi

* `node --test tests/test_frontend.mjs`: format Client ID-a, vezanje računa, token samo u memoriji, revoke, validacija Drive vaulta, CSP.
* `tests/e2e_cloud_login.mjs` (Playwright, lažni Google i Drive): prijava, odjava, prijava drugim računom, rute bez prijave, brisanje s Drivea, self-hosted bez `cloud-config.js`. Pokretanje je opisano na vrhu datoteke.

## Kad nešto pođe po zlu

* **Curenje Client ID-a** nije incident (javan je). Zlouporaba je ograničena na *Authorized JavaScript origins*.
* **Kompromitiran račun vlasnika**: odmah obriši OAuth klijenta u GCP-u (sve prijave prestaju), promijeni lozinku i 2FA, napravi novi klijent i ažuriraj `GOOGLE_CLIENT_ID`.
* **Korisnik želi sve obrisati**: u aplikaciji **Obriši sve rute s Google Drivea**, pa opoziv pristupa na [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
