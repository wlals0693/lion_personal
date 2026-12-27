-- BATCH46 READ ONLY. Run only after project identity/read approval.
-- No private row values, credentials or photo objects. Export results privately for review.
select current_database(), current_user, version();
select tablename from pg_tables where schemaname='public' order by tablename;
select table_name,column_name,data_type,is_nullable,column_default from information_schema.columns where table_schema='public' and table_name like 'wardrobe_%' order by table_name,ordinal_position;
select c.relname,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname like 'wardrobe_%' and c.relkind='r' order by c.relname;
select tablename,policyname,roles,cmd,qual,with_check from pg_policies where schemaname='public' and tablename like 'wardrobe_%' order by tablename,policyname;
select conrelid::regclass as relation,conname,pg_get_constraintdef(oid) as definition from pg_constraint where connamespace='public'::regnamespace order by conrelid::regclass::text,conname;
select tablename,indexname,indexdef from pg_indexes where schemaname='public' and tablename like 'wardrobe_%' order by tablename,indexname;
select routine_name,grantee,privilege_type from information_schema.routine_privileges where routine_schema='public' and routine_name like 'wardrobe_%' order by routine_name,grantee;
select p.proname,pg_get_function_identity_arguments(p.oid) arguments,p.prosecdef,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'wardrobe_%' order by p.proname;
select table_name,grantee,privilege_type from information_schema.role_table_grants where table_schema='public' and table_name like 'wardrobe_%' order by table_name,grantee,privilege_type;
select event_object_table,trigger_name,action_statement from information_schema.triggers where trigger_schema='public' order by event_object_table,trigger_name;
select schemaname,tablename from pg_tables where schemaname='supabase_migrations' order by tablename;
-- If a ledger exists, inspect its documented schema before requesting its version metadata.
-- Storage bucket metadata/policies require separate read approval; never list object names/photos.
