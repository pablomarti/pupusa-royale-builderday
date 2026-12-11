# 03 — Player experience

Status: section specification; contract proposals require integration with sections 02/04. No implementation or production verification is claimed.

## Purpose

Make the Spanish mobile loop understandable on the first visit: join a pupusería, choose secretly with one thumb, see what the room chose, understand the money awarded, and play again. The reveal must communicate the outcome even with audio muted and art unavailable. The server owns eligibility, deadlines, acceptance, money and progression; the phone presents that state.

## Must-have and stretch

**Must-have:** anonymous nickname join; lobby; choosing, submitting and accepted/locked states; persistent identity after refresh; server-clock countdown; reveal with distribution and personal payout; ranking with ties; finite finished state and replay; clear loading, offline, late-join and recovery behavior. Start with one price round. Computer opponents are explicitly labeled when enabled. Text, controls and outcomes work without motion, music or images.

**Stretch:** shareable result image, additional avatar selection, elaborate money flights and ranking choreography. Elimination, customer mode, recorded ghosts, chat, AI narration and multiple rooms are outside this section's first implementation. Location and event content reuse the same choice layout once section 04 supplies them.

## Responsibilities and proposed owned paths

- Own only this file during specification.
- Future implementation proposal: `src/features/player/` for join/play/reveal/results components, `use-player-game.ts`, presentation state and player styles; section 01 confirms the actual source root before implementation.
- Section 02 owns transport/authentication primitives, backend adapter implementation and shared API types. Section 03 consumes that adapter; components never call tables, RPC names or authentication SDKs directly.
- Section 04 owns option content, scoring explanations, narrator copy and title rules. Section 05 owns visual tokens and assets. Section 06 owns the isolated audio module. Section 07 owns projector behavior and shared verification. Do not duplicate their assets, scoring logic or transport.

## Screen structure and Spanish copy

Document language is `es`. All website-facing text is Spanish with consistent Salvadoran voseo: “elegí”, “poné”, “vendés”. Instructions stay clear; stronger caliche (“va pues”, “puchica”, “qué chivo”, “cabal”, “bayunco”) belongs naturally in authored narration, never as filler. Roast decisions only. This includes controls, help, timers, results, loading/errors/reconnect, accessible names, sound labels and any metadata/social/QR copy supplied to sections 01/07. Use “FIN DE LA PARTIDA” and “RÉCORD” rather than English arcade defaults. Internal identifiers/spec prose may remain English; communicate with the user in English. Example copy below is illustrative authored UI content, not scoring logic.

### Join and lobby

The join screen orders: wordmark, two-line explanation, nickname field, primary button, short identity note and optional sound toggle. Explanation: “Elegí en secreto. Leé al grupo y ganá dinero con tu pupusería.” Button: “Abrir mi pupusería”. Note: “Sin correo ni contraseña. Tu progreso se guarda en este navegador.” Do not promise account recovery across devices.

Nickname has a visible label, autocomplete disabled, Enter submits, and a trimmed/collapsed 1–20 Unicode-code-point contract checked again by the server. Keep input on validation/network errors. Render names as text, never HTML; duplicate visible names can use a short presentation discriminator derived from public participant IDs, never a raw auth ID. No random nickname submission or silent truncation. Server errors map to Spanish messages beneath the field and focus an error summary when submission fails. On mobile the keyboard must not cover the submit control; join may scroll.

During join show “Abriendo tu pupusería…” and disable duplicate requests. Restore existing identity before attempting a new anonymous identity. An existing membership resumes directly; refreshing must not ask for a new name or create a second player. A deliberate identity loss shows “No encontramos tu pupusería en este navegador” and offers a new join; never claim the old score was recovered.

Lobby shows nickname, “Tu pupusería está lista”, current participant count with separate human/computer counts, and “Las decisiones son secretas hasta el cierre”. Show “La partida empieza en …” against the server lobby deadline: section 02 proposes automatic start after 5 seconds, driven by idempotent advance requests. No separate start RPC or host button is required. Before roster freeze explain “Hasta completar 3 puestos, se suman computadoras”; show the exact count after freeze. First solo start uses clearly labeled computer opponents once gate C supports them. Gate B must still allow one human to progress without waiting indefinitely. No fabricated online presence: distinguish joined participants from connected users if only membership count is known.

### Choosing: one thumb, one decision

