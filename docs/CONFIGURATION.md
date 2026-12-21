# Meridian Configuration Reference

This document covers all environment variables read by Meridian across the application, background scripts, and infrastructure templates.

---

## Core & Runtime

| Name | Purpose | Required / Optional | Default | Referenced In |
| --- | --- | --- | --- | --- |
| `APP_ORIGIN` | Canonical public base URL (e.g., `https://pricing.azuretools.wiki`). Used to construct password reset links and shared document URLs. | Optional | `""` (falls back to `VERCEL_PROJECT_PRODUCTION_URL` or localhost in development) | `src/lib/origin.ts`, `src/lib/oauth-flow.ts`, `src/lib/oauth-flow.test.ts` |
| `NODE_ENV` | Identifies the runtime environment. In non-production, embedded databases (`.pglite`, `.pglite-pricing`) are persisted to disk; in production, in-memory instances are used if external DB URLs are unset. Also affects origin verification. | Optional | `""` | `src/lib/db.ts`, `src/lib/pricing-context/db.ts`, `src/lib/origin.ts` |
| `NEXT_RUNTIME` | Next.js runtime identifier. Used to conditionally import Node-specific instrumentation when set to `"nodejs"`. | Optional | `undefined` | `src/instrumentation.ts` |
| `NEXT_PHASE` | Next.js build phase identifier. Checked alongside `npm_lifecycle_event` to bypass mandatory database checks during production build (`phase-production-build`). | Optional | `undefined` | `src/lib/db.ts` |
| `npm_lifecycle_event` | Node package manager lifecycle event name. Used to detect `npm run build` so build passes without an active DB connection. | Optional | `undefined` | `src/lib/db.ts` |

---

## Database

| Name | Purpose | Required / Optional | Default | Referenced In |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for the primary application database (users, sheets, customers, feedback, and schema migrations). | Required in production | `""` (falls back to local embedded `.pglite` in non-production) | `src/lib/db.ts`, `src/lib/pricing-context/db.ts`, `scripts/migrate.mjs`, `scripts/reference-db.mjs` |
| `DATABASE_URL_UNPOOLED` | Direct, unpooled PostgreSQL connection string used for running database migrations and reference table setup. | Optional | Falls back to `DATABASE_URL` | `scripts/migrate.mjs`, `scripts/reference-db.mjs` |
| `PRICING_DATABASE_URL` | Separate PostgreSQL connection string dedicated to Azure retail pricing context tables (e.g., in Azure Database for PostgreSQL). | Optional | Falls back to `DATABASE_URL` (or local `.pglite-pricing`) | `src/lib/pricing-context/db.ts`, `scripts/migrate.mjs` |
| `CURSOR_APP_ID` | Indicates deployment within a Cursor published environment. When set, enforces that `DATABASE_URL` must be defined outside of build phases. | Optional | `""` | `src/lib/db.ts` |

---

## Authentication & OAuth

| Name | Purpose | Required / Optional | Default | Referenced In |
| --- | --- | --- | --- | --- |
| `MERIDIAN_ACCESS_SECRET` | Secret password for the initial `admin` account. If no user accounts exist and this is unset, sign-in is disabled. | Required for initial setup | `""` | `src/lib/auth.ts` |
| `GOOGLE_CLIENT_ID` | Client ID for Google OAuth authentication. | Optional | `""` | `src/lib/oauth-flow.ts`, `src/lib/oauth-flow.test.ts` |
| `GOOGLE_CLIENT_SECRET` | Client secret for Google OAuth authentication. | Optional | `""` | `src/lib/oauth-flow.ts`, `src/lib/oauth-flow.test.ts` |
| `MICROSOFT_CLIENT_ID` | Client ID for Microsoft Entra / Microsoft Account OAuth. | Optional | `""` | `src/lib/oauth-flow.ts`, `src/lib/oauth-flow.test.ts` |
| `MICROSOFT_CLIENT_SECRET` | Client secret for Microsoft Entra OAuth. | Optional | `""` | `src/lib/oauth-flow.ts`, `src/lib/oauth-flow.test.ts` |
| `MICROSOFT_TENANT_ID` | Microsoft Entra tenant ID or domain for OAuth endpoints. | Optional | `"common"` | `src/lib/oauth-flow.ts`, `src/lib/oauth-flow.test.ts` |

---

## Email (SMTP)

SMTP settings are optional. If unconfigured, the UI allows copying summary texts directly and launching desktop mail clients.

