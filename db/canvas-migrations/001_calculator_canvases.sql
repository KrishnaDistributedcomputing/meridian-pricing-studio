-- An editable calculator design belongs to its author in one organization.
-- The canonical portable document is text so export and reopen use the same bytes.
create table calculator_canvases (
  id text primary key,
  org_id text not null references organizations (id) on delete cascade,
  owner_id text not null references users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 90),
  document text not null check (octet_length(document) between 1 and 1048576),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index calculator_canvases_owner_updated_idx
  on calculator_canvases (org_id, owner_id, updated_at desc, id);

-- Upgrade an existing dedicated runtime. New installations also receive the
-- same privileges during the deployment host's runtime.sql reconciliation.
do $canvas$
begin
  if exists (select 1 from pg_roles where rolname = 'meridian_runtime') then
    grant select, insert, update (name, document, revision, updated_at)
      on calculator_canvases to meridian_runtime;
  end if;
end $canvas$;
