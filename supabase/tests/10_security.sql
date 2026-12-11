-- Grants, RLS, publication, hidden choices and denied direct writes.
\set ON_ERROR_STOP 1

-- Catalog-level contract --------------------------------------------------------------

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.join_room(uuid,text,uuid)', 'public.get_snapshot(uuid,uuid)',
    'public.submit_choice(uuid,uuid,uuid,text)', 'public.advance_room(uuid,uuid)',
    'public.replay_room(uuid,uuid,text)']
  loop
    perform tests.ok(not (select prosecdef from pg_proc where oid = v_fn::regprocedure),
      v_fn || ' is SECURITY INVOKER');
    perform tests.ok((select proconfig from pg_proc where oid = v_fn::regprocedure) = array['search_path=""'],
      v_fn || ' pins an empty search_path');
    perform tests.ok(has_function_privilege('authenticated', v_fn, 'execute'), v_fn || ' executable by authenticated');
    perform tests.ok(not has_function_privilege('anon', v_fn, 'execute'), v_fn || ' not executable by anon');
  end loop;

  foreach v_fn in array array[
    'private.join_room(uuid,text,uuid)', 'private.get_snapshot(uuid,uuid)',
    'private.submit_choice(uuid,uuid,uuid,text)', 'private.advance_room(uuid,uuid)',
    'private.replay_room(uuid,uuid,text)']
  loop
    perform tests.ok((select prosecdef from pg_proc where oid = v_fn::regprocedure),
      v_fn || ' is SECURITY DEFINER');
    perform tests.is((select proowner::regrole::text from pg_proc where oid = v_fn::regprocedure),
      'pupusa_engine', v_fn || ' owned by pupusa_engine');
  end loop;
end
$$;

select tests.is((
  select count(*)::text from pg_proc p
  where p.pronamespace = 'private'::regnamespace
    and (p.proconfig is null or not ('search_path=""' = any (p.proconfig)))
), '0', 'every private function pins search_path to empty');

select tests.is((
  select string_agg(p.proname, ',' order by p.proname) from pg_proc p
  where p.pronamespace = 'private'::regnamespace
    and has_function_privilege('authenticated', p.oid, 'execute')
), 'advance_room,get_snapshot,join_room,replay_room,submit_choice',
  'authenticated may execute only the five private RPC helpers');

select tests.is((
  select count(*)::text from pg_proc p
  where p.pronamespace = 'private'::regnamespace
    and (has_function_privilege('anon', p.oid, 'execute') or p.proacl is null)
), '0', 'anon/PUBLIC execute nothing in private');

select tests.ok((select not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole
                 from pg_roles where rolname = 'pupusa_engine'), 'engine role is non-login and unprivileged');

select tests.ok(not has_schema_privilege('anon', 'private', 'usage'), 'anon has no private schema usage');

select tests.is((
  select count(*)::text from pg_class c
  where c.relnamespace = 'private'::regnamespace and c.relkind = 'r'
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
      or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger'))
), '0', 'browser roles hold no private table privileges');

select tests.is((
  select count(*)::text from pg_class c
  where c.relnamespace = 'private'::regnamespace and c.relkind = 'r' and not c.relrowsecurity
), '0', 'RLS enabled on every private table');

select tests.is((
  select count(*)::text from pg_policies
  where schemaname = 'private' and not (roles = array['pupusa_engine']::name[])
), '0', 'private policies target only the engine');

select tests.ok((select relrowsecurity from pg_class where oid = 'public.room_signals'::regclass),
  'RLS enabled on room_signals');
select tests.ok(has_table_privilege('authenticated', 'public.room_signals', 'select'), 'authenticated reads room_signals');
select tests.ok(not has_table_privilege('authenticated', 'public.room_signals', 'insert,update,delete,truncate'),
  'authenticated cannot write room_signals');
select tests.ok(not has_table_privilege('anon', 'public.room_signals', 'select,insert,update,delete,truncate'),
  'anon has no room_signals access');

select tests.is((
  select string_agg(schemaname || '.' || tablename, ',') from pg_publication_tables
  where pubname = 'supabase_realtime'
), 'public.room_signals', 'room_signals is the only realtime relation');

select tests.is((
  select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
  where table_schema = 'public' and table_name = 'room_signals'
), 'room_id,current_run_id,version', 'room_signals carries ids and version only');

-- Runtime: hidden choices and denied writes --------------------------------------------

select tests.reset('precio-una-ronda-v1');

do $$
declare
  v jsonb;
  v_snap jsonb;
  v_run uuid;
  v_round uuid;
