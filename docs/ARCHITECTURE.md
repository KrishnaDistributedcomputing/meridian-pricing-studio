# Meridian System Architecture

Meridian (`meridian-pricing-studio`) is an independent Azure pricing calculator, cost modeling studio, and FinOps planning application built with Next.js 16, React 19, and PostgreSQL (or embedded PGlite). It consumes Microsoft's public Azure Retail Prices API to price compute, storage, networking, reservations, and multi-resource bills of materials.

---

## 1. System Overview

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        Browser["Web Browser (HTML / React UI)"]
        Agent["HTTP Client / AI Agent (Accept: text/markdown)"]
    end

    subgraph Edge["Edge & Routing (src/proxy.ts)"]
        Gate["Content Negotiation & Auth Gating"]
    end

    subgraph App["Next.js App Router (src/app)"]
        Marketing["(marketing) Public Pages"]
        Workspace["(workspace) Public VM & Catalog"]
        Studio["(studio) Authenticated Org Workspace"]
        ApiRoutes["/api Routes (Admin, Estimates, App)"]
    end

    subgraph Core["Domain Engine (src/lib)"]
        PricingEngine["Pricing Engine (src/lib/pricing/engine.ts)"]
        FinopsEngines["FinOps & Forecast (src/lib/finops/*)"]
        TenantContext["Tenant AsyncLocalStorage (src/lib/tenant.ts)"]
        RBAC["RBAC & Policy (src/lib/rbac.ts)"]
    end

    subgraph Storage["Data Persistence"]
        AppDB[("App DB: PostgreSQL / PGlite")]
        PriceCache[("Price Cache: price_cache")]
        PricingDB[("Pricing DB: PRICING_DATABASE_URL")]
    end

    subgraph External["External APIs"]
        AzureRetail["Azure Retail Prices API (prices.azure.com)"]
        AzureFeeds["Azure RSS / Blog Feeds"]
        OAuthProviders["Google & Microsoft OIDC"]
    end

    Browser --> Gate
    Agent --> Gate
    Gate --> Marketing
    Gate --> Workspace
    Gate --> Studio
    Gate --> ApiRoutes

    Studio --> TenantContext
    Studio --> PricingEngine
    Studio --> FinopsEngines
    Studio --> RBAC
    ApiRoutes --> TenantContext
    ApiRoutes --> PricingEngine

    PricingEngine --> AzureRetail
    ApiRoutes --> AzureRetail
    ApiRoutes --> AzureFeeds
    ApiRoutes --> OAuthProviders

    TenantContext --> AppDB
    RBAC --> AppDB
    AzureRetail --> PriceCache
    PriceCache --> AppDB
    Core -.-> PricingDB
