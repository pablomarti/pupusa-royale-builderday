-- Pupusa Royale multiplayer backend (section 02 contract, section 04 scoring/content).
--
-- Assumes the Supabase environment: roles anon/authenticated, function auth.uid(),
-- and publication supabase_realtime. Everything else is created here.
--
-- Shape:
--   * Gameplay state lives in schema `private` (not exposed to the Data API), with RLS
--     enabled and no browser-role grants or policies.
--   * `public.room_signals` is the only published relation: room id, current run id and
--     version. Clients treat each change as "refetch the snapshot".
--   * Five `public` RPC wrappers (SECURITY INVOKER) call five validated `private`
--     SECURITY DEFINER helpers owned by the non-login role `pupusa_engine`.
--   * Every mutating helper locks the room row first and reads clock_timestamp() after
--     the lock for all deadline decisions.

-- ---------------------------------------------------------------------------
-- Roles and schema
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'pupusa_engine') then
    create role pupusa_engine nologin noinherit;
  end if;
end
$$;

-- Needed so the migration role may transfer function ownership to the engine.
grant pupusa_engine to current_user;

create schema private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;
grant usage on schema private to authenticated, pupusa_engine;

grant usage on schema auth to pupusa_engine;
grant execute on function auth.uid() to pupusa_engine;
grant usage on schema public to pupusa_engine;

-- ---------------------------------------------------------------------------
-- Catalog: immutable, validated manifests
-- ---------------------------------------------------------------------------

