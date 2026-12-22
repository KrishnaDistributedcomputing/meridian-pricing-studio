-- Additive, private planning records. The application never edits a saved source.
create table if not exists agent_artifacts (
 id text primary key, org_id text not null, actor text not null, client text not null, customer text not null,
 kind text not null, record_id text not null, payload jsonb not null, created_at timestamptz not null default now(),
 expires_at timestamptz default now() + interval '24 hours'
);
create index if not exists agent_expiry on agent_artifacts(expires_at) where expires_at is not null;
create table if not exists agent_reviews (
 id text primary key, org_id text not null, actor text not null, client text not null, customer text not null,
 record_id text not null, base integer not null, refs jsonb not null, bundle_hash text not null, policy text not null,
 status text not null default 'pending', expires_at timestamptz not null default now() + interval '30 minutes',
 decided_at timestamptz, reason text, created_at timestamptz not null default now()
);
create table if not exists agent_revisions (
 record_id text not null, version integer not null, review_id text unique not null references agent_reviews(id),
 org_id text not null, actor text not null, client text not null, customer text not null, request_key text not null,
 receipt jsonb not null, created_at timestamptz not null default now(),
 primary key(record_id,version), unique(org_id, actor, client, request_key)
);
create table if not exists agent_runs (
 id text primary key, org_id text not null, actor text not null, client text not null, customer text, name text not null,
 status text not null, duration_ms integer not null, review_id text, record_id text, version integer,
 created_at timestamptz not null default now()
);
create index if not exists agent_log on agent_runs(org_id,actor,created_at desc);
create table if not exists agent_jobs (
 id text primary key, org_id text not null, actor text not null, client text not null, customer text not null,
 name text not null, args jsonb, status text not null default 'queued', result_ref jsonb, lease text, lease_until timestamptz,
 expires_at timestamptz not null default now() + interval '24 hours'
);
create index if not exists agent_job_expiry on agent_jobs(expires_at);
