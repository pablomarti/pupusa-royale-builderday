-- Input validation, catalog validation, capacity bounds and nobody-chose settlement.
\set ON_ERROR_STOP 1

-- Nicknames -----------------------------------------------------------------------------

select tests.is(private.normalize_nickname(E'  Ana    María  '), 'Ana María', 'trim and collapse unicode spaces');
select tests.is(private.normalize_nickname(repeat('ñ', 20)), repeat('ñ', 20), '20 code points accepted');
select tests.is(private.normalize_nickname(repeat('🫓', 20)), repeat('🫓', 20), '20 emoji code points accepted');
select tests.ok(private.normalize_nickname(repeat('a', 21)) is null, '21 code points rejected');
select tests.ok(private.normalize_nickname('') is null, 'empty rejected');
select tests.ok(private.normalize_nickname('    ') is null, 'blank rejected');
select tests.ok(private.normalize_nickname(null) is null, 'null rejected');
select tests.ok(private.normalize_nickname(E'Ana\tB') is null, 'tab rejected');
select tests.ok(private.normalize_nickname(E'Ana\nB') is null, 'newline rejected');
select tests.ok(private.normalize_nickname(E'Ana​B') is null, 'zero-width space rejected');
select tests.ok(private.normalize_nickname(E'‮ana') is null, 'bidi override rejected');
select tests.is(private.normalize_nickname('<b>Ana</b>'), '<b>Ana</b>', 'markup kept as plain text');

-- Room/run lookups and invalid input ---------------------------------------------------------

select tests.reset('precio-una-ronda-v1');

do $$
declare
  v jsonb;
begin
  v := tests.rpc('ana', format('select public.join_room(%L, %L, null)', gen_random_uuid(), 'Ana'));
  perform tests.ok(v ->> 'code' = 'ROOM_NOT_FOUND' and v -> 'snapshot' = 'null'::jsonb and not (v ->> 'ok')::boolean,
    'unknown room: ROOM_NOT_FOUND with null snapshot');
  v := tests.rpc('ana', format('select public.get_snapshot(%L, null)', gen_random_uuid()));
  perform tests.is(v ->> 'code', 'ROOM_NOT_FOUND', 'snapshot of unknown room');
  v := tests.rpc('ana', format('select public.advance_room(%L, null)', gen_random_uuid()));
  perform tests.is(v ->> 'code', 'ROOM_NOT_FOUND', 'advance unknown room');

  v := tests.join('ana', '   ');
  perform tests.ok(v ->> 'code' = 'INVALID_NICKNAME' and v -> 'snapshot' <> 'null'::jsonb, 'invalid nickname keeps a safe snapshot');
  perform tests.is((select count(*)::text from private.runs), '0', 'invalid join creates no run');
  perform tests.is((select count(*)::text from private.room_members), '0', 'invalid join creates no membership');

  perform tests.is(tests.rpc('ana', format('select public.advance_room(%L, null)', tests.room())) ->> 'code',
    'NOT_JOINED', 'advance requires membership');

  perform tests.join('ana');
  perform tests.is(tests.rpc('ana', format('select public.advance_room(%L, %L)', tests.room(), gen_random_uuid())) ->> 'code',
    'RUN_NOT_FOUND', 'advance unknown run');
  perform tests.is(tests.submit('ana', 'precio-100') ->> 'code', 'NOT_CHOOSING', 'cannot submit in lobby');
  perform tests.is(tests.replay('ana', tests.current_run()) ->> 'code', 'RUN_NOT_FINISHED', 'cannot replay a lobby');
end
$$;

-- Nobody chooses: all zero, all pools unclaimed, no champion -------------------------------

select tests.reset('precio-una-ronda-v1');

do $$
declare
  v jsonb;
begin
  perform tests.join('ana');
  perform tests.join('bea');
  perform tests.step('ana', 'choosing');
  v := tests.step('bea', 'reveal');
  perform tests.is((select string_agg(format('%s:%s:%s', x ->> 'count', x ->> 'payout_cents', x ->> 'unclaimed_pool_cents'), ' ')
    from jsonb_array_elements(v -> 'snapshot' -> 'reveal' -> 'options') x),
    '0:0:1200 0:0:1200 0:0:1200', 'every pool unclaimed');
  perform tests.ok((select bool_and(x -> 'choice_option_id' = 'null'::jsonb and (x ->> 'award_cents') = '0')
    from jsonb_array_elements(v -> 'snapshot' -> 'reveal' -> 'results') x), 'every award zero, choices null');
  v := tests.step('ana', 'finished');
  perform tests.is((v -> 'snapshot' -> 'final' -> 'champion_ids')::text, '[]', 'no champion without a positive total');
  perform tests.is((select string_agg(x ->> 'title', ',') from jsonb_array_elements(v -> 'snapshot' -> 'final' -> 'results') x),
    'El comal te espera,El comal te espera', 'no-choice titles');
  perform tests.is(format('%s %s', v -> 'snapshot' -> 'me' -> 'record' ->> 'best_cents',
    v -> 'snapshot' -> 'me' -> 'record' ->> 'is_new_best'), '0 true', 'zero completion still establishes a best');
end
$$;

-- Capacity: 50 contestants, 100 spectators, ROOM_FULL without enrollment -------------------

select tests.reset('precio-una-ronda-v1');

do $$
declare
  v jsonb;
  i integer;
