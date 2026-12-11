-- Solo run with labeled computers fixed at roster lock, late spectator, explicit replay,
-- preserved receipts and scoped personal bests.
\set ON_ERROR_STOP 1

select tests.reset('seis-rondas-v1');

create temporary table solo_plan as select * from private.computer_plans where false;
create temporary table solo_ids (name text primary key, id uuid);

do $$
declare
  v jsonb;
  v_snap jsonb;
  v_run uuid;
  v_ana uuid;
  v_round uuid;
  v_index integer;
  v_pick text;
begin
  v := tests.join('ana');
  v_ana := (v -> 'data' ->> 'participant_id')::uuid;
  v := tests.step('ana', 'choosing');
  v_run := tests.current_run();
  v_snap := v -> 'snapshot';

  perform tests.is(v_snap -> 'run' ->> 'participant_count', '3', 'solo roster fills to three');
  perform tests.is((select string_agg(format('%s|%s', x ->> 'kind', x ->> 'nickname'), ',' order by x ->> 'nickname')
    from jsonb_array_elements(v_snap -> 'roster') x),
    'human|Ana,computer|Comal 1 · computadora,computer|Comal 2 · computadora', 'two honestly labeled computers');
  perform tests.is((select count(*)::text from private.computer_plans where run_id = v_run), '12',
    'full computer plan persisted at roster lock');
  perform tests.ok((select bool_and(cp.planned_at = rd.choosing_opened_at) from private.computer_plans cp
    join private.rounds rd on rd.run_id = cp.run_id and rd.round_index = 1 where cp.run_id = v_run),
    'plan fixed at the lobby transition, before any human submission');
  perform tests.is((select count(*)::text from private.choices c join private.participants p on p.id = c.participant_id
    where c.run_id = v_run and p.kind = 'human'), '0', 'no human choice existed when plans were fixed');
  perform tests.ok((select bool_and(o.option_id is not null) from private.computer_plans cp
    join private.round_options o on o.round_id = cp.round_id and o.option_id = cp.option_id where cp.run_id = v_run),
    'every planned option belongs to its round');
  perform tests.ok((v_snap - 'round')::text !~ 'precio-', 'computer choices not projected while choosing');
  perform tests.ok(v_snap::text not like '%' || (select bot_seed from private.runs where id = v_run) || '%', 'seed never projected');
  insert into solo_plan select * from private.computer_plans where run_id = v_run;
  insert into solo_ids values ('run1', v_run), ('ana1', v_ana);

  -- Late visitor spectates; refresh preserves identity and choice.
  v := tests.join('bea');
  perform tests.is(v -> 'data' ->> 'role', 'spectator', 'late visitor spectates');
  perform tests.is(tests.submit('bea', 'precio-100') ->> 'code', 'NOT_PARTICIPANT', 'spectator cannot submit');
  perform tests.is(tests.submit('ana', 'precio-150') ->> 'code', 'OK', 'ana submits round 1');
  v := tests.join('ana');
  perform tests.is(v -> 'data' ->> 'participant_id', v_ana::text, 'refresh keeps participant id');
  perform tests.is(v -> 'snapshot' -> 'me' -> 'choice' ->> 'option_id', 'precio-150', 'refresh keeps own choice');
  perform tests.is(tests.snap('bea') -> 'snapshot' -> 'me' ->> 'role', 'spectator', 'spectator role in snapshot');
  perform tests.is((select participant_count::text from private.runs where id = v_run), '3', 'late join leaves N unchanged');

  -- Play all six rounds; ana always takes the first option (already chosen in round 1).
  for v_index in 1..6 loop
    v_round := tests.current_round();
    if v_index > 1 then
      v_pick := (select option_id from private.round_options where round_id = v_round and position = 1);
      perform tests.is(tests.submit('ana', v_pick) ->> 'code', 'OK', 'ana submits round ' || v_index);
    end if;
    perform tests.step('ana', 'reveal');
    perform tests.ok(not exists (
      select 1 from private.computer_plans cp
      left join private.choices c on c.round_id = cp.round_id and c.participant_id = cp.participant_id
      where cp.round_id = v_round and c.option_id is distinct from cp.option_id),
      'round ' || v_index || ' computer choices equal the stored plan');
    perform tests.ok(not exists (
      select 1 from private.round_results a join private.round_results b
        on a.round_id = b.round_id and a.choice_option_id = b.choice_option_id and a.award_cents <> b.award_cents
      where a.round_id = v_round), 'round ' || v_index || ' identical choices earn identical awards');
    perform tests.step('ana', case when v_index < 6 then 'choosing' else 'finished' end);
  end loop;

  perform tests.ok(not exists (
    select * from private.computer_plans where run_id = v_run
    except select * from solo_plan), 'computer plan unchanged through the run');
  v_snap := tests.snap('ana') -> 'snapshot';
  perform tests.is(v_snap -> 'me' -> 'record' ->> 'scope', 'sales-pool-v1/seis-rondas-v1/n3', 'solo scope includes N=3');
  perform tests.ok((v_snap -> 'me' -> 'record' ->> 'is_new_best')::boolean, 'first solo completion is a new best');
  perform tests.is((select count(*)::text from private.run_records where run_id = v_run), '1', 'computers get no records');
  perform tests.ok(tests.snap('bea') -> 'snapshot' -> 'me' -> 'record' = 'null'::jsonb, 'spectator has no record');
  perform tests.is(jsonb_array_length(v_snap -> 'final' -> 'results')::text, '3', 'final lists computers too');
