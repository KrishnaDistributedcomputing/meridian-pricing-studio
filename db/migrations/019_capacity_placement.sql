-- Where the capacity is needed: anywhere in the region, or pinned to one availability zone.
alter table capacity_requests add column if not exists placement text not null default 'regional'
  check (placement in ('regional', 'zonal'));
alter table capacity_requests add column if not exists zone smallint check (zone between 1 and 3);
