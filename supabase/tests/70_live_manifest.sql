-- The production scope uses three Precio rounds and final x2 with unchanged arithmetic.
select tests.reset('tres-precios-v1');
do $$
declare s jsonb; i integer; ids text[] := array['ana','bea','cruz']; opts text[];
begin
  perform tests.join('ana'); perform tests.join('bea'); perform tests.join('cruz');
  perform tests.step('ana','choosing');
  s := tests.snap('ana')->'snapshot';
  perform tests.is(s->'run'->>'manifest_id','tres-precios-v1','live manifest pinned');
  perform tests.is(s->'run'->>'round_count','3','live run has exactly three rounds');
  for i in 1..3 loop
    s := tests.snap('ana')->'snapshot';
    perform tests.is(s->'round'->>'type','precio','every live round is Precio');
    perform tests.is(s->'round'->>'payout_multiplier',case when i=3 then '2' else '1' end,'only final doubles');
    select array_agg(value->>'option_id' order by ordinality) into opts
    from jsonb_array_elements(s->'round'->'options') with ordinality;
    perform tests.submit(ids[1],opts[1]); perform tests.submit(ids[2],opts[2]); perform tests.submit(ids[3],opts[3]);
    perform tests.step('ana','reveal');
    perform tests.step('ana',case when i=3 then 'finished' else 'choosing' end);
  end loop;
  perform tests.is((select string_agg(total_cents::text,',' order by nickname) from private.participants where run_id=tests.current_run()),'7200,7200,6300','three-round exact totals');
  perform tests.is((select count(*)::text from private.round_results where run_id=tests.current_run()),'9','exactly three settlements');
  perform tests.ok((tests.replay('ana',tests.current_run())->>'ok')::boolean,'live result replays');
  perform tests.is((tests.snap('ana')->'snapshot'->'run'->>'manifest_id'),'tres-precios-v1','replay keeps live manifest');
end
$$;
