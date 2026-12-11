-- Gate B flow: join/idempotency, exact retries, due advances, reveal visibility,
-- abandoned room, and settlement rollback.
\set ON_ERROR_STOP 1

select tests.reset('precio-una-ronda-v1');

do $$
declare
  v jsonb;
  v_snap jsonb;
  v_run uuid;
  v_round uuid;
  v_receipt jsonb;
  v_version bigint;
  v_ana uuid;
  v_bea uuid;
begin
  -- Empty room
  v_snap := tests.snap('ana') -> 'snapshot';
  perform tests.ok(v_snap -> 'run' = 'null'::jsonb and v_snap -> 'current_run_id' = 'null'::jsonb
    and v_snap -> 'roster' = '[]'::jsonb, 'empty room has no run and an empty roster');
  perform tests.is(v_snap ->> 'contract_version', '1', 'contract_version is 1');

  -- Join creates exactly one lobby; joins are idempotent and never rename.
  v := tests.join('ana', '  Ana   la   Jefa ');
  perform tests.is(v ->> 'code', 'OK', 'first join succeeds');
  perform tests.is(v -> 'data' ->> 'role', 'participant', 'first joiner is a participant');
  v_ana := (v -> 'data' ->> 'participant_id')::uuid;
  v_snap := v -> 'snapshot';
  perform tests.is(v_snap -> 'run' ->> 'phase', 'lobby', 'join creates a lobby');
  perform tests.ok(v_snap -> 'run' -> 'participant_count' = 'null'::jsonb, 'lobby has provisional N');
  perform tests.ok(v_snap -> 'round' = 'null'::jsonb and v_snap -> 'reveal' = 'null'::jsonb
    and v_snap -> 'final' = 'null'::jsonb, 'lobby has no round/reveal/final');
  perform tests.is(v_snap -> 'roster' -> 0 ->> 'nickname', 'Ana la Jefa', 'nickname trimmed and collapsed');
  perform tests.is(v ->> 'server_time', v_snap ->> 'server_time', 'envelope and snapshot share server_time');
  v_run := tests.current_run();
  perform tests.is((select (lobby_deadline_at - created_at)::text from private.runs where id = v_run),
    '00:00:05', 'lobby deadline is 5s after first join');

  v := tests.join('ana', 'Otro nombre');
  perform tests.is(v -> 'data' ->> 'participant_id', v_ana::text, 'rejoin returns the same participant');
  perform tests.is((select nickname from private.participants where id = v_ana), 'Ana la Jefa', 'rejoin does not rename');

  v := tests.join('bea', 'Bea', gen_random_uuid());
  perform tests.is(v ->> 'code', 'STALE_RUN', 'expected-run mismatch is STALE_RUN');
  perform tests.is(v -> 'snapshot' ->> 'current_run_id', v_run::text, 'stale response identifies current run');
  perform tests.ok(tests.participant('bea') is null, 'stale join does not enroll');

  v := tests.join('bea', 'Bea', v_run);
  v_bea := (v -> 'data' ->> 'participant_id')::uuid;
  perform tests.is(v -> 'data' ->> 'role', 'participant', 'matching expected run enrolls bea');

  -- Not due yet: successful no-op
  v := tests.advance('ana');
  perform tests.is(v -> 'data' ->> 'advanced', 'false', 'advance before lobby deadline is a no-op');
  perform tests.is(v -> 'data' ->> 'to', 'lobby', 'still lobby');

  -- Lobby -> choosing, exactly one step
  v := tests.step('bea', 'choosing');
  v_snap := v -> 'snapshot';
  v_round := tests.current_round();
  perform tests.is(v_snap -> 'run' ->> 'participant_count', '2', 'roster frozen at N=2');
  perform tests.is(v_snap -> 'round' ->> 'index', '1', 'round 1 opens');
  perform tests.is(jsonb_array_length(v_snap -> 'round' -> 'options')::text, '3', 'three options');
  perform tests.is((select string_agg(x ->> 'pool_cents', ',') from jsonb_array_elements(v_snap -> 'round' -> 'options') x),
    '1200,1200,1200', 'Apertura pools are 600*N');
  perform tests.is(v_snap -> 'round' -> 'options' -> 0 ->> 'price_cents', '100', 'price exposed');
  perform tests.is(v_snap -> 'round' -> 'options' -> 0 ->> 'demand_units_per_participant', '6', 'demand exposed');
  perform tests.ok(v_snap -> 'round' -> 'reveal_deadline_at' = 'null'::jsonb, 'no reveal deadline while choosing');
  perform tests.is((select (choosing_deadline_at - choosing_opened_at)::text from private.rounds where id = v_round),
    '00:00:15', 'choosing lasts 15s from the actual transition');
  perform tests.is((select count(*)::text from private.participants where run_id = v_run and kind = 'computer'), '0',
    'gate-B manifest adds no computers');

  v := tests.advance('ana');
  perform tests.is(v -> 'data' ->> 'advanced', 'false', 'repeat advance during choosing is a no-op');

  -- Choices, exact retry, conflicting retry
  v_version := (select version from private.rooms where id = tests.room());
  v := tests.submit('ana', 'precio-100');
  v_receipt := v -> 'data';
  perform tests.is(v ->> 'code', 'OK', 'ana choice accepted');
  perform tests.is(v_receipt ->> 'duplicate', 'false', 'first receipt is not a duplicate');
  perform tests.is(v -> 'snapshot' -> 'me' -> 'choice' ->> 'option_id', 'precio-100', 'snapshot carries own choice');
  perform tests.is((select version from private.rooms where id = tests.room())::text, (v_version + 1)::text,
    'accepted choice bumps version');
  perform tests.is((select version from public.room_signals where room_id = tests.room())::text,
    (v_version + 1)::text, 'room_signals mirrors version');

  v := tests.submit('ana', 'precio-100');
  perform tests.is(v ->> 'code', 'OK', 'exact retry succeeds');
  perform tests.is(v -> 'data' ->> 'duplicate', 'true', 'exact retry is flagged duplicate');
  perform tests.is(v -> 'data' ->> 'accepted_at', v_receipt ->> 'accepted_at', 'exact retry returns original accepted_at');

  v := tests.submit('ana', 'precio-150');
  perform tests.is(v ->> 'code', 'ALREADY_SUBMITTED', 'different option is ALREADY_SUBMITTED');
  perform tests.is((select option_id from private.choices where round_id = v_round and participant_id = v_ana),
    'precio-100', 'stored choice is immutable');
  perform tests.is((select version from private.rooms where id = tests.room())::text, (v_version + 1)::text,
    'retries do not bump version');

  perform tests.is(tests.submit('bea', 'precio-999') ->> 'code', 'INVALID_OPTION', 'unknown option rejected');
  perform tests.is(tests.submit('bea', null) ->> 'code', 'INVALID_OPTION', 'null option rejected');
  perform tests.is(tests.submit('bea', 'precio-150', gen_random_uuid()) ->> 'code', 'ROUND_NOT_CURRENT',
    'wrong round rejected');
  perform tests.is(tests.submit('bea', 'precio-150', v_round, gen_random_uuid()) ->> 'code', 'RUN_NOT_FOUND',
    'unknown run rejected');
  perform tests.is(tests.submit('bea', 'precio-150') ->> 'code', 'OK', 'bea choice accepted');
  perform tests.is((select string_agg(total_cents::text, ',') from private.participants where run_id = v_run),
    '0,0', 'totals untouched while choosing');

  -- Choosing -> reveal
  v := tests.step('ana', 'reveal');
  v_snap := v -> 'snapshot';
  perform tests.is(v_snap -> 'reveal' ->> 'round_id', v_round::text, 'reveal for the settled round');
  perform tests.is((select string_agg(format('%s:%s:%s:%s:%s:%s', x ->> 'option_id', x ->> 'count', x ->> 'base_payout_cents',
      x ->> 'payout_cents', x ->> 'discarded_remainder_cents', x ->> 'unclaimed_pool_cents'), ' ')
    from jsonb_array_elements(v_snap -> 'reveal' -> 'options') x),
    'precio-100:1:1200:1200:0:0 precio-150:1:1200:1200:0:0 precio-200:0:0:0:0:1200', 'reveal option breakdown');
  perform tests.is((select string_agg(format('%s:%s:%s', x ->> 'award_cents', x ->> 'round_rank', x ->> 'run_rank_after'), ' ')
    from jsonb_array_elements(v_snap -> 'reveal' -> 'results') x), '1200:1:1 1200:1:1', 'both earn 1200 and tie');
  perform tests.ok(v_snap::text like '%precio-150%' and (v_snap - 'round')::text like '%precio-100%',
    'all choices public after settlement');
  perform tests.is((select string_agg(total_cents::text, ',') from private.participants where run_id = v_run),
    '1200,1200', 'totals updated once');
  perform tests.is((select (reveal_deadline_at - settled_at)::text from private.rounds where id = v_round),
    '00:00:06', 'reveal lasts 6s from settlement');

  v := tests.advance('bea');
  perform tests.is(v -> 'data' ->> 'advanced', 'false', 'repeat advance during reveal is a no-op');
  perform tests.is((select count(*)::text from private.round_results where round_id = v_round), '2',
    'results written once');
  perform tests.is((select string_agg(total_cents::text, ',') from private.participants where run_id = v_run),
    '1200,1200', 'no double payment');

  v := tests.submit('ana', 'precio-100');
  perform tests.is(v -> 'data' ->> 'accepted_at', v_receipt ->> 'accepted_at', 'exact retry after reveal returns original receipt');
  perform tests.is(tests.submit('ana', 'precio-200') ->> 'code', 'ALREADY_SUBMITTED', 'changed retry after reveal fails');

  -- Reveal -> finished (one-round manifest)
  v := tests.step('ana', 'finished');
  v_snap := v -> 'snapshot';
  perform tests.is(v_snap -> 'run' ->> 'phase', 'finished', 'run finished');
  perform tests.ok(v_snap -> 'run' -> 'finished_at' <> 'null'::jsonb, 'finished_at set');
  perform tests.is(v_snap -> 'reveal' ->> 'round_id', v_round::text, 'finished keeps the final reveal');
  perform tests.is(v_snap -> 'round' ->> 'id', v_round::text, 'finished keeps the final round');
  perform tests.is(jsonb_array_length(v_snap -> 'final' -> 'champion_ids')::text, '2', 'shared champions');
  perform tests.is((select string_agg(x ->> 'title', ',') from jsonb_array_elements(v_snap -> 'final' -> 'results') x),
    'Corona compartida,Corona compartida', 'shared crown titles');
  perform tests.is(v_snap -> 'me' -> 'record' ->> 'scope', 'sales-pool-v1/precio-una-ronda-v1/n2', 'record scope');
  perform tests.ok(v_snap -> 'me' -> 'record' -> 'previous_best_cents' = 'null'::jsonb
    and (v_snap -> 'me' -> 'record' ->> 'is_new_best')::boolean
    and not (v_snap -> 'me' -> 'record' ->> 'equals_best')::boolean
    and (v_snap -> 'me' -> 'record' ->> 'best_cents') = '1200', 'first completion establishes best');

  v := tests.advance('bea');
  perform tests.is(format('%s %s %s', v -> 'data' ->> 'advanced', v -> 'data' ->> 'from', v -> 'data' ->> 'to'),
    'false finished finished', 'advance after finish is a no-op');
  v := tests.submit('ana', 'precio-100');
  perform tests.ok(v ->> 'code' = 'OK' and v -> 'data' ->> 'accepted_at' = v_receipt ->> 'accepted_at',
    'exact retry after finish returns original receipt');

  v := tests.join('carla');
  perform tests.is(v -> 'data' ->> 'role', 'spectator', 'join after finish spectates');
  perform tests.ok(v -> 'snapshot' -> 'final' <> 'null'::jsonb, 'spectator sees saved result');
  perform tests.is((select count(*)::text from private.runs), '1', 'join does not replay implicitly');
  perform tests.is((select version from private.rooms where id = tests.room())::text,
    (select version from public.room_signals where room_id = tests.room())::text, 'signal version equals room version');
