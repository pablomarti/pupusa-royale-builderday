-- Real concurrent sessions via dblink back into this local scratch database.
-- A "holder" session grabs the room lock, the racing requests are sent asynchronously
-- (they queue on the lock), then the holder releases so they contend at once.
-- Top-level statements only: each must commit so the other sessions can see it.
\set ON_ERROR_STOP 1
\set connstr 'host=' :HOST ' port=' :PORT ' dbname=' :DBNAME ' user=' :USER

create extension if not exists dblink with schema tests;

create function tests.open(p_names text[], p_connstr text) returns void
language plpgsql as $$
declare
  v_name text;
begin
  foreach v_name in array p_names loop
    if v_name = any (coalesce(tests.dblink_get_connections(), '{}')) then
      perform tests.dblink_disconnect(v_name);
    end if;
    perform tests.dblink_connect(v_name, p_connstr);
  end loop;
end
$$;

create function tests.hold_room() returns void language sql as $$
  select tests.dblink_exec('holder', 'begin');
  select tests.dblink_exec('holder', format(
    'do $l$ begin perform 1 from private.rooms where id = %L for update; end $l$', tests.room()));
$$;

create function tests.release_room() returns void language sql as $$
  select tests.dblink_exec('holder', 'commit');
$$;

create function tests.send(p_conn text, p_sql text) returns void language sql as $$
  select tests.dblink_send_query(p_conn, p_sql) $$;

-- Wait (max 10s) until n sessions are blocked on a lock behind the holder.
create function tests.wait_blocked(p_n integer) returns void
language plpgsql as $$
declare
  v_blocked integer;
begin
  for i in 1..200 loop
    perform pg_stat_clear_snapshot();
    select count(*) into v_blocked from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock' and pid <> pg_backend_pid();
    if v_blocked >= p_n then
      return;
    end if;
    perform pg_sleep(0.05);
  end loop;
  raise exception 'not ok - only % of % sessions blocked on the room lock', v_blocked, p_n;
end
$$;

create function tests.result(p_conn text) returns text
language plpgsql as $$
declare
  v text;
begin
  select r into v from tests.dblink_get_result(p_conn) as t(r text);
  perform 1 from tests.dblink_get_result(p_conn) as t(r text);
  return v;
end
$$;

select tests.open(array['holder', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6'], :'connstr');

-- 1. Conflicting simultaneous submissions from one identity -> one immutable row ---------

select tests.reset('precio-una-ronda-v1');
select tests.join('ana'), tests.join('bea');
select tests.step('ana', 'choosing');
select tests.hold_room();
select tests.send('c1', $$select 'precio-100 ' || (tests.submit('ana', 'precio-100') ->> 'code')$$);
select tests.send('c2', $$select 'precio-150 ' || (tests.submit('ana', 'precio-150') ->> 'code')$$);
select tests.send('c3', $$select 'precio-200 ' || (tests.submit('ana', 'precio-200') ->> 'code')$$);
select tests.send('c4', $$select 'precio-100 ' || (tests.submit('ana', 'precio-100') ->> 'code')$$);
select tests.wait_blocked(4);
select tests.release_room();
create temporary table race_submit as
  select split_part(r, ' ', 1) as option_id, split_part(r, ' ', 2) as code
  from (values (tests.result('c1')), (tests.result('c2')), (tests.result('c3')), (tests.result('c4'))) v(r);
select tests.is((select count(*)::text from private.choices where participant_id = tests.participant('ana')), '1',
  'racing submissions from one identity store exactly one row');
select tests.is((
  select count(*)::text from race_submit s
  where s.code <> case when s.option_id = (select option_id from private.choices where participant_id = tests.participant('ana'))
                       then 'OK' else 'ALREADY_SUBMITTED' end
), '0', 'stored option answers OK; every other option ALREADY_SUBMITTED');

-- 2. Request queued on the room lock across the deadline is judged by post-lock time ----

select tests.reset('precio-una-ronda-v1');
select tests.join('ana'), tests.join('bea');
select tests.step('ana', 'choosing');
update private.rounds set choosing_deadline_at = clock_timestamp() + interval '1 second'
  where id = tests.current_round();
select tests.hold_room();
select tests.send('c1', $$select tests.submit('bea', 'precio-150') ->> 'code'$$);
select tests.wait_blocked(1);
select tests.ok(clock_timestamp() < (select choosing_deadline_at from private.rounds where id = tests.current_round()),
  'submission was queued before the deadline');
select pg_sleep(1.3);
select tests.release_room();
select tests.is(tests.result('c1'), 'DEADLINE_PASSED', 'queued submission past the deadline is rejected');
select tests.ok(not exists (select 1 from private.choices where participant_id = tests.participant('bea')),
  'late queued submission stored nothing');

-- 3. Concurrent advances at a due deadline settle once and keep the full reveal ---------

select tests.reset('precio-una-ronda-v1');
select tests.join('ana'), tests.join('bea');
select tests.step('ana', 'choosing');
select tests.submit('ana', 'precio-100'), tests.submit('bea', 'precio-100');
select tests.expire();
select tests.hold_room();
select tests.send(c, format($$select tests.advance(%L) -> 'data' ->> 'advanced'$$, u))
  from (values ('c1', 'ana'), ('c2', 'bea'), ('c3', 'ana'), ('c4', 'bea'), ('c5', 'ana'), ('c6', 'bea')) v(c, u);
select tests.wait_blocked(6);
select tests.release_room();
select tests.is((select count(*)::text from (values (tests.result('c1')), (tests.result('c2')), (tests.result('c3')),
    (tests.result('c4')), (tests.result('c5')), (tests.result('c6'))) v(r) where r = 'true'), '1',
  'six concurrent advances perform exactly one transition');
select tests.is((select count(*)::text from private.round_results where round_id = tests.current_round()), '2',
  'results written once');
select tests.is((select string_agg(total_cents::text, ',') from private.participants where run_id = tests.current_run()),
  '600,600', 'concurrent settlement pays once');
select tests.ok((select reveal_deadline_at - settled_at = interval '6 seconds' and reveal_deadline_at > clock_timestamp()
  from private.rounds where id = tests.current_round()), 'full reveal interval preserved after the burst');

-- 4. Concurrent replays create one successor and enroll each caller once ---------------

select tests.step('ana', 'finished');
create temporary table race_old as select tests.current_run() as id;
select tests.hold_room();
select tests.send(c, format($$select (tests.replay(%L, %L) -> 'data' ->> 'created')$$, u, (select id from race_old)))
  from (values ('c1', 'ana'), ('c2', 'bea'), ('c3', 'ana'), ('c4', 'bea')) v(c, u);
select tests.wait_blocked(4);
select tests.release_room();
select tests.is((select count(*)::text from (values (tests.result('c1')), (tests.result('c2')), (tests.result('c3')),
    (tests.result('c4'))) v(r) where r = 'true'), '1', 'concurrent replays create exactly one successor');
select tests.is((select count(*)::text from private.runs), '2', 'two runs in total');
select tests.is((select count(*)::text from private.participants where run_id = tests.current_run()), '2',
  'each replayer enrolled once');
select tests.ok((select predecessor_run_id = (select id from race_old) from private.runs where id = tests.current_run()),
  'successor links the finished run');
select tests.ok((select status = 'finished' from private.runs where id = (select id from race_old)), 'old run stays finished');

select tests.dblink_disconnect(c) from unnest(array['holder', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6']) c;
