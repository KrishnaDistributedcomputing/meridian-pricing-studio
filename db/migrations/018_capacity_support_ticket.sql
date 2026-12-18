-- The Azure support ticket raised for a quota or capacity ask.
alter table capacity_requests add column if not exists support_ticket text not null default '';