| Name | Purpose | Required / Optional | Default | Referenced In |
| --- | --- | --- | --- | --- |
| `SMTP_HOST` | Hostname of the outgoing SMTP server. | Optional | `""` | `src/lib/email.ts` |
| `SMTP_PORT` | Port for SMTP server. | Optional | `587` | `src/lib/email.ts` |
| `SMTP_USER` | Username for SMTP server authentication. | Optional | `""` | `src/lib/email.ts` |
| `SMTP_AUTH_SECRET` | Password / secret for SMTP authentication. | Optional | `""` | `src/lib/email.ts` |
| `SMTP_FROM` | Sender email address displayed on outgoing messages. | Optional | Falls back to `SMTP_USER` | `src/lib/email.ts` |

---

## Cron Jobs

| Name | Purpose | Required / Optional | Default | Referenced In |
| --- | --- | --- | --- | --- |
| `CRON_SECRET` | Bearer token used to authorize incoming calls to scheduled background routes (`/api/pricing-context/cron` and `/api/prices/refresh/cron`). | Required for cron endpoints | `""` | `src/app/api/[...slug]/route.ts` |

---

## Deployment & Synchronization Scripts

| Name | Purpose | Required / Optional | Default | Referenced In |
| --- | --- | --- | --- | --- |
| `NEXT_OUTPUT` | When set to `"standalone"`, instructs Next.js to generate a standalone output bundle for container or Azure App Service hosting. | Optional | `""` | `next.config.ts` |
| `VERCEL_PROJECT_PRODUCTION_URL` | Domain generated by Vercel for production deployments. Used to resolve public origin when `APP_ORIGIN` is not defined. | Optional | `""` | `src/lib/origin.ts` |
| `AZURE_SUBSCRIPTION_ID` | 36-character Azure subscription UUID used by CLI sync scripts to query locations and compute SKUs. | Required for sync scripts | `undefined` | `scripts/sync-vm-skus.mjs`, `scripts/sync-zones.mjs` |
| `AZURE_ACCESS_TOKEN` | Direct Azure Resource Manager OAuth access token used in sync scripts. | Optional | `undefined` | `scripts/sync-vm-skus.mjs`, `scripts/sync-zones.mjs` |
| `AZURE_TENANT_ID` | Azure tenant ID used to obtain an ARM OAuth token in sync scripts. | Optional | `undefined` | `scripts/sync-vm-skus.mjs`, `scripts/sync-zones.mjs` |
| `AZURE_CLIENT_ID` | Azure service principal client ID used to obtain an ARM OAuth token in sync scripts. | Optional | `undefined` | `scripts/sync-vm-skus.mjs`, `scripts/sync-zones.mjs` |
| `AZURE_CLIENT_SECRET` | Azure service principal secret used to obtain an ARM OAuth token in sync scripts. | Optional | `undefined` | `scripts/sync-vm-skus.mjs`, `scripts/sync-zones.mjs` |

---

## Platform Deployment Differences

### Vercel
* **Origin Resolution:** Resolves from `APP_ORIGIN` first; if unset, falls back automatically to `VERCEL_PROJECT_PRODUCTION_URL`.
* **Cron Execution:** Handled natively by Vercel Cron according to `vercel.json`:
  * `23 4 * * *` -> `/api/pricing-context/cron`
  * `47 9 * * *` -> `/api/prices/refresh/cron`
  The caller must provide the `Authorization: Bearer <CRON_SECRET>` header.
* **Database:** Configured via `cursor-app.json` or external Postgres URL (`DATABASE_URL`).

### Azure App Service
* **Build Bundle:** Must build with `NEXT_OUTPUT=standalone` so App Service can run a self-contained Node server via `sh start.sh`.
* **App Settings (`infra/azure/main.bicep`):**
  * `APP_ORIGIN`: Explicitly set to `https://${siteName}.azurewebsites.net`.
  * `DATABASE_URL`: Uses only the restricted `meridian_runtime` login with verified TLS (`sslmode=verify-full`).
  * `MERIDIAN_SCHEMA_MODE`: Set to `external`. See the [isolated migration and rollout guide](azure-deployment.md).
  * `CRON_SECRET` & `MERIDIAN_ACCESS_SECRET`: Generated during provisioning and set directly as App Settings.
  * `NODE_ENV`: Set to `production`.
  * `HOSTNAME`: Set to `0.0.0.0`.
  * `PORT` / `WEBSITES_PORT`: Set to `8080`.
  * `SCM_DO_BUILD_DURING_DEPLOYMENT`: Set to `'false'` (pre-built deployment package).
  * `WEBSITE_RUN_FROM_PACKAGE`: Set to `'1'`.
* **Cron Execution:** Scheduled tasks are triggered externally (e.g., via GitHub Actions `.github/workflows/azure-cron.yml`) rather than a platform-native `vercel.json` scheduler.
