# 02 — Database and multiplayer

## Purpose

Make one shared room authoritative across phones: secret choices, one settlement, a visible reveal, refresh recovery, and an explicit replay. This is a specification for integrator approval, not an implemented or provisioned backend. Section 04 defines scoring/content; this section defines its transactional enforcement and transport.

## Must-have versus stretch

Must-have: persistent anonymous identity, idempotent join, private choices, server deadlines, locked transitions, immutable scoring inputs, bounded room capacity, authoritative snapshots, reconnect recovery, labeled computers for solo play, and scoped personal records. Gate B needs only one Precio round with two humans; gate C adds the complete manifest and computers.

Stretch: scheduled advancement without connected clients, multiple rooms, historical browsing, moderation tooling and recorded-player ghosts. No host, always-on game server, presence-dependent scoring, client score writes or recorded-human claims are required.

## Responsibilities and owned paths

- This phase owns only `docs/specs/02-multiplayer.md`.
- Future proposed paths: `supabase/migrations/`, Supabase configuration, generated database types, and a typed RPC adapter under `src/lib/multiplayer/`. Integrator confirms paths before implementation; follow the installed CLI's configuration format rather than inventing one now.
- 01 configures anonymous Auth and deployed public environment variables. 03 owns session/client lifecycle and UI; 04 owns immutable scenario definitions and reference vectors; 07 owns cross-session production evidence. No other section writes migrations or replaces authoritative scoring.

## Interfaces and dependencies