end
$$;

-- Replay: explicit opt-in, one successor, old receipt preserved --------------------------

do $$
declare
  v jsonb;
  v_old uuid := (select id from solo_ids where name = 'run1');
  v_old_snap jsonb;
  v_new uuid;
begin
  v_old_snap := tests.snap('ana', v_old) -> 'snapshot';

  perform tests.is(tests.replay('zoe', v_old) ->> 'code', 'NOT_JOINED', 'non-member cannot replay');
  perform tests.is(tests.replay('bea', gen_random_uuid()) ->> 'code', 'RUN_NOT_FOUND', 'unknown run cannot replay');
  perform tests.is(tests.replay('bea', v_old, '   ') ->> 'code', 'INVALID_NICKNAME', 'replay validates nickname');

  v := tests.replay('bea', v_old);
  perform tests.is(format('%s %s %s', v ->> 'code', v -> 'data' ->> 'created', v -> 'data' ->> 'role'),
    'OK true participant', 'first replay creates the successor and enrolls the caller');
  v_new := tests.current_run();
  perform tests.ok(v_new <> v_old, 'successor has a new run id');
  perform tests.is((select predecessor_run_id from private.runs where id = v_new)::text, v_old::text, 'successor links predecessor');
  perform tests.is(v -> 'snapshot' -> 'run' ->> 'phase', 'lobby', 'successor starts in lobby');
  perform tests.is((select string_agg(x ->> 'total_cents', ',') from jsonb_array_elements(v -> 'snapshot' -> 'roster') x),
    '0', 'successor starts at zero with only opted-in humans');

  perform tests.is(tests.replay('bea', v_old) -> 'data' ->> 'participant_id', tests.participant('bea')::text,
    'repeat replay keeps the same seat');
  v := tests.replay('ana', v_old);
  perform tests.is(format('%s %s', v -> 'data' ->> 'created', v -> 'data' ->> 'role'), 'false participant',
    'second replayer joins the existing successor');
  perform tests.is((select count(*)::text from private.runs), '2', 'never a second successor');
  perform tests.is((select count(*)::text from private.participants where run_id = v_new), '2', 'each caller enrolled once');

  perform tests.is(tests.replay('ana', v_new) ->> 'code', 'RUN_NOT_FINISHED', 'cannot replay an unfinished run');
  perform tests.is(tests.advance('ana', v_old) ->> 'code', 'STALE_RUN', 'advancing the old run is stale');

  perform tests.step('ana', 'choosing');
  perform tests.is((select count(*)::text from private.participants where run_id = v_new and kind = 'computer'), '1',
    'two humans get exactly one computer');
  perform tests.is((select participant_count::text from private.runs where id = v_new), '3', 'N=3');

  -- Old receipt unchanged and still addressable.
  v := tests.snap('ana', v_old);
  perform tests.is((v -> 'snapshot' -> 'me' -> 'record')::text, (v_old_snap -> 'me' -> 'record')::text,
    'old record receipt unchanged');
  perform tests.is((v -> 'snapshot' -> 'final')::text, (v_old_snap -> 'final')::text, 'old final unchanged');
  perform tests.is(v -> 'snapshot' ->> 'current_run_id', v_new::text, 'old view still names the current run');
  perform tests.is(v -> 'snapshot' -> 'run' ->> 'id', v_old::text, 'explicit run id selects the old run');
  perform tests.is(tests.rpc('ana', format('select public.get_snapshot(%L, %L)', tests.room(), gen_random_uuid())) ->> 'code',
    'RUN_NOT_FOUND', 'unknown explicit run is RUN_NOT_FOUND');