create table private.manifests (
  manifest_id text primary key check (manifest_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  rules_version text not null check (rules_version ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  definition jsonb not null,
  created_at timestamptz not null default pg_catalog.now()
);

create table private.rooms (
  id uuid primary key,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  manifest_id text not null references private.manifests (manifest_id),
  current_run_id uuid,
  version bigint not null default 0 check (version between 0 and 9007199254740991),
  created_at timestamptz not null default pg_catalog.now()
);

create table private.room_members (
  room_id uuid not null references private.rooms (id),
  user_id uuid not null,
  joined_at timestamptz not null,
  primary key (room_id, user_id)
);
create index room_members_user_idx on private.room_members (user_id);

create table private.runs (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references private.rooms (id),
  predecessor_run_id uuid unique references private.runs (id),
  status text not null default 'lobby' check (status in ('lobby', 'choosing', 'reveal', 'finished')),
  rules_version text not null,
  manifest_id text not null references private.manifests (manifest_id),
  manifest jsonb not null,
  round_count integer not null check (round_count between 1 and 10),
  bots_enabled boolean not null,
  lobby_seconds integer not null check (lobby_seconds between 1 and 600),
  choosing_seconds integer not null check (choosing_seconds between 1 and 600),
  reveal_seconds integer not null check (reveal_seconds between 1 and 600),
  participant_count integer check (participant_count between 1 and 50),
  bot_seed text,
  current_round_id uuid,
  created_at timestamptz not null,
  lobby_deadline_at timestamptz not null,
  finished_at timestamptz,
  unique (id, room_id),
  check ((status = 'lobby') = (participant_count is null)),
  check ((status = 'lobby') = (current_round_id is null)),
  check ((status = 'finished') = (finished_at is not null))
);
create unique index runs_one_active_per_room on private.runs (room_id) where status <> 'finished';
create index runs_room_idx on private.runs (room_id, created_at);

alter table private.rooms
  add constraint rooms_current_run_fk
  foreign key (current_run_id, id) references private.runs (id, room_id);

create table private.participants (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references private.runs (id),
  user_id uuid,
  kind text not null check (kind in ('human', 'computer')),
  nickname text not null check (pg_catalog.char_length(nickname) between 1 and 40),
  computer_slot smallint check (computer_slot between 1 and 2),
  joined_at timestamptz not null,
  total_cents integer not null default 0 check (total_cents between 0 and 20000000),
  final_rank integer check (final_rank >= 1),
  title text,
  unique (id, run_id),
  unique (run_id, user_id),
  unique (run_id, computer_slot),
  check ((kind = 'human') = (user_id is not null)),
  check ((kind = 'computer') = (computer_slot is not null)),
  check (kind <> 'human' or pg_catalog.char_length(nickname) between 1 and 20)
);
create index participants_user_idx on private.participants (user_id) where user_id is not null;

create table private.run_spectators (
  run_id uuid not null references private.runs (id),
  user_id uuid not null,
  joined_at timestamptz not null,
  primary key (run_id, user_id)
);

create table private.rounds (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references private.runs (id),
  round_index integer not null check (round_index between 1 and 10),
  scenario_id text not null,
  rules_version text not null,
  type text not null check (type in ('precio', 'lugar', 'evento')),
  prompt text not null,
  help text not null,
  payout_multiplier integer not null check (payout_multiplier between 1 and 2),
  choosing_opened_at timestamptz,
  choosing_deadline_at timestamptz,
  settled_at timestamptz,
  reveal_started_at timestamptz,
  reveal_deadline_at timestamptz,
  unique (run_id, round_index),
  unique (id, run_id),
  check ((choosing_opened_at is null) = (choosing_deadline_at is null)),
  check (settled_at is null or choosing_opened_at is not null),
  check ((settled_at is null) = (reveal_started_at is null)),
  check ((settled_at is null) = (reveal_deadline_at is null))
);

alter table private.runs
  add constraint runs_current_round_fk
  foreign key (current_round_id, id) references private.rounds (id, run_id);

create table private.round_options (
  round_id uuid not null references private.rounds (id),
  option_id text not null check (option_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  position smallint not null check (position between 1 and 6),
  label text not null check (pg_catalog.char_length(label) between 1 and 40),
  price_cents integer check (price_cents > 0),
  demand_units_per_participant integer check (demand_units_per_participant > 0),
  pool_cents integer not null check (pool_cents between 0 and 1000000),
  -- Settlement breakdown; all null until the round settles.
  chosen_count integer check (chosen_count >= 0),
  base_payout_cents integer check (base_payout_cents >= 0),
  payout_cents integer check (payout_cents >= 0),
  discarded_remainder_cents integer check (discarded_remainder_cents >= 0),
  unclaimed_pool_cents integer check (unclaimed_pool_cents >= 0),
  primary key (round_id, option_id),
  unique (round_id, position),
  check (
    (chosen_count is null and base_payout_cents is null and payout_cents is null
      and discarded_remainder_cents is null and unclaimed_pool_cents is null)
    or (chosen_count is not null and base_payout_cents is not null and payout_cents is not null
      and discarded_remainder_cents is not null and unclaimed_pool_cents is not null)
  )
);

create table private.choices (
  round_id uuid not null,
  participant_id uuid not null,
  run_id uuid not null,
  option_id text not null,
  accepted_at timestamptz not null,
  primary key (round_id, participant_id),
  foreign key (round_id, run_id) references private.rounds (id, run_id),
  foreign key (participant_id, run_id) references private.participants (id, run_id),
  foreign key (round_id, option_id) references private.round_options (round_id, option_id)
);
create index choices_participant_idx on private.choices (participant_id);

create table private.round_results (
  round_id uuid not null,
  participant_id uuid not null,
  run_id uuid not null,
  choice_option_id text,
  base_award_cents integer not null check (base_award_cents >= 0),
  award_cents integer not null check (award_cents >= 0),
  total_after_cents integer not null check (total_after_cents between 0 and 20000000),
  round_rank integer not null check (round_rank >= 1),
  run_rank_after integer not null check (run_rank_after >= 1),
  primary key (round_id, participant_id),
  foreign key (round_id, run_id) references private.rounds (id, run_id),
  foreign key (participant_id, run_id) references private.participants (id, run_id),
  foreign key (round_id, choice_option_id) references private.round_options (round_id, option_id)
);

create table private.computer_plans (
  round_id uuid not null,
  participant_id uuid not null,
  run_id uuid not null,
  option_id text not null,
  planned_at timestamptz not null,
  primary key (round_id, participant_id),
  foreign key (round_id, run_id) references private.rounds (id, run_id),
  foreign key (participant_id, run_id) references private.participants (id, run_id),
  foreign key (round_id, option_id) references private.round_options (round_id, option_id)
);

create table private.personal_bests (
  user_id uuid not null,
  rules_version text not null,
  manifest_id text not null,
  participant_count integer not null check (participant_count between 1 and 50),
  best_cents integer not null check (best_cents between 0 and 20000000),
  best_run_id uuid not null references private.runs (id),
  updated_at timestamptz not null,
  primary key (user_id, rules_version, manifest_id, participant_count)
);

create table private.run_records (
  run_id uuid not null,
  participant_id uuid not null,
  user_id uuid not null,
  scope text not null,
  final_cents integer not null check (final_cents between 0 and 20000000),
  final_rank integer not null check (final_rank >= 1),
  title text not null,
  previous_best_cents integer check (previous_best_cents >= 0),
  best_cents integer not null check (best_cents >= 0),
  is_new_best boolean not null,
  equals_best boolean not null,
  recorded_at timestamptz not null,
  primary key (run_id, participant_id),
  foreign key (participant_id, run_id) references private.participants (id, run_id),
  check (not (is_new_best and equals_best))
);

-- Public invalidation row: the only relation published to Realtime.
create table public.room_signals (
  room_id uuid primary key references private.rooms (id),
  current_run_id uuid,
  version bigint not null default 0 check (version between 0 and 9007199254740991)
);

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------

create function private.forbid_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '% rows are immutable', tg_table_name using errcode = '55000';
end
$$;

create trigger manifests_immutable before update or delete on private.manifests
  for each row execute function private.forbid_mutation();
create trigger choices_immutable before update or delete on private.choices
  for each row execute function private.forbid_mutation();
create trigger round_results_immutable before update or delete on private.round_results
  for each row execute function private.forbid_mutation();
create trigger computer_plans_immutable before update or delete on private.computer_plans
  for each row execute function private.forbid_mutation();
create trigger run_records_immutable before update or delete on private.run_records
  for each row execute function private.forbid_mutation();

-- Pinned option inputs never change; the settlement breakdown is written exactly once.
create function private.guard_round_option_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.chosen_count is not null then
    raise exception 'round option already settled' using errcode = '55000';
  end if;
  if (new.round_id, new.option_id, new.position, new.label, new.price_cents,
      new.demand_units_per_participant, new.pool_cents)
     is distinct from
     (old.round_id, old.option_id, old.position, old.label, old.price_cents,
      old.demand_units_per_participant, old.pool_cents) then
    raise exception 'round option inputs are immutable' using errcode = '55000';
  end if;
  return new;
end
$$;
create trigger round_options_guard before update on private.round_options
  for each row execute function private.guard_round_option_update();
create trigger round_options_no_delete before delete on private.round_options
  for each row execute function private.forbid_mutation();

-- A human is either a participant or a spectator in a run, never both.
create function private.guard_enrollment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'participants' then
    if new.user_id is not null and exists (
      select 1 from private.run_spectators s where s.run_id = new.run_id and s.user_id = new.user_id
    ) then
      raise exception 'user already spectates this run' using errcode = '23505';
    end if;
  elsif exists (
    select 1 from private.participants p where p.run_id = new.run_id and p.user_id = new.user_id
  ) then
    raise exception 'user already participates in this run' using errcode = '23505';
  end if;
  return new;
end
$$;
create trigger participants_enrollment before insert on private.participants
  for each row execute function private.guard_enrollment();
create trigger run_spectators_enrollment before insert on private.run_spectators
  for each row execute function private.guard_enrollment();

-- ---------------------------------------------------------------------------
-- Manifest validation (rejects invalid catalogs before any run uses them)
-- ---------------------------------------------------------------------------

create function private.json_int(p_value jsonb, p_min integer, p_max integer, p_what text)
returns integer
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'number'
     or (p_value #>> '{}')::numeric <> pg_catalog.trunc((p_value #>> '{}')::numeric)
     or (p_value #>> '{}')::numeric not between p_min and p_max then
    raise exception 'manifest: % must be an integer between % and %', p_what, p_min, p_max
      using errcode = '22023';
  end if;
  return (p_value #>> '{}')::integer;
end
$$;

create function private.json_text(p_value jsonb, p_max_length integer, p_what text)
returns text
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or pg_catalog.jsonb_typeof(p_value) <> 'string'
     or pg_catalog.char_length(pg_catalog.btrim(p_value #>> '{}')) = 0
     or pg_catalog.char_length(p_value #>> '{}') > p_max_length then
    raise exception 'manifest: % must be a non-empty string of at most % characters', p_what, p_max_length
      using errcode = '22023';
  end if;
  return p_value #>> '{}';
end
$$;

-- Per-participant pool of a validated option: Precio uses price x demand units.
create function private.option_pool_per_participant(p_option jsonb)
returns integer
language sql immutable set search_path = '' as $$
  select coalesce(
    (p_option ->> 'price_cents')::integer * (p_option ->> 'demand_units_per_participant')::integer,
    (p_option ->> 'pool_cents_per_participant')::integer
  )
$$;

create function private.validate_manifest(p_manifest_id text, p_rules_version text, p_def jsonb)
returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_round jsonb;
  v_option jsonb;
  v_type text;
  v_ids text[];
  v_option_count integer;
  v_round_count integer;
  v_per integer;
  v_seen jsonb := '{}'::jsonb;
  v_scenario text;
  v_signature jsonb;
begin
  if p_def is null or pg_catalog.jsonb_typeof(p_def) <> 'object' then
    raise exception 'manifest: definition must be an object' using errcode = '22023';
  end if;
  if p_def ->> 'manifest_id' is distinct from p_manifest_id
     or p_def ->> 'rules_version' is distinct from p_rules_version then
    raise exception 'manifest: ids do not match definition' using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(p_def -> 'bots_enabled') is distinct from 'boolean' then
    raise exception 'manifest: bots_enabled must be boolean' using errcode = '22023';
  end if;
  perform private.json_int(p_def -> 'lobby_seconds', 1, 600, 'lobby_seconds');
  perform private.json_int(p_def -> 'choosing_seconds', 1, 600, 'choosing_seconds');
  perform private.json_int(p_def -> 'reveal_seconds', 1, 600, 'reveal_seconds');

  if pg_catalog.jsonb_typeof(p_def -> 'rounds') is distinct from 'array' then
    raise exception 'manifest: rounds must be an array' using errcode = '22023';
  end if;
  v_round_count := pg_catalog.jsonb_array_length(p_def -> 'rounds');
  if v_round_count not between 1 and 10 then
    raise exception 'manifest: 1-10 rounds required' using errcode = '22023';
  end if;

  for v_round in select value from pg_catalog.jsonb_array_elements(p_def -> 'rounds') loop
    v_scenario := private.json_text(v_round -> 'scenario_id', 64, 'scenario_id');
    if v_scenario !~ '^[a-z0-9][a-z0-9-]{0,63}$' then
      raise exception 'manifest: invalid scenario_id %', v_scenario using errcode = '22023';
    end if;
    v_type := v_round ->> 'type';
    if v_type is null or v_type not in ('precio', 'lugar', 'evento') then
      raise exception 'manifest: invalid round type' using errcode = '22023';
    end if;
    perform private.json_text(v_round -> 'prompt', 300, 'prompt');
    perform private.json_text(v_round -> 'help', 300, 'help');
    perform private.json_int(v_round -> 'payout_multiplier', 1, 2, 'payout_multiplier');

    if pg_catalog.jsonb_typeof(v_round -> 'options') is distinct from 'array' then
      raise exception 'manifest: options must be an array' using errcode = '22023';
    end if;
    v_option_count := pg_catalog.jsonb_array_length(v_round -> 'options');
    if v_option_count not between 2 and 6 then
      raise exception 'manifest: 2-6 options required per round' using errcode = '22023';
    end if;

    v_ids := '{}';
    for v_option in select value from pg_catalog.jsonb_array_elements(v_round -> 'options') loop
      if pg_catalog.jsonb_typeof(v_option) is distinct from 'object'
         or coalesce(v_option ->> 'option_id', '') !~ '^[a-z0-9][a-z0-9-]{0,63}$' then
        raise exception 'manifest: invalid option_id' using errcode = '22023';
      end if;
      if (v_option ->> 'option_id') = any (v_ids) then
        raise exception 'manifest: duplicate option_id %', v_option ->> 'option_id' using errcode = '22023';
      end if;
      v_ids := v_ids || (v_option ->> 'option_id');
      perform private.json_text(v_option -> 'label', 40, 'option label');

      if v_type = 'precio' then
        v_per := private.json_int(v_option -> 'price_cents', 1, 20000, 'price_cents')
               * private.json_int(v_option -> 'demand_units_per_participant', 1, 20000, 'demand_units_per_participant');
        if v_option ? 'pool_cents_per_participant' then
          raise exception 'manifest: precio pools derive from price and demand' using errcode = '22023';
        end if;
      else
        if v_option ? 'price_cents' or v_option ? 'demand_units_per_participant' then
          raise exception 'manifest: only precio options carry price/demand' using errcode = '22023';
        end if;
        v_per := private.json_int(v_option -> 'pool_cents_per_participant', 0, 20000, 'pool_cents_per_participant');
      end if;
      -- 50 contestants at most; each option pool must stay <= 1,000,000 cents.
      if v_per::bigint * 50 > 1000000 then
        raise exception 'manifest: option pool exceeds 1,000,000 cents at 50 participants' using errcode = '22023';
      end if;
    end loop;

    -- A scenario id that repeats must keep the same type, prompt and options.
    v_signature := pg_catalog.jsonb_build_object(
      'type', v_type, 'prompt', v_round -> 'prompt', 'options', v_round -> 'options');
    if v_seen ? v_scenario and v_seen -> v_scenario <> v_signature then
      raise exception 'manifest: scenario % redefined inconsistently', v_scenario using errcode = '22023';
    end if;
    v_seen := v_seen || pg_catalog.jsonb_build_object(v_scenario, v_signature);
  end loop;
end
$$;

create function private.validate_manifest_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform private.validate_manifest(new.manifest_id, new.rules_version, new.definition);
  return new;
end
$$;
create trigger manifests_validate before insert on private.manifests
  for each row execute function private.validate_manifest_row();

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

create function private.iso(p_ts timestamptz) returns text
language sql stable set search_path = '' as $$
  select pg_catalog.to_char(p_ts at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- Trim, collapse whitespace, reject control/invisible formatting characters, 1-20 code points.
create function private.normalize_nickname(p_nickname text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  v text;
begin
  if p_nickname is null
     or p_nickname ~ '[\u0001-\u001F\u007F-\u009F]'
     or p_nickname ~ '[­​-‏‪-‮⁠-⁤⁦-⁩﻿]' then
    return null;
  end if;
  v := pg_catalog.regexp_replace(p_nickname, '[    -     　]+', ' ', 'g');
  v := pg_catalog.btrim(v, ' ');
  if pg_catalog.char_length(v) not between 1 and 20 then
    return null;
  end if;
  return v;
end
$$;

create function private.require_uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  return v_uid;
end
$$;

create function private.is_member(p_room_id uuid, p_uid uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from private.room_members m where m.room_id = p_room_id and m.user_id = p_uid
  )
$$;

-- Bumps the room version and mirrors it to the public invalidation row in the same
-- transaction as the visible change.
create function private.touch_room(p_room_id uuid) returns bigint
language plpgsql set search_path = '' as $$
declare
  v_version bigint;
  v_run uuid;
begin
  update private.rooms r set version = r.version + 1
  where r.id = p_room_id
  returning r.version, r.current_run_id into v_version, v_run;

  update public.room_signals s set version = v_version, current_run_id = v_run
  where s.room_id = p_room_id;
  return v_version;
end
$$;

-- ---------------------------------------------------------------------------
-- Snapshot projection: an explicit allowlist built in one SQL statement so it reads a
-- single consistent database snapshot.
-- ---------------------------------------------------------------------------

create function private.build_snapshot(
  p_room_id uuid, p_run_id uuid, p_uid uuid, p_server_time timestamptz
) returns jsonb
language sql stable set search_path = '' as $$
  with room as (
    select r.id, r.version, r.current_run_id from private.rooms r where r.id = p_room_id
  ), run as (
    select ru.* from private.runs ru join room on ru.room_id = room.id
    where ru.id = coalesce(p_run_id, room.current_run_id)
  ), rnd as (
    select rd.* from private.rounds rd join run on rd.id = run.current_round_id
  ), mine as (
    select p.id from private.participants p join run on p.run_id = run.id
    where p.user_id = p_uid
  ), ranked as (
    select p.id, p.nickname, p.kind, p.total_cents,
           pg_catalog.rank() over (order by p.total_cents desc) as rnk
    from private.participants p join run on p.run_id = run.id
  )
  select pg_catalog.jsonb_build_object(
    'contract_version', 1,
    'room_id', room.id,
    'version', room.version,
    'server_time', private.iso(p_server_time),
    'current_run_id', room.current_run_id,
    'run', (
      select pg_catalog.jsonb_build_object(
        'id', run.id,
        'phase', run.status,
        'rules_version', run.rules_version,
        'manifest_id', run.manifest_id,
        'round_count', run.round_count,
        'participant_count', run.participant_count,
        'lobby_deadline_at', private.iso(run.lobby_deadline_at),
        'finished_at', private.iso(run.finished_at))
      from run),
    'round', (
      select pg_catalog.jsonb_build_object(
        'id', rnd.id,
        'index', rnd.round_index,
        'scenario_id', rnd.scenario_id,
        'type', rnd.type,
        'prompt', rnd.prompt,
        'help', rnd.help,
        'payout_multiplier', rnd.payout_multiplier,
        'choosing_deadline_at', private.iso(rnd.choosing_deadline_at),
        'reveal_deadline_at', private.iso(rnd.reveal_deadline_at),
        'options', (
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'option_id', o.option_id,
            'label', o.label,
            'pool_cents', o.pool_cents,
            'price_cents', o.price_cents,
            'demand_units_per_participant', o.demand_units_per_participant)
            order by o.position)
          from private.round_options o where o.round_id = rnd.id))
      from rnd),
    'roster', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'participant_id', x.id,
        'nickname', x.nickname,
        'kind', x.kind,
        'total_cents', x.total_cents,
        'rank', x.rnk)
        order by x.rnk, x.id)
      from ranked x), '[]'::jsonb),
    'me', pg_catalog.jsonb_build_object(
      'role', case
        when exists (select 1 from mine) then 'participant'
        when exists (
          select 1 from private.run_spectators s join run on s.run_id = run.id
          where s.user_id = p_uid) then 'spectator'
        else 'visitor' end,
      'participant_id', (select mine.id from mine),
      'choice', (
        select pg_catalog.jsonb_build_object(
          'round_id', c.round_id,
          'option_id', c.option_id,
          'accepted_at', private.iso(c.accepted_at))
        from private.choices c
        join rnd on c.round_id = rnd.id
        join mine on c.participant_id = mine.id),
      'record', (
        select pg_catalog.jsonb_build_object(
          'scope', rr.scope,
          'previous_best_cents', rr.previous_best_cents,
          'best_cents', rr.best_cents,
          'is_new_best', rr.is_new_best,
          'equals_best', rr.equals_best)
        from private.run_records rr
        join run on rr.run_id = run.id and run.status = 'finished'
        join mine on rr.participant_id = mine.id)),
    'reveal', (
      select pg_catalog.jsonb_build_object(
        'round_id', rnd.id,
        'options', (
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'option_id', o.option_id,
            'count', o.chosen_count,
            'pool_cents', o.pool_cents,
            'base_payout_cents', o.base_payout_cents,
            'payout_cents', o.payout_cents,
            'discarded_remainder_cents', o.discarded_remainder_cents,
            'unclaimed_pool_cents', o.unclaimed_pool_cents)
            order by o.position)
          from private.round_options o where o.round_id = rnd.id),
        'results', (
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'participant_id', r.participant_id,
            'choice_option_id', r.choice_option_id,
            'base_award_cents', r.base_award_cents,
            'award_cents', r.award_cents,
            'total_after_cents', r.total_after_cents,
            'round_rank', r.round_rank,
            'run_rank_after', r.run_rank_after)
            order by r.round_rank, r.participant_id)
          from private.round_results r where r.round_id = rnd.id))
      from rnd where rnd.settled_at is not null),
    'final', (
      select pg_catalog.jsonb_build_object(
        'champion_ids', coalesce((
          select pg_catalog.jsonb_agg(p.id order by p.id)
          from private.participants p
          where p.run_id = run.id and p.final_rank = 1 and p.total_cents > 0), '[]'::jsonb),
        'results', (
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'participant_id', p.id,
            'total_cents', p.total_cents,
            'rank', p.final_rank,
            'title', p.title)
            order by p.final_rank, p.id)
          from private.participants p where p.run_id = run.id))
      from run where run.status = 'finished')
  )
  from room