Use Supabase anonymous Auth before joining. Such visitors have a stable `auth.uid()` and the `authenticated` database role; the unauthenticated `anon` role is a different principal. Persist/refresh the SDK session in the browser. Losing browser storage creates a new identity; nickname matching never recovers ownership. Records follow that identity on that browser, with no cross-device promise. See [anonymous sign-in API](https://supabase.com/docs/reference/javascript/auth-signinanonymously).

The browser uses only the project URL and publishable key. No privileged key is needed for gameplay. A public projector may anonymously authenticate and fetch a public snapshot without joining; only joined room members can advance. Public snapshots intentionally reveal escaped nicknames and scores, never Auth user IDs.

### Storage model proposal

All IDs below are UUIDs except stable content/option identifiers. All timestamps are `timestamptz` serialized as UTC ISO strings. Monetary columns are integer cents, never SQL `money` or floating point. Catalog JSON must be validated on import and immutable once referenced.

| Relation | Required columns and invariants |
| --- | --- |
| `private.rooms` | `id`, unique `slug`, `current_run_id`, `version bigint >= 0`; one seeded shared room. Version increases on every committed visible change, including an accepted choice, without identifying its author. |
| `private.room_members` | `(room_id, user_id)` primary key, `joined_at`; possession of a nickname/room ID is insufficient authorization. Membership allows advance/replay, not arbitrary run participation. |
| `private.runs` | `id`, `room_id`, `status` in lobby/choosing/reveal/finished, `rules_version`, `manifest_id`, frozen manifest/config, `round_count`, `participant_count`, `current_round_id`, `lobby_deadline_at`, `finished_at`; partial unique index permits only one non-finished run per room. |
| `private.participants` | `id`, `run_id`, nullable `user_id`, `kind` human/computer, `nickname`, `joined_at`, `total_cents >= 0`; unique `(run_id,user_id)` for humans, check human has user and computer does not. Participant IDs are public pseudonyms scoped to the run. |
| `private.run_spectators` | `(run_id,user_id)` primary key, `joined_at`; records explicit spectator enrollment and enforces the per-run spectator quota. A human has either a participant row or a spectator row in a run, never both. |
| `private.rounds` | `id`, `run_id`, `round_index` starting at 1, frozen `scenario_id`, `rules_version`, option definitions/pools, `payout_multiplier`, `choosing_deadline_at`, `reveal_started_at`, `reveal_deadline_at`, `settled_at`; unique `(run_id,round_index)`. Only the current round opens; future rows/content are not projected. |
| `private.choices` | `(round_id,participant_id)` primary key, `option_id`, `accepted_at`; composite foreign keys ensure participant and round belong to the same run and option belongs to that round. Immutable, one accepted choice. No absence row is inserted until settlement results express it. |
| `private.round_results` | `(round_id,participant_id)` primary key, nullable `choice_option_id`, `base_award_cents`, `award_cents`, `total_after_cents`, `round_rank`, `run_rank_after`; settlement writes one result for every frozen participant. Option count/pool/remainder breakdown is stored with the settlement. |
| `private.computer_plans` | Run seed and fixed per-round bot choices; created at roster lock before choosing opens, never projected. No future choice inspection by clients. |
| `private.personal_bests` | `(user_id,rules_version,manifest_id,participant_count)` primary key, `best_cents`, `best_run_id`, `updated_at`; human-only, completed-run-only. |
| `private.run_records` | `(run_id,participant_id)` primary key, final score/rank/title, scope, previous best and strict-improvement/equality flags; immutable finish receipt so later replays do not alter the displayed record comparison. |
| `public.room_signals` | `room_id` primary key, `current_run_id`, `version`; only relation published to Realtime. Contains no nickname, user ID, choice, bot plan, submission count or score. |

Index foreign keys and snapshot paths: runs by room; participants by run and human user; rounds by run/index; results/choices by round; member user lookups. Lock order is room → run → round → participants sorted by ID → personal-best keys sorted by user/scope. No network work or waits inside transactions. Unique constraints are correctness guards, not only query optimizations.

Bounds proposed for validation: maximum 50 human contestants, minimum one human, fill to three total contestants with computers only when needed; up to 100 additional current-room spectators. Nicknames trim/collapse whitespace, require 1–20 Unicode code points and reject control characters; duplicate display names are allowed and identified by participant ID. Render as text. Run manifest has 1–10 rounds, 2–6 unique options per round, multiplier 1–2, and pool at most 1,000,000 cents per option. Thus an individual's run total is at most 20,000,000 cents, safe in Postgres integer and JavaScript integer arithmetic. Reject invalid catalogs before creating runs.

### Access and RLS contract

Keep gameplay tables and privileged helpers in non-exposed `private`; enable RLS there as defense in depth. Grant browser roles no direct table reads or writes there and provide no client write policies. In an exposed schema enable RLS on every table and revoke inherited/default table and function grants explicitly. `public.room_signals` grants `SELECT` to `authenticated` with a read policy for seeded public rooms; neither browser role can mutate it. This row is intentionally public within the game. Do not publish private tables, including choices with an owner policy: a public invalidation row is easier to audit than filtering sensitive change feeds. See [API grants and RLS](https://supabase.com/docs/guides/api/securing-your-api).

Expose only the RPC wrappers below as `SECURITY INVOKER`, with explicit `EXECUTE` for `authenticated`, revoked for `PUBLIC` and `anon`. They call narrowly granted helpers in `private` using `SECURITY DEFINER` solely to enforce atomic gameplay without granting clients table writes. Helpers must independently require non-null `auth.uid()`, validate room membership/participant ownership as appropriate, use `search_path = ''` and fully qualified names, and have a least-privilege non-login owner. Revoke helper execute defaults; grant only the required calls to `authenticated` and schema usage, keeping `private` out of Data API exposed schemas. Calling a helper through SQL must not bypass any validation. No authorization relies on editable user metadata. Audit function grants, policies and advisors before release. See [database function security](https://supabase.com/docs/guides/database/functions).

Snapshot projection is an explicit allowlist built from a single consistent database view of the run. Never serialize full private rows then delete a few keys. No public views bypass RLS. Only the caller's choice is returned while choosing; after settlement all revealed choices/results are public. Scores remain at their last settled values until the whole settlement commits.

### Exact RPC proposal

All calls are POST RPCs. Argument names/types below are the PostgREST payload contract, not illustrative names. `p_expected_run_id` and `p_run_id` on snapshot may be JSON null; all other IDs are required. Do not accept a caller-supplied user ID, score, clock, roster, pool, bot flag or multiplier.

| RPC | JSON arguments | Behavior / response `data` |
| --- | --- | --- |
| `join_room` | `{p_room_id: uuid, p_nickname: string, p_expected_run_id: uuid|null}` | First request creates a lobby if no run exists. Enroll human during lobby if seats remain; otherwise room member becomes spectator for the run. Return `{joined: true, role: 'participant'|'spectator', participant_id: uuid|null}` and snapshot. Same identity/run returns existing participant without renaming or creating another seat. Non-null expected run mismatch returns `STALE_RUN` without enrollment. |
| `get_snapshot` | `{p_room_id: uuid, p_run_id: uuid|null}` | Null selects current run. Explicit ID may select a run belonging to that room, including a finished one. Read only, never advances or joins. `data: null`. |
| `submit_choice` | `{p_room_id: uuid, p_run_id: uuid, p_round_id: uuid, p_option_id: string}` | Require caller owns a human participant in that run and this is current choosing round. First valid request inserts immutable choice; data `{accepted: true, duplicate: false, option_id, accepted_at}`. Exact retry of an already accepted option returns original receipt with `duplicate: true`, even after deadline/reveal/finish; a different option returns `ALREADY_SUBMITTED`. Neither retry awards money. |
| `advance_room` | `{p_room_id: uuid, p_run_id: uuid}` | Require room membership and current run. At most one due phase transition. Data `{advanced: boolean, from: phase, to: phase}`. Before deadline or after finish returns successful no-op. Repeated/concurrent calls are safe. |
| `replay_room` | `{p_room_id: uuid, p_finished_run_id: uuid, p_nickname: string}` | Require room membership and referenced run belongs to room and is finished. If it is current, atomically create one new lobby and enroll caller. If another caller already created its successor, join that current lobby, or spectate if already started; never create a second successor. Return `{created: boolean, role, participant_id}`. Old final receipt remains accessible by explicit run ID. |

Every domain response is `{ok: boolean, code: string, server_time: ISODate, data: object|null, snapshot: Snapshot|null}`. Success code `OK`. Expected failures: `INVALID_NICKNAME`, `ROOM_NOT_FOUND`, `RUN_NOT_FOUND`, `STALE_RUN`, `ROUND_NOT_CURRENT`, `NOT_JOINED`, `NOT_PARTICIPANT`, `NOT_CHOOSING`, `DEADLINE_PASSED`, `INVALID_OPTION`, `ALREADY_SUBMITTED`, `ROOM_FULL`, `RUN_NOT_FINISHED`. Validate ownership before returning private receipts. Failure never inserts a choice or advances state; return fresh safe snapshot where room is valid, null for unavailable room/run. A stale response identifies the current run in its snapshot. Auth/SQL/transport failures use Supabase's error channel, not a forged success envelope; refresh/retry after authentication as appropriate.

Codes and identifiers are internal; never render raw codes, SQL errors or SDK messages to players. Section 03 maps them to Spanish with Salvadoran voseo: `INVALID_NICKNAME` → “Poné un nombre de 1 a 20 caracteres.”; `DEADLINE_PASSED` → “Cerró la ronda. Mirá cómo quedó la venta.”; `ALREADY_SUBMITTED` → “Tu elección ya quedó guardada.”; `NOT_PARTICIPANT` → “Esta partida ya empezó. Mirá la venta y sumate a la próxima.”; `ROOM_FULL` → “La sala está llena. Probá de nuevo en un ratito.” Recovery states use “Reconectando con la sala…” and “No pudimos confirmar tu elección. Estamos revisando.” Explain uncertain acceptance before inviting another action. Finished results use “FIN DE LA PARTIDA” and “RÉCORD”; backend codes remain English for stable contracts. Clear instructions take priority over caliche; stronger expressions such as “¡Puchica!” belong in authored narration about decisions, never personal insults. All shipped status/help/accessibility copy must follow the same Spanish requirement.

Validation precedence for submission: room/run ownership → caller participant → existing receipt → current round/phase → option membership → post-lock server deadline → insert. Therefore a transport retry after settlement can confirm acceptance, but a new late choice is never accepted. `get_snapshot`/join/replay return server time captured alongside their projection; deadline decisions use the separately captured post-lock server time below.

Snapshot shape (all listed keys required, nullable where indicated):

```ts
type Snapshot = {
  contract_version: 1; room_id: string; version: number; server_time: string;
  current_run_id: string | null;
  run: null | {
    id: string; phase: 'lobby'|'choosing'|'reveal'|'finished';
    rules_version: string; manifest_id: string; round_count: number;
    participant_count: number | null; lobby_deadline_at: string | null;
    finished_at: string | null;
  };
  round: null | {
    id: string; index: number; scenario_id: string; type: 'precio'|'lugar'|'evento';
    prompt: string; help: string; payout_multiplier: number;
    choosing_deadline_at: string; reveal_deadline_at: string | null;
    options: Array<{ option_id: string; label: string; pool_cents: number;
      price_cents: number | null; demand_units_per_participant: number | null }>;
  };
  roster: Array<{ participant_id: string; nickname: string;
    kind: 'human'|'computer'; total_cents: number; rank: number }>;
  me: { role: 'visitor'|'spectator'|'participant'; participant_id: string|null;
    choice: null|{round_id: string; option_id: string; accepted_at: string};
    record: null|{scope: string; previous_best_cents: number|null;
      best_cents: number; is_new_best: boolean; equals_best: boolean} };
  reveal: null | {
    round_id: string;
    options: Array<{option_id: string; count: number; pool_cents: number;
      base_payout_cents: number; payout_cents: number;
      discarded_remainder_cents: number; unclaimed_pool_cents: number}>;
    results: Array<{participant_id: string; choice_option_id: string|null;
      base_award_cents: number; award_cents: number; total_after_cents: number;
      round_rank: number; run_rank_after: number}>;
  };
  final: null | {champion_ids: string[];
    results: Array<{participant_id: string; total_cents: number; rank: number;
      title: string}>};
};
```

Lobby has no round, pools, reveal or final; roster size is provisional and `participant_count` null. Choosing has frozen count/roster/options but `reveal` null; `me.choice` is only this caller's current-round choice. Reveal has the current settled round and its results. Finished preserves the final round/reveal plus `final`, rather than returning an empty screen. `me.record` appears only when that human's run completes; no other player's private best is projected. When no run exists, run/round/reveal/final are null and roster empty. Versions must remain within JavaScript's safe integer range; reset/migrate before exhaustion, never silently truncate a bigint.

## Concrete behavior and edge cases

### Clock, locks and transitions

Proposed defaults: lobby 5 seconds from first human joining; choosing 15 seconds; reveal 6 seconds, matching 04's proposal. They are server config pinned in each run, not promises tied to client animation. Every mutating RPC first locks the room row `FOR UPDATE`, then reads the current run/round; after acquiring locks capture `clock_timestamp()` once for authorization by deadline. Do not use transaction-start `now()` to accept requests that waited past cutoff. Accept a new choice strictly before `choosing_deadline_at`; equality is late. Advance is due at or after its deadline. First submission does not end choosing early.

| Current state | Due action under room lock |
| --- | --- |
| No run | Only join creates lobby; an unauthenticated/no-human request never starts a run. |
| Lobby | At deadline freeze human roster, fill computers if enabled, pin `N`/pools, persist all bot choices, open round 1 with choosing deadline = actual server transition time + 15s. |
| Choosing | At deadline compute/store every result and score delta in one transaction; mark settled; switch to reveal; reveal deadline = actual settlement time + 6s. |
| Reveal | At deadline open next round with a fresh 15s deadline, or atomically finish after the final reveal and write records. |
| Finished | Remains finished until explicit replay. Advance is a no-op. |

Each advance crosses one state boundary only. A room abandoned for a day does not skip all its rounds when someone returns. There is no scheduler guarantee: connected clients request advance at deadlines, on reconnect and when snapshots show overdue state. A joined spectator can recover the run without an absent host. Public projector requests cannot drive transitions until joined. Updates to state, results, record receipts and `room_signals` commit together. A crash/exception rolls everything back. Any subsequent request can retry; client retry IDs are unnecessary because natural unique keys and current phase enforce idempotency.

Settlement uses the frozen inputs from 04: count accepted choices per option; no-choice excluded from counts but included in frozen `N`; `base=floor(pool/count)` for count > 0; award = base × multiplier, then add once. Unchosen pools are entirely unclaimed; chosen remainder is discarded. Lock and `settled_at`/unique results gate the entire operation; do not increment totals on a retry or use an upsert that increments existing results. Competition ranks are 1/1/3 for a tie, sorted by participant ID within ties only for presentation. A zero-total run has no champions.

### Reconnect, late joins and replay

Subscribe to `room_signals` filtered by room; each notification only prompts `get_snapshot`. Subscribe then fetch to close the initial fetch/subscription race. Refresh on successful subscription/reconnection, focus, visibility returning, and successful mutations. Add a visible-tab fallback poll (proposed 3 seconds) with backoff after errors; do not rely exclusively on Realtime. Merge same-run snapshots by nondecreasing room version; discard responses for an obsolete selected run. Fresh server time can still update the clock estimate. Deduplicate audio/animation using run/round/event identity, never replay score writes.

Estimate offset using request midpoint and `server_time`, prefer low-latency samples, and re-estimate after focus. Render `max(0,deadline-estimatedServerNow)`; at zero disable new local taps and request advance. A server rejection always wins over the displayed timer. On uncertain submission delivery fetch snapshot and retry the same option if needed; do not allow another choice while acceptance is unresolved.

Joining after lobby records room membership but no contestant row, score or right to submit in that run. It does not change pools or replace a bot. Existing participants retain their seat across disconnects; missed rounds award zero, with no elimination. Finished-run join spectates the saved result; it does not replay implicitly. At replay humans must explicitly opt into the new lobby via replay/join; do not automatically carry disconnected players forward. Concurrent replay requests enroll each caller once in the same successor lobby. Snapshot distinguishes room's current run from an explicitly viewed old result.

Capacity is checked under the room lock. During lobby contestant overflow becomes spectator if the spectator quota permits; full spectator quota returns `ROOM_FULL` without new enrollment. Existing participants/spectators may always reconnect to their existing enrollment; prior room membership alone does not bypass a successor run's quota. Count `run_spectators` for the current run; the successor starts with an empty spectator set. Room membership alone does not consume a contestant seat. Anonymous-auth quotas/abuse protection remain a deployment configuration gate with 01/07; arbitrary new anonymous identities are not an anti-cheat identity guarantee.

### Computers and records

At roster lock, one human gets two computers, two humans one, three or more none. Gate B's deliberately two-human fixture may disable computers in its pinned test manifest; gate C enables them. No computer-only run. Choose uniformly among each round's valid options on the server from a private per-run seed; persist the complete plan before opening round 1. Never read human choices, regenerate on reconnect, fill later dropout seats or disclose future choices/seed. Same scoring rules and ranks apply. Every public roster/result labels `kind: 'computer'` and a Spanish name ending “· computadora”. No recorded-human history is represented.

On finish, record every human's final total, title and competition rank, including zero. Personal-best scope is exact `rules_version + manifest_id + participant_count`, matching 04: larger rosters/different manifests are not directly comparable. Bot randomness does not change scope. First completion establishes a best (`previous_best_cents=null`, `is_new_best=true`); equality with an existing best sets only `equals_best=true`. Update best via max under a locked/upserted unique scope key, and store the comparison receipt transactionally for that run. Computers have no personal records. Copy 04's exact title priority; titles are cosmetic. No public global-record leaderboard is required.

### Worked state examples

1. **Two phones and a retry:** Gate-B manifest disables bots. A and B join lobby `r1`; lock freezes `N=2`. A chooses `precio-100`, B chooses `precio-150` in Apertura; each pool is 1200 cents. During choosing A sees only A's choice, B only B's; public signal has only IDs/version. A's same-option retry returns its original receipt. A different option returns `ALREADY_SUBMITTED`. At deadline simultaneous advances serialize: one pays each 1200 and enters reveal, the second returns `advanced:false` until reveal deadline. Both see rank 1 and the same totals.
2. **Flooring and missed choice:** Mercado, `N=4`, three choose `precio-250`, one disconnects. That pool is 2000; base is 666; remainder 2. In a final ×2 round awards are 1332/1332/1332/0, never 1333. Missing choice remains null. No-choice did not shrink `N`. A later advance cannot add those awards again.
3. **Abandoned room:** Choosing deadline 12:00:15; everyone returns at 12:04:00. A late first choice fails. A joined client's advance settles then sets reveal deadline 12:04:06; it cannot open the next round in the same call. A visitor joining now spectates. At 12:04:06 the next advance opens a fresh choosing period.
4. **Solo and replay:** A's lobby freezes A plus two labeled computers with persisted plans; a late B spectates. Refresh preserves A's choice and participant ID. Final reveal expires, records are saved and finish remains visible. A and B request replay concurrently: one new lobby, A/B enrolled once, zero totals, a new run ID. If both remain through roster lock exactly one computer fills the new roster. Their old finish receipts remain unchanged.

## Acceptance criteria and minimal meaningful verification

- Two independent anonymous sessions share a round; direct REST/table reads, RPCs, Realtime payloads and snapshots cannot expose another pending choice or bot plan. Attempts to impersonate a participant, mutate score, invoke privileged helper without authorization, or read a private schema fail.
- Two simultaneous choices from one identity yield one immutable row; identical retry recovers acceptance, changed retry fails. Test a request blocked on the room lock across the deadline: it must be rejected using post-lock time.
- Concurrent advances pay once, preserve reveal for the full configured interval, finish once and create one successor on concurrent replay. Force settlement failure before commit and verify no partial score/result/signal survives.
- Compare authoritative SQL results with all 04 Precio vectors plus Lugar/Evento fixtures, including empty counts, no-choice, ties, discarded cents and floor-before-multiplier. Verify totals equal sum of stored awards and ranks match 04.
- Refresh/reconnect, missed notification and visibility recovery produce the same public state and caller receipt without resubmission or duplicate presentation effects. Test public projector snapshot without creating a contestant.
- Solo produces two honestly labeled bots whose stored future choices remain stable and private. Late joins cannot change `N`/pools or enter current round. Replays opt humans in and preserve old records; incompatible best scopes do not mix.
- Exercise contestant/spectator bounds and invalid catalog/nickname/option inputs. Inspect grants/RLS/publication and run Supabase advisors before deployment. Section 07 records production evidence separately; these are required future tests, not claims already verified.

## Implementation slices aligned to gates

- **A:** isolated migrations/config/types/adapter for room, anonymous join and safe snapshot; audit grants and ownership with local tests before applying remotely.
- **B:** one Precio round, pinned no-bot two-human manifest, submission/advance locks, public invalidation, full reveal interval and recovery. Verify secrecy/concurrency against the database, then hand off to 07.
- **C:** immutable six-round manifest from 04, computers, late spectator policy, explicit concurrent-safe replay, finish receipts and scoped bests. Verify full solo/multi-human runs and final ×2 parity.
- **D/E:** expose the same snapshot to projector and presentation events; verify deployed permissions and multi-device behavior without widening the API to private data.

## Proposed contract changes and unresolved decisions

Integrator must reconcile before coding: adopt the exact RPC/schema/snapshot contract above; 5s lobby / 15s choosing / 6s reveal; 50-human/100-spectator bounds; frozen roster and explicit replay opt-in; private tables plus read-only public invalidation; and scoped personal bests. These extend draft v0, not an already shipped API.

Adopt 04's sales-pool model, six-round gate-C manifest and exact title rules without duplicating content authority. The server must pin imported definitions and verify fixture parity with the pure reference. Integrator selects migration workflow, paths, exposed schema configuration, anonymous-auth abuse controls and eventual retention/cleanup policy. No account/project identifiers, provisioning steps or private event details belong here. No further product decisions block the proposed first playable slice after reconciliation.
