# Meridian Data Model and Migrations

## Overview

Meridian maintains two database contexts:

1. **App Database**: Manages identity, multi-tenancy, sheets, saved estimates, RBAC, customers, capacity management, pricing cache, activity logging, and Azure reference data.
2. **Pricing Context Database**: Manages Azure pricing catalog sweeps, meter costs, and service cost models (`pc_*` tables).

Connections and targets are resolved via environment variables:
- App database: `DATABASE_URL_UNPOOLED` or `DATABASE_URL`. In development/build without a URL, an embedded PGlite instance (`.pglite`) is used (`src/lib/db.ts`).
- Pricing database: `PRICING_DATABASE_URL` (e.g., Azure Database for PostgreSQL). If unset, falls back to `DATABASE_URL`; if neither is set, uses an embedded PGlite instance (`.pglite-pricing`) (`src/lib/pricing-context/db.ts`).

---

## Migration Architecture

### Migration Discovery and Runners

| Runner | Location | Target | Source Directories | Tracking Table | Lock ID |
|---|---|---|---|---|---|
| CLI script | `scripts/migrate.mjs` | App DB | `migrations/`, `db/migrations/` | `schema_migrations` | `7272741` |
| CLI script | `scripts/migrate.mjs` | Pricing DB | `db/pricing-migrations/` | `pricing_schema_migrations` | `7272742` |
| Runtime / Local | `src/lib/db.ts` | Embedded App DB | `migrations/`, `db/migrations/` | `schema_migrations` | N/A (single-process) |
| Runtime / Local | `src/lib/pricing-context/db.ts` | Embedded Pricing DB | `db/pricing-migrations/` | `pricing_schema_migrations` | N/A (single-process) |

### Migration Execution Behavior

- **Ordering**: Files ending in `.sql` in the configured directories are sorted alphabetically by filename and applied inside individual transactions (`begin` / `commit` / `rollback`).
- **Locking**: `scripts/migrate.mjs` sets `lock_timeout = '60s'` and acquires a Postgres advisory lock before processing.
- **Tracking**: Tracking tables (`schema_migrations`, `pricing_schema_migrations`) record the file `name` as primary key.

---

## Tables by Domain

### 1. Multi-Tenancy & Identity

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `users` | `id` (text) | `username` (text unique, lower-indexed), `password_hash` (text), `display_name` (text), `display_preferences` (nullable jsonb, shared across this user’s sessions), `email` (text), `role` (text check `admin`, `member`), `email_verified` (boolean), `platform_admin` (boolean), `last_org_id` (text) | FK: `last_org_id` &rarr; `organizations(id)` ON DELETE SET NULL |
| `sessions` | `token_hash` (text) | `expires_at` (timestamptz), `org_id` (text) | FK: `user_id` &rarr; `users(id)` ON DELETE CASCADE<br>FK: `org_id` &rarr; `organizations(id)` ON DELETE SET NULL |
| `organizations` | `id` (text) | `name` (text), `slug` (text unique), `status` (text check `active`, `suspended`), `kind` (text check `partner`, `business_unit`, `department`) | FK: `created_by` &rarr; `users(id)` ON DELETE SET NULL |
| `memberships` | `(org_id, user_id)` | `role` (text check `owner`, `admin`, `member`), `weekly_report` (boolean) | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `user_id` &rarr; `users(id)` ON DELETE CASCADE |
| `org_invites` | `token_hash` (text) | `role` (text check `admin`, `member`), `email` (text), `expires_at` (timestamptz), `accepted_at` (timestamptz), `revoked_at` (timestamptz) | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `created_by` &rarr; `users(id)` ON DELETE SET NULL<br>FK: `accepted_by` &rarr; `users(id)` ON DELETE SET NULL |
| `oauth_identities` | `id` (text) | `provider` (text check `google`, `microsoft`), `provider_subject` (text), unique `(provider, provider_subject)` | FK: `user_id` &rarr; `users(id)` ON DELETE CASCADE |
| `password_reset_tokens` | `token_hash` (text) | `expires_at` (timestamptz), `used_at` (timestamptz) | FK: `user_id` &rarr; `users(id)` ON DELETE CASCADE |
| `auth_rate_limits` | `bucket` (text) | `hits` (integer), `window_start` (timestamptz) | None |