```

- **Runtime & Deployment**: Next.js App Router standalone or containerized deployment (`infra/azure`, `next.config.ts`), with Node.js runtime patching for HTTP `Vary: Accept` headers (`src/instrumentation-node.ts`).
- **Content Negotiation**: `src/proxy.ts` inspects incoming `Accept` headers; requests preferring `text/markdown` receive generated Markdown responses directly from `src/lib/agent/negotiate.ts`.
- **Public & Authenticated Boundaries**: Public routes allow guest access to read-only calculators, VM comparisons, and the catalog. The `(studio)` route group requires an active session cookie (`meridian_session`) and an assigned organization.

---

## 2. Route Groups & Routing Topology

### `(marketing)`
Public, static and informational pages:
- `/` (`src/app/(marketing)/page.tsx`): Product overview and entry points.
- `/about`: Project background, pricing model explanations, and FAQs.
- `/contact`: Contact channels and operational details.
- `/privacy`: Data handling and storage disclosures.
- `/reset-password`: Single-use password reset flow.

### `(workspace)`
Public tooling and reference exploration (no login required):
- `/catalog`: Azure Pricing by Service, with regional prices, purchase options and retail meter details.
- `/guide`: Pricing mechanics, reservations, savings plans, and hybrid benefits.
- `/vm/[sku]`: Individual VM SKU specs, hardware limits, and regional pricing tiers.
- `/compare` & `/compare/[pair]`: Side-by-side VM hardware and price comparisons.

### `(studio)`
Authenticated, multi-tenant workspace scoped to an active organization (`src/app/(studio)/layout.tsx`):
- `/overview`: Organization spending dashboard, recent sheets, and customer summaries.
- `/studio`: Estimate bill of materials (BOM) creation canvas.
- `/s/[id]` opens a saved quote. Legacy `/sheets` bookmarks redirect to `/estimates`.
- `/estimates` & `/estimates/[id]`: Uploaded Azure Pricing Calculator Excel exports (`.xlsx`) versioned and stored.
- `/capacity`: VM capacity requests, approval workflows, and vCPU quota registry.
- `/customers`: Customer/business unit directory with commercial agreement terms (EA, MCA, CSP).
- `/teams`: Team spaces for grouping members, sheets, and estimates.
- `/activity` & `/audit`: Organization activity feed and security audit trails.
- `/feedback`: Visitors can compose product feedback. Sign in to send a bug, a feature request or both and follow the response. Platform administrators can filter, reply and export reports.
- `/organization`: Organization settings, member management, invite links, and weekly summaries.
- `/admin`: Role definitions, RBAC assignments, and platform administration.
- `/settings`: Personal profile, password, and UI theme/appearance preferences.

### `/api` & Specialized Handlers
- `/api/<domain>/[[...path]]/route.ts` handles sheets, customers, teams, users, capacity, feedback, catalog, prices and pricing-context. Each handler receives the path below its domain.
- `src/app/api/_shared/request.ts` checks the origin on writes and restores the full path for activity logging. Only the three pricing and catalog routes supply a read handler that can run before sign-in. Cron jobs check their bearer token in `_shared/cron.ts`.
- `/api/[...slug]/route.ts` handles sign-in, organization selection, invitations, public shares, activity and reference endpoints. Authentication and organization logic live beside it in `auth.ts` and `organizations.ts`.
- `/api/estimates/[[...path]]/route.ts`: Parsing, uploading, versioning, and sharing of Azure Pricing Calculator exports.
- `/api/admin/[[...path]]/route.ts`: RBAC roles, assignments, audit logs, and platform-wide org management.
- `/index.md`, `/llms.txt`, `/llms-full.txt`: Machine-readable product and pricing documentation for LLM agents.
- `/join/[token]`: Tenant invitation link acceptance.
- `/s/[id]/quote`: Standalone read-only sheet quotes.
- `/shared/[token]`: Public 90-day time-limited quote access.

---

## 3. `src/lib` Module Map

| Path | Purpose |
|---|---|
| `account-policy.ts` | Username and password validation rules, title-casing, email normalization. |
| `activity-core.ts` | Pure functions for audit action parsing, entity scoping, and human-readable event sentences. |
| `activity.ts` | Server-only activity log persistence, filtering, and request wrapping (`withActivity`). |
| `admin-login.ts` | Bootstrap admin account credential verification and secret matching. |
| `appearance.ts` | UI typography, layout density, font stacks, and accent settings. |
| `auth.ts` | Server-side authentication, session tokens, password resets, rate-limiting, and CSRF origin validation. |
| `azure-news.ts` | Cached access to official Azure service updates and costing documentation. |
| `capacity-core.ts` | Pure capacity workflow state machine, vCPU quota grouping, and multi-tier commitment pricing options. |
| `capacity.ts` | Server-side capacity requests, approval transitions, events, and quota CRUD. |
| `catalog-labels.ts` | Meter naming deduplication and rate table layout grouping. |
| `commitment-plan.ts` | Logic to evaluate and optimize commitment options (PAYG, RI, Savings Plan) by term length. |
| `customer-terms.ts` | Customer agreement types (PAYG, EA, MCA, CSP) and discount normalization. |
| `customers.ts` | Customer entity CRUD and synchronization of customer terms across linked sheets. |
| `db.ts` | Database abstraction connecting to PostgreSQL via `pg.Pool` or embedded `.pglite`. |
| `describe.ts` | Textual description generators for VM, disk, and networking configurations. |
| `discover.ts` | Universal search index matching VMs, core Azure services, and regions. |
| `disks.ts` | Azure Managed Disk sizes, IOPS, and storage tiers (Premium, Standard SSD, HDD, Ultra). |
| `email.ts` | Executive summary email generation and Nodemailer SMTP delivery. |
| `export-bom.ts` | Bill of materials CSV generation with dynamic Excel formulas for totals and discounts. |
| `feedback-core.ts` | Validation and CSV generation for user feedback and issue reports. |
| `feedback.ts` | Database operations for submitting, listing, and triaging feedback items. |
| `format.ts` | Internationalized currency, percentage, and CSV cell formatting helpers. |
| `growth.ts` | Compound monthly growth projections across 1, 3, and 5-year horizons. |
| `invite-link.ts` | Parser for org invite URL tokens. |
| `learn-links.ts` | Curated Microsoft Learn and Azure documentation cross-references. |
| `nav.ts` | Sidebar navigation structures, grouping, and active route detection. |
| `news-feed.ts` | Parser for external RSS feeds (Azure service updates and blogs). |
| `oauth-flow.ts` | Pure OIDC/OAuth2 PKCE flow helpers, token verification, and claim normalization. |
| `oauth.ts` | Server-side Google and Microsoft OAuth authorization and callback execution. |
| `org-terms.ts` | Terminology configuration by organization kind (partner, business unit, department). |
| `orgs.ts` | Organization memberships, roles, invite links, and platform administration. |
| `origin.ts` | Allowed origin detection for CSRF enforcement across local and deployment environments. |
| `password.ts` | Scrypt password hashing, verification, and timing-safe comparisons. |
| `price-watch.ts` | Detection of retail price drift between saved sheets and fresh lookups. |
| `rate-limit-sql.ts` | Atomic database-backed rate-limiting SQL statement. |
| `rbac-catalog.ts` | Defined workspace permissions, resource types, and role slug utilities. |
| `rbac.ts` | Role-based access control engine, assignment resolution, and audit logging. |
| `recent.ts` | Client-side `localStorage` cache for recently accessed customers and sheets. |
| `reference-client.ts` | React hook and caching for live or bundled Azure reference data. |
| `reference-core.ts` | Pure operations and bundled fallbacks for Azure regions and zone mappings. |
| `reference.ts` | Database loader and 10-minute cache for synced Azure reference data. |
| `release.ts` | Versioning constants and software release metadata. |
| `retail-limit.ts` | Rate-limit thresholds for retail price crawls, quotes, and lookups. |
| `safe-next.ts` | URL redirection sanitization against open redirect vulnerabilities. |
| `session-client.ts` | Client-side session fetcher and cache. |
| `sheets.ts` | Estimate sheets persistence, permission enforcement, cloning, and pricing refresh. |
| `signup.ts` | Username derivation from email addresses. |
| `teams.ts` | Team CRUD, membership assignment, and resource attachment (sheets/estimates). |
| `template-categories.ts` | Architecture template categorization. |
| `tenant.ts` | `AsyncLocalStorage` tenant context management (`orgId()`, `runInOrg()`). |
| `vm-capacity.ts` | Architecture capacity and resilience tips derived from Well-Architected guides. |
| `weekly-report-core.ts`| Plain-text formatting for organization weekly digest emails. |
| `weekly-report.ts` | Aggregation and automated dispatch of weekly organization summary emails. |
| `agent/*` | Content negotiation, site metadata, and Markdown generation for autonomous agents. |
| `azure/*` | Retail Prices API client, URL builders, region metadata, catalog crawler, and price resolvers. |
| `estimates/*` | OpenXML/Excel (.xlsx) parser, estimate versioning store, and line item extractors. |
| `finops/*` | FinOps framework forecasting, workload migration waves, showback, optimization, and Bicep generation. |
| `pricing/*` | Pricing calculation engine, tiered usage rules, and document data models. |
| `pricing-context/*` | Auxiliary catalog service models, guides, and dedicated database connectivity. |
| `vm/*` | VM SKU name decoding, hardware spec parsing, and regional availability snapshots. |

---

## 4. Azure Retail Prices API Data Flow

```
[User / Sheet Action]
        │
        ▼
[Draft / BOM Line Items] (src/lib/pricing/types.ts)
        │
        ▼
[Quote Drafts / vmPriceCube] (src/lib/azure/resolve.ts)
        │
        ├─► [In-Memory Cache (memory map)] (src/lib/azure/client.ts)
        ├─► [Database Cache (price_cache table)]
        │
        └─► (Cache Miss) ──► [fetchLive / fetchPage]
                                  │
                                  ▼
                     [Microsoft Retail Prices API]
                     https://prices.azure.com/api/retail/prices?api-version=2023-01-01-preview
                                  │
                                  ▼
[selectCurrent] Filter active dates, dedup meter IDs
        │
        ▼
[PriceSet Resolution] (standard, ahb, devtest)
  ├── Consumption (PAYG, Spot, Low Priority)
  ├── SavingsPlan (sp1, sp3 hourly rates)
  └── Reservations (ri1, ri3 term commitments via matchReservation)
        │
        ▼
[costSheet / costLine] (src/lib/pricing/engine.ts)
  ├── Apply Agreement / EA Discount: (1 - eaDiscountPct / 100)
  ├── Calculate Term Amortization: (commitment * qty / months)
  ├── Calculate Tiered Meters: tieredCost(units, tiers)
  └── Apply Support Plan Add-on (Basic, Developer, Standard, Pro-Direct)
        │
        ▼
[SheetCost Result] (Upfront, Monthly, Annual, 3-Yr TCO, Savings vs PAYG)
```

1. **Query Construction**: `buildRetailUrl` in `src/lib/azure/url.ts` constructs OData `$filter` queries filtering by `serviceName`, `armRegionName`, `armSkuName`, or `meterRegion eq 'primary'`.
2. **Rate Limiting & Retries**: `src/lib/azure/client.ts` throttles calls to 2 concurrent requests, respects `x-ms-ratelimit-retailprices-retry-after`, and applies exponential backoff for HTTP 429 and 5xx responses.
3. **Classification**:
   - `Consumption`: Pay-as-you-go hourly or unit rates.
   - `Reservation`: 1-month, 1-year, or 3-year commitments divided by 12 or 36 for monthly figures, or 8,760 / 26,280 for hourly rates (`src/lib/azure/reservations.ts`).
   - `savingsPlan`: Hourly spend commitments extracted from consumption meter payloads.
   - `DevTestConsumption`: Discounted rates for non-production environments.
   - `AHB`: Rates calculated by removing the Windows/SQL OS license component.

---

## 5. Persistence Architecture

### Dual-Mode Database Engine (`src/lib/db.ts`)
- **Production (PostgreSQL)**: When `DATABASE_URL` is set, queries run against a pooled connection (`pg.Pool`, max 5 connections).
- **Local Embedded (PGlite)**: When `DATABASE_URL` is unset, an embedded WebAssembly Postgres engine (`@electric-sql/pglite`) persists to the `.pglite/` directory.
- **Migration Runner**: Runs during Next.js builds (`scripts/migrate.mjs`) or on-demand at local boot by reading SQL files from `migrations/` and `db/migrations/` tracked in `schema_migrations`.
- **Pricing Context DB (`src/lib/pricing-context/db.ts`)**: Can connect to an independent PostgreSQL instance via `PRICING_DATABASE_URL` or defaults back to `DATABASE_URL` / `.pglite-pricing`.

### Core Tables
- **Users & Auth**: `users`, `sessions`, `password_reset_tokens`, `auth_rate_limits`, `oauth_identities`.
- **Tenancy**: `organizations`, `memberships`, `org_invites`.
- **Costing & Estimates**: `sheets`, `sheet_shares`, `share_links`, `saved_estimates`, `saved_estimate_versions`, `saved_estimate_grants`, `saved_estimate_audit`.
- **Capacity**: `capacity_requests`, `capacity_request_events`, `capacity_quotas`.
- **Governance & RBAC**: `rbac_roles`, `rbac_assignments`, `rbac_audit`.
- **Cache & Reference**: `price_cache`, `price_refresh_runs`, `catalog_services`, `catalog_products`, `catalog_state`, `feed_cache`, `ref_regions`, `ref_vm_skus`, `ref_zone_mappings`.

---

## 6. Background & Scheduled Jobs

Automated workflows are orchestrated through GitHub Actions and internal job runners:

| Workflow / Script | Trigger | Function |
|---|---|---|
| `.github/workflows/azure-cron.yml` | Scheduled / Webhook | Calls the cron refresh endpoint to update prices and catalog data. |
| `refreshPriceCache` (`src/lib/azure/client.ts`) | Background / Cron | Re-fetches expired or near-expiry (within 20h) cached retail lookups used in the last 14 days; prunes entries older than 30 days. |
| `refreshCatalog` (`src/lib/azure/catalog.ts`) | Weekly / Daily | Sweeps `eastus`, empty, and `Global` meters across the Retail API to maintain the Azure service and product catalog. |
| `sendWeeklyReports` (`src/lib/weekly-report.ts`) | Scheduled | Dispatches email summaries of estimate totals, changes, and capacity requests to opted-in organization members. |
| `scripts/sync-zones.mjs` | Manual / CI | Syncs physical-to-logical availability zone mappings from Azure CLI into `src/lib/azure/zones.json`. |
| `scripts/sync-vm-skus.mjs` & `scripts/sync-vm-sku-list.mjs` | Manual / CI | Fetches latest VM SKUs and regional availability from Microsoft compute APIs into JSON snapshots. |
| `scripts/reference-db.mjs` | Setup / Migration | Seeds `ref_*` tables with bundled region and SKU reference data. |

---

## 7. Multi-Tenancy & RBAC

### Organization Tenancy (`src/lib/tenant.ts` & `src/lib/orgs.ts`)
- **Isolation Scope**: Multi-tenancy is enforced at the organization level (`org_id`).
- **AsyncLocalStorage Context**: `runInOrg(orgId, fn)` bounds request execution. `orgId()` retrieves the current tenant identifier or throws an HTTP 403 error if unselected.
- **Request Memoization**: `requestMemo()` caches permission evaluations and memberships in memory for the duration of the current asynchronous call chain.
- **Organization Roles**:
  - `owner`: Full administrative control, can transfer ownership and manage all org members.
  - `admin`: Manages members, teams, capacity, and settings within the organization.
  - `member`: Accesses shared workspaces, creates sheets, and participates in assigned teams.
- **Platform Admins**: Users with `platform_admin = true` can administer organizations service-wide from `/admin`.

### Role-Based Access Control (`src/lib/rbac.ts`)
- **Granular Permissions**: 14 distinct string permissions (e.g., `sheets:read`, `sheets:create`, `sheets:edit`, `sheets:delete`, `sheets:share`, `capacity:approve`, `admin:manage_rbac`).
- **Resource Scopes**: Roles apply at `workspace`, `team`, `sheet`, or `estimate` level.
- **Resolution Order**:
  1. Organization owners/admins bypass checks (implicit full permissions).
  2. Direct resource ownership grants full permissions.
  3. Explicit resource grants (e.g., `sheet_shares`, `saved_estimate_grants`, `team_members`).
  4. Role assignments from `rbac_assignments` matching the user or their teams.
- **Audit Logging**: Sensitive mutations (role creations, assignments, estimate access modifications) append immutable rows to `rbac_audit` and `saved_estimate_audit`.
