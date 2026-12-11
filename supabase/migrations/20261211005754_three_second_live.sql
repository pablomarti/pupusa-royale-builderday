-- Live default room: lobby, choosing and reveal all last 3 seconds.
-- Manifests are immutable, so publish a new catalog row and point only the default room
-- at it. Test fixtures and other manifests are unchanged. The default room's current
-- active run keeps its manifest/rules ids, pinned rounds, options, choices and scores;
-- only its phase durations shrink. No triggers are disabled; no functions change.
do $$
declare
  v_room_id constant uuid := '00000000-0000-4000-8000-000000000001';
  v_room private.rooms%rowtype;
  v_run private.runs%rowtype;
  v_now timestamptz;
  v_cap timestamptz;
  v_fast constant jsonb := pg_catalog.jsonb_build_object(
    'lobby_seconds', 3, 'choosing_seconds', 3, 'reveal_seconds', 3);
  v_prompt constant text :=
    'Elegí un precio. El dinero que aparece debajo se reparte entre quienes elijan lo mismo.';
begin
  select * into v_room from private.rooms r where r.id = v_room_id for update;
  if not found then
    return;
  end if;

  -- New immutable catalog row (validated by manifests_validate on insert).
  insert into private.manifests (manifest_id, rules_version, definition)
  select 'tres-precios-rapido-v1', m.rules_version,
         m.definition || v_fast
           || pg_catalog.jsonb_build_object(
                'manifest_id', 'tres-precios-rapido-v1',
                'rounds', (
                  select pg_catalog.jsonb_agg(
                           e.round || pg_catalog.jsonb_build_object('prompt', v_prompt)
                           order by e.ord)
                  from pg_catalog.jsonb_array_elements(m.definition -> 'rounds')
                       with ordinality as e(round, ord)))
  from private.manifests m
  where m.manifest_id = 'tres-precios-v1';

  -- Next lobbies created for the default room use the 3-second manifest.
  update private.rooms r set manifest_id = 'tres-precios-rapido-v1' where r.id = v_room_id;

  -- Current active run: shorten pinned durations and the open phase deadline.
  select * into v_run
  from private.runs ru
  where ru.id = v_room.current_run_id and ru.room_id = v_room_id and ru.status <> 'finished'
  for update;

  if found then
    v_now := pg_catalog.clock_timestamp();
    v_cap := v_now + pg_catalog.make_interval(secs => 3);

    -- Pinned manifest keeps its manifest_id/rules_version/rounds; only durations change.
    update private.runs ru
    set lobby_seconds = 3,
        choosing_seconds = 3,
        reveal_seconds = 3,
        manifest = ru.manifest || v_fast
          || pg_catalog.jsonb_build_object('rounds', (
               select pg_catalog.jsonb_agg(
                        e.round || pg_catalog.jsonb_build_object('prompt', v_prompt)
                        order by e.ord)
               from pg_catalog.jsonb_array_elements(ru.manifest -> 'rounds')
                    with ordinality as e(round, ord))),
        lobby_deadline_at = case when ru.status = 'lobby'
          then least(ru.lobby_deadline_at, v_cap) else ru.lobby_deadline_at end
    where ru.id = v_run.id;

    -- Unsettled (current/future) rounds of this run get the new prompt; settled history stays.
    update private.rounds rd
    set prompt = v_prompt
    where rd.run_id = v_run.id and rd.settled_at is null;

    -- Never earlier than now: least() only shortens, and an already-due deadline stays
    -- as-is for advance_room to settle normally.
    if v_run.status = 'choosing' then
      update private.rounds rd
      set choosing_deadline_at = least(rd.choosing_deadline_at, v_cap)
      where rd.id = v_run.current_round_id and rd.run_id = v_run.id
        and rd.choosing_opened_at is not null and rd.settled_at is null;
    elsif v_run.status = 'reveal' then
      update private.rounds rd
      set reveal_deadline_at = least(rd.reveal_deadline_at, v_cap)
      where rd.id = v_run.current_round_id and rd.run_id = v_run.id
        and rd.settled_at is not null;
    end if;
  end if;

  perform private.touch_room(v_room_id);
end
$$;