### 2. Sheets & Sharing

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `sheets` | `id` (text) | `name` (text), `document` (text), `org_id` (text not null) | FK: `owner_id` &rarr; `users(id)` ON DELETE CASCADE<br>FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE |
| `sheet_shares` | `(sheet_id, user_id)` | `permission` (text check `view`, `edit`) | FK: `sheet_id` &rarr; `sheets(id)` ON DELETE CASCADE<br>FK: `user_id` &rarr; `users(id)` ON DELETE CASCADE |
| `share_links` | `token` (text) | `expires_at` (timestamptz), `revoked_at` (timestamptz) | FK: `sheet_id` &rarr; `sheets(id)` ON DELETE CASCADE<br>FK: `created_by` &rarr; `users(id)` |
| `teams` | `id` (text) | `name` (text), `description` (text), `org_id` (text not null) | FK: `created_by` &rarr; `users(id)`<br>FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE |
| `team_members` | `(team_id, user_id)` | `role` (text check `owner`, `editor`, `viewer`), `added_at` (timestamptz) | FK: `team_id` &rarr; `teams(id)` ON DELETE CASCADE<br>FK: `user_id` &rarr; `users(id)` ON DELETE CASCADE |
| `team_sheets` | `(team_id, sheet_id)` | `added_at` (timestamptz) | FK: `team_id` &rarr; `teams(id)` ON DELETE CASCADE<br>FK: `sheet_id` &rarr; `sheets(id)` ON DELETE CASCADE<br>FK: `added_by` &rarr; `users(id)` |

### 3. Saved Estimates (Azure Calculator Imports)

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `saved_estimates` | `id` (text) | `org_id` (text not null), `current_version` (int), `name` (text), `customer` (text), `project` (text), `tags` (text[]), `scenario_label` (text), `price_level` (text), `is_negotiated_pricing` (boolean), `status` (text check `active`, `archived`, `deleted`), `business_unit` (text), `department` (text) | FK: `owner_id` &rarr; `users(id)`<br>FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE |
| `saved_estimate_versions` | `id` (text) | `version_number` (int), `currency` (text check 3 chars), `monthly_total` (numeric), `annual_total` (numeric), `upfront_total` (numeric), `assumptions` (jsonb), `summary_only` (boolean), `import_id` (text), `import_row_number` (int), unique `(estimate_id, version_number)` | FK: `estimate_id` &rarr; `saved_estimates(id)` ON DELETE CASCADE<br>FK: `author_id` &rarr; `users(id)`<br>FK: `owner_id` &rarr; `users(id)` |
| `saved_estimate_files` | `id` (text) | `file_name` (text), `mime_type` (text), `byte_size` (int), `sha256_checksum` (text), `file_bytes` (bytea) | FK: `version_id` (unique) &rarr; `saved_estimate_versions(id)` ON DELETE CASCADE |
| `saved_estimate_costing_urls` | `id` (text) | `url` (text), `status` (text check `active`, `removed`) | FK: `version_id` &rarr; `saved_estimate_versions(id)` ON DELETE CASCADE<br>FK: `author_id` &rarr; `users(id)` |
| `saved_estimate_line_items` | `id` (text) | `line_order` (int), `service` (text), `label` (text), `region` (text), `sku` (text), `quantity` (numeric), `meter_ids` (jsonb), `rates` (jsonb), `monthly_cost` (numeric), `upfront_cost` (numeric), `original_settings` (jsonb) | FK: `version_id` &rarr; `saved_estimate_versions(id)` ON DELETE CASCADE |
| `saved_estimate_grants` | `id` (text) | `grantee_type` (text check `user`, `team`), `grantee_id` (text), `role` (text check `viewer`, `editor`), `scope` (text check `version`, `entire`), `pinned_version_number` (int), `can_access_url` (boolean), `can_download_file` (boolean), `can_view_negotiated_pricing` (boolean) | FK: `estimate_id` &rarr; `saved_estimates(id)` ON DELETE CASCADE<br>FK: `granted_by` &rarr; `users(id)` |
| `saved_estimate_comments` | `id` (text) | `version_number` (int), `body` (text, 1..2000 chars) | FK: `estimate_id` &rarr; `saved_estimates(id)` ON DELETE CASCADE<br>FK: `author_id` &rarr; `users(id)` |
| `saved_estimate_audit` | `id` (text) | `version_number` (int), `event` (text), `outcome` (text) | FK: `estimate_id` &rarr; `saved_estimates(id)` ON DELETE CASCADE<br>FK: `actor_id` &rarr; `users(id)` |
| `team_estimates` | `(team_id, estimate_id)` | `added_at` (timestamptz) | FK: `team_id` &rarr; `teams(id)` ON DELETE CASCADE<br>FK: `estimate_id` &rarr; `saved_estimates(id)` ON DELETE CASCADE<br>FK: `added_by` &rarr; `users(id)` |

