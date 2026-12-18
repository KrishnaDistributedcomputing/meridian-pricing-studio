-- Customers are configured once, centrally. A pricing sheet links to a customer by id and
-- takes its name and commercial terms (agreement discount, support plan, Dev/Test eligibility)
-- from this record instead of each sheet typing them in.
create table if not exists customers (
  id text primary key,
  name text not null,
  legal_name text not null default '',
  agreement text not null default 'payg' check (agreement in ('payg', 'ea', 'mca', 'csp')),
  discount_pct numeric not null default 0 check (discount_pct >= 0 and discount_pct <= 50),
  currency text not null default 'USD',
  region text not null default 'eastus',
  support_plan text not null default 'basic' check (support_plan in ('basic', 'developer', 'standard', 'professional-direct')),
  dev_test_eligible boolean not null default false,
  contact_name text not null default '',
  contact_email text not null default '',
  billing_address text not null default '',
  notes text not null default '',
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by text references users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists customers_name_key on customers (lower(name));

-- Workspace admins manage customers; give the built-in admin role the new permission.
update rbac_roles
set permissions = array_append(permissions, 'customers:manage')
where id = 'role-admin' and not ('customers:manage' = any(permissions));