$$;

-- Domain envelope. Server time is captured alongside the projection.
create function private.respond(
  p_ok boolean, p_code text, p_room_id uuid, p_run_id uuid, p_uid uuid, p_data jsonb,
  p_with_snapshot boolean default true
) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_time timestamptz := pg_catalog.clock_timestamp();
begin
  return pg_catalog.jsonb_build_object(
    'ok', p_ok,
    'code', p_code,
    'server_time', private.iso(v_time),
    'data', p_data,
    'snapshot', case when p_with_snapshot
      then private.build_snapshot(p_room_id, p_run_id, p_uid, v_time) end);
end
$$;

-- ---------------------------------------------------------------------------
-- State machine internals (callers already hold the room lock)
-- ---------------------------------------------------------------------------

create function private.create_lobby(p_room_id uuid, p_predecessor_run_id uuid, p_now timestamptz)
returns uuid
language plpgsql set search_path = '' as $$
declare
  v_manifest private.manifests%rowtype;
  v_run_id uuid;
begin
  select m.* into strict v_manifest
  from private.rooms r join private.manifests m on m.manifest_id = r.manifest_id
  where r.id = p_room_id;

  insert into private.runs (
    room_id, predecessor_run_id, rules_version, manifest_id, manifest, round_count,
    bots_enabled, lobby_seconds, choosing_seconds, reveal_seconds, created_at, lobby_deadline_at)
  values (
    p_room_id, p_predecessor_run_id, v_manifest.rules_version, v_manifest.manifest_id,
    v_manifest.definition, pg_catalog.jsonb_array_length(v_manifest.definition -> 'rounds'),
    (v_manifest.definition ->> 'bots_enabled')::boolean,
    (v_manifest.definition ->> 'lobby_seconds')::integer,
    (v_manifest.definition ->> 'choosing_seconds')::integer,
    (v_manifest.definition ->> 'reveal_seconds')::integer,
    p_now,
    p_now + pg_catalog.make_interval(secs => (v_manifest.definition ->> 'lobby_seconds')::integer))
  returning id into v_run_id;

  update private.rooms r set current_run_id = v_run_id where r.id = p_room_id;
  return v_run_id;
