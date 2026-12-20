#!/usr/bin/env bash
# One-time setup and first deploy of Meridian to Azure. Needs: az CLI signed in (az login), node 22, zip.
# Optional: gh CLI signed in, to wire up the GitHub deploy workflow (pass --github).
#
#   infra/azure/provision.sh [--name meridian-pricing] [--location canadacentral] [--db-location canadacentral] [--resource-group rg-meridian] [--github]
#
# Re-running is safe: existing resources are updated in place and existing secrets are kept.
set -euo pipefail
cd "$(dirname "$0")/../.."

NAME=meridian-pricing
LOCATION=canadacentral
DB_LOCATION=""
RG=""
GITHUB=0
while [ $# -gt 0 ]; do
  case "$1" in
    --name) NAME=$2; shift 2 ;;
    --location) LOCATION=$2; shift 2 ;;
    --db-location) DB_LOCATION=$2; shift 2 ;;
    --resource-group) RG=$2; shift 2 ;;
    --github) GITHUB=1; shift ;;
    *) echo "Unknown option $1" >&2; exit 2 ;;
  esac
done
RG=${RG:-rg-$NAME}
rand() { node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"; }

az account show --query "{subscription:name, id:id}" -o table
DB_LOCATION=${DB_LOCATION:-$LOCATION}
# Reuse an existing group as it is (its own region and tags); create it only when missing.
[ "$(az group exists -n "$RG")" = true ] || az group create -n "$RG" -l "$LOCATION" -o none

# Keep secrets stable across re-runs: reuse what the site already has.
existing_site=$(az webapp list -g "$RG" --query "[0].name" -o tsv 2>/dev/null || true)
setting() { [ -n "$existing_site" ] && az webapp config appsettings list -g "$RG" -n "$existing_site" --query "[?name=='$1'].value | [0]" -o tsv 2>/dev/null || true; }
ACCESS_SECRET=$(setting MERIDIAN_ACCESS_SECRET); ACCESS_SECRET=${ACCESS_SECRET:-$(rand)}
CRON_SECRET=$(setting CRON_SECRET); CRON_SECRET=${CRON_SECRET:-$(rand)}
DB_URL=$(setting DATABASE_URL)
if [ -n "$DB_URL" ]; then
  DB_PASSWORD=$(node -e "console.log(decodeURIComponent(new URL(process.argv[1]).password))" "$DB_URL")
else
  DB_PASSWORD="Mp$(rand)9"
fi

echo "Provisioning App Service and Postgres in $RG ($LOCATION). Postgres takes about 5-10 minutes the first time."
outputs=$(az deployment group create -g "$RG" -n meridian \
  -f infra/azure/main.bicep \
  -p name="$NAME" location="$LOCATION" dbLocation="$DB_LOCATION" dbAdminPassword="$DB_PASSWORD" accessSecret="$ACCESS_SECRET" cronSecret="$CRON_SECRET" \
  --query properties.outputs -o json)
SITE=$(echo "$outputs" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).siteName.value))")
URL=$(echo "$outputs" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).url.value))")

infra/azure/package.sh
az webapp deploy -g "$RG" -n "$SITE" --src-path .azure-dist/meridian.zip --type zip -o none

echo "Waiting for $URL to answer..."
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$URL/" || true)
  [ "$code" = "200" ] && break
  sleep 10
done
echo "HTTP $code from $URL"

if [ "$GITHUB" = 1 ]; then
  repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
  sub=$(az account show --query id -o tsv); tenant=$(az account show --query tenantId -o tsv)
  app_id=$(az ad app list --display-name "github-$NAME" --query "[0].appId" -o tsv)
  [ -n "$app_id" ] || app_id=$(az ad app create --display-name "github-$NAME" --query appId -o tsv)
  az ad sp show --id "$app_id" -o none 2>/dev/null || az ad sp create --id "$app_id" -o none
  # The deploy job runs in the "azure" environment. GitHub may send the subject with plain names or,
  # for repos using immutable-ID subjects, as owner@ownerId/repo@repoId; register both.
  owner_id=$(gh api "repos/$repo" --jq .owner.id); repo_id=$(gh api "repos/$repo" --jq .id)
  fed() { az ad app federated-credential create --id "$app_id" --parameters "{\"name\":\"$1\",\"issuer\":\"https://token.actions.githubusercontent.com\",\"subject\":\"$2\",\"audiences\":[\"api://AzureADTokenExchange\"]}" -o none 2>/dev/null || true; }
  fed main "repo:$repo:ref:refs/heads/main"
  fed env-azure "repo:$repo:environment:azure"
  fed env-azure-ids "repo:${repo%%/*}@$owner_id/${repo#*/}@$repo_id:environment:azure"
  site_id=$(az webapp show -g "$RG" -n "$SITE" --query id -o tsv)
  az role assignment create --assignee "$app_id" --role "Website Contributor" --scope "$site_id" -o none 2>/dev/null || true
  gh secret set AZURE_DEPLOY_CLIENT_ID -b "$app_id"
  gh secret set AZURE_DEPLOY_TENANT_ID -b "$tenant"
  gh secret set AZURE_DEPLOY_SUBSCRIPTION_ID -b "$sub"
  gh secret set CRON_SECRET -b "$CRON_SECRET"
  gh variable set AZURE_WEBAPP_NAME -b "$SITE"
  gh variable set AZURE_APP_URL -b "$URL"
  echo "GitHub deploys from main are wired up for $repo."
fi

echo
echo "Meridian is live at: $URL"
echo "Sign in as 'admin' with MERIDIAN_ACCESS_SECRET (App Service > Configuration > Application settings)."