end
$$;

-- Abandoned room: one transition per advance, late first choice rejected -------------------

select tests.reset('precio-una-ronda-v1');

do $$
declare
  v jsonb;
  v_round uuid;
  v_deadline timestamptz;
begin
  perform tests.join('ana');
  perform tests.join('bea');
  perform tests.step('ana', 'choosing');
  v_round := tests.current_round();
  perform tests.is(tests.submit('ana', 'precio-100') ->> 'code', 'OK', 'ana chooses in time');

  perform tests.expire(interval '4 minutes');
  perform tests.is(tests.submit('bea', 'precio-150') ->> 'code', 'DEADLINE_PASSED', 'late first choice fails');
  perform tests.is((select count(*)::text from private.choices where round_id = v_round), '1', 'late choice not stored');

  v := tests.advance('bea');
  perform tests.is(v -> 'data' ->> 'to', 'reveal', 'overdue advance settles');
  v_deadline := (select reveal_deadline_at from private.rounds where id = v_round);
  perform tests.ok(v_deadline > clock_timestamp() + interval '5 seconds', 'fresh 6s reveal from actual settlement time');
  v := tests.advance('bea');
  perform tests.is(v -> 'data' ->> 'advanced', 'false', 'cannot skip the reveal in the same burst');

  perform tests.is(tests.award('ana', 1)::text, '1200', 'sole chooser takes the full pool');
  perform tests.is(tests.award('bea', 1)::text, '0', 'no-choice earns zero');
  perform tests.ok((select choice_option_id is null from private.round_results
    where round_id = v_round and participant_id = tests.participant('bea')), 'missing choice stays null');
  perform tests.is((select participant_count::text from private.runs where id = tests.current_run()), '2',
    'no-choice does not shrink N');

  v := tests.step('ana', 'finished');
  perform tests.is((select string_agg(x ->> 'title', ',' order by x ->> 'rank')
    from jsonb_array_elements(v -> 'snapshot' -> 'final' -> 'results') x),
    'La corona del comal,El comal te espera', 'sole crown and no-choice titles');
  perform tests.is(v -> 'snapshot' -> 'final' -> 'champion_ids' ->> 0, tests.participant('ana')::text, 'ana is champion');