end
$$;

-- Enrolls a caller in a run: existing enrollment wins; new contestants only while the
-- lobby is open and below 50 humans; otherwise spectator below 100; otherwise full
-- (o_role is null).
create function private.enroll(
  p_run_id uuid, p_uid uuid, p_nickname text, p_now timestamptz,
  out o_role text, out o_participant_id uuid, out o_roster_changed boolean
)
language plpgsql set search_path = '' as $$
declare
  v_run private.runs%rowtype;
begin
  o_roster_changed := false;

  select p.id into o_participant_id
  from private.participants p where p.run_id = p_run_id and p.user_id = p_uid;
  if found then
    o_role := 'participant';
    return;
  end if;

  if exists (select 1 from private.run_spectators s where s.run_id = p_run_id and s.user_id = p_uid) then
    o_role := 'spectator';
    return;
  end if;

  select * into strict v_run from private.runs r where r.id = p_run_id;

  if v_run.status = 'lobby' and p_now < v_run.lobby_deadline_at
     and (select count(*) from private.participants p
          where p.run_id = p_run_id and p.kind = 'human') < 50 then
    insert into private.participants (run_id, user_id, kind, nickname, joined_at)
    values (p_run_id, p_uid, 'human', p_nickname, p_now)
    returning id into o_participant_id;
    o_role := 'participant';
    o_roster_changed := true;
    return;
  end if;

  if (select count(*) from private.run_spectators s where s.run_id = p_run_id) < 100 then
    insert into private.run_spectators (run_id, user_id, joined_at) values (p_run_id, p_uid, p_now);
    o_role := 'spectator';
    return;
  end if;

  o_role := null;
end
$$;

-- Opens a pinned round: sets the fresh deadline and materializes the persisted computer
-- plan as accepted choices before any human can submit.
create function private.open_round(p_run_id uuid, p_round_id uuid, p_now timestamptz)
returns void
language plpgsql set search_path = '' as $$
begin
  update private.rounds rd
  set choosing_opened_at = p_now,
      choosing_deadline_at = p_now + pg_catalog.make_interval(secs => r.choosing_seconds)
  from private.runs r
  where rd.id = p_round_id and rd.run_id = p_run_id and r.id = rd.run_id
    and rd.choosing_opened_at is null;
  if not found then
    raise exception 'round % cannot open', p_round_id using errcode = '55000';
  end if;

  insert into private.choices (round_id, participant_id, run_id, option_id, accepted_at)
  select cp.round_id, cp.participant_id, cp.run_id, cp.option_id, p_now
  from private.computer_plans cp where cp.round_id = p_round_id;
end
$$;

