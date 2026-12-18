-- Feedback from signed-in users: a field the estimator is missing, a price that is wrong or
-- missing, or anything else. Administrators triage it from the Feedback inbox.
create table if not exists feedback (
  id text primary key,
  user_id text references users (id) on delete set null,
  category text not null check (category in ('missing-field', 'missing-price', 'wrong-price', 'missing-service', 'other')),
  summary text not null,
  details text not null default '',
  service text not null default '',
  sku text not null default '',
  region text not null default '',
  expected text not null default '',
  sheet_id text,
  page text not null default '',
  status text not null default 'new' check (status in ('new', 'planned', 'done', 'declined')),
  admin_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists feedback_status_idx on feedback (status, created_at desc);
create index if not exists feedback_user_idx on feedback (user_id, created_at desc);

update rbac_roles
set permissions = array_append(permissions, 'feedback:manage')
where id = 'role-admin' and not ('feedback:manage' = any(permissions));
