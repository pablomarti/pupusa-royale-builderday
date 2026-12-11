-- Test-only helpers. Run as the local superuser after the migration.
-- RPCs are always invoked through tests.rpc(), which switches to the real browser role
-- (authenticated/anon) with Supabase-style JWT claims, exactly like PostgREST does.

drop schema if exists tests cascade;
create schema tests;

create function tests.ok(p_condition boolean, p_message text) returns void
language plpgsql as $$
begin
  if p_condition is distinct from true then
    raise exception 'not ok - %', p_message;
  end if;
  raise notice 'ok - %', p_message;
end
$$;

create function tests.is(p_actual text, p_expected text, p_message text) returns void
language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'not ok - % (got %, expected %)', p_message,
      coalesce(p_actual, 'NULL'), coalesce(p_expected, 'NULL');
  end if;
  raise notice 'ok - %', p_message;
end
$$;

create function tests.room() returns uuid
language sql immutable as $$ select '00000000-0000-4000-8000-000000000001'::uuid $$;

create function tests.uid(p_name text) returns uuid
language sql immutable as $$ select md5('pupusa-test-user:' || p_name)::uuid $$;

-- p_user null => anon key without a user; '' => authenticated role without sub.
create function tests.rpc(p_user text, p_sql text) returns jsonb
language plpgsql as $$
declare
  v_result jsonb;
begin
  perform set_config('request.jwt.claims', case
    when p_user is null then '{"role":"anon"}'
    when p_user = '' then '{"role":"authenticated"}'
    else jsonb_build_object('sub', tests.uid(p_user), 'role', 'authenticated', 'is_anonymous', true)::text
  end, true);
  perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
  execute p_sql into v_result;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return v_result;
end
$$;

-- Runs a statement as a browser role and returns 'OK' or the SQLSTATE it failed with.
create function tests.exec_as(p_user text, p_sql text) returns text
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', case
    when p_user is null then '{"role":"anon"}'
    when p_user = '' then '{"role":"authenticated"}'
    else jsonb_build_object('sub', tests.uid(p_user), 'role', 'authenticated')::text
  end, true);
  perform set_config('role', case when p_user is null then 'anon' else 'authenticated' end, true);
  execute p_sql;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  return 'OK';
exception when others then
  return sqlstate;
end
$$;

create function tests.current_run() returns uuid
language sql stable as $$ select current_run_id from private.rooms where id = tests.room() $$;

create function tests.current_round() returns uuid
language sql stable as $$ select current_round_id from private.runs where id = tests.current_run() $$;

create function tests.participant(p_user text, p_run uuid default null) returns uuid
language sql stable as $$
  select id from private.participants
  where run_id = coalesce(p_run, tests.current_run()) and user_id = tests.uid(p_user)
$$;

create function tests.join(p_user text, p_nickname text default null, p_expected_run uuid default null)
returns jsonb language sql as $$
  select tests.rpc(p_user, format('select public.join_room(%L::uuid, %L, %L::uuid)',
    tests.room(), coalesce(p_nickname, initcap(p_user)), p_expected_run))
$$;

create function tests.snap(p_user text, p_run uuid default null) returns jsonb
language sql as $$
  select tests.rpc(p_user, format('select public.get_snapshot(%L::uuid, %L::uuid)', tests.room(), p_run))
$$;

create function tests.submit(p_user text, p_option text, p_round uuid default null, p_run uuid default null)
returns jsonb language sql as $$
  select tests.rpc(p_user, format('select public.submit_choice(%L::uuid, %L::uuid, %L::uuid, %L)',
    tests.room(), coalesce(p_run, tests.current_run()), coalesce(p_round, tests.current_round()), p_option))
$$;

create function tests.advance(p_user text, p_run uuid default null) returns jsonb
language sql as $$
  select tests.rpc(p_user, format('select public.advance_room(%L::uuid, %L::uuid)',
    tests.room(), coalesce(p_run, tests.current_run())))
$$;

create function tests.replay(p_user text, p_finished_run uuid, p_nickname text default null)
returns jsonb language sql as $$
  select tests.rpc(p_user, format('select public.replay_room(%L::uuid, %L::uuid, %L)',
    tests.room(), p_finished_run, coalesce(p_nickname, initcap(p_user))))
$$;

-- Moves the current phase deadline into the past (instead of sleeping in tests).
create function tests.expire(p_ago interval default interval '1 millisecond') returns void
language plpgsql as $$
declare
  v_run private.runs%rowtype;
begin
  select * into strict v_run from private.runs where id = tests.current_run();
  if v_run.status = 'lobby' then
    update private.runs set lobby_deadline_at = clock_timestamp() - p_ago where id = v_run.id;
  elsif v_run.status = 'choosing' then
    update private.rounds set choosing_deadline_at = clock_timestamp() - p_ago where id = v_run.current_round_id;
  elsif v_run.status = 'reveal' then
    update private.rounds set reveal_deadline_at = clock_timestamp() - p_ago where id = v_run.current_round_id;
  end if;
end
$$;

-- Expire the current phase and advance once, asserting that exactly one transition happened.
create function tests.step(p_user text, p_expected_to text) returns jsonb
language plpgsql as $$
declare
  v jsonb;
begin
  perform tests.expire();
  v := tests.advance(p_user);
  if v ->> 'code' <> 'OK' or (v -> 'data' ->> 'advanced')::boolean is not true
     or v -> 'data' ->> 'to' <> p_expected_to then
    raise exception 'not ok - step to % failed: %', p_expected_to, v -> 'data';
  end if;
  return v;
end
$$;

-- Submit each {user: option} pick (null option = no choice) then settle the round.
create function tests.play_round(p_picks jsonb, p_driver text) returns jsonb
language plpgsql as $$
declare
  v_pick record;
  v jsonb;
begin
  for v_pick in select key, value #>> '{}' as option_id from jsonb_each(p_picks) loop
    if v_pick.option_id is not null then
      v := tests.submit(v_pick.key, v_pick.option_id);
      if v ->> 'code' <> 'OK' then
        raise exception 'not ok - % could not submit %: %', v_pick.key, v_pick.option_id, v ->> 'code';
      end if;
    end if;
  end loop;
  return tests.step(p_driver, 'reveal');
end
$$;

create function tests.award(p_user text, p_round_index integer, p_run uuid default null) returns integer
language sql stable as $$
  select rr.award_cents
  from private.round_results rr
  join private.rounds rd on rd.id = rr.round_id
  where rd.run_id = coalesce(p_run, tests.current_run()) and rd.round_index = p_round_index
    and rr.participant_id = tests.participant(p_user, coalesce(p_run, tests.current_run()))
$$;

create function tests.reset(p_manifest text default 'seis-rondas-v1') returns void
language plpgsql as $$
begin
  perform set_config('session_replication_role', 'replica', true);
  delete from private.run_records;
  delete from private.personal_bests;
  delete from private.round_results;
  delete from private.choices;
  delete from private.computer_plans;
  delete from private.round_options;
  delete from private.rounds;
  delete from private.run_spectators;
  delete from private.participants;
  update private.rooms set current_run_id = null, version = 0, manifest_id = p_manifest;
  update public.room_signals set current_run_id = null, version = 0;
  delete from private.runs;
  delete from private.room_members;
  perform set_config('session_replication_role', 'origin', true);
end
$$;
