-- Members who want a weekly summary email for this organization.
alter table memberships add column if not exists weekly_report boolean not null default false;