end
$$;

-- Personal-best equality and scope separation (one-round manifest, solo, no computers) ------

update private.rooms set manifest_id = 'precio-una-ronda-v1' where id = tests.room();

do $$
declare
  v jsonb;
  v_prev uuid;
  v_record jsonb;
  v_seis_best integer := (select best_cents from private.personal_bests
    where user_id = tests.uid('ana') and manifest_id = 'seis-rondas-v1' and participant_count = 3);
begin
  -- Finish the six-round successor quickly with no human choices.
  for i in 1..6 loop
    perform tests.step('ana', 'reveal');
    perform tests.step('ana', case when i < 6 then 'choosing' else 'finished' end);
  end loop;
  perform tests.ok(v_seis_best > 0, 'solo run produced a positive best');
  v_record := tests.snap('ana') -> 'snapshot' -> 'me' -> 'record';
  perform tests.is(format('%s %s %s %s %s', v_record ->> 'scope', v_record ->> 'previous_best_cents',
    v_record ->> 'best_cents', v_record ->> 'is_new_best', v_record ->> 'equals_best'),
    format('sales-pool-v1/seis-rondas-v1/n3 %s %s false false', v_seis_best, v_seis_best),
    'same scope (N=3, different human/computer mix) compares with previous best');
  perform tests.is((select best_cents from private.personal_bests
    where user_id = tests.uid('ana') and manifest_id = 'seis-rondas-v1' and participant_count = 3)::text,
    v_seis_best::text, 'lower score keeps the stored best');

  -- New manifest scope: solo, N=1.
  v_prev := tests.current_run();
  perform tests.is(tests.replay('ana', v_prev) -> 'data' ->> 'created', 'true', 'replay into one-round manifest');
  perform tests.step('ana', 'choosing');
  perform tests.submit('ana', 'precio-100');
  perform tests.step('ana', 'reveal');
  v := tests.step('ana', 'finished');
  v_record := v -> 'snapshot' -> 'me' -> 'record';
  perform tests.ok(v_record -> 'previous_best_cents' = 'null'::jsonb and v_record ->> 'best_cents' = '600'
    and (v_record ->> 'is_new_best')::boolean and v_record ->> 'scope' = 'sales-pool-v1/precio-una-ronda-v1/n1',
    'different manifest/N establishes a separate best');

  -- Equal score: equals_best only.
  v_prev := tests.current_run();
  perform tests.replay('ana', v_prev);
  perform tests.step('ana', 'choosing');
  perform tests.submit('ana', 'precio-200');
  perform tests.step('ana', 'reveal');
  v_record := tests.step('ana', 'finished') -> 'snapshot' -> 'me' -> 'record';
  perform tests.is(format('%s %s %s %s', v_record ->> 'previous_best_cents', v_record ->> 'best_cents',
    v_record ->> 'is_new_best', v_record ->> 'equals_best'), '600 600 false true', 'equality sets only equals_best');

  -- No choice: zero, neither flag; best stays.
  v_prev := tests.current_run();
  perform tests.replay('ana', v_prev);
  perform tests.step('ana', 'choosing');
  perform tests.step('ana', 'reveal');
  v := tests.step('ana', 'finished');
  v_record := v -> 'snapshot' -> 'me' -> 'record';
  perform tests.is(format('%s %s %s %s', v_record ->> 'previous_best_cents', v_record ->> 'best_cents',
    v_record ->> 'is_new_best', v_record ->> 'equals_best'), '600 600 false false', 'lower score sets neither flag');
  perform tests.is(v -> 'snapshot' -> 'final' -> 'results' -> 0 ->> 'title', 'El comal te espera', 'no-choice title');
  perform tests.is((v -> 'snapshot' -> 'final' -> 'champion_ids')::text, '[]', 'zero-total run has no champion');
end
$$;
