-- Azure pricing context: how every Azure service is costed. Kept apart from user data and
-- meant to live in its own database (PRICING_DATABASE_URL, e.g. Azure Database for PostgreSQL).
-- Builds are written under a new build id and become current only when complete, so readers
-- never see a half-built context.

create table if not exists pc_builds (
  id text primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  phase integer not null default 0,
  next_link text,
  pages integer not null default 0,
  items integer not null default 0,
  status text not null default 'building' check (status in ('building', 'current', 'retired', 'failed')),
  error text
);

-- One row per distinct priced meter in the reference region (East US) or with no region.
create table if not exists pc_meters (
  build_id text not null references pc_builds (id) on delete cascade,
  service_name text not null,
  service_family text not null,
  product_name text not null,
  sku_name text not null,
  meter_name text not null,
  unit text not null,
  price_type text not null,
  term text not null default '',
  tier_min numeric not null default 0,
  region text not null default '',
  retail_usd numeric not null,
  sp_1y_usd numeric,
  sp_3y_usd numeric,
  arm_sku text not null default '',
  primary key (build_id, service_name, product_name, sku_name, meter_name, unit, price_type, term, tier_min, region)
);

create index if not exists pc_meters_service_idx on pc_meters (build_id, service_name);

-- The cost model of each service, derived from its meters when a build completes.
create table if not exists pc_services (
  build_id text not null references pc_builds (id) on delete cascade,
  service_name text not null,
  service_family text not null,
  meter_count integer not null,
  product_count integer not null,
  sku_count integer not null,
  units jsonb not null,
  pricing jsonb not null,
  regional boolean not null,
  primary key (build_id, service_name)
);

-- The written cost guide for the main services.
create table if not exists pc_guides (
  service_name text primary key,
  guide jsonb not null,
  version text not null,
  updated_at timestamptz not null default now()
);
