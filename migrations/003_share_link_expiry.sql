alter table share_links add column if not exists expires_at timestamptz;

update share_links
set expires_at = created_at + interval '90 days'
where expires_at is null;

alter table share_links alter column expires_at set default (now() + interval '90 days');
alter table share_links alter column expires_at set not null;