end
$$;

-- Settlement failure rolls back everything -------------------------------------------------

select tests.reset('precio-una-ronda-v1');

create function tests.fail_settlement() returns trigger language plpgsql as $$
begin
  if current_setting('tests.fail_settlement', true) = 'on' then
    raise exception 'injected settlement failure';
  end if;
  return new;
end
$$;
create trigger zz_fail_settlement before insert on private.round_results
  for each row execute function tests.fail_settlement();
grant usage on schema tests to pupusa_engine;
grant execute on function tests.fail_settlement() to pupusa_engine;

do $$
declare
  v_version bigint;
  v_round uuid;
begin
  perform tests.join('ana');
  perform tests.join('bea');
  perform tests.step('ana', 'choosing');
  v_round := tests.current_round();
  perform tests.submit('ana', 'precio-100');
  perform tests.submit('bea', 'precio-100');
  perform tests.expire();
  v_version := (select version from private.rooms where id = tests.room());

  perform set_config('tests.fail_settlement', 'on', true);
  perform tests.is(tests.exec_as('ana', format('select public.advance_room(%L, %L)', tests.room(), tests.current_run())),
    'P0001', 'injected failure surfaces through the error channel');
  perform set_config('tests.fail_settlement', 'off', true);

  perform tests.is((select status from private.runs where id = tests.current_run()), 'choosing', 'phase unchanged');
  perform tests.is((select count(*)::text from private.round_results where round_id = v_round), '0', 'no partial results');
  perform tests.ok((select bool_and(chosen_count is null) from private.round_options where round_id = v_round),
    'no partial option breakdown');
  perform tests.is((select sum(total_cents)::text from private.participants where run_id = tests.current_run()), '0',
    'no partial scores');
  perform tests.ok((select settled_at is null from private.rounds where id = v_round), 'round not marked settled');
  perform tests.is((select version::text from private.rooms where id = tests.room()), v_version::text, 'version unchanged');
  perform tests.is((select version::text from public.room_signals where room_id = tests.room()), v_version::text,
    'signal unchanged');

  perform tests.is(tests.advance('ana') -> 'data' ->> 'to', 'reveal', 'retry after failure settles');
  perform tests.is((select string_agg(total_cents::text, ',') from private.participants where run_id = tests.current_run()),
    '600,600', 'shared pool split once after retry');
end
$$;

drop trigger zz_fail_settlement on private.round_results;
drop function tests.fail_settlement();
revoke usage on schema tests from pupusa_engine;
