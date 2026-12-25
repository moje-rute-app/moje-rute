---
description: "For the My Routes project owner: setting up the Google OAuth client with the drive.appdata scope, the consent screen and maintaining cloud sign-in."
---

# Maintenance: Google Sign-In for Cloud Users

This page is for the **project owner**, not end users. End users never see Google Cloud Console or a Client ID: they simply click **Sign in with Google**.

## How It Works

* The app is static (there is no central backend server). Sign-in uses Google Identity Services (GIS) *token flow* directly in the browser.
* The only scope is `https://www.googleapis.com/auth/drive.appdata`: the app can see only its own hidden folder on the user's Drive.
* The access token lives **only in page memory**. It is never stored in `localStorage`, `sessionStorage`, IndexedDB, cookies, or the URL. When it expires, the app silently requests a new one; if that fails, the user sees **Sign in again**.
* Local routes are bound to the Google account (`permissionId` from Drive `about`). Routes from another account are never merged without confirmation.
* **The Client ID is not a secret** and is embedded in the build. **A client secret is not used** and must never exist in the repository or GitHub secrets.

## One-Time Setup (Owner)

1. **Owner Google account.** Project owner account, with 2FA enabled.
2. **GCP project** `moje-rute-prod`. Under *APIs & Services → Library*, enable only **Google Drive API**.
3. **OAuth consent screen** (*Google Auth Platform → Branding / Audience*):
    * User type: **External**
    * app name and support email
    * Privacy/Terms URL and logo are **not required** for `drive.appdata`. Without them, brand verification is skipped, so Google displays the app domain instead of "Moje Rute" on the consent screen. Sign-in still works normally.
    * If you want the name and logo on the consent screen later: the Privacy URL can point to the *Privacy & Google Drive* documentation page, and the domain must be verified in Google Search Console.
4. **Data access (scopes):** add only `.../auth/drive.appdata`. This is a *non-sensitive* scope, so brand verification is sufficient without a security assessment (CASA). Do not add `drive`, `drive.file`, `openid`, `email`, or `profile`.
5. **Clients → Create client → Web application**:
    * **Authorized JavaScript origins**: only the production app origin, e.g. `https://app.<domain>`. No `localhost`, no `github.io` if the app uses a custom domain.
    * **Authorized redirect URIs**: empty (the token flow does not use them).
6. **Separate Dev client:** a second GCP project (e.g. `moje-rute-dev`) in *Testing* mode, origin `http://localhost:8000`, your address as *Test user*. Never mix dev and prod Client IDs.
7. **Publish app → In production.** Without this (Testing mode), only manually added test users (up to 100) can sign in. Brand verification is optional (see step 3).

## Build Embedding

1. GitHub repo → *Settings → Secrets and variables → Actions → **Variables*** → `GOOGLE_CLIENT_ID` = production Client ID. Variable, not a secret, because it is public.
2. Workflow `pages.yml` validates the format and generates `cloud-config.js` alongside the app:

    ```js
    window.MOJE_RUTE_CLOUD_CONFIG = { googleClientId: "…apps.googleusercontent.com" };
    ```

3. Only `www/cloud-config.example.js` is in the repository. The real `www/cloud-config.js` is in `.gitignore`.
4. Without the variable, the app still works as before: users can enter their own ID under **Advanced: custom Google Client ID** (forks and self-hosted).

**Self-hosted** deployments do not include `cloud-config.js` and use Basic Auth + API token instead. There is no Google sign-in in front of self-hosted instances.

## Analytics

There are no third-party analytics in the app: the Cloudflare Web Analytics beacon stays strictly on the landing page and documentation. On `mojerute.app` the app sends its own aggregate counters without user identifiers (listed in `PRIVACY.md`), and the report comes from `tools/cf_metrics_report.py`.

## Local Development

```bash
cp www/tracks_data.example.js www/tracks_data.js
cp www/cloud-config.example.js www/cloud-config.js   # enter DEV Client ID
python3 -m http.server 8000 -d www
```

`www/cloud-config.js` is never committed.

## Tests

* `node --test tests/test_frontend.mjs`: Client ID format, account binding, in-memory token only, revoke, Drive vault validation, CSP.
* `tests/e2e_cloud_login.mjs` (Playwright, mocked Google and Drive): sign-in, sign-out, switching accounts, routes without sign-in, deleting from Drive, self-hosted without `cloud-config.js`. Instructions are at the top of the file.

## When Something Goes Wrong

* **Leaked Client ID** is not an incident (it is public). Abuse is restricted by *Authorized JavaScript origins*.
* **Compromised owner account:** immediately delete the OAuth client in GCP (all sign-ins stop), change password and 2FA, create a new client, and update `GOOGLE_CLIENT_ID`.
* **User wants to delete everything:** click **Delete all routes from Google Drive** in the app, then revoke access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
