# Build, deploy and run

## Local

```bash
npm install
MERIDIAN_ACCESS_SECRET='a long local secret' npm run dev
```

Without `DATABASE_URL` the app uses PGlite in `.pglite` and applies migrations itself. Sign in as `admin` with the secret.

| Command | Does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | `next build`, then `scripts/migrate.mjs` |
| `npm start` | Serve the build |
| `npm test` | Vitest |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test:live` | Checks a few prices against the live Retail Prices API |

## Deploy

- **Vercel (live site):** every merge to `main` deploys. The build runs migrations. Crons are in `vercel.json`.
- **Azure App Service (optional):** `.github/workflows/azure-deploy.yml` on push to `main`, once `AZURE_WEBAPP_NAME` and the
  `AZURE_DEPLOY_*` secrets are set. Follow the [Azure deployment runbook](azure-deployment.md) for isolated schema changes, approved egress and environment setup.

## Scheduled jobs

| Where | Job | When |
| --- | --- | --- |
| `vercel.json` / `azure-cron.yml` | Pricing context, price refresh and weekly report | Daily, see [api.md](api-routes.md) |
| `vm-skus.yml` | VM sizes and availability zones from Microsoft (`scripts/sync-vm-skus.mjs`, `sync-zones.mjs`) | Mondays 06:17 UTC |
| `vm-sku-list.yml` | VM size list (`scripts/sync-vm-sku-list.mjs`) | Tuesdays 05:41 UTC |
| `scripts/reference-db.mjs` | Loads reference snapshots into the `ref_*` tables | On demand |

## Configuration

Set these in the host's environment, never in the repository.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Postgres; unpooled for migrations |
| `PRICING_DATABASE_URL` | Optional separate database for the pricing context |
| `MERIDIAN_ACCESS_SECRET` | Password of the first `admin` account |
| `APP_ORIGIN` | Origin used in emailed links |
| `CRON_SECRET` | Bearer token for the cron routes |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` | Microsoft sign-in |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_AUTH_SECRET`, `SMTP_FROM` | Email (resets, summaries, weekly report) |
| `AZURE_SUBSCRIPTION_ID`, `AZURE_ACCESS_TOKEN` | Reader access for the VM size and zone sync |
