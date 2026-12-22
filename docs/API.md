# Meridian HTTP API Reference

This document covers Meridian’s HTTP endpoints in `src/app/api` and the machine-readable routes for `/index.md`, `/llms.txt` and `/llms-full.txt`.

See [API routes](api-routes.md) for the domain handlers, their optional catch-all paths (`[[...path]]/route.ts`) and the `[...slug]/route.ts` fallback.

---

## Authentication, Roles, and Tenancy

Authentication, permissions, and tenancy enforcement are handled via shared utilities:

- **Origin Checks (`assertSameOrigin`)**: All mutating requests (`POST`, `PATCH`, `DELETE`) require verification via `sec-fetch-site` or `origin` headers against allowed origins (`src/lib/auth.ts`).
- **Session Resolution**: Handled via `userFromRequest()` and `userFromToken()`, reading the `meridian_session` HTTP-only cookie.
  - Returns a `SessionUser` containing `id`, `username`, `role` (`"admin"` | `"member"` based on organization membership), `platformAdmin` (boolean), `orgId`, `orgRole`, and `orgKind`.
- **Organization Tenancy (`runInOrg`)**:
  - Most user endpoints operate inside `runInOrg(user.orgId, ...)`.
  - Tenancy is tracked via `AsyncLocalStorage` in `src/lib/tenant.ts`. Calls to `orgId()` fail with a `403` status if executed outside an organization scope.
- **Authorization & RBAC**:
  - Organization owners and admins automatically hold workspace administrator rights (`isWorkspaceAdmin`).
  - Fine-grained operations check `checkPermission(userId, permission, scope)` or `assignmentGrants(...)` via `src/lib/rbac.ts`.
  - Roles evaluated include workspace-level admins, sheet/estimate owners, resource-specific editors/viewers, and team memberships.

---

## Public & System Routes

The catalog, prices and pricing-context handlers serve public reads and scheduled jobs alongside the fallback route.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Healthcheck probe; returns `{ ok: true }`. |
| `GET` | `/api/reference` | Public | Azure reference data (cached up to 300s). |
| `GET` | `/api/ai/prices` | Public (rate-limited) | Returns token prices per million for the AI cost engine. |
| `GET`, `POST` | `/api/avd?region=…` | Public | Read regional Azure Virtual Desktop rates with GET. POST refreshes the rates from the same origin. |
| `GET`, `POST` | `/api/fabric` | Public for rate lookups | Supply `region` and optional `currency` (defaults to USD) in the GET query. Send the same fields and `refresh: true` in a same-origin POST to refresh rates. Saving requires sign-in. |
| `GET` | `/api/azure-news` | Public (Rate-limited) | Fetches Azure news feed items. |
| `GET` | `/api/vm/[sku]` | Public (Rate-limited) | Price and spec lookup for a specific VM SKU. |
| `GET` | `/api/catalog` or `/api/catalog/services` | Public | List available Azure services grouped by family. |
| `GET` | `/api/catalog/products` | Public | Lists products filtered by `service` and query `q`. |
| `GET` | `/api/catalog/rates`, `/api/prices`, `/api/prices/search` | Public (Rate-limited) | Meter pricing rates for a service, product, and region. |
| `GET` | `/api/cost-models?batch=0` | Public (Rate-limited) | Batches 0–13 cover 55 default workloads. Each batch returns up to four entries in `results`. Each entry has an `id` and either a `quote` or an `error`. Complete batches can be cached for up to five minutes within the six-hour retail rate window. |
| `POST` | `/api/cost-models` | Public (Same origin, rate-limited) | Send `id` and a numeric `values` array in the model’s input order. Set `refresh` to `true` to request fresh Azure rates. The response includes the itemized USD quote and its fingerprint. Custom previews use `private, no-store`. |
| `GET` | `/api/pricing-context` | Public | Search Azure pricing context list. |
| `GET` | `/api/pricing-context/service` | Public | Fetch detailed pricing context for a service query param `name`. |
| `GET` | `/api/pricing-context/cron` | `Bearer CRON_SECRET` | Cron trigger to refresh catalog and pricing context steps. |
| `GET` | `/api/prices/refresh/cron` | `Bearer CRON_SECRET` | Cron trigger to refresh expired prices, prewarm catalog prices, and send weekly reports. |
| `GET` | `/api/shared/[token]` | Public | Fetches shared sheet metadata and document by share link token. |
| `GET` | `/api/shared/[token]/csv` | Public | Exports shared sheet as CSV by share link token. |
| `GET` | `/api/invites/[token]` | Public (Rate-limited) | Retrieves invite preview information (`orgName`, `role`). |