At a normal 390 × 844 CSS-pixel portrait viewport, use a centered column capped at approximately 480 px. Header contains round progress (“Ronda 2 de 6”), personal money and a 44 px sound control. Next is the large countdown, short situation, one-line rule explanation, then 2–4 full-width option buttons stacked vertically near the lower half. Footer has the stable status line. Reserve safe-area padding above/below controls and avoid fixed overlays covering them.

Use roughly 16 px side gutters, 12 px gaps and at least 56 px option height; labels can wrap to two lines and expand. At 320 × 568, reduce decorative host art first, then gaps; never shrink reading text or clip an option. Normal play aims for one screen; short landscape, large text and zoom may scroll. No swipe, hover, drag, long press or double tap is required. Choosing and submitting use the same layout without moving the other options under the thumb.

Options show a human label, price and public sales pool from section 04, with stable option IDs under the adapter. A single tap submits immediately; before selection show “Un toque confirma. No podés cambiar después.” No extra confirmation dialog. Tap feedback says “Enviando…”; it does not say “Guardado” or award money. Disable all choices while the outcome is uncertain. A transient failure triggers snapshot reconciliation before re-enabling input.

### Locked and closing

After authoritative acceptance, preserve the selected button's outline and add a check plus “Elegiste: …”. Remaining buttons are visibly unavailable. The final round also shows “Última ronda · ganancias ×2” before submission. Status: “Elección guardada. Se revela al cerrar.” Keep the clock visible. “Locked” is a local presentation state within server phase `choosing`, not another server phase. Refresh reconstructs it from the caller's private choice.

At estimated zero disable submission and show “Cerrando ronda…”. Do not reveal counts, label an unanswered player a loser, or advance visually until the snapshot confirms it. If the server rejects a late request show “La ronda cerró antes de recibir tu elección.” If a duplicate is reported, reconcile and display the stored choice rather than an error loop. If a deadline response proves the local clock was fast, a fresh authoritative choosing snapshot may re-enable an unanswered eligible player.

### Reveal and ranking

Reveal order: situation recap; all option bars with exact counts and percentages; “Tu elección” marker or “No elegiste a tiempo”; personal money change and total; narrator line; compact updated ranking. Bars always keep option order, carry text labels, and do not rely on color or animation. Denominator is accepted choices, including labeled computer choices when present. Show unanswered participants separately (“2 sin elección”); handle zero choices with empty bars and “Nadie eligió”. Percentages are rounded for display and need not total exactly 100; counts remain exact.

Personal result example: “Ganaste $1.50 · Total $4.00”, followed by a brief section-04 explanation of why that option paid. Zero reads “Esta ronda: $0.00”. Current rules have no negative awards; do not imply debt, costs or elimination. Do not recalculate payouts from counts in the UI. The reveal deadline is visible as “Próxima ronda en …”, or “Resultados finales en …” after the final round; local animation never consumes or extends the server's reveal interval. A reconnect during reveal renders the final bars immediately. Missed reveals are not replayed over an active round.

Compact ranking shows the first three plus the caller if outside them, with ellipsis for omitted rows. Each row has ordinal, nickname/discriminator, computer badge where applicable, total, and an explicit “Vos” marker. Equal money shares competition rank (1, 1, 3); equal rows retain stable server order without implying a tie winner. “Ver clasificación” opens a scrollable accessible sheet, preserving current game state behind it. It never pauses the round; phase changes close it and announce the new situation. No full ranking overlay during choosing by default.

### Finished and replay

Finished shows “Terminó la partida”, final rank/total, title supplied by section 02 using section-04 rules and locally authored verdict selected from section-04 templates, then scoped personal best and shared run winners. A zero-total run has no champion. Ties show “Empate en el primer lugar” with all co-winners accessible. Record labels distinguish “Tu mejor marca” from “Récord de la sala”; render a record only if the adapter provides authoritative data and its comparison scope. For a first eligible completed run say “Tu primera marca”. Late spectators have no participant score, title or personal-best claim. Existing participants who missed choices still complete the frozen run with zero awards for missed rounds. Compare records only within the same rules version, manifest ID and participant count; equal best shows “Igualaste tu mejor venta”, strict improvement “¡Nueva mejor venta!”.

