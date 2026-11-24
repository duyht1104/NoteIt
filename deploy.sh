#!/usr/bin/env bash
# Build and (re)start Klout Notes + the Cloudflare tunnel. Safe to re-run: the data volume is untouched.
set -euo pipefail
cd "$(dirname "$0")"

[[ -f .env ]] || { echo "error: .env not found — copy .env.example to .env and fill it in" >&2; exit 1; }

get() { grep -E "^$1=" .env | tail -n1 | cut -d= -f2- || true; }

URL="$(get PUBLIC_URL)"
URL="${URL%/}"

if [[ -z "$(get APP_SECRET)" ]]; then
  secret="$(openssl rand -hex 32)"
  if grep -qE '^APP_SECRET=' .env; then
    sed -i.bak "s/^APP_SECRET=.*/APP_SECRET=${secret}/" .env && rm -f .env.bak
  else
    echo "APP_SECRET=${secret}" >> .env
  fi
  echo "generated APP_SECRET in .env"
fi

if [[ -z "$(get APP_TOTP_SECRET)" ]]; then
  totp="$(openssl rand 20 | base32 | tr -d '=\n')"
  if grep -qE '^APP_TOTP_SECRET=' .env; then
    sed -i.bak "s/^APP_TOTP_SECRET=.*/APP_TOTP_SECRET=${totp}/" .env && rm -f .env.bak
  else
    echo "APP_TOTP_SECRET=${totp}" >> .env
  fi
  echo "generated APP_TOTP_SECRET in .env: add it to your authenticator app before signing in"
  echo "  otpauth://totp/Klout%20Notes?secret=${totp}&issuer=Klout%20Notes"
fi

missing=()
for k in APP_USERNAME APP_PASSWORD APP_SECRET APP_TOTP_SECRET CF_TUNNEL_TOKEN; do
  [[ -n "$(get "$k")" ]] || missing+=("$k")
done
if (( ${#missing[@]} )); then
  echo "error: missing in .env: ${missing[*]}" >&2
  exit 1
fi

export GIT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo dev)"
docker compose build --pull
docker compose up -d

echo -n "waiting for app to become healthy"
cid="$(docker compose ps -q app)"
for _ in $(seq 1 60); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo unknown)"
  [[ "$status" == healthy ]] && break
  echo -n "."; sleep 2
done
echo
[[ "$status" == healthy ]] || { echo "error: app is $status"; docker compose logs --tail=50 app; exit 1; }

if [[ -z "$URL" ]]; then
  echo "app is healthy (set PUBLIC_URL in .env to also check it through the tunnel)"
  exit 0
fi
echo -n "checking ${URL}/healthz through the tunnel"
for _ in $(seq 1 30); do
  if curl -fsS "${URL}/healthz" >/dev/null 2>&1; then echo; break; fi
  echo -n "."; sleep 2
done
curl -fsS "${URL}/healthz" && echo

echo "Klout Notes is up: ${URL}"
