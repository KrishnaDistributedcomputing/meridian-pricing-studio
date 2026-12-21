#!/usr/bin/env bash
# Isolated deployment host only. See docs/azure-deployment.md for credentials,
# egress approval, the staged cutover for existing sites and GitHub prerequisites.
set -euo pipefail
set +x
umask 077
cd "$(dirname "$0")/../.."

NAME=meridian-pricing
LOCATION=canadacentral
DB_LOCATION=""
RG=""
GITHUB=0
OIDC_FORMAT=""
TRANSITION=0
EGRESS=()
while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME=$2; shift 2 ;;
    --location) LOCATION=$2; shift 2 ;;
    --db-location) DB_LOCATION=$2; shift 2 ;;
    --resource-group) RG=$2; shift 2 ;;
    --postgres-ip) EGRESS+=("$2"); shift 2 ;;
    --github) GITHUB=1; shift ;;
    --oidc-subject) OIDC_FORMAT=$2; shift 2 ;;
    --stage-legacy-trust) TRANSITION=1; shift ;;
    *) echo "Unknown option" >&2; exit 2 ;;
  esac
done
RG=${RG:-rg-$NAME}
DB_LOCATION=${DB_LOCATION:-$LOCATION}
[[ "$NAME" =~ ^[a-z][a-z0-9-]{2,23}$ ]] || { echo "Invalid deployment name." >&2; exit 2; }
# Never infer the administrator password from App Service or rotate it on reruns.
: "${MERIDIAN_DB_ADMIN_PASSWORD:?Load the database administrator credential from the deployment vault.}"
: "${MERIDIAN_DB_RUNTIME_PASSWORD:?Load the separate runtime credential from the deployment vault.}"
[[ -z "${PRICING_DATABASE_URL:-}" ]] || { echo "Use a dedicated deployment process for split pricing databases." >&2; exit 2; }
node --input-type=module - "${EGRESS[@]}" <<'JS'
import { isIPv4 } from 'node:net';
const ips = process.argv.slice(2);
if (!ips.length || ips.length > 100 || new Set(ips).size !== ips.length ||
    ips.some(ip => !isIPv4(ip) || ip.startsWith("0.") || ip === "255.255.255.255")) {
  console.error("Supply approved, distinct --postgres-ip IPv4 addresses for app and runner.");
  process.exit(2);
}
if (process.env.MERIDIAN_DB_RUNTIME_PASSWORD.length < 24 ||
    process.env.MERIDIAN_DB_RUNTIME_PASSWORD === process.env.MERIDIAN_DB_ADMIN_PASSWORD) {
  console.error("Use distinct credentials with a runtime password of at least 24 characters.");
  process.exit(2);
}
JS
az account show --query "{subscription:name, id:id}" -o table
group_exists=$(az group exists -n "$RG")
if [ "$group_exists" = false ]; then az group create -n "$RG" -l "$LOCATION" -o none; fi
existing=$(az webapp list -g "$RG" --query "[?starts_with(name, '$NAME-')].name" -o tsv)
if [ -n "$existing" ]; then
  [[ "$existing" =~ ^${NAME}-[a-z0-9]{6}$ ]] || { echo "Ambiguous site selection." >&2; exit 1; }
  setting() { az webapp config appsettings list -g "$RG" -n "$existing" --query "[?name=='$1'].value | [0]" -o tsv; }
  mode=$(setting MERIDIAN_SCHEMA_MODE)
  [ "$mode" = external ] || { echo "Existing site detected. Complete the isolated database cutover in docs/azure-deployment.md first." >&2; exit 1; }
  ACCESS_SECRET=$(setting MERIDIAN_ACCESS_SECRET)
  CRON_SECRET=$(setting CRON_SECRET)
  [[ -n "$ACCESS_SECRET" && -n "$CRON_SECRET" ]] || { echo "Missing existing site credentials." >&2; exit 1; }
else
  random_secret() { node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"; }
  ACCESS_SECRET=$(random_secret)
  CRON_SECRET=$(random_secret)
fi

# Secure parameters never appear in the process argument list or package.
params=$(mktemp)
trap 'rm -f "$params"' EXIT
ACCESS_SECRET="$ACCESS_SECRET" CRON_SECRET="$CRON_SECRET" node - "${EGRESS[@]}" >"$params" <<'JS'
const values = { dbAdminPassword: process.env.MERIDIAN_DB_ADMIN_PASSWORD,
  dbRuntimePassword: process.env.MERIDIAN_DB_RUNTIME_PASSWORD, accessSecret: process.env.ACCESS_SECRET,
  cronSecret: process.env.CRON_SECRET, postgresEgress: process.argv.slice(2) };
console.log(JSON.stringify({ parameters: Object.fromEntries(Object.entries(values).map(([k,value]) => [k, {value}])) }));
JS
echo "Provisioning App Service and PostgreSQL in $RG."
outputs=$(az deployment group create -g "$RG" -n meridian -f infra/azure/main.bicep \
  -p "@$params" name="$NAME" location="$LOCATION" dbLocation="$DB_LOCATION" \
  --query properties.outputs -o json)
rm -f "$params"
output() { node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8'))[process.argv[1]].value)" "$1" <<<"$outputs"; }
SITE=$(output siteName)
URL=$(output url)
DB_HOST=$(output dbHost)
addresses=$(az webapp show -g "$RG" -n "$SITE" --query outboundIpAddresses -o tsv)
rules=$(az postgres flexible-server firewall-rule list -g "$RG" --server-name "${DB_HOST%%.*}" -o json)
RULES="$rules" ADDRESSES="$addresses" node - "${EGRESS[@]}" <<'JS'
const ips = process.argv.slice(2);
const app = process.env.ADDRESSES.split(",").map(ip => ip.trim());
const actual = JSON.parse(process.env.RULES);
if (actual.some(rule => rule.startIpAddress !== rule.endIpAddress || !ips.includes(rule.startIpAddress)) ||
    ips.some(ip => !actual.some(rule => rule.startIpAddress === ip))) {
  console.error("Firewall inventory differs from the approved addresses. Review existing rules before deployment.");
  process.exit(1);
}
if (app.some(ip => !ips.includes(ip))) {
  console.error("Review the App Service outboundIpAddresses and resubmit the full approved list with --postgres-ip. No package deployed.");
  process.exit(1);
}
JS

infra/azure/package.sh
node infra/azure/migrate.mjs "$DB_HOST"
unset MERIDIAN_DB_ADMIN_PASSWORD MERIDIAN_DB_RUNTIME_PASSWORD
az webapp deploy -g "$RG" -n "$SITE" --src-path .azure-dist/meridian.zip --type zip -o none
for i in $(seq 1 30); do
  if curl --max-time 12 -fsS -o /dev/null "$URL/api/health"; then break; fi
  if [ "$i" = 30 ]; then echo "Health check failed." >&2; exit 1; fi
  sleep 10
done
if [ "$GITHUB" = 1 ]; then
  CRON_SECRET="$CRON_SECRET" node infra/azure/github.mjs "$NAME" "$RG" "$SITE" "$URL" "$OIDC_FORMAT" "$TRANSITION"
fi
echo "Meridian deployed at $URL"