Primary action “Otra vez” requests membership in the shared next run and preserves nickname/identity. It never resets the completed run, drops another player's results, or creates one run per tap. While pending show “Entrando a la siguiente…”. When success returns a target run ID, follow it and fetch its snapshot. If a successor is already choosing, apply normal late-join rules; concurrent replay requests must return the same successor. A completed result stays readable until the player taps replay: a room event announcing a newer run must not forcibly replace it. No network result means no success claim. Show a retry that first reconciles the current membership/next-run pointer.

## State, membership and recovery

Server phases: `lobby → choosing → reveal → choosing … → finished`. Local overlays: initial loading, joining, submitting, reconciling, offline and recoverable error. Keep them separate from authoritative phases; loading must not manufacture a lobby or clear money to zero.

**Aligned late-join policy (02/04):** the roster freezes at lobby close for the entire run. New players joining during choosing/reveal spectate until replay; show “La partida ya empezó. Mirá esta y jugá la próxima.” Spectators see public countdown, reveal and ranking, but no choice controls or invented personal payout. Determine this from `me.role`, not a client clock. Existing members returning mid-round retain their participant seat and any accepted choice. Joining during finished shows its saved results and replay. No late entrant changes pools, replaces a computer or receives a partial-run score. Humans explicitly opt into each successor; disconnected humans are not carried forward.

No-choice and disconnected players remain members and retain prior money; section 04 defines their round delta as zero. Never auto-select for a human or queue a choice offline. Disconnecting does not stop the room. On network loss preserve the last verified screen with “Sin conexión. Tu elección solo cuenta si fue recibida.” Disable choices until fresh state; an accepted choice remains visibly accepted. Restore on online event, visibility return or reconnect with a fresh snapshot before interaction. If the tab missed rounds, jump to the current state, show “Ya estás al día”, and do not play accumulated sounds.

Use one in-flight snapshot refresh with a trailing refresh if an invalidation arrives during it. Discard responses older than the highest accepted room version for the selected run; scope responses by room/run/request generation so a slow previous-run response cannot overwrite replay. Choice responses can acknowledge the exact submitted round privately but must not regress the current screen. Poll as a fallback proposal every 3 seconds while visible, including when a notification may have been missed despite an apparently healthy realtime connection, with bounded backoff on network failure; pause background polling and refresh on foreground. Show manual “Reconectar” after repeated failures without destroying identity.

On uncertain submission (timeout/lost response), retain `{runId, roundId, optionId}` in memory and query the caller's private state. If accepted, lock the stored option; if unanswered and still eligible/open, offer “Reintentar envío” for that same option; do not unlock a different choice while the original delivery is uncertain. Do not automatically retry an old choice after a phase/run change. Two tabs share one server identity: the first accepted choice wins, and the second tab reconciles its own choice from the server. Authentication refresh failures pause submissions; do not silently create another player.

## Server clock and advancement

Snapshot supplies `server_time` and absolute UTC phase deadline. Measure request start/end with a monotonic clock; estimate server time from the response's server timestamp plus half round-trip latency, then advance from the monotonic response baseline. This is approximate: the acceptance boundary always belongs to the server. Render `max(0, ceil(remainingMs / 1000))`, never negative seconds. Avoid relying on the device wall clock or a decrementing counter. Re-estimate from fresh snapshots and on visibility changes; if timing is uncertain show “Sincronizando…” and disable choice until refreshed.

When a phase deadline appears due, call the adapter capability backed by `advance_room` once per phase/version with in-flight deduplication, then refresh; a successful no-op updates the clock and schedules against the returned deadline, with backoff rather than a zero-delay loop. Any joined client may request it, but only the server changes state. Realtime is an invalidation hint, never permission to show results or increment money. A missed event must recover through snapshot refresh. Long sleep/resume does not trigger transitions for each missed round client-side.

## Proposed adapter contract and example payloads

Use section 02's exact snake_case `Snapshot`, envelope and RPC contract; do not create a parallel payload model. Components consume a typed adapter owned by 02. The UI/client lifecycle belongs to 03, including anonymous session restore and subscription cleanup; vendor calls remain behind the agreed adapter boundary. No client-supplied player ID or score is trusted.