### 4. Role-Based Access Control (RBAC)

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `rbac_roles` | `id` (text) | `slug` (text), `name` (text), `description` (text), `is_system` (boolean), `permissions` (text[]), `org_id` (text), unique `(coalesce(org_id, ''), slug)` | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE |
| `rbac_assignments` | `id` (text) | `subject_type` (text check `user`, `team`), `subject_id` (text), `resource_type` (text check `workspace`, `team`, `sheet`, `estimate`), `resource_id` (text), `org_id` (text not null), `expires_at` (timestamptz) | FK: `role_id` &rarr; `rbac_roles(id)` ON DELETE CASCADE<br>FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE |
| `rbac_audit` | `id` (text) | `actor_id` (text), `event` (text), `outcome` (text), `resource_type` (text), `resource_id` (text), `org_id` (text) | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE |

### 5. Capacity Management

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `capacity_requests` | `id` (text) | `org_id` (text not null), `title` (text), `sku` (text), `region` (text), `quantity` (int 1..10000), `vcpus_per_unit` (int), `family` (text), `environment` (text check `production`, `nonproduction`, `dr`), `commitment` (text check `payg`, `capacity-reservation`, `ri-1`, `ri-3`, `sp-1`, `sp-3`), `rates` (jsonb), `monthly_estimate` (numeric), `status` (text check `draft`, `submitted`, `approved`, `rejected`, `fulfilled`, `cancelled`), `support_ticket` (text), `placement` (text check `regional`, `zonal`), `zone` (smallint 1..3) | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `requested_by` &rarr; `users(id)` ON DELETE SET NULL<br>FK: `decided_by` &rarr; `users(id)` ON DELETE SET NULL |
| `capacity_request_events` | `id` (text) | `action` (text), `from_status` (text), `to_status` (text), `note` (text) | FK: `request_id` &rarr; `capacity_requests(id)` ON DELETE CASCADE<br>FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `actor_id` &rarr; `users(id)` ON DELETE SET NULL |
| `capacity_quotas` | `(org_id, region, family)` | `vcpu_limit` (integer >= 0), `updated_at` (timestamptz) | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `updated_by` &rarr; `users(id)` ON DELETE SET NULL |

### 6. Operations, Customers & Activity

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `customers` | `id` (text) | `org_id` (text not null), `name` (text), `agreement` (text check `payg`, `ea`, `mca`, `csp`), `discount_pct` (numeric 0..50), `currency` (text), `region` (text), `support_plan` (text), `status` (text check `active`, `archived`), unique `(org_id, lower(name))` | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `created_by` &rarr; `users(id)` ON DELETE SET NULL |
| `feedback` | `id` (text) | `product` (product ID), `feedback_type` (bug, feature or both, earlier reports use unclassified), `category` (text check `missing-field`, `missing-price`, `wrong-price`, `missing-service`, `other`), `summary` (text), `details` (text), `service` (text), `status` (text check `new`, `planned`, `done`, `declined`), `org_id` (text) | FK: `org_id` &rarr; `organizations(id)` ON DELETE SET NULL<br>FK: `user_id` &rarr; `users(id)` ON DELETE SET NULL |
| `activity_log` | `id` (text) | `org_id` (text not null), `area` (text), `action` (text), `resource_type` (text), `resource_id` (text), `subject` (text), `created_at` (timestamptz) | FK: `org_id` &rarr; `organizations(id)` ON DELETE CASCADE<br>FK: `actor_id` &rarr; `users(id)` ON DELETE SET NULL |
| `price_cache` | `cache_key` (text) | `payload` (text), `fetched_at` (timestamptz), `fresh_until` (timestamptz), `last_used_at` (timestamptz) | None |
| `price_refresh_runs`| `id` (bigserial) | `trigger` (text), `started_at` (timestamptz), `finished_at` (timestamptz), `checked` (int), `refreshed` (int), `changed` (int), `failed` (int), `pruned` (int), `remaining` (int), `error` (text) | None |
| `feed_cache` | `cache_key` (text) | `payload` (text), `fetched_at` (timestamptz) | None |
| `catalog_services` | `(service_family, service_name)` | `seen_count` (integer) | None |
| `catalog_products` | `(service_name, product_name)` | `service_family` (text) | None |
| `catalog_regions` | `arm_region_name` (text) | `location` (text) | None |
| `catalog_state` | `id` (integer) | `next_link` (text), `pages_done` (int), `items_seen` (int), `service_count` (int), `complete` (boolean), `sweep` (integer), `error` (text) | None |

