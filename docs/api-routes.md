# API

Each of sheets, customers, teams, users, capacity, feedback, catalog, prices and pricing-context has a
`src/app/api/<domain>/[[...path]]/route.ts` handler. They share the request checks in `_shared/request.ts`.
Admin and estimates have their own handlers. The `[...slug]` fallback handles accounts, organizations, activity,
shared links and reference data. Only GET, POST, PATCH and DELETE are exported. PUT returns 405.

Workspace routes use the caller’s active organization (`runInOrg`) and check permissions for the requested action.
Account and organization selection routes can run before a workspace is active. The shared handler passes the
full path to `activity.ts` for audit logging. Price lookups are rate limited per client.

## Public

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Liveness |
| `GET /api/catalog`, `/catalog/services`, `/catalog/products`, `/catalog/rates` (`/prices`, `/prices/search`) | Service catalog and live retail rates |
| `GET /api/ai/prices?region=&currency=`, `POST /api/ai/prices?region=&currency=` | Token prices per million. POST refreshes the selected market. |
| `GET /api/demo/prices`, `POST /api/demo/prices` | Fixed retail meters for the public tour. POST checks fresh Azure prices for comparison. |
| `GET /api/prices/display-fx?from=CAD&to=EUR` | Planning comparison ratio and oldest retrieval time. Only currency codes are sent. |
| `GET /api/cost-models?batch=0` | Batches 0–13 cover 55 Azure workload previews, up to four per batch. |
| `POST /api/cost-models` | Price a custom workload with `id` and ordered `values`. Send `refresh: true` for a new Azure lookup. |
| `GET /api/vm/:sku`, `/api/reference` | VM details and reference data |
| `GET /api/avd`, `POST /api/avd` | Read or refresh regional Azure Virtual Desktop rates. |
| `GET /api/fabric`, `POST /api/fabric` | Read regional Fabric rates or refresh them with `region` and `refresh: true`. |
| `GET /api/azure-news` | Azure updates |
| `GET /api/shared/:token` | A read-only shared sheet |
| `/api/auth/*` | `status`, `providers`, `login`, `register`, `session`, `forgot-password`, `reset-password`, `google`, `microsoft` and their callbacks |
| `GET /api/pricing-context`, `/api/pricing-context/service` | Per-service cost models |
| `GET /api/invites/:token` | Look up an invite |

## Signed in

| Route | Purpose |
| --- | --- |
| `/api/auth/*` | `me`, `profile`, `formats`, `password`, `logout` and workspace `permissions` |
| `POST /api/invites/:token/accept` | Join an organization |
| `/api/vm-specs`, `/api/regions`, `/api/templates` | Search VM specs, list regions and sheet templates |
| `/api/sheets`, `/sheets/import`, `/sheets/template`, `/sheets/:id/…` | List, create, import, save and share quotes. Preview price changes and confirm in-place updates. |
| `/api/estimates/…` | Upload calculator estimates, preview retail prices and save versions. Manage line items, tags, access, comments and audit history. |
| `POST /api/estimates/:id/refresh/preview` | Send `expectedVersion` to compare an eligible current AI quote or structured JSON estimate with retail rates. Excel imports require a new workbook. |
| `POST /api/estimates/:id/refresh/save` | For eligible AI or JSON previews only, send `expectedVersion`, `checkedAt` and `fingerprint` within 15 minutes. The server checks the rates again and rejects a changed version or comparison with HTTP 409. |
| `POST /api/calculator/quote` | Price a batch of calculator items. |
| `GET /api/calculator/customers` | List customers available for cost modeling. |
| `GET` and `POST /api/calculator/canvases` | Read or save editable designs. |
| `GET` and `POST /api/calculator/changes` | Read or submit change requests. |
| `POST /api/fabric` | Verify a Fabric quote and save a quote with `sheets:create` permission. |
| `POST /api/ai/quotes` | Verify the selected AI workload against Azure token rates and save a new estimate with an Excel workbook. Requires permission to create estimates in the current organization. |
| `POST /api/cost-models/save` | Reprice the workload and compare `expected` with the server fingerprint. HTTP 409 requires a new review. Success creates a named quote with `sheets:create` permission. Use the sheet’s link endpoints to share or revoke access. |
| `/api/capacity`, `/capacity/estimate`, `/capacity/requests`, `/capacity/requests/:id`, `/capacity/quotas` | Capacity requests, approvals and quotas |
| `/api/customers`, `/customers/:id` | Central customer records |
| `/api/teams`, `/teams/:id`, `/api/users`, `/users/:id` | Teams and people |
| `/api/org`, `/org/invites`, `/org/members/:id`, `/org/leave`, `/org/weekly-report` | The organization, members, invites, weekly report |
| `/api/orgs`, `/orgs/switch` | Organizations the user belongs to; switch |
| `/api/feedback`, `/feedback/inbox`, `/feedback/inbox.csv`, `/feedback/:id` | Feedback and triage |
| `/api/activity` | The page audit trail |
| `/api/prices/quote`, `/prices/fx`, `/prices/refresh` | Price a line, currency rates, refresh saved prices |
| `/api/pricing-context/status`, `/api/pricing-context/build` | Monitor and rebuild pricing data as a platform admin |
| `/api/admin/…` | Manage roles and assignments. Platform admins can read deployment metrics at `GET /api/admin/azure-resources`. |
| `/api/platform/orgs`, `/platform/orgs/:id` | Platform console (all organizations) |
| `/api/catalog/crawl` (POST) | Rebuild the service catalog |

## Scheduled

| Route | Schedule | Job |
| --- | --- | --- |
| `GET /api/pricing-context/cron` | 04:23 UTC daily | Refresh per-service cost models |
| `GET /api/prices/refresh/cron` | 09:47 UTC daily | Refresh saved prices, prewarm the catalog, refresh reference lists; on Mondays send weekly reports |

Both need `Authorization: Bearer $CRON_SECRET`. Vercel runs them from `vercel.json`; Azure from `azure-cron.yml`.