---

## Authentication Endpoints

The fallback handles session lookups and workspace permissions. It delegates sign-in and profile changes to `src/app/api/[...slug]/auth.ts`. Formatting preferences use `src/app/api/auth/formats/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/providers` | Public | Status of configured OAuth providers. |
| `GET` | `/api/auth/google` | Public | Initiates Google OAuth flow. |
| `GET` | `/api/auth/microsoft` | Public | Initiates Microsoft OAuth flow. |
| `GET` | `/api/auth/callback/google` | Public | Handles Google OAuth callback. |
| `GET` | `/api/auth/callback/microsoft` | Public | Handles Microsoft OAuth callback. |
| `GET` | `/api/auth/status` | Public | Read-only readiness and username hint. A temporary database failure returns 503. Sign-in and registration enforce availability on submission. |
| `POST` | `/api/auth/login` | Public (Rate-limited) | Authenticates with credentials; sets `meridian_session` cookie. |
| `POST` | `/api/auth/register` | Public (Rate-limited) | Registers a new user account; creates or joins an org. |
| `POST` | `/api/auth/forgot-password` | Public (Rate-limited) | Sends a 30-minute password reset link if SMTP configured. |
| `POST` | `/api/auth/reset-password` | Public (Rate-limited) | Consumes reset token and sets new password. |
| `GET` | `/api/auth/session` | Optional (Public 200) | Returns the current session user with `displayPreferences` (null until first save), or `null` for signed-out visitors. |
| `GET` | `/api/auth/me` | Authenticated | Returns current public user profile and org details. |
| `POST` | `/api/auth/logout` | Authenticated | Invalidates session and clears `meridian_session` cookie. |
| `PATCH` | `/api/auth/formats` | Authenticated | Saves formatting fields for the session user. Send `username`, `deviceZone` and a partial `change` object. The optional `importPrevious` flag requires an unset profile. Returns 409 on account mismatch or an obsolete import. |
| `PATCH` | `/api/auth/profile` | Authenticated | Updates display name and email address. |
| `POST` | `/api/auth/password` | Authenticated (Rate-limited) | Changes password verifying current password. |
| `GET` | `/api/auth/permissions` | Authenticated (in org) | Returns list of workspace-wide RBAC permissions granted. |

---

## Organization & Platform Management

The fallback delegates organization requests to `src/app/api/[...slug]/organizations.ts`. Deployment metrics use `src/app/api/admin/azure-resources/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/orgs` | Authenticated | Lists all active organizations user belongs to. |
| `POST` | `/api/orgs` | Authenticated (Rate-limited) | Creates a new organization and switches session to it. |
| `POST` | `/api/orgs/switch` | Authenticated | Switches session active organization context to target `orgId`. |
| `POST` | `/api/invites/[token]/accept` | Authenticated (Rate-limited) | Accepts invite and joins organization. |
| `GET` | `/api/platform/orgs` | Platform Admin | Lists all organizations across the platform. |
| `PATCH` | `/api/platform/orgs/[orgId]` | Platform Admin | Sets organization status (`active` or `suspended`). |
| `GET` | `/api/org` | Org Member | Details of active org, members, and invites (if admin). |
| `PATCH` | `/api/org` | Org Admin / Owner | Renames organization or sets organization kind (`orgKind`). |
| `POST` | `/api/org/leave` | Org Member | Leaves active organization. |
| `GET` | `/api/org/weekly-report` | Org Member | Retrieves weekly report opt-in status. |
| `PATCH` | `/api/org/weekly-report` | Org Member | Toggles weekly report email delivery for user. |
| `POST` | `/api/org/invites` | Org Admin / Owner | Creates org invite and optionally emails invite link. |
| `DELETE` | `/api/org/invites/[id]` | Org Admin / Owner | Revokes an existing organization invitation. |
| `PATCH` | `/api/org/members/[userId]` | Org Admin / Owner | Updates membership role of member. |
| `DELETE` | `/api/org/members/[userId]` | Org Admin / Owner | Removes member from organization. |

