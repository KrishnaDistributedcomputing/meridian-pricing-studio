create table if not exists saved_estimates (
  id text primary key,
  tenant_id text not null default 'default',
  owner_id text not null references users (id),
  current_version int not null default 1,
  name text not null,
  customer text not null default '',
  project text not null default '',
  tags text[] not null default '{}',
  scenario_label text not null default '',
  price_level text not null default '',
  is_negotiated_pricing boolean not null default false,
  status text not null default 'active' check (status in ('active', 'archived', 'deleted')),
  deleted_at timestamptz,
  recovery_deadline_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_estimates_owner_updated_idx on saved_estimates (owner_id, updated_at desc);

create table if not exists saved_estimate_versions (
  id text primary key,
  estimate_id text not null references saved_estimates (id) on delete cascade,
  version_number int not null,
  author_id text not null references users (id),
  owner_id text not null references users (id),
  uploaded_at timestamptz not null default now(),
  original_pricing_date timestamptz,
  currency text not null check (char_length(currency) = 3),
  monthly_total numeric not null,
  annual_total numeric,
  upfront_total numeric,
  agreement text not null default '',
  scenario text not null default '',
  support_plan text not null default '',
  assumptions jsonb not null default '{}'::jsonb,
  change_note text not null default '',
  summary_only boolean not null default false,
  import_id text,
  import_row_number int,
  unique (estimate_id, version_number)
);

create unique index if not exists saved_estimate_versions_import_uidx
  on saved_estimate_versions (owner_id, import_id, import_row_number)
  where import_id is not null;

create table if not exists saved_estimate_files (
  id text primary key,
  version_id text not null unique references saved_estimate_versions (id) on delete cascade,
  file_name text not null,
  mime_type text not null,
  byte_size int not null,
  sha256_checksum text not null,
  file_bytes bytea not null
);

create table if not exists saved_estimate_costing_urls (
  id text primary key,
  version_id text not null references saved_estimate_versions (id) on delete cascade,
  url text not null,
  status text not null check (status in ('active', 'removed')),
  author_id text not null references users (id),
  created_at timestamptz not null default now()
);

create index if not exists saved_estimate_costing_urls_version_idx on saved_estimate_costing_urls (version_id, created_at desc);

create table if not exists saved_estimate_line_items (
  id text primary key,
  version_id text not null references saved_estimate_versions (id) on delete cascade,
  line_order int not null,
  service text not null default '',
  label text not null default '',
  region text not null default '',
  sku text not null default '',
  quantity numeric,
  usage text not null default '',
  licensing text not null default '',
  term text not null default '',
  meter_ids jsonb not null default '[]'::jsonb,
  rates jsonb not null default '{}'::jsonb,
  monthly_cost numeric,
  upfront_cost numeric,
  original_settings jsonb not null default '{}'::jsonb
);

create table if not exists saved_estimate_grants (
  id text primary key,
  estimate_id text not null references saved_estimates (id) on delete cascade,
  grantee_type text not null check (grantee_type in ('user', 'team')),
  grantee_id text not null,
  role text not null check (role in ('viewer', 'editor')),
  scope text not null default 'version' check (scope in ('version', 'entire')),
  pinned_version_number int,
  can_access_url boolean not null default false,
  can_download_file boolean not null default false,
  can_view_negotiated_pricing boolean not null default false,
  expires_at timestamptz,
  revoked_at timestamptz,
  granted_by text not null references users (id),
  created_at timestamptz not null default now(),
  check (role <> 'editor' or scope = 'entire')
);

create index if not exists saved_estimate_grants_estimate_idx on saved_estimate_grants (estimate_id);

create table if not exists saved_estimate_audit (
  id text primary key,
  estimate_id text not null references saved_estimates (id) on delete cascade,
  version_number int,
  actor_id text not null references users (id),
  event text not null,
  outcome text not null,
  created_at timestamptz not null default now()
);

create index if not exists saved_estimate_audit_estimate_idx on saved_estimate_audit (estimate_id, created_at desc);
