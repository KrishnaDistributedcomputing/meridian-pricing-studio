-- Scheduled refresh of saved retail prices.
-- last_used_at lets the job refresh only lookups people still use, and prune the rest.
alter table price_cache add column if not exists last_used_at timestamptz not null default now();
create index if not exists price_cache_fresh_until_idx on price_cache (fresh_until);
create index if not exists price_cache_last_used_idx on price_cache (last_used_at);

create table if not exists price_refresh_runs (
  id bigserial primary key,
  trigger text not null default 'cron',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  checked integer not null default 0,
  refreshed integer not null default 0,
  changed integer not null default 0,
  failed integer not null default 0,
  pruned integer not null default 0,
  remaining integer not null default 0,
  error text
);
create index if not exists price_refresh_runs_started_idx on price_refresh_runs (started_at desc);
