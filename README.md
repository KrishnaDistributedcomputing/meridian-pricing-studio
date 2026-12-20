# Meridian

Enterprise Azure pricing sheets, priced from Microsoft’s Retail Prices API.

Meridian is an independent pricing studio. It is not a Microsoft product. USD retail rates are authoritative. CAD, EUR, GBP, AUD, JPY, and INR are live estimates from the same API.

## Developer docs

Architecture, data model, API, configuration and development guides are in [`docs/`](docs/README.md).

## Sign in

The first account is `admin`. Its password is the generated `MERIDIAN_ACCESS_SECRET`, shown on the Secrets card for the published app. There is no built-in password. If that secret is unset and no accounts exist, sign-in stays locked.

After you sign in, open People and create more username and password accounts. Share a sheet with those usernames, or create a revocable read-only link.

## Run locally

```bash
npm install
MERIDIAN_ACCESS_SECRET='a long local secret' npm run dev
```

Set the secret in the process environment. Do not commit it.

Set `APP_ORIGIN` to the public address, for example `https://pricing.azuretools.wiki`. Password-reset links and shared-quote links in email are built from it, never from request headers. On Vercel the production domain (`VERCEL_PROJECT_PRODUCTION_URL`) is used when `APP_ORIGIN` is unset. In production with neither set, reset emails are not sent.

Google and Microsoft sign-in attach to an existing account only when that account's email is verified: set by an administrator when creating the account, or taken from a verified Google or Microsoft identity. An email typed at sign-up or changed in Settings is not verified, so a first SSO sign-in with that address creates a separate member account. Administrator accounts are never attached automatically.

Optional mail, used only when you want the server to send the estimate itself:

- `SMTP_HOST`
- `SMTP_PORT` (default 587, SSL on 465)
- `SMTP_USER`
- `SMTP_FROM`
- `SMTP_AUTH_SECRET`

Without those, Email still builds the summary, copies it, and opens your mail app.

Published deployments use Postgres (`cursor-app.json`). Local development uses an embedded Postgres in `.pglite`.

## Deploy to Azure

Meridian also runs on Azure App Service (Linux, Node 22) with Azure Database for PostgreSQL Flexible Server. The template is `infra/azure/main.bicep`.

```bash
az login
infra/azure/provision.sh --location canadacentral --github
```

The script creates the resource group, App Service, and Postgres, generates `MERIDIAN_ACCESS_SECRET`, `CRON_SECRET`, and the database password, builds the package, deploys it, and prints the URL. Database migrations run each time the app starts. With `--github` (and `gh` signed in), it also sets the secrets that let `.github/workflows/azure-deploy.yml` redeploy every push to `main`, and `azure-cron.yml` calls the two daily jobs. Re-running it updates in place and keeps existing secrets.

Default sizes are App Service B1 and Postgres Burstable B1ms. If your subscription lacks quota for one of them in a region, put Postgres elsewhere with `--db-location` (the live deployment runs the app in `canadaeast` and Postgres in `canadacentral`).

## Checks

```bash
npm test
npm run typecheck
npm run test:live
npm run build
```

`test:live` calls the public Retail Prices API for Canada Central and East US in USD and CAD.

## Documentation

See [docs/](docs/README.md): architecture, code map, API, database, operations and the cost engines.
