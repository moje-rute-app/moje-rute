# Architecture & Development

## Repository Structure

```text
├── www/
│   ├── index.html             # PWA shell, styles, strict CSP
│   ├── app.js                 # Frontend logic, 2D Canvas, 3D Cube/Flyover, parsers, i18n, units
│   ├── cloud-account.js       # Google Identity Services & Drive appDataFolder vault sync
│   ├── sw.js                  # Service Worker (network-first for app/primjeri.zip, tile cache)
│   ├── manifest.webmanifest   # PWA manifest (start_url: ./?app=1)
│   ├── primjeri.zip           # 3-route sample GPX pack
│   └── tracks_data.demo.js    # 12 demo activities + 2 planned routes
├── api_server.py              # Python stdlib ThreadingHTTPServer (port 8089, /api/* only)
├── sync_garmin_map.py         # Garmin Connect sync, GPX/TCX/KML/FIT parsers, privacy zones
├── deploy/                    # Docker nginx, systemd units, Caddy example, preflight.sh
├── site/                      # Static landing page + demo screenshots
├── docs/                      # MkDocs Material documentation (HR + EN)
└── tests/                     # Python unittest & Node.js frontend test suite
```

## Running Tests

```bash
python3 -m py_compile api_server.py sync_garmin_map.py
python3 -m unittest discover -s tests -v
node --test tests/test_frontend.mjs
```

## Security Model
- **Strict CSP & SRI:** external CDN libraries (Leaflet, MapLibre, Three.js) are pinned with Subresource Integrity hashes; `script-src` has no `unsafe-inline`.
- **Fail-closed API:** `api_server.py` refuses to start with empty, short (`<32` chars), or default tokens, validates `Host` allowlists against DNS rebinding, and runs as non-root (`10001`).
- **XML / ZIP hardening:** uses `defusedxml`, blocks `DOCTYPE`/`ENTITY`, and enforces decompression size limits.
