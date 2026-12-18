-- What an organization prices for. A partner (reseller, consultancy, MSP) prices for its
-- customers. A customer prices for itself, split by business unit or by department.
-- Admins choose; it only changes what the central records and their tags are called.
alter table organizations add column if not exists kind text not null default 'partner'
  check (kind in ('partner', 'business_unit', 'department'));

-- Azure calculator imports carry the same tags as pricing sheets.
alter table saved_estimates add column if not exists business_unit text not null default '';
alter table saved_estimates add column if not exists department text not null default '';
