-- A short trail of changes in each organization, shown at the foot of every studio page.
-- One row per change; repeated edits of one thing by one person within a few minutes are
-- folded into a single row (see recordActivity).
create table if not exists activity_log (
  id text primary key,
  org_id text not null references organizations (id) on delete cascade,
  actor_id text references users (id) on delete set null,
  area text not null,
  action text not null,
  resource_type text not null default '',
  resource_id text not null default '',
  subject text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists activity_log_org_created_idx on activity_log (org_id, created_at desc);
create index if not exists activity_log_org_area_idx on activity_log (org_id, area, created_at desc);
create index if not exists activity_log_resource_idx on activity_log (org_id, resource_type, resource_id, created_at desc);
