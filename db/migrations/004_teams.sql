create table if not exists teams (
  id text primary key,
  name text not null,
  description text not null default '',
  created_by text not null references users (id),
  created_at timestamptz not null default now()
);

create table if not exists team_members (
  team_id text not null references teams (id) on delete cascade,
  user_id text not null references users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  added_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create index if not exists team_members_user_idx on team_members (user_id);

create table if not exists team_sheets (
  team_id text not null references teams (id) on delete cascade,
  sheet_id text not null references sheets (id) on delete cascade,
  added_by text not null references users (id),
  added_at timestamptz not null default now(),
  primary key (team_id, sheet_id)
);

create index if not exists team_sheets_sheet_idx on team_sheets (sheet_id);
