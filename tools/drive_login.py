"""Jednokratna Google prijava (Desktop klijent, scope drive.appdata) za CT 108 Garmin most.

Pokretanje na Windowsu:  python drive_login.py <client_secret_XXX.json> <izlaz_token.json>
Otvara browser, slusa samo na 127.0.0.1, koristi PKCE + state. Ne ispisuje tajne.
Na kraju provjeri da token vidi isti appDataFolder kao web app (moje_rute_vault_v1.json).
"""
import base64, hashlib, http.server, json, os, secrets, sys, threading, urllib.parse, urllib.request, webbrowser

SCOPE = "https://www.googleapis.com/auth/drive.appdata"

def main():
    if len(sys.argv) != 3:
        sys.exit("Uporaba: python drive_login.py <client_secret.json> <izlaz_token.json>")
    with open(sys.argv[1], encoding="utf-8") as f:
        c = json.load(f)["installed"]
    cid, csec = c["client_id"], c["client_secret"]
    verifier = base64.urlsafe_b64encode(secrets.token_bytes(48)).rstrip(b"=").decode()
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    state = secrets.token_urlsafe(24)
    result = {}

    class H(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("state", [""])[0] != state:
                self.send_response(400); self.end_headers(); self.wfile.write(b"Neispravan state."); return
            result["code"] = q.get("code", [""])[0]
            result["error"] = q.get("error", [""])[0]
            self.send_response(200); self.send_header("Content-Type", "text/plain; charset=utf-8"); self.end_headers()
            self.wfile.write("Gotovo, mozes zatvoriti ovaj tab.".encode())
            threading.Thread(target=srv.shutdown, daemon=True).start()
        def log_message(self, *a):
            pass

    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    redirect = f"http://127.0.0.1:{srv.server_port}"
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": cid, "redirect_uri": redirect, "response_type": "code", "scope": SCOPE,
        "access_type": "offline", "prompt": "consent", "state": state,
        "code_challenge": challenge, "code_challenge_method": "S256"})
    print("Otvaram browser za Google prijavu...")
    webbrowser.open(url)
    srv.serve_forever()
    if not result.get("code"):
        sys.exit(f"Prijava nije uspjela: {result.get('error') or 'nema koda'}")

    body = urllib.parse.urlencode({"code": result["code"], "client_id": cid, "client_secret": csec,
                                   "redirect_uri": redirect, "grant_type": "authorization_code",
                                   "code_verifier": verifier}).encode()
    tok = json.load(urllib.request.urlopen("https://oauth2.googleapis.com/token", data=body, timeout=30))
    if "refresh_token" not in tok or tok.get("scope") != SCOPE:
        sys.exit(f"Neocekivan odgovor (scope={tok.get('scope')}, refresh_token={'da' if 'refresh_token' in tok else 'ne'})")

    req = urllib.request.Request(
        "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(name,size)&pageSize=100",
        headers={"Authorization": "Bearer " + tok["access_token"]})
    files = json.load(urllib.request.urlopen(req, timeout=30)).get("files", [])
    names = sorted(f["name"] for f in files)
    print(f"appDataFolder: {len(files)} datoteka: {names}")
    print("Vault web aplikacije vidljiv:", "DA" if "moje_rute_vault_v1.json" in names else "NE")

    out = {"client_id": cid, "client_secret": csec, "refresh_token": tok["refresh_token"], "scope": SCOPE}
    fd = os.open(sys.argv[2], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(out, f)
    print(f"Token spremljen u {sys.argv[2]} (bez ispisa sadrzaja).")

if __name__ == "__main__":
    main()