---

## User Management

Scoped to the current organization in `src/app/api/users/[[...path]]/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users` | Authenticated (in org) | Searches users in current organization by prefix query `q`. |
| `POST` | `/api/users` | Org Admin (`role === "admin"`) | Manually creates a new user inside the organization. |
| `POST` | `/api/users/[username]/reset-link` | Org Admin (`role === "admin"`) | Generates a one-time password reset link for user. |
| `DELETE` | `/api/users/[username]` | Platform Admin only | Permanently removes user account and cascades ownership. |

---

## Sheets (Costing Sheets)

Sheet operations use `src/app/api/sheets/[[...path]]/route.ts`. Workload quotes use `src/app/api/cost-models/save/route.ts`, and template listings use the fallback.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/sheets` | Authenticated (in org) | Lists sheets visible to user in current organization. |
| `POST` | `/api/sheets` | `sheets:create` | Creates a new quote document. |
| `POST` | `/api/sheets/template` | `sheets:create` | Creates and auto-quotes a sheet from a predefined template. |
| `POST` | `/api/cost-models/save` | `sheets:create` | Send `id`, `values`, `name` and the reviewed `quote.fingerprint` as `expected`. The server checks Azure rates again. HTTP 409 returns a changed quote for review. HTTP 201 returns `sheetId` for a new quote. Create a read-only link separately with `POST /api/sheets/[id]/links`. |
| `POST` | `/api/sheets/import` | `sheets:create` | Imports an existing sheet document definition. |
| `GET` | `/api/sheets/[id]` | Sheet Viewer/Editor/Owner | Retrieves one sheet document by ID. |
| `PATCH` | `/api/sheets/[id]` | `sheets:edit` | Updates a sheet against `expectedRevision`. HTTP 409 indicates a conflicting edit. HTTP 400 identifies an invalid line and field. |
| `DELETE` | `/api/sheets/[id]` | Sheet Owner | Deletes sheet document. |
| `POST` | `/api/sheets/[id]/price-check` | Authenticated (Rate-limited) | Checks latest pricing for items in sheet. |
| `POST` | `/api/sheets/[id]/clone` | `sheets:create` | Clones sheet with optional pricing model/region changes. |
| `GET` | `/api/sheets/[id]/shares` | Sheet Owner | Lists user share permissions for sheet. |
| `POST` | `/api/sheets/[id]/shares` | Sheet Owner | Adds/updates user share access (`view` or `edit`). |
| `DELETE` | `/api/sheets/[id]/shares/[username]` | Sheet Owner | Revokes user share access to sheet. |
| `GET` | `/api/sheets/[id]/links` | Sheet Owner | Lists active shareable public links. |
| `POST` | `/api/sheets/[id]/links` | Sheet Owner | Generates a new shareable token link. |
| `DELETE` | `/api/sheets/[id]/links/[linkId]` | Sheet Owner | Revokes a shareable link. |
| `POST` | `/api/sheets/[id]/email` | Sheet Editor/Owner | Preview recipients and summary. No email is sent and no link is created. An optional existing link must be active on the same sheet. |
| `POST` | `/api/sheets/[id]/email/send` | Sheet Editor/Owner with export access | Submit the reviewed email once with `confirmed: true` and the ten-minute review ID. A change to the sheet, recipients, note or link requires another preview. |
| `GET` | `/api/admin/azure-resources?days=1` | Platform admin in an active organization | Sanitized deployment details and reported hourly Azure Monitor readings for 1 or 7 days. |
| `GET` | `/api/sheets/[id]/csv` | `sheets:export` | Exports sheet as a downloadable CSV. |

Sheet creation, import and update require a numeric quantity from 0 to 100,000 per line. VM, Cassandra node and Redis instance counts use whole numbers. The editor displays a Redis HA pair as one instance, with up to 50,000 pairs. Metered usage supports fractions. Zero VMs removes compute charges while independent storage and traffic can still incur costs. Hours per month range from 0 to 744 for a VM and from 0 to 8,760 for aggregate lines.

---

## Retail Pricing & VM Operations

Served by `src/app/api/prices/[[...path]]/route.ts`, `catalog/[[...path]]/route.ts`, `pricing-context/[[...path]]/route.ts` and the `[...slug]/route.ts` fallback under `src/app/api`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/regions` | Authenticated (in org) | Returns list of supported Azure regions (`REGIONS`). |
| `GET` | `/api/vm-specs` | Authenticated (in org) | Searches VM specs (vCPU, memory, architecture). |
| `GET` | `/api/templates` | Authenticated (in org) | Lists pre-defined sheet templates. |
| `POST` | `/api/prices/quote` | Authenticated (Rate-limited) | Quotes prices for batches of work drafts. |
| `GET` | `/api/prices/fx` | Authenticated (Rate-limited) | Fetches exchange rate units per USD for a given currency. |
| `POST` | `/api/catalog/crawl` | Authenticated (Rate-limited) | Crawls a batch of Azure catalog pages. |
| `GET` | `/api/prices/refresh` | Platform Admin | Returns stats and runs for saved retail prices cache. |
| `POST` | `/api/prices/refresh` | Platform Admin (Rate-limited) | Triggers manual refresh batch of saved price cache. |
| `GET` | `/api/pricing-context/status` | Platform Admin | Returns pricing context build status. |
| `POST` | `/api/pricing-context/build` | Platform Admin (Rate-limited) | Triggers build steps for pricing context. |

