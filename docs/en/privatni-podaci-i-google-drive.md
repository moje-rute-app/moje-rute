# Privacy & Google Drive

**My Routes** is designed with **local-first privacy**: in the browser/cloud mode, there is no backend server that receives or stores your GPS tracks.

## 1. Local Storage (`IndexedDB`)
- Imported `.gpx`, `.fit`, `.tcx`, `.kml`, `.kmz`, `.json`, and `.zip` files are parsed directly in your browser and saved to `IndexedDB` (`moje_rute_local_db`).
- **Auto-detection & safety:** GPX `<type>` tags (`road_biking`, `gravel`, `mountain_biking`, `hiking`, etc.) are detected per file even inside `.zip` archives. GPX files without timestamps default to *Hiking* and allow entering an optional date.

## 2. Privacy Zones & Work (Commute) Places
- Click **Privacy zones & Work** in the *Route Database* card to define circular zones around your home or office (default radius `300 m`; use **Use map center** to pick coordinates effortlessly).
- **Automatic trimming:** new imports have points inside your privacy zones stripped from the start and end before saving. Routes completely inside a zone retain their distance/elevation stats with an empty map trace (`p: ""`).
- **Retroactive trimming:** click **Apply privacy zones** to trim already-saved routes in `IndexedDB` and sync the trimmed versions to Google Drive.
- **Work places:** any location marked as *Work / Commute* automatically acts as a privacy zone **and** tags rides starting/ending there as commute rides.

## 3. Google Drive `appDataFolder` Sync (Optional)
- Signing in with Google uses the narrow `drive.appdata` OAuth scope — the app can only read and write its own hidden `moje_rute_vault_v1.json` file and **cannot see any other files on your Google Drive**.
- OAuth access tokens are kept **only in memory** (never in `localStorage`).
- **Account-bound isolation:** local routes from one Google account are never silently merged into another without explicit confirmation. Deletions use tombstones so deleted routes stay deleted across devices.
- You can wipe all app data from your Google Drive at any time via **Delete all routes from Google Drive**.
