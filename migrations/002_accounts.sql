alter table users add column if not exists display_name text not null default '';
alter table users add column if not exists email text not null default '';
alter table users add column if not exists role text not null default 'member';

update users set role = 'admin' where lower(username) = 'admin';

alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('admin', 'member'));

create unique index if not exists users_username_lower_idx on users (lower(username));
create index if not exists users_email_lower_idx on users (lower(email)) where email <> '';

create table if not exists auth_rate_limits (
  bucket text primary key,
  hits integer not null,
  window_start timestamptz not null
);

create index if not exists auth_rate_limits_window_idx on auth_rate_limits (window_start);

create table if not exists password_reset_tokens (
  token_hash text primary key,
  user_id text not null references users (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists password_reset_tokens_user_idx on password_reset_tokens (user_id);

create table if not exists feed_cache (
  cache_key text primary key,
  payload text not null,
  fetched_at timestamptz not null
);