| Capability | Backend contract | UI use |
| --- | --- | --- |
| Join | `join_room(p_room_id, p_nickname, p_expected_run_id)` | Idempotent enrollment; read participant/spectator role from returned snapshot. |
| Snapshot | `get_snapshot(p_room_id, p_run_id)` | Null run selects current; explicit run pins a finished result. |
| Submit | `submit_choice(p_room_id, p_run_id, p_round_id, p_option_id)` | Exact retry recovers original acceptance even after finish; different option returns `ALREADY_SUBMITTED`. |
| Advance | `advance_room(p_room_id, p_run_id)` | At most one due phase; early call is a successful no-op. |
| Replay | `replay_room(p_room_id, p_finished_run_id, p_nickname)` | Preserve nickname, opt into canonical next run; read resulting run ID/role. |
| Subscribe | Public room invalidation | Subscribe then fetch; refresh only, no private state in events. |

Every domain response is `{ok, code, server_time, data, snapshot}`. Use `snapshot.version` (monotonic room version) for ordering, `snapshot.run.id` for selected run identity, and `snapshot.current_run_id` to distinguish a newer current run from pinned old results. Deadlines are `run.lobby_deadline_at`, `round.choosing_deadline_at` and `round.reveal_deadline_at`. Null deadlines do not create local timers. Finished preserves final reveal plus `final`; it must not be confused with another choosing round.

These illustrative JSON **fragments** use actual contract field names; omitted keys remain required by 02's full `Snapshot`. Placeholder IDs below stand for UUIDs and must be replaced with valid fixture UUIDs before integration tests. Content/payout examples follow the sales-pool model, not a cheapest-price rule.

Choosing fragment:

```json
{
  "version": 12,
  "server_time": "2030-01-01T12:00:02.000Z",
  "run": { "id": "<run-uuid>", "phase": "choosing", "round_count": 6, "participant_count": 3 },
  "round": {
    "id": "<round-uuid>", "index": 2, "type": "precio",
    "scenario_id": "precio-mercado-v1",
    "prompt": "Poné precio. La venta de cada precio se reparte entre quienes lo elijan.",
    "payout_multiplier": 1,
    "choosing_deadline_at": "2030-01-01T12:00:15.000Z",
    "reveal_deadline_at": null,
    "options": [
      { "option_id": "precio-100", "label": "$1.00", "pool_cents": 1800, "price_cents": 100, "demand_units_per_participant": 6 },
      { "option_id": "precio-150", "label": "$1.50", "pool_cents": 1800, "price_cents": 150, "demand_units_per_participant": 4 },
      { "option_id": "precio-250", "label": "$2.50", "pool_cents": 1500, "price_cents": 250, "demand_units_per_participant": 2 }
    ]
  },
  "me": {
    "role": "participant", "participant_id": "<participant-uuid>", "record": null,
    "choice": { "round_id": "<round-uuid>", "option_id": "precio-150", "accepted_at": "2030-01-01T12:00:01.000Z" }
  },
  "reveal": null,
  "final": null
}
```

Before reveal, public data contains neither per-option counts, individual choices nor computer picks. `roster` has prior settled totals/ranks; `me.choice` is only the caller's current accepted choice. Public room version invalidation is not a submission count. Do not broadcast private `me` or log it in analytics. Privacy means isolation between clients, not hiding a phone's normal readable display from a person standing beside it.

Reveal fragment for three participants, one at $1.00 and two at $1.50:

```json
{
  "reveal": {
    "round_id": "<round-uuid>",
    "options": [
      { "option_id": "precio-100", "count": 1, "pool_cents": 1800, "base_payout_cents": 1800, "payout_cents": 1800, "discarded_remainder_cents": 0, "unclaimed_pool_cents": 0 },
      { "option_id": "precio-150", "count": 2, "pool_cents": 1800, "base_payout_cents": 900, "payout_cents": 900, "discarded_remainder_cents": 0, "unclaimed_pool_cents": 0 },
      { "option_id": "precio-250", "count": 0, "pool_cents": 1500, "base_payout_cents": 0, "payout_cents": 0, "discarded_remainder_cents": 0, "unclaimed_pool_cents": 1500 }
    ]
  }
}
```

The full reveal also includes a `results` entry for every participant: locate caller by participant ID to display `award_cents` and `total_after_cents`. Determine unanswered count from null `choice_option_id`, and accepted count from option counts; these are display aggregations, never client scoring. Derive narration deterministically from section 04's templates and authoritative results. Finished uses `final.champion_ids`, `final.results` and private `me.record`. Optional global room records are deferred because 02 does not expose them. Spectator `participant_id`/choice/record are null. Do not invent `eligibleFromRoundIndex`, custom payout fields, server narration or verdict fields absent from the accepted snapshot.

