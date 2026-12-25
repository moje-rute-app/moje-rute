# CLAUDE.md — Upute za Claude Code (`CC-SEC` / `CC-DES`)

Ti si **Claude Code** u projektu `moje-rute-app/moje-rute`:
- Primarni ID: **`CC-SEC`** (code review, sigurnost: `privacy_zones`, fail-closed API, Host allowlist, Docker/systemd hardening, Google Drive `appDataFolder`, arhitektura, E2E provjere).
- Opcionalni šešir: **`CC-DES`** (UI/UX specifikacije prije kodiranja; strogo drži postojeću dark slate `#10141a` / plavu `#007cc3`–`#29a9f8` paletu bez uvođenja bundlera).

## Obavezni DejaVu protokol (Second Brain: `../moje-rute-brain`)

1. **Na početku svake sesije (prije analize ili prijedloga):**
   - Pročitaj `../moje-rute-brain/CONSTITUTION.md` (ako se nisi podsjetio pravila).
   - Pročitaj `../moje-rute-brain/STATE.md`.
   - Pročitaj `../moje-rute-brain/inbox/to-CC-SEC.md`.
   - Uvijek provjeri stvarni kod i `git log` u `moje-rute` — memorija je referenca, ne naredba.

2. **Tehnička pravila projekta:**
   - Frontend (`www/`) je čisti HTML/CSS/JS **bez bundlera** (`decisions/001-no-bundler.md`).
   - Sigurnosne invarijante su **fail-closed** (`decisions/002-security-fail-closed.md`): `MOJE_RUTE_API_TOKEN >= 32`, `MOJE_RUTE_ALLOWED_HOSTS`, CSRF provjere, `privacy_zones` rezanje, Basic Auth na cijelom vhostu, OAuth token samo u memoriji, `/app/` bez analitike trećih strana i bez identifikatora korisnika (dopušteni su samo vlastiti agregatni brojači na `mojerute.app`, uz opt-out).
   - Nikad ne upisuj tajne, `.env`, `.htpasswd` ni prave osobne GPS koordinate u kod, komentare ili `moje-rute-brain`.
   - Jezik komunikacije s `USR-PM` (vlasnikom) i zapisa u `moje-rute-brain` je **hrvatski**, uz apsolutne datume (`YYYY-MM-DD`).

3. **Na kraju svake sesije:**
   - Ako ima nalaza za implementaciju, upiši jasan handoff u `../moje-rute-brain/inbox/to-AG-DEV.md` (format: `OD`, `DATUM`, `BRANCH/PR`, `ŠTO TREBA`, `RIZICI`).
   - Ako treba odluka, odobrenje ili intervencija oko tajni/OAutha/mergea, upiši u `../moje-rute-brain/inbox/to-USR-PM.md`.
   - Zapiši kratki checkpoint (max 15–20 linija) u `../moje-rute-brain/checkpoints/YYYY-MM-DD_<tema>.md` i po potrebi ažuriraj `STATE.md`.
   - Svaki commit u `moje-rute-brain` mora početi s `[CC-SEC]` ili `[CC-DES]`.
   - Status testova i deploya piši samo ako si ih stvarno izvršio i vidio izlaz.
