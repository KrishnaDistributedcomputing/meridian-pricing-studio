-- Multi-tenancy. An organization (tenant) owns sheets, teams, saved estimates, custom roles,
-- role assignments and audit events. People join organizations through memberships, can
-- belong to several, and switch between them; a session remembers the one in use.
-- Everything that existed before this migration moves into one organization, so nothing
-- changes for current users.

create table if not exists organizations (
  id text primary key,
  name text not null,
  slug text not null unique,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_by text references users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists memberships (
  org_id text not null references organizations (id) on delete cascade,
  user_id text not null references users (id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index if not exists memberships_user_idx on memberships (user_id, created_at);

create table if not exists org_invites (
  token_hash text primary key,
  org_id text not null references organizations (id) on delete cascade,
  role text not null check (role in ('admin', 'member')),
  email text not null default '',
  created_by text references users (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  accepted_by text references users (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists org_invites_org_idx on org_invites (org_id, created_at desc);

-- Platform administration (seeing and suspending every organization) is separate from
-- administering one organization.
alter table users add column if not exists platform_admin boolean not null default false;

insert into organizations (id, name, slug, status)
values ('org-default', 'Default workspace', 'default', 'active')
on conflict (id) do nothing;

-- Workspace administrators become owners of the default organization; everyone else joins it as a member.
insert into memberships (org_id, user_id, role)
select 'org-default', id, case when role = 'admin' then 'owner' else 'member' end
from users
on conflict (org_id, user_id) do nothing;

update users set platform_admin = true where username = 'admin';

alter table sessions add column if not exists org_id text references organizations (id) on delete set null;
update sessions set org_id = 'org-default' where org_id is null;

alter table sheets add column if not exists org_id text references organizations (id) on delete cascade;
update sheets set org_id = 'org-default' where org_id is null;
alter table sheets alter column org_id set not null;
create index if not exists sheets_org_updated_idx on sheets (org_id, updated_at desc);

alter table teams add column if not exists org_id text references organizations (id) on delete cascade;
update teams set org_id = 'org-default' where org_id is null;
alter table teams alter column org_id set not null;
create index if not exists teams_org_idx on teams (org_id);

-- saved_estimates already had an unused tenant_id column; it becomes the organization.
alter table saved_estimates rename column tenant_id to org_id;
alter table saved_estimates alter column org_id drop default;
update saved_estimates set org_id = 'org-default' where org_id is null or org_id = 'default';
alter table saved_estimates add constraint saved_estimates_org_fk foreign key (org_id) references organizations (id) on delete cascade;
create index if not exists saved_estimates_org_updated_idx on saved_estimates (org_id, updated_at desc);

-- System roles (org_id null) are shared by every organization; custom roles belong to one.
alter table rbac_roles add column if not exists org_id text references organizations (id) on delete cascade;
update rbac_roles set org_id = 'org-default' where is_system = false and org_id is null;
alter table rbac_roles drop constraint if exists rbac_roles_slug_key;
create unique index if not exists rbac_roles_org_slug_idx on rbac_roles (coalesce(org_id, ''), slug);

alter table rbac_assignments add column if not exists org_id text references organizations (id) on delete cascade;
update rbac_assignments set org_id = 'org-default' where org_id is null;
alter table rbac_assignments alter column org_id set not null;
create index if not exists rbac_assignments_org_idx on rbac_assignments (org_id);

alter table rbac_audit add column if not exists org_id text references organizations (id) on delete cascade;
update rbac_audit set org_id = 'org-default' where org_id is null;
create index if not exists rbac_audit_org_created_idx on rbac_audit (org_id, created_at desc);

-- Customers belong to one organization; names are unique within it.
alter table customers add column if not exists org_id text references organizations (id) on delete cascade;
update customers set org_id = 'org-default' where org_id is null;
alter table customers alter column org_id set not null;
drop index if exists customers_name_key;
create unique index if not exists customers_org_name_key on customers (org_id, lower(name));

-- Feedback goes to the people who run the service; it records which organization sent it.
alter table feedback add column if not exists org_id text references organizations (id) on delete set null;
update feedback set org_id = 'org-default' where org_id is null;
create index if not exists feedback_org_idx on feedback (org_id, created_at desc);

-- Signing in returns people to the organization they used last.
alter table users add column if not exists last_org_id text references organizations (id) on delete set null;
