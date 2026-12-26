# Meridian

Enterprise Azure pricing sheets, priced from Microsoft’s Retail Prices API.

Meridian is an independent pricing studio. It is not a Microsoft product. USD retail rates are authoritative. CAD, EUR, GBP, AUD, JPY, and INR are live estimates from the same API.

## Plan an Azure workload

- [Run a public example](https://pricing.azuretools.wiki/agents#examples). Try ExpressRoute, Azure Virtual Desktop, a serverless API, AKS, retrieval-augmented generation or Canadian disaster recovery.
- [Open Ask Meridian](https://pricing.azuretools.wiki/assistant) to edit the request and compare a second scenario.
- [Download Meridian Azure Planner for Visual Studio](https://pricing.azuretools.wiki/agents#visual-studio). The Windows preview includes an installer, examples, a Node.js client and optional Copilot setup.
- [Connect an MCP agent](docs/meridian-planning.md) to `https://pricing.azuretools.wiki/mcp/public` for public planning only. Check unpriced items before taking a design to Azure Pricing Calculator. Use the exported calculator workbook as your customer baseline.

## Developer docs

Use the [Meridian coding rules](AGENTS.md) to define acceptance criteria, verify changes and record evidence in the [pull request template](.github/pull_request_template.md).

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

Meridian runs on Linux App Service with Azure Database for PostgreSQL Flexible Server. Follow the [restricted deployment and upgrade guide](docs/azure-deployment.md) for approved egress, separate database logins, staging checks and GitHub environment federation. Review [Azure resources and hourly usage](docs/azure-resources.md) to enable platform-admin monitoring.

Default sizes are App Service B1 and Postgres Burstable B1ms. If your subscription lacks quota for one of them in a region, put Postgres elsewhere with `--db-location` (the live deployment runs the app in `canadaeast` and Postgres in `canadacentral`).

## Checks

```bash
npm test
npm run typecheck
npm run test:live
npm run build
```

`test:live` calls the public Retail Prices API for Canada Central and East US in USD and CAD.

The default suite uses local RSS fixtures. Run `MERIDIAN_LIVE_NEWS=1 npm test -- src/lib/news-feed.test.ts` to check the live Azure updates and blog feeds separately. It requires outbound HTTPS to `www.microsoft.com` and `azure.microsoft.com`.

## Documentation

See [docs/](docs/README.md): architecture, code map, API, database, operations and the cost engines.
