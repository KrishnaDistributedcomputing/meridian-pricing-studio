#!/usr/bin/env bash
# Builds the self-contained Azure package: .azure-dist/meridian.zip
# External mode verifies migration ledgers using the restricted runtime login.
set -euo pipefail
umask 022
cd "$(dirname "$0")/../.."

# Build scripts and package lifecycle hooks must never inherit deployment credentials.
unset MERIDIAN_DB_ADMIN_PASSWORD MERIDIAN_DB_RUNTIME_PASSWORD DATABASE_URL DATABASE_URL_UNPOOLED PRICING_DATABASE_URL MERIDIAN_ACCESS_SECRET CRON_SECRET
# Cloud Shell may set development. Let npm install build dependencies and Next select production.
unset NODE_ENV
revision=$(git rev-parse --verify HEAD)
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 1
npm ci
NEXT_OUTPUT=standalone npx next build

out=.azure-dist/app
rm -rf .azure-dist && mkdir -p "$out"
cp -R .next/standalone/. "$out/"
# Public rates only, generated before the Azure login. Missing rates retain the usual live lookup.
timeout 360 node scripts/prepare-retail.mjs || echo "Retail warm-up incomplete. Live pricing remains enabled."
[ ! -d .retail-cache ] || cp -R .retail-cache "$out/.retail-cache"
rm -f "$out/.env" "$out"/.env.*
mkdir -p "$out/.next" && cp -R .next/static "$out/.next/static"
[ -d public ] && cp -R public "$out/public"
mkdir -p "$out/scripts"
rm -f "$out/scripts/migrate.mjs"
rm -rf "$out/infra/azure"
cp infra/azure/check-schema.mjs infra/azure/check-runtime.sql infra/azure/runtime-config.mjs "$out/scripts/"
for dir in migrations db; do [ -d "$dir" ] && mkdir -p "$out/$dir" && cp -R "$dir/." "$out/$dir/"; done
# check-schema.mjs needs pg; standalone tracing normally includes it, this makes sure.
[ -d "$out/node_modules/pg" ] || { mkdir -p "$out/node_modules" && cp -R node_modules/pg* node_modules/postgres-* node_modules/split2 node_modules/xtend "$out/node_modules/" 2>/dev/null || true; }
printf '%s\n' "$revision" > "$out/meridian.revision"
cat > "$out/start.sh" <<'SH'
#!/bin/sh
set -e
cd "$(dirname "$0")"
[ "${MERIDIAN_SCHEMA_MODE:-}" = external ] || { echo "External migrations required." >&2; exit 1; }
case "${DATABASE_URL:-}" in
  postgres://meridian_runtime:*|postgresql://meridian_runtime:*) node scripts/check-schema.mjs ;;
  *) echo "Restricted PostgreSQL login required." >&2; exit 1 ;;
esac
export MERIDIAN_PACKAGE_REVISION="$(cat meridian.revision)"
exec node server.js
SH
(cd "$out" && zip -qr ../meridian.zip .)
echo "Package: .azure-dist/meridian.zip ($(du -h .azure-dist/meridian.zip | cut -f1))"