-- Lobby -> choosing: freeze the human roster, fill computers, pin N and every round's
-- pools, persist the complete computer plan, open round 1.
create function private.start_run(p_run_id uuid, p_now timestamptz)
returns void
language plpgsql set search_path = '' as $$
declare
  v_run private.runs%rowtype;
  v_humans integer;
  v_bots integer;
  v_n integer;
  v_round jsonb;
  v_index integer;
  v_round_id uuid;
  v_first_round_id uuid;
  v_seed text := gen_random_uuid()::text;
begin
  select * into strict v_run from private.runs r where r.id = p_run_id;
  select count(*) into v_humans
  from private.participants p where p.run_id = p_run_id and p.kind = 'human';
  if v_humans = 0 then
    raise exception 'cannot start a run without humans' using errcode = '55000';
  end if;

  v_bots := case when v_run.bots_enabled then greatest(0, 3 - v_humans) else 0 end;
  insert into private.participants (run_id, kind, nickname, computer_slot, joined_at)
  select p_run_id, 'computer', 'Comal ' || g || ' · computadora', g, p_now
  from pg_catalog.generate_series(1, v_bots) as g;
  v_n := v_humans + v_bots;

  for v_round, v_index in
    select t.value, t.ordinality
    from pg_catalog.jsonb_array_elements(v_run.manifest -> 'rounds') with ordinality as t
  loop
    insert into private.rounds (
      run_id, round_index, scenario_id, rules_version, type, prompt, help, payout_multiplier)
    values (
      p_run_id, v_index, v_round ->> 'scenario_id', v_run.rules_version, v_round ->> 'type',
      v_round ->> 'prompt', v_round ->> 'help', (v_round ->> 'payout_multiplier')::integer)
    returning id into v_round_id;
    if v_index = 1 then
      v_first_round_id := v_round_id;
    end if;

    insert into private.round_options (
      round_id, option_id, position, label, price_cents, demand_units_per_participant, pool_cents)
    select v_round_id, o.value ->> 'option_id', o.ordinality, o.value ->> 'label',
           (o.value ->> 'price_cents')::integer,
           (o.value ->> 'demand_units_per_participant')::integer,
           v_n * private.option_pool_per_participant(o.value)
    from pg_catalog.jsonb_array_elements(v_round -> 'options') with ordinality as o;
  end loop;

  -- Uniform choice per (round, computer) from the private run seed, fixed now.
  insert into private.computer_plans (round_id, participant_id, run_id, option_id, planned_at)
  select o.round_id, p.id, p_run_id, o.option_id, p_now
  from private.participants p
  join (
    select ro.round_id, rd.round_index, ro.option_id,
           pg_catalog.row_number() over (partition by ro.round_id order by ro.position) - 1 as pos,
           pg_catalog.count(*) over (partition by ro.round_id) as n
    from private.round_options ro
    join private.rounds rd on rd.id = ro.round_id
    where rd.run_id = p_run_id
  ) o on o.pos = (
    ('x' || pg_catalog.substr(pg_catalog.md5(v_seed || ':' || o.round_index || ':' || p.computer_slot), 1, 15))
      ::bit(60)::bigint % o.n)
  where p.run_id = p_run_id and p.kind = 'computer';

  perform private.open_round(p_run_id, v_first_round_id, p_now);

  update private.runs r
  set status = 'choosing', participant_count = v_n, bot_seed = v_seed,
      current_round_id = v_first_round_id
  where r.id = p_run_id;
end
$$;

-- Choosing -> reveal: settle every frozen participant exactly once.
-- base = floor(pool / count); award = base * multiplier; remainders/unchosen pools discarded.
create function private.settle_round(p_run_id uuid, p_round_id uuid, p_now timestamptz)
returns void
language plpgsql set search_path = '' as $$
declare
  v_multiplier integer;
  v_reveal_seconds integer;
begin
  perform 1 from private.rounds rd where rd.id = p_round_id for update;
  perform 1 from private.participants p where p.run_id = p_run_id order by p.id for update;

  if exists (select 1 from private.round_results rr where rr.round_id = p_round_id)
     or exists (select 1 from private.rounds rd where rd.id = p_round_id and rd.settled_at is not null) then
    raise exception 'round % already settled', p_round_id using errcode = '55000';
  end if;

  select rd.payout_multiplier, r.reveal_seconds into strict v_multiplier, v_reveal_seconds
  from private.rounds rd join private.runs r on r.id = rd.run_id
  where rd.id = p_round_id and rd.run_id = p_run_id;

  update private.round_options ro
  set chosen_count = s.n,
      base_payout_cents = s.base,
      payout_cents = s.base * v_multiplier,
      discarded_remainder_cents = case when s.n > 0 then ro.pool_cents - s.n * s.base else 0 end,
      unclaimed_pool_cents = case when s.n = 0 then ro.pool_cents else 0 end
  from (
    select o.option_id, x.n,
           case when x.n > 0 then o.pool_cents / x.n else 0 end as base
    from private.round_options o
    cross join lateral (
      select count(*)::integer as n from private.choices c
      where c.round_id = o.round_id and c.option_id = o.option_id) x
    where o.round_id = p_round_id
  ) s
  where ro.round_id = p_round_id and ro.option_id = s.option_id;

  insert into private.round_results (
    round_id, participant_id, run_id, choice_option_id, base_award_cents, award_cents,
    total_after_cents, round_rank, run_rank_after)
  select p_round_id, x.id, p_run_id, x.option_id, x.base, x.award, x.total_after,
         pg_catalog.rank() over (order by x.award desc),
         pg_catalog.rank() over (order by x.total_after desc)
  from (
    select p.id, c.option_id,
           coalesce(o.base_payout_cents, 0) as base,
           coalesce(o.payout_cents, 0) as award,
           p.total_cents + coalesce(o.payout_cents, 0) as total_after
    from private.participants p
    left join private.choices c on c.round_id = p_round_id and c.participant_id = p.id
    left join private.round_options o on o.round_id = c.round_id and o.option_id = c.option_id
    where p.run_id = p_run_id
  ) x;

  update private.participants p
  set total_cents = rr.total_after_cents
  from private.round_results rr
  where rr.round_id = p_round_id and rr.participant_id = p.id and p.run_id = p_run_id;

  update private.rounds rd
  set settled_at = p_now,
      reveal_started_at = p_now,
      reveal_deadline_at = p_now + pg_catalog.make_interval(secs => v_reveal_seconds)
  where rd.id = p_round_id;

  update private.runs r set status = 'reveal' where r.id = p_run_id;
end
$$;

-- Final reveal -> finished: ranks, titles, immutable record receipts and scoped bests.
create function private.finish_run(p_run_id uuid, p_now timestamptz)
returns void
language plpgsql set search_path = '' as $$
declare
  v_run private.runs%rowtype;
  v_scope text;
  v_human record;
  v_previous integer;
