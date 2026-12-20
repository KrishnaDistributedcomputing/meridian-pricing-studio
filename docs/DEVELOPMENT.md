# Meridian Development Guide

Meridian is an Azure pricing studio built with Next.js 16 and PostgreSQL, powered by Microsoft’s Retail Prices API and Resource SKUs API.

---

## 1. Prerequisites and Local Setup

### System Prerequisites
- **Node.js**: Version 22 LTS (matches CI/CD and deployment environments)
- **npm**: Bundled with Node.js
- **Database**: PostgreSQL (optional locally; fallback is embedded `@electric-sql/pglite` in `.pglite`)
- **Optional CLI Tools**:
  - `az` (Azure CLI) – required for provisioning and token acquisition
  - `gh` (GitHub CLI) – required for setting repository secrets via provisioning script

### Local Installation
```bash
npm install
```

### Environment Variables
Set variables in your environment (e.g. process environment or deployment configs). Do not commit secrets.

| Variable | Description |
|---|---|
| `MERIDIAN_ACCESS_SECRET` | Required for admin access. Sets the password of the initial `admin` account. If unset and no accounts exist, sign-in remains locked. |
| `DATABASE_URL` | PostgreSQL connection string. When unset locally, Meridian defaults to an embedded `.pglite` instance. |
| `DATABASE_URL_UNPOOLED` | Optional unpooled connection string used in migrations/sync scripts if preferred over `DATABASE_URL`. |
| `PRICING_DATABASE_URL` | Optional PostgreSQL connection string dedicated to pricing context tables. If unset, defaults to `DATABASE_URL_UNPOOLED` or `DATABASE_URL`. |
| `APP_ORIGIN` | Public canonical base URL (e.g., `https://pricing.azuretools.wiki`). Used to construct password-reset links and shared quote links. |
| `CRON_SECRET` | Bearer token secret required to access cron API endpoints. |
| `SMTP_HOST` | Hostname for outgoing mail (optional; summary copies to clipboard if unset). |
| `SMTP_PORT` | Port for SMTP (default `587`, SSL on `465`). |
| `SMTP_USER` | SMTP username. |
| `SMTP_FROM` | `From:` email address header. |
| `SMTP_AUTH_SECRET` | SMTP password / authentication credential. |

### Running Locally
```bash
MERIDIAN_ACCESS_SECRET='your-local-secret' npm run dev
```

---

## 2. npm Scripts

Defined in `package.json`:

| Script | Command | Purpose |
|---|---|---|
| `npm run dev` | `next dev` | Starts the Next.js local development server. |
| `npm run build` | `next build && node scripts/migrate.mjs` | Builds the production bundle and executes database migrations. |
| `npm start` | `next start` | Runs the compiled Next.js production server. |
| `npm test` | `vitest run` | Runs unit and integration tests once via Vitest. |
| `npm run test:live` | `node scripts/live-prices.mjs` | Calls the public Azure Retail Prices API to verify live price availability. |
| `npm run typecheck` | `tsc --noEmit` | Runs the TypeScript compiler check without emitting output files. |

---

## 3. Testing

### Vitest Configuration (`vitest.config.ts`)
- **Environment**: Node (`environment: "node"`)
- **Pattern**: `src/**/*.test.ts`
- **Path Aliasing**:
  - `@/` maps to `src/`
  - `server-only` is aliased to `src/test/server-only-stub.ts` to allow testing server code without failing on non-RSC test runners.

### Test Locations and Scope
- Tests reside next to the modules they test across `src/` (e.g., `src/lib/pricing/engine.test.ts`, `src/lib/azure/*.test.ts`, `src/components/*.test.ts`, `src/app/api/*.test.ts`).
- Tests cover pricing calculation, reservation amortization, tiered cost models, sheet adjustments, API routing, and component logic.

### Live Price Testing (`scripts/live-prices.mjs`)
- Runs via `npm run test:live`.
- Queries `https://prices.azure.com/api/retail/prices` for:
  - `Standard_D4s_v5` in `canadacentral` (USD and CAD)
  - `Standard_D2s_v5` in `eastus` (USD and CAD)
- Validates that pay-as-you-go Linux consumption meters exist and return 1-year and 3-year savings plans.

---

## 4. Data Sync Scripts and Workflows

Sync scripts reside in `scripts/` and can either update static JSON snapshots in `src/` or save directly into PostgreSQL when `DATABASE_URL` (or `DATABASE_URL_UNPOOLED`) is configured.

### Scripts