Map 02's domain codes (`INVALID_NICKNAME`, `ROOM_FULL`, `STALE_RUN`, `ROUND_NOT_CURRENT`, `NOT_JOINED`, `NOT_PARTICIPANT`, `NOT_CHOOSING`, `DEADLINE_PASSED`, `INVALID_OPTION`, `ALREADY_SUBMITTED`, `RUN_NOT_FINISHED`, missing room/run) into Spanish actions. Transport/auth failures use their separate error channel. Room full preserves nickname; stale round refreshes rather than submits to a new round; duplicate locks the stored choice. Session loss pauses input without silently creating another identity. Never display raw SQL, tokens or stack traces.
## Responsive, accessible and reduced-motion behavior

- Use semantic headings, labeled native buttons and clear focus outlines. All controls are at least 44 × 44 CSS px, with options at least 56 px high. Keyboard can complete join, choice, ranking and replay without trapping focus. Restore focus after sheets close; announce phase changes without unexpectedly focusing a choice.
- Body text starts at 16 px; use a plain readable face for labels, explanations and names. Arcade font is limited to short headings/clock/money if legible. Text contrast targets WCAG AA (4.5:1 normal, 3:1 large); state and chart information use labels/icons as well as color. Test 200% zoom, long names, multiline translations and 320 px width without horizontal overflow.
- Use polite live announcements for “Elección guardada”, closing, reveal result and next round. Do not announce every countdown tick; announce a single “Quedan 3 segundos” warning per round. Keep countdown visually available. Explain the shared timed nature before join; an accessible untimed practice mode is stretch and must not be claimed as supported. Server duration is shared and cannot be extended locally.
- Honor `prefers-reduced-motion`: final bars/ranks/money appear directly, with no shake, flight, flashing or animated number roll. Standard motion remains short, nonblocking and free of rapid flashes; canceled animations cannot delay interaction or change money. At short viewport heights collapse decorative host art, never essential result text.
- At tablet/desktop widths retain reachable centered player controls; optional art and ranking may sit alongside. Width alone never switches a phone player into the spectator route. Section 07 defines the explicit spectator route.

## Audio and art boundaries

Audio defaults muted. The visible sound button requires a deliberate gesture to enable; join does not imply audio consent. Label state “Sonido desactivado” / “Sonido activado”, expose pressed state and preserve the preference locally. A browser rejection keeps it muted with a small retry affordance. Muting immediately stops sound; hidden tabs suspend it. No essential message is audio-only.

Proposed presentation events shared with section 06: `round-open`, `choice-accepted`, `countdown-tick`, `reveal`, `money-awarded`, `run-finished`, carrying stable run/round/event identity (and countdown second where applicable). Emit after authoritative state or acceptance only, once per event key during the live session. Countdown ticks are limited to the final three distinct positive seconds; a timing correction does not replay them. Initial load/resume/reconnect renders current state silently; avoid the entire old reveal sequence. A new realtime round while actively viewing can play normally. Audio never submits, settles, waits for playback or fetches hidden game data.

Adopt section-05 tokens: comal `#211E1B`, masa `#FFF0C8`, tomato `#BC3328`, curtido `#677827`, queso `#FFD15B`, muted `#6B5846`, 3 px comal borders, 4 px hard shadows and square corners. Verify actual text/background contrast. Consume `/art/manifest.json` v1 (`schemaVersion`, `assets`, per-entry `src`, `width`, `height`, `transparent`, `pixelated`) through a local presentation adapter independent of game networking. Preserve approved La Jefa (`jefa`) as narrator and brand face, approved wordmark/emblem, and the cosmetic cast El Pilas, La Mera Mera, El Tranqui and La Chispa. No avatar selection or database fields are added. Reserve stable portrait slots: optional 64 CSS px choosing, 64–96 px reveal, 96–128 px join/results; omit decorative portraits on short screens before reducing control space. Map authored narrator IDs locally to `host.neutral`, `host.welcoming`, `host.skeptical`, `host.delighted` or `host.sympathetic`, without a database addition. Asset lookup falls back expression → neutral → no portrait on missing manifest, entry or failed decode, without repeated retries; it never requires image generation at runtime. Image failure leaves the prompt, narration, controls and outcomes intact. Decorative art has empty alt text; meaningful information is already conveyed in text. No additional art is produced by this section. Host art is small during choosing and may expand during reveal only if results still fit.

