select 1 from pg_roles where rolname = current_user and rolname = 'meridian_runtime'
  and not (rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls or rolinherit)
  and not exists (select 1 from pg_auth_members where member = pg_roles.oid)
  and not has_schema_privilege('public','create')
  and not has_database_privilege(current_database(),'create,temp')
  and not has_table_privilege('schema_migrations','insert,update,delete,truncate')
  and not has_table_privilege('pricing_schema_migrations','insert,update,delete,truncate');