begin
  select * into strict v_run from private.runs r where r.id = p_run_id;
  v_scope := v_run.rules_version || '/' || v_run.manifest_id || '/n' || v_run.participant_count;

  with t as (
    select p.id, p.total_cents,
           pg_catalog.rank() over (order by p.total_cents desc) as rnk,
           exists (select 1 from private.choices c where c.participant_id = p.id) as chose
    from private.participants p where p.run_id = p_run_id
  ), t2 as (
    select t.*, pg_catalog.count(*) filter (where t.rnk = 1) over () as n_first from t
  )
  update private.participants p
  set final_rank = t2.rnk,
      title = case
        when not t2.chose then 'El comal te espera'
        when t2.total_cents > 0 and t2.rnk = 1 and t2.n_first = 1 then 'La corona del comal'
        when t2.total_cents > 0 and t2.rnk = 1 then 'Corona compartida'
        else 'Comal con futuro' end
  from t2 where p.id = t2.id;

  -- Lock order: personal-best keys sorted by user within the single scope.
  for v_human in
    select p.id, p.user_id, p.total_cents, p.final_rank, p.title
    from private.participants p
    where p.run_id = p_run_id and p.kind = 'human'
    order by p.user_id
  loop
    select pb.best_cents into v_previous
    from private.personal_bests pb
    where pb.user_id = v_human.user_id and pb.rules_version = v_run.rules_version
      and pb.manifest_id = v_run.manifest_id and pb.participant_count = v_run.participant_count
    for update;
    if not found then
      v_previous := null;
    end if;

    insert into private.run_records (
      run_id, participant_id, user_id, scope, final_cents, final_rank, title,
      previous_best_cents, best_cents, is_new_best, equals_best, recorded_at)
    values (
      p_run_id, v_human.id, v_human.user_id, v_scope, v_human.total_cents, v_human.final_rank,
      v_human.title, v_previous, greatest(coalesce(v_previous, 0), v_human.total_cents),
      v_previous is null or v_human.total_cents > v_previous,
      v_previous is not null and v_human.total_cents = v_previous,
      p_now);

    insert into private.personal_bests as pb (
      user_id, rules_version, manifest_id, participant_count, best_cents, best_run_id, updated_at)
    values (
      v_human.user_id, v_run.rules_version, v_run.manifest_id, v_run.participant_count,
      v_human.total_cents, p_run_id, p_now)
    on conflict (user_id, rules_version, manifest_id, participant_count) do update
      set best_cents = excluded.best_cents, best_run_id = excluded.best_run_id,
          updated_at = excluded.updated_at
      where pb.best_cents < excluded.best_cents;
  end loop;

  update private.runs r set status = 'finished', finished_at = p_now where r.id = p_run_id;
end
$$;

-- ---------------------------------------------------------------------------
-- RPC helpers (SECURITY DEFINER, owned by pupusa_engine, granted to authenticated)
-- ---------------------------------------------------------------------------

