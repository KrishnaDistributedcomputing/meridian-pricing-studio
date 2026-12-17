create table if not exists oauth_identities (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  provider_subject text not null,
  email text not null default '',
  display_name text not null default '',
  created_at timestamptz not null default now(),
  unique (provider, provider_subject)
);

create index if not exists oauth_identities_user_idx on oauth_identities (user_id);