begin
  perform tests.is(tests.rpc(null, format('select 1::text::jsonb'))::text, '1', 'anon can run plain SQL in tests');
  perform tests.is(tests.exec_as(null, format('select public.get_snapshot(%L, null)', tests.room())), '42501',
    'anon cannot call get_snapshot');
  perform tests.is(tests.exec_as(null, format('select private.join_room(%L, %L, null)', tests.room(), 'X')), '42501',
    'anon cannot call private helpers');
  perform tests.is(tests.exec_as('', format('select public.get_snapshot(%L, null)', tests.room())), '28000',
    'authenticated role without auth.uid() is rejected through the error channel');
  perform tests.is(tests.exec_as(null, 'select * from public.room_signals'), '42501', 'anon cannot read room_signals');

  perform tests.is(tests.join('ana') ->> 'code', 'OK', 'ana joins');
  perform tests.is(tests.join('bea') ->> 'code', 'OK', 'bea joins');
  perform tests.step('bea', 'choosing');
  v_run := tests.current_run();
  v_round := tests.current_round();

  perform tests.is(tests.submit('ana', 'precio-100') ->> 'code', 'OK', 'ana submits');
  perform tests.is(tests.submit('bea', 'precio-150') ->> 'code', 'OK', 'bea submits');

  -- Each player sees only their own pending choice; projector sees none.
  v_snap := tests.snap('bea') -> 'snapshot';
  perform tests.is(v_snap -> 'me' -> 'choice' ->> 'option_id', 'precio-150', 'bea sees her own choice');
  perform tests.ok(v_snap -> 'reveal' = 'null'::jsonb, 'no reveal while choosing');
  perform tests.ok((v_snap - 'round')::text not like '%precio-100%', 'bea snapshot never mentions ana''s option');
  v_snap := tests.snap('ana') -> 'snapshot';
  perform tests.ok((v_snap - 'round')::text not like '%precio-150%', 'ana snapshot never mentions bea''s option');
  v_snap := tests.snap('proyector') -> 'snapshot';
  perform tests.is(v_snap -> 'me' ->> 'role', 'visitor', 'projector snapshot works without joining');
  perform tests.ok(v_snap -> 'me' -> 'choice' = 'null'::jsonb, 'projector sees no choice');
  perform tests.ok((v_snap - 'round')::text !~ 'precio-1', 'projector snapshot has no pending choices');
  perform tests.ok(v_snap::text not like '%' || tests.uid('ana') || '%', 'snapshots never expose auth user ids');
  perform tests.ok(tests.participant('proyector') is null, 'projector snapshot creates no contestant');

  -- Realtime row is readable but carries no secrets.
  v := tests.rpc('bea', 'select to_jsonb(s) from public.room_signals s');
  perform tests.is((select string_agg(k, ',' order by k) from jsonb_object_keys(v) k),
    'current_run_id,room_id,version', 'room_signals row exposes only ids and version');

  -- Direct table access and privileged internals are denied.
  perform tests.is(tests.exec_as('bea', 'select * from private.choices'), '42501', 'cannot read private.choices');
  perform tests.is(tests.exec_as('bea', 'select * from private.computer_plans'), '42501', 'cannot read computer plans');
  perform tests.is(tests.exec_as('bea', 'select * from private.participants'), '42501', 'cannot read participants');
  perform tests.is(tests.exec_as('bea', format(
    'insert into private.choices values (%L, %L, %L, %L, now())',
    v_round, tests.participant('ana'), v_run, 'precio-200')), '42501', 'cannot insert a choice directly');
  perform tests.is(tests.exec_as('bea', 'update private.participants set total_cents = 999999'), '42501',
    'cannot write scores');
  perform tests.is(tests.exec_as('bea', 'update public.room_signals set version = version + 1'), '42501',
    'cannot update room_signals');
  perform tests.is(tests.exec_as('bea', format('delete from public.room_signals where room_id = %L', tests.room())),
    '42501', 'cannot delete room_signals');
  perform tests.is(tests.exec_as('bea', format('select private.settle_round(%L, %L, now())', v_run, v_round)),
    '42501', 'cannot invoke settlement helper');
  perform tests.is(tests.exec_as('bea', format('select private.touch_room(%L)', tests.room())), '42501',
    'cannot invoke version helper');
  perform tests.is(tests.exec_as('bea', format('select private.build_snapshot(%L, null, %L, now())',
    tests.room(), tests.uid('ana'))), '42501', 'cannot build a snapshot for another user');

  -- Calling a granted helper directly still validates the caller.
  v := tests.rpc('mallory', format('select private.advance_room(%L, %L)', tests.room(), v_run));
  perform tests.is(v ->> 'code', 'NOT_JOINED', 'direct helper call by non-member is rejected');
  v := tests.rpc('mallory', format('select private.submit_choice(%L, %L, %L, %L)',
    tests.room(), v_run, v_round, 'precio-100'));
  perform tests.is(v ->> 'code', 'NOT_JOINED', 'non-member cannot submit');

  -- Late joiner spectates and cannot submit or alter N.
  v := tests.join('mallory');
  perform tests.is(v -> 'data' ->> 'role', 'spectator', 'late joiner becomes spectator');
  perform tests.is(tests.submit('mallory', 'precio-200') ->> 'code', 'NOT_PARTICIPANT', 'spectator cannot submit');
  perform tests.is((select count(*)::text from private.choices where round_id = v_round), '2',
    'only the two accepted choices exist');
  perform tests.is((select participant_count::text from private.runs where id = v_run), '2', 'N unchanged by late join');
end
$$;
