#!/usr/bin/env bash
# Builds the self-contained Azure package: .azure-dist/meridian.zip
# External mode verifies migration ledgers using the restricted runtime login.
set -euo pipefail
umask 022
cd "$(dirname "$0")/../.."

# Build scripts and package lifecycle hooks must never inherit deployment credentials.
unset MERIDIAN_DB_ADMIN_PASSWORD MERIDIAN_DB_RUNTIME_PASSWORD DATABASE_URL DATABASE_URL_UNPOOLED PRICING_DATABASE_URL MERIDIAN_ACCESS_SECRET CRON_SECRET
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
mkdir -p "$out/scripts" && cp scripts/migrate.mjs infra/azure/check-schema.mjs infra/azure/check-runtime.sql "$out/scripts/"
for dir in migrations db; do [ -d "$dir" ] && mkdir -p "$out/$dir" && cp -R "$dir/." "$out/$dir/"; done
# migrate.mjs needs pg; standalone tracing normally includes it, this makes sure.
[ -d "$out/node_modules/pg" ] || { mkdir -p "$out/node_modules" && cp -R node_modules/pg* node_modules/postgres-* node_modules/split2 node_modules/xtend "$out/node_modules/" 2>/dev/null || true; }
cat > "$out/start.sh" <<'SH'
#!/bin/sh
set -e
cd "$(dirname "$0")"
case "${MERIDIAN_SCHEMA_MODE:-}" in
  external) node scripts/check-schema.mjs ;;
  "") # Legacy installations only, until their isolated database cutover.
    case "${DATABASE_URL:-}" in
      postgres://meridian_runtime:*|postgresql://meridian_runtime:*) node scripts/check-schema.mjs ;;
      postgres://*|postgresql://*)
        echo "Legacy database deployment. Schedule migration to the restricted runtime login." >&2
        node scripts/migrate.mjs ;;
      *) echo "Missing PostgreSQL configuration." >&2; exit 1 ;;
    esac ;;
  *) echo "Unknown database deployment mode" >&2; exit 1 ;;
esac
exec node server.js
SH
(cd "$out" && zip -qr ../meridian.zip .)
echo "Package: .azure-dist/meridian.zip ($(du -h .azure-dist/meridian.zip | cut -f1))"
