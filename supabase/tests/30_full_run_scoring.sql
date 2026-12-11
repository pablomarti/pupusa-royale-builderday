-- Six-round manifest with four humans (no computers): every section 04 vector,
-- floor-before-multiplier, no-choice, ties, titles and records.
\set ON_ERROR_STOP 1

select tests.reset('seis-rondas-v1');

do $$
declare
  v jsonb;
  v_snap jsonb;
  v_run uuid;
  v_round uuid;
begin
  perform tests.join('ana');
  perform tests.join('bea');
  perform tests.join('cruz');
  perform tests.join('dani');
  perform tests.step('ana', 'choosing');
  v_run := tests.current_run();

  perform tests.is((select participant_count::text from private.runs where id = v_run), '4', 'N=4');
  perform tests.is((select count(*)::text from private.participants where run_id = v_run and kind = 'computer'), '0',
    'three or more humans get no computers');
  perform tests.is((select string_agg(scenario_id || 'x' || payout_multiplier, ' ' order by round_index)
    from private.rounds where run_id = v_run),
    'precio-apertura-v1x1 precio-mercado-v1x1 lugar-salida-v1x1 precio-mercado-v1x1 evento-fiesta-v1x1 precio-mercado-v1x2',
    'six-round manifest order and final multiplier');
  perform tests.is((select count(*)::text from private.rounds where run_id = v_run and choosing_opened_at is not null), '1',
    'only round 1 is open');
  v_snap := tests.snap('ana') -> 'snapshot';
  perform tests.ok(v_snap::text not like '%lugar-%' and v_snap::text not like '%evento-%', 'future rounds are not projected');

  -- R1 Apertura: one each + one no-choice -> 2400 x3, 0
  v := tests.play_round('{"ana":"precio-100","bea":"precio-150","cruz":"precio-200","dani":null}', 'ana');
  perform tests.is(format('%s %s %s %s', tests.award('ana', 1), tests.award('bea', 1), tests.award('cruz', 1), tests.award('dani', 1)),
    '2400 2400 2400 0', 'Apertura N=4 one each + no-choice');
  perform tests.is((select string_agg(round_rank::text, ',' order by award_cents desc, round_rank)
    from private.round_results rr join private.rounds rd on rd.id = rr.round_id
    where rd.run_id = v_run and rd.round_index = 1), '1,1,1,4', 'three-way round tie ranks 1/1/1/4');
  perform tests.step('ana', 'choosing');

  -- R2 Mercado: two 100, one 150, one 250 -> 1200/1200/2400/2000
  perform tests.play_round('{"ana":"precio-100","bea":"precio-100","cruz":"precio-150","dani":"precio-250"}', 'bea');
  perform tests.is(format('%s %s %s %s', tests.award('ana', 2), tests.award('bea', 2), tests.award('cruz', 2), tests.award('dani', 2)),
    '1200 1200 2400 2000', 'Mercado mixed vector');
  perform tests.is((select string_agg(pool_cents::text, ',' order by position) from private.round_options o
    join private.rounds rd on rd.id = o.round_id where rd.run_id = v_run and rd.round_index = 2),
    '2400,2400,2000', 'Mercado pools at N=4');
  perform tests.is((select string_agg(run_rank_after::text, ',' order by participant_id = tests.participant('cruz') desc,
      participant_id = tests.participant('ana') desc, participant_id = tests.participant('bea') desc)
    from private.round_results rr join private.rounds rd on rd.id = rr.round_id
    where rd.run_id = v_run and rd.round_index = 2), '1,2,2,4', 'run ranks after R2 (cruz, ana, bea, dani)');
  perform tests.step('cruz', 'choosing');

  -- R3 Lugar: parque 1, mercado 2, terminal 1 -> 2400 / 1500 / 1500 / 1800
  perform tests.play_round('{"ana":"lugar-parque","bea":"lugar-mercado","cruz":"lugar-mercado","dani":"lugar-terminal"}', 'cruz');
  perform tests.is(format('%s %s %s %s', tests.award('ana', 3), tests.award('bea', 3), tests.award('cruz', 3), tests.award('dani', 3)),
    '2400 1500 1500 1800', 'Lugar vector');
  perform tests.step('dani', 'choosing');

  -- R4 Mercado: all choose 100 -> 600 each
  perform tests.play_round('{"ana":"precio-100","bea":"precio-100","cruz":"precio-100","dani":"precio-100"}', 'dani');
  perform tests.is(format('%s %s %s %s', tests.award('ana', 4), tests.award('bea', 4), tests.award('cruz', 4), tests.award('dani', 4)),
    '600 600 600 600', 'Mercado all-same vector');
  perform tests.step('ana', 'choosing');

  -- R5 Evento: queso 2, revueltas 1, frijol 1 -> 1200 / 1200 / 3000 / 1800
  perform tests.play_round('{"ana":"evento-queso","bea":"evento-queso","cruz":"evento-revueltas","dani":"evento-frijol"}', 'ana');
  perform tests.is(format('%s %s %s %s', tests.award('ana', 5), tests.award('bea', 5), tests.award('cruz', 5), tests.award('dani', 5)),
    '1200 1200 3000 1800', 'Evento vector');
  v := tests.step('bea', 'choosing');

  -- R6 final Mercado x2: three choose 250, one no-choice -> 1332 each, never 1333
  v_snap := v -> 'snapshot';
  perform tests.is(v_snap -> 'round' ->> 'payout_multiplier', '2', 'final announces x2 before submissions');
  perform tests.is(v_snap -> 'round' ->> 'index', '6', 'final is round 6');
  perform tests.is(v_snap -> 'run' ->> 'round_count', '6', 'round_count 6');
  perform tests.ok(v_snap -> 'round' ->> 'help' like '%paga el doble%', 'final help mentions double pay');
  perform tests.play_round('{"ana":"precio-250","bea":"precio-250","cruz":"precio-250","dani":null}', 'bea');
  v_round := tests.current_round();
  perform tests.is(format('%s %s %s %s', tests.award('ana', 6), tests.award('bea', 6), tests.award('cruz', 6), tests.award('dani', 6)),
    '1332 1332 1332 0', 'floor before multiplier: 666*2, not floor(4000/3)');
  perform tests.is((select string_agg(format('%s:%s:%s:%s:%s:%s', option_id, chosen_count, base_payout_cents, payout_cents,
      discarded_remainder_cents, unclaimed_pool_cents), ' ' order by position)
    from private.round_options where round_id = v_round),
    'precio-100:0:0:0:0:2400 precio-150:0:0:0:0:2400 precio-250:3:666:1332:2:0',
    'final breakdown: 2 cents discarded, unchosen pools unclaimed');
  perform tests.is((select string_agg(format('%s/%s', base_award_cents, award_cents), ' ' order by award_cents desc, participant_id)
    from private.round_results where round_id = v_round), '666/1332 666/1332 666/1332 0/0', 'results keep base and award');

  -- Invariants over the whole run
  perform tests.is((select count(*)::text from private.participants p where p.run_id = v_run
    and p.total_cents <> (select sum(award_cents) from private.round_results rr where rr.participant_id = p.id)), '0',
    'every total equals the sum of stored awards');
  perform tests.is((select count(*)::text from private.round_options o join private.rounds rd on rd.id = o.round_id
    where rd.run_id = v_run and o.chosen_count * o.base_payout_cents > o.pool_cents), '0', 'no group exceeds its pool');
  perform tests.is((select count(*)::text from private.round_results rr join private.rounds rd on rd.id = rr.round_id
    where rd.run_id = v_run), '24', 'one result per participant per round');

  v := tests.step('cruz', 'finished');
  v_snap := v -> 'snapshot';
  perform tests.is((select string_agg(format('%s=%s', p.nickname, p.total_cents), ' ' order by p.nickname)
    from private.participants p where p.run_id = v_run), 'Ana=9132 Bea=8232 Cruz=11232 Dani=6200', 'final totals');
  perform tests.is((select string_agg(format('%s:%s:%s', x ->> 'rank', x ->> 'total_cents', x ->> 'title'), ' ')
    from jsonb_array_elements(v_snap -> 'final' -> 'results') x),
    '1:11232:La corona del comal 2:9132:Comal con futuro 3:8232:Comal con futuro 4:6200:Comal con futuro',
    'final ranks and titles');
  perform tests.is((v_snap -> 'final' -> 'champion_ids')::text,jsonb_build_array(tests.participant('cruz'))::text,
    'sole champion');
  perform tests.is((select string_agg(format('%s:%s', final_cents, scope), ' ' order by final_cents) from private.run_records
    where run_id = v_run),
    '6200:sales-pool-v1/seis-rondas-v1/n4 8232:sales-pool-v1/seis-rondas-v1/n4 9132:sales-pool-v1/seis-rondas-v1/n4 11232:sales-pool-v1/seis-rondas-v1/n4',
    'every human gets a scoped record');
  perform tests.is((select count(*)::text from private.rounds where run_id = v_run and settled_at is not null), '6',
    'exactly six settlements');
end
$$;