---

## Calculator and workload quotes

The calculator has separate handlers under `src/app/api/calculator`. AI and Fabric quote saves use `src/app/api/ai/quotes/route.ts` and `src/app/api/fabric/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/calculator/quote` | Authenticated (in org, rate-limited) | Price a batch of items and return `results`. |
| `GET` | `/api/calculator/customers` | `sheets:create`, `customers:manage` or `sheets:view_negotiated_pricing` | List customers for cost modeling. |
| `GET`, `POST` | `/api/calculator/canvases` | Authenticated (in org) | Read or save editable designs. Updates require the design ID and current revision. |
| `GET`, `POST` | `/api/calculator/changes` | Authenticated (in org) | Read or submit change requests. GET accepts a `sheetId` filter. |
| `POST` | `/api/ai/quotes` | `sheets:create` | Recheck token prices and save an estimate with an Excel workbook. HTTP 409 returns updated prices for review. |
| `POST` | `/api/fabric` | `sheets:create` for saving | Recheck regional rates and create a quote. HTTP 409 returns changed rates for review. |

---

## Capacity Requests & Quotas

Served by `src/app/api/capacity/[[...path]]/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/capacity` | Authenticated (in org) | Lists capacity requests, org capacity register, and quotas. |
| `GET` | `/api/capacity/estimate` | Authenticated (Rate-limited) | Estimates capacity costs for a VM SKU, region, and term. |
| `POST` | `/api/capacity/requests` | Authenticated (Rate-limited) | Creates or submits a new capacity request. |
| `GET` | `/api/capacity/requests/[id]` | Authenticated (in org) | Retrieves a specific capacity request. |
| `PATCH` | `/api/capacity/requests/[id]` | Owner or Approver | Updates details of a capacity request. |
| `POST` | `/api/capacity/requests/[id]/transition` | Owner or Approver | Transitions capacity request state (e.g. approve, reject). |
| `POST` | `/api/capacity/quotas` | `capacity:approve` | Updates quota limits in the capacity register. |

---

## Customers & Feedback

Served by `src/app/api/customers/[[...path]]/route.ts` and `src/app/api/feedback/[[...path]]/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/customers` | Authenticated (in org) | Lists customer records. |
| `POST` | `/api/customers` | `customers:manage` | Creates a new customer record. |
| `GET` | `/api/customers/[id]` | Authenticated (in org) | Retrieves a customer record. |
| `PATCH` | `/api/customers/[id]` | `customers:manage` | Updates customer details or status (`active`/`archived`). |
| `DELETE` | `/api/customers/[id]` | `customers:manage` | Deletes a customer record. |
| `GET` | `/api/feedback` | Authenticated (in org) | Lists current user's submitted feedback items. |
| `POST` | `/api/feedback` | Authenticated (Rate-limited) | Stores a report with required `product`, `type` (bug, feature or both) and `summary` (4–160 characters). The product IDs come from `FEEDBACK_PRODUCTS`. Optional fields include details, category, page, sheetId, service, SKU, region and expected price. |
| `GET` | `/api/feedback/inbox` | Platform Admin | Lists all user feedback items across platform. |
| `GET` | `/api/feedback/inbox.csv` | Platform Admin | Downloads CSV export of all feedback. |
| `PATCH` | `/api/feedback/[id]` | Platform Admin | Triages feedback item status/notes. |

