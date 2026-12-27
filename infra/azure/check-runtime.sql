-- Return one row only for the dedicated runtime role. Check effective PUBLIC
-- and column grants as well as table grants. New objects without grants are
-- harmless. A missing optional module stays available in preview mode.
with runtime as (
  select oid from pg_roles where rolname = current_user and rolname = 'meridian_runtime'
    and rolcanlogin and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls or rolinherit)
), objects as (
  select oid, relname, relacl from pg_class where relnamespace = 'public'::regnamespace
    and relkind in ('r','p','v','m','f','S')
), privileges as (
  select o.relname::text as relation, ''::text as attribute, a.privilege_type as permission,
    a.grantee, a.is_grantable
  from objects o cross join lateral aclexplode(o.relacl) a
  union all
  select o.relname::text, c.attname::text, a.privilege_type, a.grantee, a.is_grantable
  from objects o join pg_attribute c on c.attrelid = o.oid and c.attnum > 0 and not c.attisdropped
    cross join lateral aclexplode(c.attacl) a
), actual as (
  select relation, attribute, permission, is_grantable from privileges
  where grantee = (select oid from runtime) or grantee = 0
), policy(permissions,relations) as (values
  ('SELECT', 'schema_migrations pricing_schema_migrations ref_regions ref_zone_mappings ref_vm_skus ref_sync_runs'),
  ('SELECT INSERT', 'oauth_identities catalog_products saved_estimate_files saved_estimate_line_items capacity_request_events pc_services'),
  ('SELECT INSERT', 'calculator_canvases agent_revisions agent_runs agent_reviews saved_estimate_audit rbac_audit'),
  ('SELECT INSERT DELETE', 'sheet_email_reviews saved_estimate_comments agent_artifacts agent_jobs'),
  ('SELECT INSERT UPDATE', 'auth_rate_limits password_reset_tokens feed_cache catalog_services catalog_regions catalog_state organizations org_invites feedback activity_log capacity_requests price_refresh_runs pc_meters pc_guides saved_estimate_grants saved_estimate_costing_urls saved_estimate_versions'),
  ('SELECT INSERT UPDATE DELETE', 'users sessions sheets sheet_shares share_links price_cache teams team_members team_sheets team_estimates customers memberships rbac_roles rbac_assignments capacity_quotas pc_builds saved_estimates'),
  ('USAGE', 'price_refresh_runs_id_seq')
), mutable(relation,attributes) as (values
  ('calculator_canvases','name document revision updated_at'),
  ('agent_reviews','status decided_at reason'),
  ('agent_artifacts','expires_at'),
  ('agent_jobs','args status result_ref lease lease_until'),
  ('saved_estimate_audit','actor_id'),
  ('rbac_audit','actor_id')
), required as (
  select t.relation, ''::text as attribute, p.permission, false as is_grantable
  from policy cross join lateral unnest(string_to_array(relations,' ')) t(relation)
    cross join lateral unnest(string_to_array(permissions,' ')) p(permission)
  union all
  select relation, unnest(string_to_array(attributes,' ')), 'UPDATE', false from mutable
), expected as (
  select * from required r where
    (r.relation <> 'calculator_canvases' and r.relation not like 'agent%')
    or exists (select 1 from objects where relname::text = r.relation)
)
select 1 from runtime r
  where not exists (select 1 from pg_auth_members where member = r.oid)
    and not exists (select 1 from pg_database where datdba = r.oid)
    and not exists (select 1 from pg_namespace where nspowner = r.oid or has_schema_privilege(r.oid, oid, 'create'))
    and not exists (select 1 from pg_class where relowner = r.oid)
    and not exists (select 1 from pg_proc where proowner = r.oid)
    and not has_database_privilege(current_database(),'create,temp')
    and has_schema_privilege('public','usage')
    and not exists (select 1 from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
      where d.defaclobjtype in ('r','S') and d.defaclnamespace in (0::oid, 'public'::regnamespace)
        and a.grantee in (0::oid, r.oid))
    and not exists (select * from actual except select * from expected)
    and not exists (select * from expected except select * from actual)
    and not exists (select 1 from privileges where grantee = 0);
