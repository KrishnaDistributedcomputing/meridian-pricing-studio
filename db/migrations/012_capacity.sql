-- Capacity management: teams ask for capacity on a specific VM SKU and region, an approver
-- decides, and the approved asks form the company's central capacity register, checked
-- against the vCPU quota the company holds per region and VM family.

create table if not exists capacity_requests (
  id text primary key,
  org_id text not null references organizations (id) on delete cascade,
  title text not null,
  sku text not null,
  region text not null,
  quantity integer not null check (quantity between 1 and 10000),
  vcpus_per_unit integer not null default 0,
  family text not null default '',
  environment text not null default 'production' check (environment in ('production', 'nonproduction', 'dr')),
  workload text not null default '',
  justification text not null default '',
  needed_by date,
  term_months integer not null default 12 check (term_months between 1 and 60),
  commitment text not null default 'payg'
    check (commitment in ('payg', 'capacity-reservation', 'ri-1', 'ri-3', 'sp-1', 'sp-3')),
  currency text not null default 'USD',
  -- Rates captured when the request was last priced, so a decision is made on the figures shown.
  rates jsonb,
  monthly_estimate numeric,
  priced_at timestamptz,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'rejected', 'fulfilled', 'cancelled')),
  requested_by text references users (id) on delete set null,
  decided_by text references users (id) on delete set null,
  decision_note text not null default '',
  fulfilment_ref text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  fulfilled_at timestamptz
);

create index if not exists capacity_requests_org_status_idx on capacity_requests (org_id, status);
create index if not exists capacity_requests_org_family_idx on capacity_requests (org_id, region, family);

create table if not exists capacity_request_events (
  id text primary key,
  request_id text not null references capacity_requests (id) on delete cascade,
  org_id text not null references organizations (id) on delete cascade,
  actor_id text references users (id) on delete set null,
  action text not null,
  from_status text,
  to_status text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists capacity_request_events_request_idx on capacity_request_events (request_id, created_at);

create table if not exists capacity_quotas (
  org_id text not null references organizations (id) on delete cascade,
  region text not null,
  family text not null,
  vcpu_limit integer not null check (vcpu_limit >= 0),
  updated_by text references users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (org_id, region, family)
);

-- Organization admins approve capacity; give the built-in admin role the permission so it can
-- also be granted to a dedicated capacity-manager role.
update rbac_roles
set permissions = array_append(permissions, 'capacity:approve')
where id = 'role-admin' and not ('capacity:approve' = any(permissions));
