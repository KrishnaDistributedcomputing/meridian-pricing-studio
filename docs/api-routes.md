# API

All JSON. Most routes live in `src/app/api/[...slug]/route.ts`, which matches on the path after `/api/`.
Calculator estimates have their own handler in `src/app/api/estimates/[[...path]]/route.ts`, and the admin console in
`src/app/api/admin/[[...path]]/route.ts`. Only GET, POST, PATCH and DELETE are exported; PUT returns 405.

Signed-in routes run inside the caller's organization (`runInOrg`) and check permissions from `rbac-catalog.ts`.
Changes are written to the page audit trail by `activity.ts`. Price lookups are rate limited per client.

## Public

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Liveness |
| `GET /api/catalog`, `/catalog/services`, `/catalog/products`, `/catalog/rates` (`/prices`, `/prices/search`) | Service catalog and live retail rates |
| `GET /api/ai/prices?region=&currency=` | Token prices per million for the AI cost engine |
| `GET /api/cost-models?batch=0` | Retrieve four Azure workload previews per batch. Batches 0–9 cover the homepage models. |
| `POST /api/cost-models` | Price a custom workload with `id` and ordered `values`. Send `refresh: true` for a new Azure lookup. |
| `GET /api/vm/:sku`, `/api/vm-specs`, `/api/regions`, `/api/reference` | VM sizes, specs, regions, reference data |
| `GET /api/azure-news` | Azure updates |
| `GET /api/shared/:token` | A read-only shared sheet |
| `/api/auth/*` | `status`, `providers`, `login`, `register`, `logout`, `session`, `me`, `profile`, `password`, `permissions`, `forgot-password`, `reset-password`, `google`, `microsoft` and their callbacks |
| `/api/invites/:token` | Look up or accept an invite |

## Signed in

| Route | Purpose |
| --- | --- |
| `/api/sheets`, `/sheets/import`, `/sheets/template`, `/sheets/:id/…` | List, create, import, save and share what-if sheets. Preview price changes and confirm in-place updates. |
| `/api/estimates/…` | Upload calculator estimates, preview retail prices and save versions. Manage line items, tags, access, comments and audit history. |
| `POST /api/estimates/:id/refresh/preview` | Send `expectedVersion` to compare an editable current estimate with Azure retail rates. The estimate stays unchanged. |
| `POST /api/estimates/:id/refresh/save` | Send `expectedVersion`, `checkedAt` and `fingerprint` from the preview within 15 minutes. The server checks the rates again and rejects a changed version or comparison with HTTP 409. |
| `POST /api/ai/quotes` | Verify the selected AI workload against Azure token rates and save a new estimate with an Excel workbook. Requires permission to create estimates in the current organization. |
| `POST /api/cost-models/save` | Reprice the workload and compare `expected` with the server fingerprint. HTTP 409 requires a new review. Success creates a named what-if sheet with `sheets:create` permission. Use the sheet’s link endpoints to share or revoke access. |
| `/api/capacity`, `/capacity/estimate`, `/capacity/requests`, `/capacity/requests/:id`, `/capacity/quotas` | Capacity requests, approvals and quotas |
| `/api/customers`, `/customers/:id` | Central customer records |
| `/api/teams`, `/teams/:id`, `/api/users`, `/users/:id` | Teams and people |
| `/api/org`, `/org/invites`, `/org/members/:id`, `/org/leave`, `/org/weekly-report` | The organization, members, invites, weekly report |
| `/api/orgs`, `/orgs/switch` | Organizations the user belongs to; switch |
| `/api/feedback`, `/feedback/inbox`, `/feedback/inbox.csv`, `/feedback/:id` | Feedback and triage |
| `/api/activity` | The page audit trail |
| `/api/prices/quote`, `/prices/fx`, `/prices/refresh` | Price a line, currency rates, refresh saved prices |
| `/api/pricing-context`, `/pricing-context/service`, `/status`, `/build` | Per-service cost models |
| `/api/platform/orgs`, `/platform/orgs/:id` | Platform console (all organizations) |
| `/api/catalog/crawl` (POST) | Rebuild the service catalog |

## Scheduled

| Route | Schedule | Job |
| --- | --- | --- |
| `GET /api/pricing-context/cron` | 04:23 UTC daily | Refresh per-service cost models |
| `GET /api/prices/refresh/cron` | 09:47 UTC daily | Refresh saved prices, prewarm the catalog, refresh reference lists; on Mondays send weekly reports |

Both need `Authorization: Bearer $CRON_SECRET`. Vercel runs them from `vercel.json`; Azure from `azure-cron.yml`.