create function private.join_room(p_room_id uuid, p_nickname text, p_expected_run_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_room private.rooms%rowtype;
  v_now timestamptz;
  v_nickname text;
  v_run_id uuid;
  v_created boolean := false;
  v_enroll record;
begin
  select * into v_room from private.rooms r where r.id = p_room_id for update;
  if not found then
    return private.respond(false, 'ROOM_NOT_FOUND', null, null, v_uid, null, false);
  end if;
  v_now := pg_catalog.clock_timestamp();

  v_nickname := private.normalize_nickname(p_nickname);
  if v_nickname is null then
    return private.respond(false, 'INVALID_NICKNAME', p_room_id, null, v_uid, null);
  end if;

  if p_expected_run_id is not null and p_expected_run_id is distinct from v_room.current_run_id then
    return private.respond(false, 'STALE_RUN', p_room_id, null, v_uid, null);
  end if;

  v_run_id := v_room.current_run_id;
  if v_run_id is null then
    v_run_id := private.create_lobby(p_room_id, null, v_now);
    v_created := true;
  end if;
  perform 1 from private.runs r where r.id = v_run_id for update;

  select * into v_enroll from private.enroll(v_run_id, v_uid, v_nickname, v_now);
  if v_enroll.o_role is null then
    return private.respond(false, 'ROOM_FULL', p_room_id, null, v_uid, null);
  end if;

  insert into private.room_members (room_id, user_id, joined_at)
  values (p_room_id, v_uid, v_now)
  on conflict do nothing;

  if v_created or v_enroll.o_roster_changed then
    perform private.touch_room(p_room_id);
  end if;

  return private.respond(true, 'OK', p_room_id, null, v_uid,
    pg_catalog.jsonb_build_object(
      'joined', true, 'role', v_enroll.o_role, 'participant_id', v_enroll.o_participant_id));
end
$$;

create function private.get_snapshot(p_room_id uuid, p_run_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not exists (select 1 from private.rooms r where r.id = p_room_id) then
    return private.respond(false, 'ROOM_NOT_FOUND', null, null, v_uid, null, false);
  end if;
  if p_run_id is not null
     and not exists (select 1 from private.runs r where r.id = p_run_id and r.room_id = p_room_id) then
    return private.respond(false, 'RUN_NOT_FOUND', null, null, v_uid, null, false);
  end if;
  return private.respond(true, 'OK', p_room_id, p_run_id, v_uid, null);
end
$$;

-- Precedence: room/run ownership -> caller participant -> existing receipt ->
-- current round/phase -> option membership -> post-lock deadline -> insert.
create function private.submit_choice(
  p_room_id uuid, p_run_id uuid, p_round_id uuid, p_option_id text
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_room private.rooms%rowtype;
  v_run private.runs%rowtype;
  v_now timestamptz;
  v_participant_id uuid;
  v_choice private.choices%rowtype;
  v_deadline timestamptz;
begin
  select * into v_room from private.rooms r where r.id = p_room_id for update;
  if not found then
    return private.respond(false, 'ROOM_NOT_FOUND', null, null, v_uid, null, false);
  end if;
  v_now := pg_catalog.clock_timestamp();

  select * into v_run from private.runs r where r.id = p_run_id and r.room_id = p_room_id;
  if not found then
    return private.respond(false, 'RUN_NOT_FOUND', p_room_id, null, v_uid, null);
  end if;

  select p.id into v_participant_id
  from private.participants p where p.run_id = v_run.id and p.user_id = v_uid and p.kind = 'human';
  if not found then
    return private.respond(false,
      case when private.is_member(p_room_id, v_uid) then 'NOT_PARTICIPANT' else 'NOT_JOINED' end,
      p_room_id, null, v_uid, null);
  end if;

  select * into v_choice
  from private.choices c where c.round_id = p_round_id and c.participant_id = v_participant_id;
  if found then
    if v_choice.option_id = p_option_id then
      return private.respond(true, 'OK', p_room_id, null, v_uid,
        pg_catalog.jsonb_build_object(
          'accepted', true, 'duplicate', true, 'option_id', v_choice.option_id,
          'accepted_at', private.iso(v_choice.accepted_at)));
    end if;
    return private.respond(false, 'ALREADY_SUBMITTED', p_room_id, null, v_uid, null);
  end if;

  if v_run.id is distinct from v_room.current_run_id then
    return private.respond(false, 'STALE_RUN', p_room_id, null, v_uid, null);
  end if;
  if v_run.status <> 'choosing' then
    return private.respond(false, 'NOT_CHOOSING', p_room_id, null, v_uid, null);
  end if;
  if p_round_id is distinct from v_run.current_round_id then
    return private.respond(false, 'ROUND_NOT_CURRENT', p_room_id, null, v_uid, null);
  end if;
  if not exists (
    select 1 from private.round_options o where o.round_id = p_round_id and o.option_id = p_option_id
  ) then
    return private.respond(false, 'INVALID_OPTION', p_room_id, null, v_uid, null);
  end if;

  select rd.choosing_deadline_at into v_deadline from private.rounds rd where rd.id = p_round_id;
  if v_now >= v_deadline then
    return private.respond(false, 'DEADLINE_PASSED', p_room_id, null, v_uid, null);
  end if;

  insert into private.choices (round_id, participant_id, run_id, option_id, accepted_at)
  values (p_round_id, v_participant_id, v_run.id, p_option_id, v_now);
  perform private.touch_room(p_room_id);

  return private.respond(true, 'OK', p_room_id, null, v_uid,
    pg_catalog.jsonb_build_object(
      'accepted', true, 'duplicate', false, 'option_id', p_option_id,
      'accepted_at', private.iso(v_now)));
end
$$;

-- At most one due transition per call; not-due and finished are successful no-ops.
create function private.advance_room(p_room_id uuid, p_run_id uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_room private.rooms%rowtype;
  v_run private.runs%rowtype;
  v_round private.rounds%rowtype;
  v_now timestamptz;
  v_to text;
  v_next_round_id uuid;
begin
  select * into v_room from private.rooms r where r.id = p_room_id for update;
  if not found then
    return private.respond(false, 'ROOM_NOT_FOUND', null, null, v_uid, null, false);
  end if;
  v_now := pg_catalog.clock_timestamp();

  if not private.is_member(p_room_id, v_uid) then
    return private.respond(false, 'NOT_JOINED', p_room_id, null, v_uid, null);
  end if;

  select * into v_run from private.runs r where r.id = p_run_id and r.room_id = p_room_id for update;
  if not found then
    return private.respond(false, 'RUN_NOT_FOUND', p_room_id, null, v_uid, null);
  end if;
  if v_run.id is distinct from v_room.current_run_id then
    return private.respond(false, 'STALE_RUN', p_room_id, null, v_uid, null);
  end if;

  v_to := v_run.status;
  if v_run.status = 'lobby' then
    if v_now >= v_run.lobby_deadline_at then
      perform private.start_run(v_run.id, v_now);
      v_to := 'choosing';
    end if;
  elsif v_run.status = 'choosing' then
    select * into strict v_round from private.rounds rd where rd.id = v_run.current_round_id for update;
    if v_now >= v_round.choosing_deadline_at then
      perform private.settle_round(v_run.id, v_round.id, v_now);
      v_to := 'reveal';
    end if;
  elsif v_run.status = 'reveal' then
    select * into strict v_round from private.rounds rd where rd.id = v_run.current_round_id for update;
    if v_now >= v_round.reveal_deadline_at then
      if v_round.round_index < v_run.round_count then
        select rd.id into strict v_next_round_id
        from private.rounds rd
        where rd.run_id = v_run.id and rd.round_index = v_round.round_index + 1;
        perform private.open_round(v_run.id, v_next_round_id, v_now);
        update private.runs r set status = 'choosing', current_round_id = v_next_round_id
        where r.id = v_run.id;
        v_to := 'choosing';
      else
        perform private.finish_run(v_run.id, v_now);
        v_to := 'finished';
      end if;
    end if;
  end if;

  if v_to <> v_run.status then
    perform private.touch_room(p_room_id);
  end if;

  return private.respond(true, 'OK', p_room_id, null, v_uid,
    pg_catalog.jsonb_build_object('advanced', v_to <> v_run.status, 'from', v_run.status, 'to', v_to));
end
$$;

-- Explicit replay: the first caller for the current finished run creates exactly one
-- successor lobby; everyone else joins (or spectates) the room's current run.
create function private.replay_room(p_room_id uuid, p_finished_run_id uuid, p_nickname text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_room private.rooms%rowtype;
  v_run private.runs%rowtype;
  v_now timestamptz;
  v_nickname text;
  v_target uuid;
  v_created boolean := false;
  v_enroll record;
begin
  select * into v_room from private.rooms r where r.id = p_room_id for update;
  if not found then
    return private.respond(false, 'ROOM_NOT_FOUND', null, null, v_uid, null, false);
  end if;
  v_now := pg_catalog.clock_timestamp();

  v_nickname := private.normalize_nickname(p_nickname);
  if v_nickname is null then
    return private.respond(false, 'INVALID_NICKNAME', p_room_id, null, v_uid, null);
  end if;
  if not private.is_member(p_room_id, v_uid) then
    return private.respond(false, 'NOT_JOINED', p_room_id, null, v_uid, null);
  end if;

  select * into v_run from private.runs r where r.id = p_finished_run_id and r.room_id = p_room_id;
  if not found then
    return private.respond(false, 'RUN_NOT_FOUND', p_room_id, null, v_uid, null);
  end if;
  if v_run.status <> 'finished' then
    return private.respond(false, 'RUN_NOT_FINISHED', p_room_id, null, v_uid, null);
  end if;

  if v_run.id = v_room.current_run_id then
    v_target := private.create_lobby(p_room_id, v_run.id, v_now);
    v_created := true;
  else
    v_target := v_room.current_run_id;
  end if;
  perform 1 from private.runs r where r.id = v_target for update;

  select * into v_enroll from private.enroll(v_target, v_uid, v_nickname, v_now);
  if v_enroll.o_role is null then
    return private.respond(false, 'ROOM_FULL', p_room_id, null, v_uid, null);
  end if;

  if v_created or v_enroll.o_roster_changed then
    perform private.touch_room(p_room_id);
  end if;

  return private.respond(true, 'OK', p_room_id, null, v_uid,
    pg_catalog.jsonb_build_object(
      'created', v_created, 'role', v_enroll.o_role, 'participant_id', v_enroll.o_participant_id));
end
$$;

-- ---------------------------------------------------------------------------
-- Public RPC wrappers (PostgREST contract). SECURITY INVOKER; all checks live in private.
-- ---------------------------------------------------------------------------

create function public.join_room(p_room_id uuid, p_nickname text, p_expected_run_id uuid default null)
returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select private.join_room(p_room_id, p_nickname, p_expected_run_id)
$$;

create function public.get_snapshot(p_room_id uuid, p_run_id uuid default null)
returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select private.get_snapshot(p_room_id, p_run_id)
$$;

create function public.submit_choice(p_room_id uuid, p_run_id uuid, p_round_id uuid, p_option_id text)
returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select private.submit_choice(p_room_id, p_run_id, p_round_id, p_option_id)
$$;

create function public.advance_room(p_room_id uuid, p_run_id uuid)
returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select private.advance_room(p_room_id, p_run_id)
$$;

create function public.replay_room(p_room_id uuid, p_finished_run_id uuid, p_nickname text)
returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select private.replay_room(p_room_id, p_finished_run_id, p_nickname)
$$;

-- ---------------------------------------------------------------------------
-- Privileges, ownership and RLS
-- ---------------------------------------------------------------------------

-- Private tables: no browser-role access; the engine gets only the verbs it needs,
-- through RLS policies scoped to it.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'manifests', 'rooms', 'room_members', 'runs', 'participants', 'run_spectators', 'rounds',
    'round_options', 'choices', 'round_results', 'computer_plans', 'personal_bests', 'run_records']
  loop
    execute pg_catalog.format('revoke all on table private.%I from public, anon, authenticated', v_table);
    execute pg_catalog.format('alter table private.%I enable row level security', v_table);
    execute pg_catalog.format(
      'create policy engine_access on private.%I to pupusa_engine using (true) with check (true)', v_table);
  end loop;
end
$$;

grant select on private.manifests to pupusa_engine;
grant select, update on private.rooms to pupusa_engine;
grant select, insert on private.room_members to pupusa_engine;
grant select, insert, update on private.runs to pupusa_engine;
grant select, insert, update on private.participants to pupusa_engine;
grant select, insert on private.run_spectators to pupusa_engine;
grant select, insert, update on private.rounds to pupusa_engine;
grant select, insert, update on private.round_options to pupusa_engine;
grant select, insert on private.choices to pupusa_engine;
grant select, insert on private.round_results to pupusa_engine;
grant select, insert on private.computer_plans to pupusa_engine;
grant select, insert, update on private.personal_bests to pupusa_engine;
grant select, insert on private.run_records to pupusa_engine;

-- Public invalidation row: authenticated may read; nobody in the browser may write.
revoke all on table public.room_signals from public, anon, authenticated;
alter table public.room_signals enable row level security;
create policy room_signals_read on public.room_signals for select to authenticated using (true);
create policy room_signals_engine on public.room_signals to pupusa_engine using (true) with check (true);
grant select on public.room_signals to authenticated;
grant select, update on public.room_signals to pupusa_engine;

-- Functions: nothing executable by default; transfer private functions to the engine.
revoke all on all functions in schema private from public, anon, authenticated;

grant create on schema private to pupusa_engine;
do $$
declare
  v_fn regprocedure;
begin
  for v_fn in
    select p.oid::regprocedure from pg_catalog.pg_proc p
    where p.pronamespace = 'private'::regnamespace
  loop
    execute pg_catalog.format('alter function %s owner to pupusa_engine', v_fn);
  end loop;
end
$$;
revoke create on schema private from pupusa_engine;

grant execute on function private.join_room(uuid, text, uuid) to authenticated;
grant execute on function private.get_snapshot(uuid, uuid) to authenticated;
grant execute on function private.submit_choice(uuid, uuid, uuid, text) to authenticated;
grant execute on function private.advance_room(uuid, uuid) to authenticated;
grant execute on function private.replay_room(uuid, uuid, text) to authenticated;

revoke all on function public.join_room(uuid, text, uuid) from public, anon;
revoke all on function public.get_snapshot(uuid, uuid) from public, anon;
revoke all on function public.submit_choice(uuid, uuid, uuid, text) from public, anon;
revoke all on function public.advance_room(uuid, uuid) from public, anon;
revoke all on function public.replay_room(uuid, uuid, text) from public, anon;

grant execute on function public.join_room(uuid, text, uuid) to authenticated;
grant execute on function public.get_snapshot(uuid, uuid) to authenticated;
grant execute on function public.submit_choice(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.advance_room(uuid, uuid) to authenticated;
grant execute on function public.replay_room(uuid, uuid, text) to authenticated;

alter publication supabase_realtime add table public.room_signals;

-- ---------------------------------------------------------------------------
-- Seed content (mirrors section 04) and the single shared room
-- ---------------------------------------------------------------------------

with scenario as (
  select
    pg_catalog.jsonb_build_object(
      'scenario_id', 'precio-apertura-v1', 'type', 'precio',
      'prompt', 'Poné precio. La venta de cada precio se reparte entre quienes lo elijan.',
      'options', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('option_id', 'precio-100', 'label', '$1.00', 'price_cents', 100, 'demand_units_per_participant', 6),
        pg_catalog.jsonb_build_object('option_id', 'precio-150', 'label', '$1.50', 'price_cents', 150, 'demand_units_per_participant', 4),
        pg_catalog.jsonb_build_object('option_id', 'precio-200', 'label', '$2.00', 'price_cents', 200, 'demand_units_per_participant', 3))
    ) as apertura,
    pg_catalog.jsonb_build_object(
      'scenario_id', 'precio-mercado-v1', 'type', 'precio',
      'prompt', 'Poné precio. La venta de cada precio se reparte entre quienes lo elijan.',
      'options', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('option_id', 'precio-100', 'label', '$1.00', 'price_cents', 100, 'demand_units_per_participant', 6),
        pg_catalog.jsonb_build_object('option_id', 'precio-150', 'label', '$1.50', 'price_cents', 150, 'demand_units_per_participant', 4),
        pg_catalog.jsonb_build_object('option_id', 'precio-250', 'label', '$2.50', 'price_cents', 250, 'demand_units_per_participant', 2))
    ) as mercado,
    pg_catalog.jsonb_build_object(
      'scenario_id', 'lugar-salida-v1', 'type', 'lugar',
      'prompt', '¿Dónde abrís el puesto? La venta del lugar se reparte entre quienes lleguen.',
      'options', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('option_id', 'lugar-parque', 'label', 'Parque', 'pool_cents_per_participant', 600),
        pg_catalog.jsonb_build_object('option_id', 'lugar-mercado', 'label', 'Mercado', 'pool_cents_per_participant', 750),
        pg_catalog.jsonb_build_object('option_id', 'lugar-terminal', 'label', 'Terminal', 'pool_cents_per_participant', 450))
    ) as lugar,
    pg_catalog.jsonb_build_object(
      'scenario_id', 'evento-fiesta-v1', 'type', 'evento',
      'prompt', 'Hay fiesta en la colonia. ¿Qué preparás? La venta de cada especialidad se reparte.',
      'options', pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object('option_id', 'evento-queso', 'label', 'Queso', 'pool_cents_per_participant', 600),
        pg_catalog.jsonb_build_object('option_id', 'evento-revueltas', 'label', 'Revueltas', 'pool_cents_per_participant', 750),
        pg_catalog.jsonb_build_object('option_id', 'evento-frijol', 'label', 'Frijol con queso', 'pool_cents_per_participant', 450))
    ) as evento,
    '¡Encendé el comal! Elegí en secreto. Menos puestos compartiendo una venta significa más para cada quien.'::text as help_opener,
    'Cada precio tiene su propia venta. Si muchos eligen el mismo, se reparte entre más puestos.'::text as help_precio,
    'Cada lugar tiene su venta. Si muchos llegan al mismo, se reparte entre más puestos.'::text as help_lugar,
    'La fiesta es pública. Cada especialidad tiene su venta y se reparte entre quienes la preparen.'::text as help_evento,
    '¡Va pues, última vuelta al comal! Esta ronda paga el doble.'::text as help_final
)
insert into private.manifests (manifest_id, rules_version, definition)
select 'seis-rondas-v1', 'sales-pool-v1', pg_catalog.jsonb_build_object(
  'manifest_id', 'seis-rondas-v1', 'rules_version', 'sales-pool-v1', 'bots_enabled', true,
  'lobby_seconds', 5, 'choosing_seconds', 15, 'reveal_seconds', 6,
  'rounds', pg_catalog.jsonb_build_array(
    apertura || pg_catalog.jsonb_build_object('help', help_opener, 'payout_multiplier', 1),
    mercado || pg_catalog.jsonb_build_object('help', help_precio, 'payout_multiplier', 1),
    lugar || pg_catalog.jsonb_build_object('help', help_lugar, 'payout_multiplier', 1),
    mercado || pg_catalog.jsonb_build_object('help', help_precio, 'payout_multiplier', 1),
    evento || pg_catalog.jsonb_build_object('help', help_evento, 'payout_multiplier', 1),
    mercado || pg_catalog.jsonb_build_object('help', help_final, 'payout_multiplier', 2)))
from scenario
union all
-- Gate-B fixture: one Precio round, two humans, computers disabled.
select 'precio-una-ronda-v1', 'sales-pool-v1', pg_catalog.jsonb_build_object(
  'manifest_id', 'precio-una-ronda-v1', 'rules_version', 'sales-pool-v1', 'bots_enabled', false,
  'lobby_seconds', 5, 'choosing_seconds', 15, 'reveal_seconds', 6,
  'rounds', pg_catalog.jsonb_build_array(
    apertura || pg_catalog.jsonb_build_object('help', help_opener, 'payout_multiplier', 1)))
from scenario;

insert into private.rooms (id, slug, manifest_id)
values ('00000000-0000-4000-8000-000000000001', 'principal', 'seis-rondas-v1');

insert into public.room_signals (room_id, current_run_id, version)
values ('00000000-0000-4000-8000-000000000001', null, 0);