---

## Teams & Activity

Served by `src/app/api/teams/[[...path]]/route.ts` and the activity handler in `src/app/api/[...slug]/route.ts`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/teams` | Authenticated (in org) | Lists teams user belongs to. |
| `POST` | `/api/teams` | `teams:manage` (workspace) | Creates a new team. |
| `DELETE` | `/api/teams/[teamId]` | `teams:manage` (team) | Deletes a team. |
| `POST` | `/api/teams/[teamId]/members` | `teams:manage` (team) | Adds a member to a team. |
| `DELETE` | `/api/teams/[teamId]/members/[memberId]`| `teams:manage` (team) | Removes a member from a team. |
| `POST` | `/api/teams/[teamId]/sheets` | `teams:manage` (team) | Attaches a costing sheet to a team. |
| `DELETE` | `/api/teams/[teamId]/sheets/[sheetId]` | `teams:manage` (team) | Detaches a costing sheet from a team. |
| `POST` | `/api/teams/[teamId]/estimates` | `teams:manage` (team) | Attaches an estimate to a team. |
| `DELETE` | `/api/teams/[teamId]/estimates/[estId]` | `teams:manage` (team) | Detaches an estimate from a team. |
| `GET` | `/api/activity` | Authenticated (in org) | Returns page audit trail items filtered by `scope`, `id`, `limit`. |

---

## RBAC Administration

Served by `src/app/api/admin/[[...path]]/route.ts` inside `runInOrg`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/roles` | `admin:manage_rbac` | Lists system and custom roles in current organization. |
| `POST` | `/api/admin/roles` | `admin:manage_rbac` (Rate-limited) | Creates a custom role with defined permissions. |
| `PATCH` | `/api/admin/roles/[id]` | `admin:manage_rbac` (Rate-limited) | Updates an existing custom role (system roles rejected). |
| `DELETE` | `/api/admin/roles/[id]` | `admin:manage_rbac` (Rate-limited) | Deletes a custom role (system roles rejected). |
| `GET` | `/api/admin/assignments` | `admin:manage_rbac` | Lists role assignments for users and teams. |
| `POST` | `/api/admin/assignments` | `admin:manage_rbac` (Rate-limited) | Assigns role to user or team on a target resource. |
| `DELETE` | `/api/admin/assignments/[id]` | `admin:manage_rbac` (Rate-limited) | Revokes an assignment. |
| `GET` | `/api/admin/audit` | `admin:view_audit` or `admin:manage_rbac` | Returns combined audit log (RBAC and estimate events). |

---

## Saved Estimates

Served by `src/app/api/estimates/[[...path]]/route.ts` inside `runInOrg`.