## Acceptance criteria and minimal meaningful verification

| Check | Passing evidence |
| --- | --- |
| Join/resume | First browser joins with Spanish form; refresh restores same participant/total without another membership; invalid input and room-full response preserve text. |
| Secret choice | Two independent identities choose different options; each sees only its private accepted choice before reveal, including in network payloads. Counts/computer choices are absent. |
| Uncertain submission | Delay/drop a response after server acceptance; refresh recovers the stored choice without claiming failure or allowing a second scored choice. Duplicate tab converges to the first choice. |
| Deadline and reveal | Skew device wall clock; countdown uses server estimate. Late submit is rejected and clearly explained. Reveal remains for the authoritative interval, with exact counts, personal delta and identical ranking across sessions. |
| Reconnect and ordering | Disconnect during choosing, resume during reveal/next round; fresh snapshot catches up silently. Deliver an older snapshot after a newer one and after replay; it cannot regress state or overwrite run identity. |
| Late/no choice | New mid-run join spectates the whole run, returning participant retains its seat, no-choice outcome is explicit, and final-round join reaches replay without a fake personal result. |
| Finish/replay | Finite run shows a real final result and tie behavior; concurrent replay taps produce one successor; old results remain until replay is requested. One visitor can finish against honestly labeled computers at gate C. |
| Access and layout | Inspect 390 × 844 and 320 × 568 portrait, short landscape, 200% zoom and keyboard-only flow; no clipped choices, hidden actions or horizontal overflow. Check screen-reader announcements and reduced motion. |
| Failure-tolerant media | Block images/audio: game remains legible/playable, sound stays opt-in, accepted event emits once, reconnect emits no catch-up effects. |
| Spanish coverage | Inspect every visible state and accessible control name, including loading/error/reconnect, sound, final results and shared metadata/social/QR copy. All use clear Spanish and consistent voseo; no English arcade fallback or personal roast ships. |

Before implementation, review adapter fixtures for every phase plus spectator, submitting, offline and errors; confirm payload privacy with section 02. During implementation add focused state/adapter tests for uncertain submit, stale responses, deadline clamping and replay identity, plus a real two-session integration check. Do not create snapshot tests that merely mirror markup. Section 07 records browser/device and deployed evidence; a local fixture or build is not production verification.

## Implementation slices aligned to gates

1. **A:** explanation, nickname form, loading/error/resume and real adapter join; responsive text-first player shell. No fake membership count.
2. **B:** price choosing/submission/locked/closing, server-time display, recoverable transitions, aggregate reveal and ranking. Prove two-client privacy and refresh recovery before animation.
3. **C:** finite finish, comparable personal best, late/no-choice policy, canonical replay and labeled computer opponents. Reuse layout for approved location/event definitions.
4. **D:** approved tokens/art, optional audio and reduced-motion reveal polish; coordinate spectator boundaries with section 07.
5. **E:** verify recovery, races, accessibility and physical-phone layout on production; fix failures before stretch work. Integration owns deployment and commits.

## Contract proposals and unresolved decisions

- **Aligned with 02/04, pending integrator approval:** frozen run roster; late spectator until explicit replay; 5-second automatic lobby / 15-second choosing / 6-second reveal; six-round gate-C manifest; nonnegative sales-pool awards; floor before multiplier; competition ranks; zero-score run without champion; scoped personal records (`rules_version`, `manifest_id`, participant count). No separate start RPC or partial-run eligibility fields are proposed.
- **02/03 ownership:** 02 owns backend adapter and shared types; 03 owns browser session/subscription lifecycle through it. Integrator confirms lifecycle entry points and source paths. Use existing exact RPC/envelope rather than creating competing schemas.
- **04:** supply deterministic narration/title helpers and per-option result explanations that consume authoritative fields; no new server narration/verdict fields required. Section 04's current scenarios have three options; UI targets 2–4 and safely scrolls for 02's allowed maximum of six, without shrinking controls.
- **05/06:** adopt approved cast/tokens and manifest v1 above; confirm only event deduplication details with audio. Art expressions map from narration locally without API changes. Audio must be an explicit sound-button gesture; no join-consent assumption. No existing asset is modified here.
- **01/07:** confirm explicit player/spectator route and test ownership. Public example identifiers stay generic. All implementation must use a separate assigned branch/worktree and PR under the updated integration policy; this spec session makes no Git mutations and starts no implementation.
