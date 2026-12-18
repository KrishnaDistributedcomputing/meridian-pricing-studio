-- Comments on Azure calculator imports. Imported pricing data stays read-only;
-- anyone who can see an import can discuss it here.
create table if not exists saved_estimate_comments (
  id text primary key,
  estimate_id text not null references saved_estimates (id) on delete cascade,
  version_number int,
  author_id text not null references users (id),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists saved_estimate_comments_estimate_idx on saved_estimate_comments (estimate_id, created_at desc);