### 7. Azure Reference Data (`db/migrations/020_reference_data.sql`)

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `ref_regions` | `id` (text) | `name` (text), `geography` (text), `featured` (boolean), `zone_count` (smallint 0..9), `source` (text) | None |
| `ref_zone_mappings`| `(region, logical_zone)` | `logical_zone` (smallint 1..9), `physical_zone` (text), `source` (text) | FK: `region` &rarr; `ref_regions(id)` ON DELETE CASCADE |
| `ref_vm_skus` | `sku` (text) | `specs` (jsonb), `offered` (jsonb), `in_price_list` (boolean), `source` (text) | None |
| `ref_sync_runs` | `kind` (text) | `ran_at` (timestamptz), `source` (text), `row_count` (integer) | None |

### 8. Azure Pricing Context (`db/pricing-migrations/001_pricing_context.sql`)

| Table | Primary Key | Key Columns & Constraints | Foreign Keys / Relationships |
|---|---|---|---|
| `pc_builds` | `id` (text) | `phase` (int), `next_link` (text), `pages` (int), `items` (int), `status` (text check `building`, `current`, `retired`, `failed`), `error` (text) | None |
| `pc_meters` | `(build_id, service_name, product_name, sku_name, meter_name, unit, price_type, term, tier_min, region)` | `service_family` (text), `retail_usd` (numeric), `sp_1y_usd` (numeric), `sp_3y_usd` (numeric), `arm_sku` (text) | FK: `build_id` &rarr; `pc_builds(id)` ON DELETE CASCADE |
| `pc_services` | `(build_id, service_name)` | `service_family` (text), `meter_count` (int), `product_count` (int), `sku_count` (int), `units` (jsonb), `pricing` (jsonb), `regional` (boolean) | FK: `build_id` &rarr; `pc_builds(id)` ON DELETE CASCADE |
| `pc_guides` | `service_name` (text) | `guide` (jsonb), `version` (text), `updated_at` (timestamptz) | None |

---

## Core Entity Relationships

```mermaid
erDiagram
  organizations ||--o{ memberships : has
  organizations ||--o{ sheets : owns
  organizations ||--o{ teams : owns
  organizations ||--o{ saved_estimates : owns
  organizations ||--o{ customers : owns
  organizations ||--o{ capacity_requests : contains

  users ||--o{ memberships : holds
  users ||--o{ sheets : creates
  users ||--o{ saved_estimates : owns
  users ||--o{ team_members : joins

  sheets ||--o{ sheet_shares : shared_with
  sheets ||--o{ share_links : accessed_via
  sheets ||--o{ team_sheets : attached_to

  teams ||--o{ team_members : contains
  teams ||--o{ team_sheets : grants_access
  teams ||--o{ team_estimates : grants_access

  saved_estimates ||--o{ saved_estimate_versions : tracks
  saved_estimates ||--o{ saved_estimate_grants : grants
  saved_estimates ||--o{ saved_estimate_comments : receives
  saved_estimates ||--o{ saved_estimate_audit : logs
  saved_estimates ||--o{ team_estimates : grouped_in

  saved_estimate_versions ||--o| saved_estimate_files : stores
  saved_estimate_versions ||--o{ saved_estimate_line_items : details
  saved_estimate_versions ||--o{ saved_estimate_costing_urls : links

  capacity_requests ||--o{ capacity_request_events : logs

  organizations {
    text id PK
    text slug UK
    text name
    text status
    text kind
  }

  users {
    text id PK
    text username UK
    text email
    text role
    boolean platform_admin
  }

  sheets {
    text id PK
    text org_id FK
    text owner_id FK
    text name
    text document
  }

  saved_estimates {
    text id PK
    text org_id FK
    text owner_id FK
    text name
    text status
  }

  saved_estimate_versions {
    text id PK
    text estimate_id FK
    int version_number
    numeric monthly_total
  }

  capacity_requests {
    text id PK
    text org_id FK
    text sku
    text region
    text status
  }
```
