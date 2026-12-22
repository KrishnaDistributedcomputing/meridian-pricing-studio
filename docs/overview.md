# Architecture

Meridian is one Next.js 16 application (React 19, TypeScript) on Postgres. It runs on Vercel at
https://pricing.azuretools.wiki/, with an optional Azure App Service deployment (`infra/azure`, `.github/workflows/azure-deploy.yml`).

```
Browser ──► src/proxy.ts (sign-in gate, agent/markdown negotiation)
        ──► src/app/(marketing)  public pages: home, about, contact, privacy
        ──► src/app/(workspace)  reference pages, public or signed in: catalog, guide, VM sizes, compare, AI costs, cost engines
        ──► src/app/(studio)     signed-in work: overview, estimates, sheets, capacity, customers, organization, admin…
        ──► src/app/api/...      JSON API (see api.md)
                 │
                 ├─ src/lib/*            domain logic (pure "-core" modules + data modules)
                 ├─ src/lib/db.ts        sql(): pg when DATABASE_URL is set, otherwise PGlite (.pglite)
                 └─ src/lib/azure/*      Microsoft Retail Prices API client, cache and meter resolution
```

## Layers

| Layer | Where | Rule |
| --- | --- | --- |
| Pages | `src/app/**/page.tsx` | Thin: metadata and one component |
| Components | `src/components/*.tsx` | Client components; call the API through `src/components/api.ts` |
| API | `src/app/api/<domain>/[[...path]]/route.ts` and the `[...slug]` fallback | Routes by slug; GET, POST, PATCH, DELETE only (no PUT) |
| Domain | `src/lib/**` | Pure functions in `*-core.ts` and engines (tested without a database); data functions next to them |
| Data | `src/lib/db.ts`, `migrations/`, `db/migrations/` | Plain SQL, applied in order by `scripts/migrate.mjs` |

## Multi-tenancy

Every organization's data is separated by `org_id`. A request runs inside `runInOrg()`, and data functions read
`orgId()` (`src/lib/tenant.ts`) instead of taking it as an argument, so a query cannot forget its tenant.
`src/lib/orgs.ts` picks the session's organization; roles and permissions are in `src/lib/rbac.ts` and `rbac-catalog.ts`.

An organization is either a **partner** (prices Azure for its customers) or a **customer** (its own business units and
departments). `src/lib/org-terms.ts` turns that choice into the words the app uses.

## Pricing data flow

1. `src/lib/azure/client.ts` queries the Retail Prices API and caches answers in `price_cache` (memory first, then the database).
2. `src/lib/azure/resolve.ts` matches a sheet line to its meter and builds a price book (pay as you go, Spot, reservations, savings plans).
3. `src/lib/pricing/engine.ts` costs the sheet: 730-hour month, pricing model, Hybrid Benefit, Dev/Test, agreement discount, support.
4. FinOps engines in `src/lib/finops/` and the other engines (see [cost-engines.md](cost-engines.md)) work from that cost.
5. Calculator estimates (`src/lib/estimates/`) preserve each uploaded Excel file. Update workbook prices by uploading a new export. A confirmed [retail refresh](cost-modeling.md#refresh-azure-pricing) creates a new version of an eligible AI quote or structured JSON estimate. A separate refresh in the pricing sheet editor updates that sheet in place.

Reference data (regions, zones, VM sizes) is kept in the database (`ref_*` tables) and snapshots in `src/lib/vm/*.json`
and `src/lib/azure/zones.json`, refreshed by the scripts and workflows in [operations.md](operations.md).

## Testing

`npm test` runs Vitest. Database tests use PGlite, so no server is needed. `src/test/server-only-stub.ts` lets server
modules load in tests. Engines have their own test files next to them.
