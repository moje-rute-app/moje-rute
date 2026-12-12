#!/usr/bin/env bash
set -uo pipefail

ROOT_DIR="${MOJE_RUTE_PREFLIGHT_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
ERRORS=0

fail() {
  echo "[GREŠKA] $1" >&2
  echo "  Popravak: $2" >&2
  ERRORS=$((ERRORS + 1))
}

_stat_perm() {
  stat -c '%a' "$1" 2>/dev/null || stat -f '%OLp' "$1" 2>/dev/null || echo ""
}

_stat_uid() {
  stat -c '%u' "$1" 2>/dev/null || stat -f '%u' "$1" 2>/dev/null || echo ""
}

_stat_gid() {
  stat -c '%g' "$1" 2>/dev/null || stat -f '%g' "$1" 2>/dev/null || echo ""
}

HTPASSWD_FILE="$ROOT_DIR/deploy/.htpasswd"
if [ -d "$HTPASSWD_FILE" ]; then
  fail \
    "deploy/.htpasswd je direktorij (vjerojatno ga je kreirao Docker jer datoteka nije postojala)." \
    "sudo rm -rf deploy/.htpasswd && htpasswd -B -c deploy/.htpasswd korisnik"
elif [ ! -f "$HTPASSWD_FILE" ] || [ ! -s "$HTPASSWD_FILE" ]; then
  fail \
    "deploy/.htpasswd nedostaje ili je prazan." \
    "htpasswd -B -c deploy/.htpasswd korisnik   # ili: docker run --rm httpd:2.4-alpine htpasswd -nbB korisnik 'jaka-lozinka' > deploy/.htpasswd"
fi

ENV_FILE="$ROOT_DIR/.env"
FIX_ENV_CMD="printf 'MOJE_RUTE_API_TOKEN=%s\n' \"\$(openssl rand -hex 32)\" > .env && chmod 600 .env"
if [ ! -f "$ENV_FILE" ]; then
  fail "Datoteka .env ne postoji (nedostaje MOJE_RUTE_API_TOKEN)." "$FIX_ENV_CMD"
else
  ENV_PERM="$(_stat_perm "$ENV_FILE")"
  if [ -n "$ENV_PERM" ] && [ "$ENV_PERM" != "600" ] && [ "$OS" != "Windows_NT" ]; then
    fail ".env ima dozvole $ENV_PERM umjesto 600." "chmod 600 .env"
  fi
  TOKEN_LINE="$(grep -E '^[[:space:]]*MOJE_RUTE_API_TOKEN=' "$ENV_FILE" | tail -n 1 || true)"
  TOKEN_VAL="${TOKEN_LINE#*=}"
  TOKEN_VAL="${TOKEN_VAL%\"}"
  TOKEN_VAL="${TOKEN_VAL#\"}"
  TOKEN_VAL="${TOKEN_VAL%\'}"
  TOKEN_VAL="${TOKEN_VAL#\'}"
  TOKEN_VAL="${TOKEN_VAL%%[[:space:]]*}"
  if [ "${#TOKEN_VAL}" -lt 32 ]; then
    fail "MOJE_RUTE_API_TOKEN u .env ima manje od 32 znaka." "$FIX_ENV_CMD"
  else
    case "$TOKEN_VAL" in
      promijeni-ovaj-token|tajni-token|jaki-nasumicni-token|change-me|changeme|default|secret|token|admin)
        fail "MOJE_RUTE_API_TOKEN koristi nesigurni zadani string." "$FIX_ENV_CMD"
        ;;
    esac
  fi
fi

FIX_DATA_CMD="mkdir -p data/www && sudo chown -R 10001:10001 data && sudo chown 10001:101 data/www && sudo chmod 751 data && sudo chmod 2750 data/www"
DATA_DIR="$ROOT_DIR/data"
WWW_DIR="$ROOT_DIR/data/www"

if [ ! -d "$DATA_DIR" ]; then
  fail "Mapa data/ ne postoji." "$FIX_DATA_CMD"
else
  DATA_UID="$(_stat_uid "$DATA_DIR")"
  if [ -n "$DATA_UID" ] && [ "$OS" != "Windows_NT" ] && [ "$DATA_UID" != "10001" ]; then
    fail "Mapa data/ ima uid=$DATA_UID umjesto 10001." "$FIX_DATA_CMD"
  fi
fi

if [ ! -d "$WWW_DIR" ]; then
  fail "Mapa data/www ne postoji." "$FIX_DATA_CMD"
else
  WWW_UID="$(_stat_uid "$WWW_DIR")"
  WWW_GID="$(_stat_gid "$WWW_DIR")"
  WWW_PERM="$(_stat_perm "$WWW_DIR")"
  if [ "$OS" != "Windows_NT" ]; then
    if [ "$WWW_UID" != "10001" ] || [ "$WWW_GID" != "101" ]; then
      fail "Mapa data/www ima vlasništvo ${WWW_UID:-?}:${WWW_GID:-?} umjesto 10001:101." "$FIX_DATA_CMD"
    elif [ ! -g "$WWW_DIR" ] && [ "${#WWW_PERM}" -lt 4 ]; then
      fail "Mapa data/www nema setgid bit (2750)." "$FIX_DATA_CMD"
    fi
  fi
fi

if [ "$ERRORS" -gt 0 ]; then
  echo "[PREFLIGHT] Pronađeno grešaka: $ERRORS. Pokreni gore navedene naredbe prije 'docker compose up --build -d'." >&2
  exit 1
fi

echo "[PREFLIGHT] OK: .htpasswd, .env i data/www su ispravno podešeni."
