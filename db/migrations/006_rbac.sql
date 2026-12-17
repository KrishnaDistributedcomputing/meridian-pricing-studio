create table if not exists rbac_roles (
  id text primary key,
  slug text not null unique,
  name text not null,
  description text not null default '',
  is_system boolean not null default false,
  permissions text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists rbac_assignments (
  id text primary key,
  role_id text not null references rbac_roles (id) on delete cascade,
  subject_type text not null check (subject_type in ('user', 'team')),
  subject_id text not null,
  resource_type text not null check (resource_type in ('workspace', 'team', 'sheet', 'estimate')),
  resource_id text,
  granted_by text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint rbac_resource_scope check (
    (resource_type = 'workspace' and resource_id is null)
    or (resource_type <> 'workspace' and resource_id is not null)
  )
);

create index if not exists rbac_assignments_subject_idx on rbac_assignments (subject_type, subject_id);
create index if not exists rbac_assignments_resource_idx on rbac_assignments (resource_type, resource_id);

create table if not exists rbac_audit (
  id text primary key,
  actor_id text,
  event text not null,
  outcome text not null,
  resource_type text,
  resource_id text,
  created_at timestamptz not null default now()
);

create index if not exists rbac_audit_created_idx on rbac_audit (created_at desc);

create table if not exists team_estimates (
  team_id text not null references teams (id) on delete cascade,
  estimate_id text not null references saved_estimates (id) on delete cascade,
  added_by text not null references users (id),
  added_at timestamptz not null default now(),
  primary key (team_id, estimate_id)
);

create index if not exists team_estimates_estimate_idx on team_estimates (estimate_id);

insert into rbac_roles (id, slug, name, description, is_system, permissions)
values
  (
    'role-admin',
    'admin',
    'Workspace Admin',
    'Full workspace control, including roles, teams, costing sheets, and the audit log.',
    true,
    array[
      'sheets:read',
      'sheets:create',
      'sheets:edit',
      'sheets:delete',
      'sheets:share',
      'sheets:export',
      'sheets:view_costing_url',
      'sheets:view_negotiated_pricing',
      'teams:manage',
      'admin:manage_rbac',
      'admin:view_audit'
    ]::text[]
  ),
  (
    'role-costing-owner',
    'costing-owner',
    'Costing Owner',
    'Creates and owns costing sheets and saved estimates, including sharing, export, costing URLs, and negotiated prices.',
    true,
    array[
      'sheets:read',
      'sheets:create',
      'sheets:edit',
      'sheets:delete',
      'sheets:share',
      'sheets:export',
      'sheets:view_costing_url',
      'sheets:view_negotiated_pricing'
    ]::text[]
  ),
  (
    'role-costing-editor',
    'costing-editor',
    'Costing Editor',
    'Reads, creates, edits, and exports costing sheets and saved estimates.',
    true,
    array['sheets:read', 'sheets:create', 'sheets:edit', 'sheets:export']::text[]
  ),
  (
    'role-costing-viewer',
    'costing-viewer',
    'Costing Viewer',
    'Reads costing sheets and saved estimates.',
    true,
    array['sheets:read']::text[]
  ),
  (
    'role-finops-auditor',
    'finops-auditor',
    'FinOps Auditor',
    'Reads and exports costing data and reviews the audit log.',
    true,
    array['sheets:read', 'sheets:export', 'admin:view_audit']::text[]
  )
on conflict (slug) do update set
  name = excluded.name,
  description = excluded.description,
  is_system = true,
  permissions = excluded.permissions,
  updated_at = now();

insert into rbac_assignments (id, role_id, subject_type, subject_id, resource_type, resource_id, granted_by)
select 'assign-admin-' || u.id, 'role-admin', 'user', u.id, 'workspace', null, u.id
from users u
where u.role = 'admin'
on conflict (id) do nothing;
