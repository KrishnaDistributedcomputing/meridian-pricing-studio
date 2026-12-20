# API

Each of sheets, customers, teams, users, capacity, feedback, catalog, prices and pricing-context has a
`src/app/api/<domain>/[[...path]]/route.ts` handler. They share the request checks in `_shared/request.ts`.
Admin and estimates have their own handlers. The `[...slug]` fallback handles accounts, organizations, activity,
shared links and reference data. Only GET, POST, PATCH and DELETE are exported. PUT returns 405.

Signed-in routes run inside the caller's organization (`runInOrg`) and check permissions from `rbac-catalog.ts`.
Changes are written to the page audit trail by `activity.ts`. Price lookups are rate limited per client.

## Public

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Liveness |
| `GET /api/catalog`, `/catalog/services`, `/catalog/products`, `/catalog/rates` (`/prices`, `/prices/search`) | Service catalog and live retail rates |
| `GET /api/ai/prices?region=&currency=` | Token prices per million for the AI cost engine |
| `GET /api/vm/:sku`, `/api/reference` | VM details and reference data |
| `GET /api/azure-news` | Azure updates |
| `GET /api/shared/:token` | A read-only shared sheet |
| `/api/auth/*` | `status`, `providers`, `login`, `register`, `session`, `forgot-password`, `reset-password`, `google`, `microsoft` and their callbacks |
| `GET /api/pricing-context`, `/api/pricing-context/service` | Per-service cost models |
| `GET /api/invites/:token` | Look up an invite |

## Signed in

| Route | Purpose |
| --- | --- |
| `/api/auth/*` | `me`, `profile`, `password`, `logout` and workspace `permissions` |
| `POST /api/invites/:token/accept` | Join an organization |
| `/api/vm-specs`, `/api/regions`, `/api/templates` | Search VM specs, list regions and sheet templates |
| `/api/sheets`, `/sheets/import`, `/sheets/template`, `/sheets/:id/…` | What-if sheets: list, create, import JSON, start from a template, read, save, share, price check, delete |
| `/api/estimates/…` | Calculator estimates: upload, versions, line items, tags, grants, comments, audit |
| `/api/capacity`, `/capacity/estimate`, `/capacity/requests`, `/capacity/requests/:id`, `/capacity/quotas` | Capacity requests, approvals and quotas |
| `/api/customers`, `/customers/:id` | Central customer records |
| `/api/teams`, `/teams/:id`, `/api/users`, `/users/:id` | Teams and people |
| `/api/org`, `/org/invites`, `/org/members/:id`, `/org/leave`, `/org/weekly-report` | The organization, members, invites, weekly report |
| `/api/orgs`, `/orgs/switch` | Organizations the user belongs to; switch |
| `/api/feedback`, `/feedback/inbox`, `/feedback/inbox.csv`, `/feedback/:id` | Feedback and triage |
| `/api/activity` | The page audit trail |
| `/api/prices/quote`, `/prices/fx`, `/prices/refresh` | Price a line, currency rates, refresh saved prices |
| `/api/pricing-context/status`, `/api/pricing-context/build` | Monitor and rebuild pricing data as a platform admin |
| `/api/platform/orgs`, `/platform/orgs/:id` | Platform console (all organizations) |
| `/api/catalog/crawl` (POST) | Rebuild the service catalog |

## Scheduled

| Route | Schedule | Job |
| --- | --- | --- |
| `GET /api/pricing-context/cron` | 04:23 UTC daily | Refresh per-service cost models |
| `GET /api/prices/refresh/cron` | 09:47 UTC daily | Refresh saved prices, prewarm the catalog, refresh reference lists; on Mondays send weekly reports |

Both need `Authorization: Bearer $CRON_SECRET`. Vercel runs them from `vercel.json`; Azure from `azure-cron.yml`.