| Script | Purpose | Output Targets |
|---|---|---|
| `scripts/migrate.mjs` | Runs SQL migrations using PostgreSQL advisory locks (`7272741` for app, `7272742` for pricing context). Discovers files in `migrations/`, `db/migrations/`, and `db/pricing-migrations/`. | App and pricing database tables (`schema_migrations`, `pricing_schema_migrations`). |
| `scripts/reference-db.mjs` | Helper module connecting via `pg` to save sync data to tables `ref_vm_skus`, `ref_regions`, `ref_zone_mappings`, and `ref_sync_runs`. | Tables: `ref_vm_skus`, `ref_regions`, `ref_zone_mappings`, `ref_sync_runs`. |
| `scripts/sync-vm-sku-list.mjs` | Scrapes all active `Standard_*` VM SKU names across all regions from Microsoft's public Retail Prices API (requires no credentials). | `src/lib/vm/azure-vm-skus.json` or `ref_vm_skus` in DB. |
| `scripts/sync-vm-skus.mjs` | Pulls VM SKU compute specs (vCPU, memory, disks, IOPS, etc.) and region/zone availability from Microsoft Compute Resource SKUs API (`Microsoft.Compute/skus`). Requires Azure Reader credentials or an existing bearer token. | `src/lib/vm/azure-sku-specs.json` and `src/lib/vm/azure-sku-regions.json`, or DB `ref_vm_skus`. |
| `scripts/sync-zones.mjs` | Queries subscription availability zone mappings from Azure Resource Manager (`/subscriptions/{id}/locations`). Requires subscription credentials. | `src/lib/azure/zones.json` or `ref_regions` and `ref_zone_mappings` in DB. |

### Azure Credentials for ARM Syncs
`sync-vm-skus.mjs` and `sync-zones.mjs` accept:
- `AZURE_SUBSCRIPTION_ID` + (`AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`)
- OR `AZURE_ACCESS_TOKEN`
- OR an existing pre-saved payload via `--from <file.json>`

### Set up the `meridian-vm-sync` service principal

The weekly `vm-skus.yml` workflow needs a service principal with the **Reader** role on one subscription. Until its four secrets exist, `src/lib/vm/azure-sku-specs.json` stays empty and every VM spec is derived from the size's name.

Prerequisites: the Azure CLI signed in (`az login`) and the GitHub CLI signed in (`gh auth login`). Check that `az account show` points at the subscription you want before running.

**PowerShell**

```powershell
$repo = "KrishnaDistributedcomputing/meridian-pricing-studio"
$sub  = az account show --query id -o tsv
$sp   = az ad sp create-for-rbac --name "meridian-vm-sync" --role Reader --scopes "/subscriptions/$sub" | ConvertFrom-Json

gh secret set AZURE_TENANT_ID       --repo $repo --body $sp.tenant
gh secret set AZURE_CLIENT_ID       --repo $repo --body $sp.appId
gh secret set AZURE_CLIENT_SECRET   --repo $repo --body $sp.password
gh secret set AZURE_SUBSCRIPTION_ID --repo $repo --body $sub

gh workflow run "Refresh VM sizes and availability zones from Microsoft" --repo $repo
```

**Bash**

```bash
repo="KrishnaDistributedcomputing/meridian-pricing-studio"
sub=$(az account show --query id -o tsv)
sp=$(az ad sp create-for-rbac --name "meridian-vm-sync" --role Reader --scopes "/subscriptions/$sub")

gh secret set AZURE_TENANT_ID       --repo "$repo" --body "$(jq -r .tenant   <<<"$sp")"
gh secret set AZURE_CLIENT_ID       --repo "$repo" --body "$(jq -r .appId    <<<"$sp")"
gh secret set AZURE_CLIENT_SECRET   --repo "$repo" --body "$(jq -r .password <<<"$sp")"
gh secret set AZURE_SUBSCRIPTION_ID --repo "$repo" --body "$sub"
unset sp

gh workflow run "Refresh VM sizes and availability zones from Microsoft" --repo "$repo"
```

Neither script prints the client secret. The workflow then opens a pull request with the refreshed `azure-sku-specs.json`, `azure-sku-regions.json` and `zones.json` (or, with a `DATABASE_URL` secret, writes straight to the database). It runs again every Monday at 06:17 UTC.

These Reader credentials are separate from the `AZURE_DEPLOY_*` secrets that `provision.sh --github` sets for deploying. To rotate the secret later: `az ad sp credential reset --id <appId>`, then set `AZURE_CLIENT_SECRET` again.

### GitHub Workflows

- `.github/workflows/vm-sku-list.yml`:
  - **Schedule**: Weekly on Tuesdays (`cron: "41 5 * * 2"`).
  - **Job**: Executes `scripts/sync-vm-sku-list.mjs`. If `DATABASE_URL` is set, writes to DB. Otherwise, detects changes against `src/lib/vm/azure-vm-skus.json` (ignoring `generatedAt`) and opens a pull request.
