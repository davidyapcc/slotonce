-- Sanity checks that every later test file depends on.
begin;
select plan(3);

select has_extension('pgtap', 'pgTAP is installed');
select has_function('public', 'create_shop', array['text', 'text', 'text'], 'create_shop() exists');

-- Every table in public must have RLS switched on. A new table without it
-- would be readable and writable by any signed-in user.
select is_empty(
  $$ select c.relname from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $$,
  'every public table has row level security enabled'
);

select * from finish();
rollback;