begin
  for i in 1..50 loop
    v := tests.join('h' || i);
    if v -> 'data' ->> 'role' is distinct from 'participant' then
      raise exception 'not ok - human % expected participant, got %', i, v;
    end if;
  end loop;
  perform tests.is((select count(*)::text from private.participants where run_id = tests.current_run()), '50', '50 contestants seated');

  for i in 1..100 loop
    v := tests.join('s' || i);
    if v -> 'data' ->> 'role' is distinct from 'spectator' then
      raise exception 'not ok - spectator % expected spectator, got %', i, v;
    end if;
  end loop;
  perform tests.ok(true, 'overflow contestants become spectators up to 100');

  v := tests.join('overflow');
  perform tests.ok(v ->> 'code' = 'ROOM_FULL' and v -> 'snapshot' <> 'null'::jsonb, 'ROOM_FULL beyond both quotas');
  perform tests.ok(not exists (select 1 from private.room_members where user_id = tests.uid('overflow')),
    'ROOM_FULL records no membership');
  perform tests.ok(not exists (select 1 from private.run_spectators where user_id = tests.uid('overflow')),
    'ROOM_FULL enrolls nobody');

  perform tests.is(tests.join('h7') -> 'data' ->> 'role', 'participant', 'existing contestant reconnects when full');
  perform tests.is(tests.join('s42') -> 'data' ->> 'role', 'spectator', 'existing spectator reconnects when full');

  perform tests.step('h1', 'choosing');
  perform tests.is((select participant_count::text from private.runs where id = tests.current_run()), '50', 'N=50, no computers');
  perform tests.is((select max(pool_cents)::text from private.round_options where round_id = tests.current_round()),
    '30000', 'pools scale with N');
  perform tests.step('h1', 'reveal');
  perform tests.step('h1', 'finished');

  -- Successor quota is fresh; membership alone does not grant a seat beyond quota.
  v := tests.replay('s1', tests.current_run());
  perform tests.is(format('%s %s', v -> 'data' ->> 'created', v -> 'data' ->> 'role'), 'true participant',
    'spectator may opt into the successor');
  perform tests.is((select count(*)::text from private.run_spectators where run_id = tests.current_run()), '0',
    'successor starts with no spectators');
end
$$;

-- Catalog validation ---------------------------------------------------------------------------

create function tests.manifest_error(p_patch jsonb, p_path text[] default null) returns text
language plpgsql as $$
declare
  v_def jsonb := jsonb_build_object(
    'manifest_id', 'test-bad', 'rules_version', 'sales-pool-v1', 'bots_enabled', false,
    'lobby_seconds', 5, 'choosing_seconds', 15, 'reveal_seconds', 6,
    'rounds', jsonb_build_array(jsonb_build_object(
      'scenario_id', 'lugar-salida-v1', 'type', 'lugar', 'prompt', 'p', 'help', 'h', 'payout_multiplier', 1,
      'options', jsonb_build_array(
        jsonb_build_object('option_id', 'a', 'label', 'A', 'pool_cents_per_participant', 600),
        jsonb_build_object('option_id', 'b', 'label', 'B', 'pool_cents_per_participant', 600)))));
begin
  if p_path is null then
    v_def := v_def || p_patch;
  else
    v_def := jsonb_set(v_def, p_path, p_patch);
  end if;
  insert into private.manifests (manifest_id, rules_version, definition) values ('test-bad', 'sales-pool-v1', v_def);
  raise exception 'accepted' using errcode = 'ZZ000';  -- roll the accepted insert back
exception when others then
  return case when sqlstate = 'ZZ000' then 'OK' else sqlstate end;
end
$$;

select tests.is(tests.manifest_error('{}'), 'OK', 'baseline test manifest is valid');
select tests.is(tests.manifest_error('[{"option_id":"a","label":"A","pool_cents_per_participant":600}]', '{rounds,0,options}'),
  '22023', 'one option rejected');
select tests.is(tests.manifest_error('3', '{rounds,0,payout_multiplier}'), '22023', 'multiplier 3 rejected');
select tests.is(tests.manifest_error('1.5', '{rounds,0,payout_multiplier}'), '22023', 'fractional multiplier rejected');
select tests.is(tests.manifest_error('"a"', '{rounds,0,options,1,option_id}'), '22023', 'duplicate option id rejected');
select tests.is(tests.manifest_error('20001', '{rounds,0,options,0,pool_cents_per_participant}'), '22023',
  'pool above 1,000,000 cents at N=50 rejected');
select tests.is(tests.manifest_error('"subasta"', '{rounds,0,type}'), '22023', 'unknown round type rejected');
select tests.is(tests.manifest_error('[]', '{rounds}'), '22023', 'empty manifest rejected');
select tests.is(tests.manifest_error((select jsonb_agg(r) from (select definition -> 'rounds' -> 0 as r
    from private.manifests, generate_series(1, 11) where manifest_id = 'precio-una-ronda-v1') x), '{rounds}'),
  '22023', 'eleven rounds rejected');
select tests.is(tests.manifest_error('100', '{rounds,0,options,0,price_cents}'), '22023',
  'price on a non-precio option rejected');
select tests.is(tests.manifest_error('"other-id"', '{manifest_id}'), '22023', 'definition id mismatch rejected');

do $$
begin
  begin
    update private.manifests set definition = definition where manifest_id = 'seis-rondas-v1';
    raise exception 'not ok - manifest update allowed';
  exception when sqlstate '55000' then
    perform tests.ok(true, 'seeded manifests are immutable');
  end;
end
$$;

drop function tests.manifest_error(jsonb, text[]);