- `.github/workflows/vm-skus.yml`:
  - **Schedule**: Weekly on Mondays (`cron: "17 6 * * 1"`).
  - **Job**: Executes `scripts/sync-vm-skus.mjs` and `scripts/sync-zones.mjs` using Azure service principal credentials. If files changed and no DB is connected, opens a pull request.
- `.github/workflows/azure-cron.yml`:
  - **Schedule**: `cron: "23 4 * * *"` and `cron: "47 9 * * *"`.
  - **Job**: Invokes `CRON_SECRET`-authorized endpoints on Azure App Service (`/api/pricing-context/cron` and `/api/prices/refresh/cron`).
- `.github/workflows/azure-deploy.yml`:
  - **Trigger**: Push to `main`.
  - **Job**: Packages application with `infra/azure/package.sh`, authenticates to Azure via OIDC federated credentials, and deploys to Azure App Service via `azure/webapps-deploy@v3`.

---

## 5. Deployment

### Vercel Deployment
- Configuration file: `vercel.json`
- Defines daily scheduled cron jobs:
  - `"23 4 * * *"` -> `/api/pricing-context/cron`
  - `"47 9 * * *"` -> `/api/prices/refresh/cron`
- Falls back to `VERCEL_PROJECT_PRODUCTION_URL` when `APP_ORIGIN` is not defined.

### Azure Deployment (App Service + PostgreSQL)
Meridian provisions on Linux App Service (Node 22) with Azure Database for PostgreSQL Flexible Server.

#### Infrastructure as Code (`infra/azure/main.bicep`)
- **App Service**: Linux, Node 22 (`NODE|22-lts`), default SKU `B1` with `alwaysOn: true`, port `8080`.
- **Database**: Azure Database for PostgreSQL Flexible Server (`Standard_B1ms`, Burstable, version 16).
- **Firewall**: Configures `AllowAzureServices` (`0.0.0.0` rule) for App Service connectivity.
- **Start Command**: Runs `sh start.sh` inside the deployment container.

#### Packaging Script (`infra/azure/package.sh`)
1. Installs dependencies: `npm ci`
2. Generates standalone bundle: `NEXT_OUTPUT=standalone npx next build`
3. Assembles `.azure-dist/app`:
   - Copies `.next/standalone`
   - Copies static assets into `.next/static` and `public/`
   - Bundles database migrations from `migrations/` and `db/`
   - Copies `scripts/migrate.mjs` and required PostgreSQL client packages
   - Writes `start.sh`:
     ```sh
     #!/bin/sh
     set -e
     cd "$(dirname "$0")"
     node scripts/migrate.mjs
     exec node server.js
     ```
4. Produces `.azure-dist/meridian.zip`.

#### Provisioning Script (`infra/azure/provision.sh`)
Usage:
```bash
az login
infra/azure/provision.sh [--name meridian-pricing] [--location canadacentral] [--resource-group rg-meridian] [--github]
```
- Provisions the Bicep template.
- Generates or reuses `MERIDIAN_ACCESS_SECRET`, `CRON_SECRET`, and Postgres password.
- Executes `package.sh` and deploys the package using `az webapp deploy`.
- When passed `--github`, provisions an Entra ID application with federated GitHub Actions credentials, assigns `Website Contributor` on the App Service, and sets the GitHub repository secrets (`AZURE_DEPLOY_*`, `CRON_SECRET`) and variables (`AZURE_WEBAPP_NAME`, `AZURE_APP_URL`).

---

## 6. Codebase Conventions

- **Next.js Routing**:
  - `src/app/(marketing)`: Static/marketing pages (`about`, `contact`, `privacy`, `reset-password`).
  - `src/app/(studio)`: Main application views (`estimates`, `customers`, `sheets`, `settings`, `teams`, `capacity`, `overview`).
  - `src/app/(workspace)`: Catalog and comparison views (`catalog`, `compare`, `guide`, `vm/[sku]`).
  - `src/app/api/`: Route handlers and REST endpoints (e.g. `/api/pricing-context/cron`, `/api/prices/refresh/cron`).
- **Data & Migration Conventions**:
  - Sequential numeric prefix naming (`001_*.sql`, `002_*.sql`, etc.) under `migrations/`, `db/migrations/`, and `db/pricing-migrations/`.
  - Advisory locks ensure safe concurrency during bootstrap migrations.
- **Server vs Client Separation**:
  - Server-only modules use `import "server-only"`.
  - Test files mock or stub `server-only` using the alias to `src/test/server-only-stub.ts`.
- **Pure Functional Core**:
  - Calculation and translation algorithms (such as `collapseSkus`, `collectZones`, `vmSkuNames`, and pricing computations in `src/lib/pricing/engine.ts`) are structured as pure functions covered by unit tests.