| Method | Path | Auth / Permissions | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/estimates` | Authenticated (in org) | Lists estimates filtered by query parameters (`tab`, `q`, etc.). |
| `POST` | `/api/estimates/[id]/refresh/preview` | `sheets:read` and `sheets:edit` on the estimate | Send `expectedVersion` to preview Azure rates for an eligible AI quote or structured JSON estimate. Excel imports require a new workbook. |
| `POST` | `/api/estimates/[id]/refresh/save` | `sheets:read` and `sheets:edit` on the estimate | For eligible AI or JSON previews only, submit `expectedVersion`, `checkedAt` and `fingerprint` within 15 minutes. The server checks rates again and returns HTTP 409 if the version or comparison changed. |
| `GET` | `/api/estimates/template` | Authenticated (in org) | Downloads the bulk import Excel template (`.xlsx`). |
| `POST` | `/api/estimates/preview` | Authenticated (Rate-limited) | Previews file upload or pasted bulk table rows. |
| `POST` | `/api/estimates/bulk` | `sheets:create` | Saves the selected rows for an `importId`. The required `negotiated` boolean applies to every selected row. |
| `POST` | `/api/estimates` | `sheets:create` | Uploads single estimate workbook and creates estimate record. |
| `GET` | `/api/estimates/[id]` | `sheets:read` (estimate) | Fetches saved estimate details (supports version `?v=`). |
| `PATCH` | `/api/estimates/[id]` | `sheets:edit` (estimate) | Updates customer, business unit, or department tags. |
| `GET` | `/api/estimates/[id]/download` | `sheets:export` (estimate) | Downloads original uploaded `.xlsx`/CSV for version. |
| `GET` | `/api/estimates/[id]/audit` | `sheets:read` (estimate) | Retrieves estimate audit trail entries. |
| `GET` | `/api/estimates/[id]/comments` | `sheets:read` (estimate) | Lists comments on the estimate. |
| `POST` | `/api/estimates/[id]/comments` | `sheets:read` (estimate) | Adds comment to estimate. |
| `DELETE`| `/api/estimates/[id]/comments/[commentId]` | `sheets:read` (estimate) | Deletes comment. |
| `GET` | `/api/estimates/[id]/compare` | `sheets:read` (estimate) | Compares version parameters `?a=` and `?b=`. |
| `POST` | `/api/estimates/[id]/versions` | `sheets:edit` (estimate) | Appends a revised workbook with `expectedVersion`. A `mapping` response requests a `columnMap` and does not create a revision. |
| `POST` | `/api/estimates/[id]/copy` | `sheets:read` & `sheets:create` | Duplicates estimate into a new scenario. |
| `POST` | `/api/estimates/[id]/archive` | `sheets:edit` (estimate) | Archives estimate. |
| `POST` | `/api/estimates/[id]/restore` | `sheets:delete` (estimate) | Restores soft-deleted/archived estimate. |
| `POST` | `/api/estimates/[id]/delete` | `sheets:delete` (estimate) | Soft-deletes estimate. |
| `POST` | `/api/estimates/[id]/transfer` | `sheets:delete` (estimate) | Transfers estimate ownership to another org member. |
| `POST` | `/api/estimates/[id]/url` | `sheets:edit` (estimate) | Sets Azure costing URL for a version. |
| `DELETE`| `/api/estimates/[id]/url` | `sheets:edit` (estimate) | Removes Azure costing URL for a version (`?v=`). |
| `GET` | `/api/estimates/[id]/grants` | `sheets:share` (estimate) | Lists access grants for estimate. |
| `POST` | `/api/estimates/[id]/grants` | `sheets:share` (estimate) | Grants estimate access to user or team. |
| `PATCH` | `/api/estimates/[id]/grants/[grantId]` | `sheets:share` (estimate) | Updates permissions or expiry for an access grant. |
| `DELETE`| `/api/estimates/[id]/grants/[grantId]` | `sheets:share` (estimate) | Revokes an access grant. |

---

## Public Machine-Readable Routes

The following static/text routes are served outside `/api/` for search engines and LLM agents:

| Route Path | File Location | Purpose | Headers / Format |
| :--- | :--- | :--- | :--- |
| `/index.md` | `src/app/index.md/route.ts` | Markdown representation of root index documentation. | `Content-Type: text/markdown; charset=utf-8`, `Vary: Accept`, `Cache-Control: public, max-age=300` |
| `/llms.txt` | `src/app/llms.txt/route.ts` | Standardized agent guidance and site index in Markdown format. | `Content-Type: text/markdown; charset=utf-8`, `Vary: Accept` |
| `/llms-full.txt` | `src/app/llms-full.txt/route.ts` | Complete aggregated markdown documentation for AI agents. | `Content-Type: text/markdown; charset=utf-8`, `Vary: Accept` |
| `/sitemap.xml`, `/robots.txt` | Handled via proxy bypass in `src/proxy.ts` | SEO crawler indexing endpoints. | Standard XML / plain text crawler directives. |

### Content Negotiation & Proxy Redirection
As defined in `src/proxy.ts`, the root middleware handles requests based on path and `Accept` header:
- If a client requests a page with an `Accept: text/markdown` header, `src/proxy.ts` negotiates via `gate()` to serve markdown content directly.
- Protected private routes redirect unauthenticated browsers to `/login?next=...` while allowing public paths (`/api/*`, `/llms.txt`, `/llms-full.txt`, `/index.md`, `/vm/*`, `/catalog/*`, `/compare/*`, `/shared/*`, `/about`, `/contact`, `/privacy`, `/guide`, `/reset-password`).
