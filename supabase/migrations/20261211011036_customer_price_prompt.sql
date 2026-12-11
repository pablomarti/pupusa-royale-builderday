-- Default room: clearer customer-sharing copy for every precio round.
-- Manifests are immutable, so publish a new catalog row copied from the default room's
-- CURRENT manifest (same 3-second timing, scoring, options and order) with only precio
-- prompt/help replaced, then point only the default room at it. The default room's current
-- active run keeps its ids, timing, options, choices and settlement; only the pinned
-- manifest text and its unsettled precio rounds' prompt/help change. Finished history and
-- test rooms are untouched. No triggers are disabled; no functions change.
do $$
declare
  v_room_id constant uuid := '00000000-0000-4000-8000-000000000001';
  v_manifest_id constant text := 'tres-precios-clientes-v1';
  v_room private.rooms%rowtype;
  v_run private.runs%rowtype;
  v_prompt constant text :=
    'Elegí cuánto cobrás por pupusa. Si otros cobran lo mismo, se reparten los clientes.';
  v_help constant text :=
    'Elegí en secreto. Si varios puestos cobran igual, comparten los clientes de ese precio. Nada se descuenta de tu venta.';
begin
  select * into v_room from private.rooms r where r.id = v_room_id for update;
  if not found then
    return;
  end if;

  -- New immutable catalog row (validated by manifests_validate on insert).
  insert into private.manifests (manifest_id, rules_version, definition)
  select v_manifest_id, m.rules_version,
         m.definition
           || pg_catalog.jsonb_build_object(
                'manifest_id', v_manifest_id,
                'rounds', (
                  select pg_catalog.jsonb_agg(
                           case when e.round ->> 'type' = 'precio'
                             then e.round || pg_catalog.jsonb_build_object(
                                    'prompt', v_prompt, 'help', v_help)
                             else e.round end
                           order by e.ord)
                  from pg_catalog.jsonb_array_elements(m.definition -> 'rounds')
                       with ordinality as e(round, ord)))
  from private.manifests m
  where m.manifest_id = v_room.manifest_id
  on conflict (manifest_id) do nothing;

  -- Next lobbies created for the default room use the new manifest.
  update private.rooms r set manifest_id = v_manifest_id where r.id = v_room_id;

  -- Current active run only.
  select * into v_run
  from private.runs ru
  where ru.id = v_room.current_run_id and ru.room_id = v_room_id and ru.status <> 'finished'
  for update;

  if found then
    -- Pinned manifest keeps manifest_id/rules_version/timing/options; only precio text changes.
    update private.runs ru
    set manifest = ru.manifest
          || pg_catalog.jsonb_build_object('rounds', (
               select pg_catalog.jsonb_agg(
                        case when e.round ->> 'type' = 'precio'
                          then e.round || pg_catalog.jsonb_build_object(
                                 'prompt', v_prompt, 'help', v_help)
                          else e.round end
                        order by e.ord)
               from pg_catalog.jsonb_array_elements(ru.manifest -> 'rounds')
                    with ordinality as e(round, ord)))
    where ru.id = v_run.id;

    -- Unsettled (current/future) precio rounds get the new text; settled history stays.
    update private.rounds rd
    set prompt = v_prompt,
        help = v_help
    where rd.run_id = v_run.id and rd.type = 'precio' and rd.settled_at is null;
  end if;

  perform private.touch_room(v_room_id);
end
$$;
