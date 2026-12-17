create table if not exists users (
  id text primary key,
  username text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists sheets (
  id text primary key,
  owner_id text not null references users (id) on delete cascade,
  name text not null,
  document text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sheets_owner_updated_idx on sheets (owner_id, updated_at desc);

create table if not exists sheet_shares (
  sheet_id text not null references sheets (id) on delete cascade,
  user_id text not null references users (id) on delete cascade,
  permission text not null check (permission in ('view', 'edit')),
  created_at timestamptz not null default now(),
  primary key (sheet_id, user_id)
);

create table if not exists share_links (
  token text primary key,
  sheet_id text not null references sheets (id) on delete cascade,
  created_by text not null references users (id),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists share_links_sheet_idx on share_links (sheet_id);

create table if not exists price_cache (
  cache_key text primary key,
  payload text not null,
  fetched_at timestamptz not null,
  fresh_until timestamptz not null
);

create table if not exists catalog_services (
  service_family text not null,
  service_name text not null,
  seen_count integer not null default 1,
  primary key (service_family, service_name)
);

create table if not exists catalog_products (
  service_family text not null,
  service_name text not null,
  product_name text not null,
  primary key (service_name, product_name)
);

create index if not exists catalog_products_family_idx on catalog_products (service_family);

create table if not exists catalog_regions (
  arm_region_name text primary key,
  location text not null default ''
);

create table if not exists catalog_state (
  id integer primary key,
  next_link text,
  pages_done integer not null default 0,
  items_seen integer not null default 0,
  service_count integer not null default 0,
  complete boolean not null default false,
  updated_at timestamptz not null default now(),
  error text
);
