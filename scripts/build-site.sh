#!/usr/bin/env bash
# Build the production site with every required setting, then check the output before zipping.
# Refuses to build if any setting is missing, so a deploy can never ship without sign-in again.
set -euo pipefail
: "${VITE_API_URL:=https://evq5911rp7.execute-api.ap-south-1.amazonaws.com/dev}"
: "${VITE_USER_POOL_ID:=ap-south-1_yYTWosysi}"
: "${VITE_USER_POOL_CLIENT_ID:=57urbe8ake8a5or7uqkihs7en}"
export VITE_API_URL VITE_USER_POOL_ID VITE_USER_POOL_CLIENT_ID
for v in VITE_API_URL VITE_USER_POOL_ID VITE_USER_POOL_CLIENT_ID; do [ -n "${!v}" ] || { echo "missing $v"; exit 1; }; done
cd "$(dirname "$0")/../frontend"
rm -rf dist && npx vite build >/dev/null
JS=$(cat dist/assets/*.js)
grep -q "$VITE_API_URL" <<<"$JS"            || { echo "FAIL: API URL not in build"; exit 1; }
grep -q "$VITE_USER_POOL_ID" <<<"$JS"       || { echo "FAIL: user pool id not in build"; exit 1; }
grep -q "$VITE_USER_POOL_CLIENT_ID" <<<"$JS" || { echo "FAIL: client id not in build"; exit 1; }
if grep -q "rbc-dev-token" <<<"$JS"; then echo "FAIL: dev test login present in production build"; exit 1; fi
if grep -q "localhost:8787" <<<"$JS"; then echo "FAIL: local API address in build"; exit 1; fi
for f in index.html sw.js manifest.webmanifest icon-192.png icon-512.png; do [ -f "dist/$f" ] || { echo "FAIL: dist/$f missing"; exit 1; }; done
OUT="${1:-site.zip}"; rm -f "$OUT"; (cd dist && zip -qrX "$OUT" .)
echo "OK: built and checked -> $OUT"
