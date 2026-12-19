#!/usr/bin/env bash
# Builds the self-contained Azure package: .azure-dist/meridian.zip
# The package runs database migrations on start, then the Next.js server.
set -euo pipefail
cd "$(dirname "$0")/../.."

npm ci
NEXT_OUTPUT=standalone npx next build

out=.azure-dist/app
rm -rf .azure-dist && mkdir -p "$out"
cp -R .next/standalone/. "$out/"
mkdir -p "$out/.next" && cp -R .next/static "$out/.next/static"
[ -d public ] && cp -R public "$out/public"
mkdir -p "$out/scripts" && cp scripts/migrate.mjs "$out/scripts/"
for dir in migrations db; do [ -d "$dir" ] && mkdir -p "$out/$dir" && cp -R "$dir/." "$out/$dir/"; done
# migrate.mjs needs pg; standalone tracing normally includes it, this makes sure.
[ -d "$out/node_modules/pg" ] || { mkdir -p "$out/node_modules" && cp -R node_modules/pg* node_modules/postgres-* node_modules/split2 node_modules/xtend "$out/node_modules/" 2>/dev/null || true; }
cat > "$out/start.sh" <<'SH'
#!/bin/sh
set -e
cd "$(dirname "$0")"
node scripts/migrate.mjs
exec node server.js
SH
(cd "$out" && zip -qr ../meridian.zip .)
echo "Package: .azure-dist/meridian.zip ($(du -h .azure-dist/meridian.zip | cut -f1))"
