-- For a dedicated Meridian database. Run as the deployment identity in a
-- transaction after both sets of migrations. Keep DDL and grants out of web startup.
do $setup$
begin
  if not exists (select 1 from pg_roles where rolname = 'meridian_runtime') then
    create role meridian_runtime login noinherit nocreatedb nocreaterole;
  end if;
  if exists (
    select 1 from pg_roles r where rolname = 'meridian_runtime'
      and (not rolcanlogin or rolsuper or rolcreatedb or rolcreaterole or rolreplication
           or rolbypassrls or rolinherit
           or exists (select 1 from pg_auth_members where member = r.oid)
           or exists (select 1 from pg_class where relowner = r.oid)
           or exists (select 1 from pg_namespace where nspowner = r.oid)
           or exists (select 1 from pg_proc where proowner = r.oid)
           or exists (select 1 from pg_database where datdba = r.oid))
  ) then
    raise exception 'Unsafe existing runtime role. Review it before cutover.';
  end if;
  -- Do not silently modify unrelated PUBLIC ACLs. Stop before rotating
  -- credentials when another grant would bypass the explicit policy.
  if exists (
    select 1 from pg_class c cross join lateral aclexplode(c.relacl) a
      where c.relnamespace = 'public'::regnamespace and a.grantee = 0
    union all
    select 1 from pg_attribute b join pg_class c on b.attrelid = c.oid
      cross join lateral aclexplode(b.attacl) a
      where c.relnamespace = 'public'::regnamespace and a.grantee = 0
    union all
    select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
      where d.defaclobjtype in ('r','S') and d.defaclnamespace in (0::oid, 'public'::regnamespace)
        and a.grantee in (0::oid, 'meridian_runtime'::regrole)
  ) then
    raise exception 'Unsafe PUBLIC or default object grants. Review them before cutover.';
  end if;
  execute format('revoke create, temporary on database %I from public, meridian_runtime', current_database());
  execute format('grant connect on database %I to meridian_runtime', current_database());
end $setup$;

revoke create on schema public from public, meridian_runtime;
grant usage on schema public to meridian_runtime;
-- Reconcile the dedicated login each release. Future objects default to no
-- access and must be classified here and exercised by the database test.
revoke all on all tables in schema public from meridian_runtime;
revoke all on all sequences in schema public from meridian_runtime;

grant select on schema_migrations, pricing_schema_migrations, ref_regions,
  ref_zone_mappings, ref_vm_skus, ref_sync_runs to meridian_runtime;

grant select, insert on oauth_identities, catalog_products, saved_estimate_files,
  saved_estimate_line_items, capacity_request_events, pc_services to meridian_runtime;

grant select, insert, delete on sheet_email_reviews, saved_estimate_comments to meridian_runtime;

grant select, insert, update on auth_rate_limits, password_reset_tokens, feed_cache,
  catalog_services, catalog_regions, catalog_state, organizations, org_invites,
  feedback, activity_log, capacity_requests, price_refresh_runs, pc_meters,
  pc_guides, saved_estimate_grants, saved_estimate_costing_urls, saved_estimate_versions
  to meridian_runtime;

grant select, insert, update (name, document, revision, updated_at)
  on calculator_canvases to meridian_runtime;

-- Private planning. Review inputs, saved revisions and audit rows are immutable.
grant select, insert on agent_revisions, agent_runs to meridian_runtime;
grant select, insert, update (status, decided_at, reason) on agent_reviews to meridian_runtime;
grant select, insert, delete, update (expires_at) on agent_artifacts to meridian_runtime;
grant select, insert, delete, update (args, status, result_ref, lease, lease_until) on agent_jobs to meridian_runtime;

-- User deletion reassigns audit attribution. It never rewrites the event payload.
grant select, insert, update (actor_id) on saved_estimate_audit, rbac_audit to meridian_runtime;

grant select, insert, update, delete on users, sessions, sheets, sheet_shares,
  share_links, price_cache, teams, team_members, team_sheets, team_estimates,
  customers, memberships, rbac_roles, rbac_assignments, capacity_quotas,
  pc_builds, saved_estimates to meridian_runtime;

grant usage on sequence price_refresh_runs_id_seq to meridian_runtime;

do $verify$
begin
  if has_schema_privilege('meridian_runtime', 'public', 'create')
     or has_database_privilege('meridian_runtime', current_database(), 'create,temp')
     or has_table_privilege('meridian_runtime', 'schema_migrations', 'insert,update,delete,truncate')
     or has_table_privilege('meridian_runtime', 'pricing_schema_migrations', 'insert,update,delete,truncate')
  then
    raise exception 'Runtime role still has elevated privileges.';
  end if;
end $verify$;
