# Meridian

Enterprise Azure pricing sheets, priced from Microsoft’s Retail Prices API.

Meridian is an independent pricing studio. It is not a Microsoft product. USD retail rates are authoritative. CAD, EUR, GBP, AUD, JPY, and INR are live estimates from the same API.

## Sign in

The first account is `admin`. Its password is the generated `MERIDIAN_ACCESS_SECRET`, shown on the Secrets card for the published app. There is no built-in password. If that secret is unset and no accounts exist, sign-in stays locked.

After you sign in, open People and create more username and password accounts. Share a sheet with those usernames, or create a revocable read-only link.

## Run locally

```bash
npm install
MERIDIAN_ACCESS_SECRET='a long local secret' npm run dev
```

Set the secret in the process environment. Do not commit it.

Optional mail, used only when you want the server to send the estimate itself:

- `SMTP_HOST`
- `SMTP_PORT` (default 587, SSL on 465)
- `SMTP_USER`
- `SMTP_FROM`
- `SMTP_AUTH_SECRET`

Without those, Email still builds the summary, copies it, and opens your mail app.

Published deployments use Postgres (`cursor-app.json`). Local development uses an embedded Postgres in `.pglite`.

## Checks

```bash
npm test
npm run typecheck
npm run test:live
npm run build
```

`test:live` calls the public Retail Prices API for Canada Central and East US in USD and CAD.
