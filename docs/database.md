# Database

Postgres in production (`DATABASE_URL`, with `DATABASE_URL_UNPOOLED` for migrations); PGlite in a local `.pglite`
folder when `DATABASE_URL` is unset. `src/lib/db.ts` gives `sql()` and `withTransaction()` over either.

Migrations are plain SQL, applied in file order by `scripts/migrate.mjs` after every build:
`migrations/001–003`, then `db/migrations/003–021`. Add a new numbered file; never edit an applied one.

The pricing context can live in a separate database (`PRICING_DATABASE_URL`, `src/lib/pricing-context/db.ts`).

## Tables

| Area | Tables |
| --- | --- |
| Accounts and sign-in | `users`, `sessions`, `oauth_identities`, `password_reset_tokens`, `auth_rate_limits` |
| Organizations | `organizations`, `memberships` (incl. `weekly_report`), `org_invites` |
| Roles | `rbac_roles`, `rbac_assignments`, `rbac_audit` |
| What-if sheets | `sheets`, `sheet_shares`, `share_links` |
| Calculator estimates | `saved_estimates`, `saved_estimate_versions`, `saved_estimate_line_items`, `saved_estimate_files`, `saved_estimate_costing_urls`, `saved_estimate_grants`, `saved_estimate_comments`, `saved_estimate_audit` |
| Teams | `teams`, `team_members`, `team_sheets`, `team_estimates` |
| Customers | `customers` |
| Capacity | `capacity_requests`, `capacity_request_events`, `capacity_quotas` |
| Feedback and audit | `feedback`, `activity_log` |
| Prices and catalog | `price_cache`, `price_refresh_runs`, `catalog_services`, `catalog_products`, `catalog_regions`, `catalog_state`, `feed_cache` |
| Reference data | `ref_regions`, `ref_zone_mappings`, `ref_vm_skus`, `ref_sync_runs` |

Tenant-owned tables carry `org_id`; queries read it through `orgId()`. A sheet's FinOps plan (budget, waves, growth,
ROI choices) is stored inside the sheet document, not in its own table.
