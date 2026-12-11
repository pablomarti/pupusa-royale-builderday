# 07 — Projector and verification

## Purpose

Make the room legible to spectators and demonstrate that the public game behaves correctly under real multiplayer use. The projector follows authoritative public state; verification covers the shared contracts across sections 01–06. This document specifies future work only. No implementation, deployment or production verification has been performed by this section.

## Must-have versus stretch

Must-have:

- A read-only spectator view with room name, phase, large countdown, scenario/options, submitted-player count, reveal, ranking and final winner or tied winners.
- A visible join URL and locally rendered QR code that open the same explicit room on a phone.
- Hidden choices remain absent from spectator transport and rendering until reveal. The screen remains useful with audio muted, motion reduced or assets unavailable.
- Repeatable checks with concrete expected outcomes, plus dated evidence for each deployed gate.
- A short Spanish-first demo sequence covering joining, a crowd mistake, a money reveal and the crown.

Stretch, after gates pass: richer reveal animation, a compact operator health display, branded QR treatment with unchanged scan reliability, and automated browser coverage beyond critical regressions. Recorded ghosts, extra rooms and new game modes are outside this section.

## Responsibilities and owned paths

- Current ownership: this file only, `docs/specs/07-verification.md`.
- Future implementation ownership proposed for integrator approval: spectator route/components, integration verification scenarios and public demo instructions. Exact paths must follow section 01's scaffold and be assigned before coding.
- Section 02 owns database authorization, transitions, public/private snapshots and concurrency behavior; this section tests those boundaries without adding parallel game logic.
- Section 03 owns player screens and refresh behavior; section 04 supplies scoring fixtures and deterministic narration; sections 05/06 own original art/audio and their manifests. This section consumes those interfaces and reports failures to their owners.
- Section 01/integrator owns production configuration, release URLs, repository publication and Git operations. Evidence never includes credentials, private source material or personal setup.

## Interfaces and dependencies

Consume the reviewed section 02 snapshot and refresh mechanism, including explicit room/run/round IDs, authoritative phase, server time, deadlines, public options, participant/submission counts, revealed results and ranking. The spectator must not obtain the caller-private choice field or subscribe to a source containing unrevealed choices. Raw private tables must not be an alternate readable source.

Use the same stable option IDs, integer-cent results, tie ordering and authored round content as player clients. Section 04 must provide at least one fixed scoring fixture in which a crowded option loses to another option, with exact expected awards and final ordering. Verification compares actual cents to that fixture; screenshots alone cannot prove scoring.

Consume section 06's shared presentation events (`round-open`, `choice-accepted`, `countdown-tick`, `reveal`, `money-awarded`, `run-finished`). The projector uses public events only; `choice-accepted` must never carry a secret option. Audio does not advance phases or award money. Snapshot refreshes cannot replay a reveal award sound repeatedly for the same run/round/event.

Use section 05's approved La Jefa identity, five-character cast, warm masa/comal palette family and pixel-art branding across the projector. Consume `/art/manifest.json` v1 (`schemaVersion: 1`, `assets` keyed by stable IDs); do not duplicate exports, redesign the cast or introduce another mascot. Exact palette hex values remain section 05 proposals. Only delivered manifest entries may be loaded; the concept sheets are references, not runtime images. Brand wordmark/emblem are optional decoration beside an accessible live title.

Proposed contracts for integrator reconciliation, not changes to `docs/PLAN.md`:

1. Use a spectator route such as `/room/<room-id>/screen` and a canonical player join route such as `/room/<room-id>`. Section 01/03 determines final routing. QR and visible URL must use the deployed canonical origin and the same room ID; never a development hostname or spectator link.
2. Provide a public spectator snapshot with no player join side effect. Anonymous spectator authentication, if required, must not create a player, consume room capacity or enter the ranking. A spectator cannot submit a choice or restart a run. A due-transition request may be allowed if it uses exactly section 02's deadline/locking rules; otherwise a documented recovery path must work when only a spectator remains.
3. Expose an aggregate submitted count, not per-player option identities, during choosing. If count exposure is not approved, omit it rather than deriving it from private records.
4. Give presentation events stable run/round identity for deduplication. Fix server-owned choosing/reveal durations, room capacity, late-join eligibility and replay behavior before their acceptance checks can pass. No timing or capacity value is invented by this section.

## Concrete behavior and edge cases

### Spectator screen

- Every website-facing string is Spanish with Salvadoran voseo, including projector instructions, countdown/reveal/results, loading/reconnect/errors, QR help, sound controls, accessible labels, metadata and social previews. Use clear instructions such as “Escaneá el código para entrar” and “Elegí en secreto”; arcade labels are “FIN DE LA PARTIDA” and “RÉCORD”. Natural caliche such as “va pues”, “puchica”, “qué chivo” and “cabal” belongs mainly in authored narration; stronger teasing targets decisions, never players or identities. Internal event IDs and this specification may remain English.
- Lobby explains in Spanish: join on a phone, choose secretly, reveal together, earn money. Keep the URL/QR visible in every phase without covering options, results or winners.
- Choosing shows the shared scenario, public option labels and deadline countdown. No selection highlights, player-choice mappings, speculative winners or private submission receipts appear.
- Countdown uses the shared server-clock estimate. At zero, show a brief resolving state until the authoritative snapshot changes. A local clock or animation cannot reveal, settle or open the next round.
- Reveal shows the actual choice distribution, per-option outcome, readable money movement and ranking with consistent tie presentation. Keep reveal visible for the server-defined interval; late refreshes show the current phase rather than restarting a local timer.
- Finished shows the title/crown and final ranking, including tied winners if applicable. Public instructions point players to the player interface for another run; the projector itself cannot reset the room.
- On connection loss, show a visible reconnecting/stale-state indicator and retain the last known state without inventing progress. Reconnect and tab visibility restoration fetch a fresh snapshot. Recover directly into whichever phase is current.
- Unknown room, unavailable service and malformed link show readable Spanish recovery instructions without leaking raw errors or keys. Spectator visits must not affect player capacity. Full-room player joins follow the approved section 02/03 rule.
- Verify at 1280×720 and 1920×1080: no clipped countdown, ranking, join URL or QR; essential text remains readable from the intended room viewing position. QR works on an actual phone from that position. Final placement and contrast use approved section 05 tokens.
- Reserve a stable La Jefa portrait slot, using 256 CSS pixels where space permits without displacing the countdown, narrator line, results or QR. Scale pixelated assets at integer multiples where feasible. Expression swaps preserve the portrait anchor and layout. Use the authored expression hint, with expression → `host.neutral` → no-portrait fallback for missing IDs, invalid/missing manifest or image-load failure. Retain narrator text and reserved layout space, hide failed images without repeated retries, and treat portraits beside equivalent text as decorative. Art loading never delays a round or snapshot refresh.

### QR and audio

- Encode a normal HTTPS player join URL with an explicit room ID, without session tokens, auth fragments, player IDs or secret data. Render locally with adequate contrast and quiet zone; show the equivalent readable URL as fallback.
- A fresh scan reaches the intended room and join flow without login or access-request screens. Existing players keep their identity; scanning must not silently enroll them in an unrelated run.
- Projector sound starts only after a local user gesture. Provide a visible mute control; preserve the approved mute preference on reload. Muting does not hide narration, countdown or results.
- Phone and projector sound are local and independent. Default projector audio policy must be reconciled with section 06 before gate D; the demo uses one audible screen to avoid overlapping music.
- Blocked autoplay, missing audio/art and reduced-motion settings leave all gameplay information readable. A refreshed snapshot does not duplicate award animation/sound, and an old run cannot trigger effects in a new run.

## Acceptance criteria and evidence

For every check, record gate, production URL, commit SHA, execution date, environment, device/browser, steps, expected result, observed result and pass/fail. Include redacted screenshots or short recordings for visual behavior and machine assertions for state/security checks. Record unexecuted checks as **not verified**, never as passed. Keep identity labels generic (A, B, spectator); retain private evidence outside the public repository when needed.

Automated checks use supported public client credentials and independent anonymous sessions against a disposable test room/run. They must never target or reset an occupied live demo run. Test fixtures and diagnostics that need privileged setup stay outside the browser bundle. Production verification exercises public access without exposing admin credentials.

| Gate/check | Concrete pass/fail criterion | Required evidence |
| --- | --- | --- |
| A — Public foundation | Fresh private browser reaches the deployed HTTPS URL without Vercel protection, account login or access request; anonymous join succeeds and refresh preserves identity. Mobile has no horizontal overflow or blocked primary action. | Manual public-window and phone capture; public client join/snapshot assertion. |
| A/E — Environment and metadata | Integrator confirms the intended new Supabase project, production env presence and correct deployed backend using nonsecret identifiers. Browser receives only allowed public URL/key, never a service-role/admin secret. Title, Spanish description and icon load from production; public repo URL opens signed out. | Redacted configuration confirmation, production HTML/head and asset checks, public bundle/repository secret check, signed-out manual check. Environment names alone do not prove deployed behavior. |
| B — Two-device synchronization | Independent identities A/B join the same explicit room/run on separate devices. Their authoritative run/round/phase, revealed cents and ranking match. Both remain in reveal until its server deadline. After refresh both converge to the latest snapshot, including after a missed notification. | Automated independent-session state assertions; production recording with one actual phone and another device showing the same reveal. Visual arrival may differ; authoritative state may not. |
| B — Secret-choice isolation | A submits while B and a spectator have not. Neither B nor spectator can obtain A's option from snapshots, Realtime payloads or direct public-credential reads of private storage. An unjoined identity also cannot read private choices. Each joined player can obtain only its own permitted private choice. Revealed public results become readable only after settlement. | Automated cross-identity access/absence assertions over every exposed surface and direct private-table reads; redacted network inspection during choosing. Hiding a DOM field is insufficient. |
| B/E — Duplicate, late and unauthorized choice | Submit A's same option twice and then a different option for the same round: at most one durable accepted choice exists; retries follow the documented response without overwriting. Submissions after the authoritative deadline, for another identity, invalid option/room/round, prior run/round, spectator or unjoined identity cannot change choices or money. Include just-before/at-or-after deadline coverage against server time; client clock changes cannot bypass it. | Automated request/response and durable-state assertions. Idempotent duplicate acknowledgement is permitted only if explicitly contracted; changed-option overwrite is always a failure. |
| B/E — Concurrent settlement | Several joined clients request advance concurrently after choosing expires, then repeat requests. Exactly one settlement result exists per round, each eligible balance changes once by the scoring fixture's expected cents, and all clients see the same outcome. Requests before either phase deadline cannot shorten it. Concurrent reveal-to-next requests create/open only one next round; the final round finishes once. | Automated concurrent calls, settlement/balance/round-count assertions and expected-versus-actual fixture results. A single successful request is not concurrency evidence. |
| B/E — Reconnect and abandoned clients | Disconnect B before submitting and again after submitting; reconnect during reveal and a later round. Recovered state and own receipt match durable server state, with no duplicate awards. Close the initiating client after choosing; another eligible client can advance. A stale tab cannot submit into the next round accidentally. Spectator-only recovery follows the approved transition contract. | Automated snapshot/retry tests; manual offline/online and background/foreground sequence on production. |
| C/E — Solo, replay and edge cases | One human completes a finite run against clearly labeled computer opponents. No-choice and disconnected-player outcomes match section 04 rules. Tied scores/winners render consistently. Finished state includes result/title and the approved personal-best scope. Another run has a new run ID, reset run balances/choices, preserved identity and correct best; stale prior-run calls cannot alter it. Late join and full-room outcomes match approved limits. | Automated scoring/run-boundary and capacity assertions; manual full solo run and replay on production. Do not label bots as people or recorded players. |
| D — Projector, QR and audio | Read-only spectator reflects every phase without occupying a player slot or receiving secrets. QR joins that room on a phone. Countdown/reveal/URL remain legible at both target resolutions. Approved art direction is consistent with section 05; an expression swap causes no layout jump. Missing/invalid manifest and blocked `/art/` requests preserve narration and gameplay without broken images or repeated retries. Gesture unlock, mute, asset failure and reduced motion preserve usable presentation. Refresh/reconnect does not repeat award effects. | Automated public-snapshot/route/event-dedup and manifest-fallback checks; manual projector-size captures with art present/blocked, expression swap, actual QR scan and audio/mute exercise. |
| E — Demo confidence | Rehearse the complete sequence below on the production release with independent sessions and a phone. Every required earlier check has current passing evidence; no unresolved secret leak, double settlement or public-access blocker remains. | Release evidence index with pass/fail links and an uninterrupted rehearsal recording. Production claims name the tested URL/SHA. |

## Minimal meaningful verification

Implement checks incrementally with their owning section; do not wait for a complete art/audio package to exercise the real multiplayer loop. The minimum automated suite for gate B covers a known scoring fixture, two identities, unauthorized reads/submissions, retry/deadline enforcement and concurrent settlement. Gate C adds finite-run/replay and solo rules. Gate D adds spectator transport and presentation-event deduplication.

Manual evidence remains required for real phone joins, QR scanning, projected readability, browser autoplay/mute, perceived synchronization and signed-out public access. Automated viewport captures help detect clipping but do not prove distant readability or audible behavior. Database fixtures prove arithmetic and authorization; they do not prove deployed public configuration. Failed checks block their gate; unrelated later polish does not waive them.

At each applicable gate, inspect visible copy and accessible names in every reachable state, including blocked audio/art, connection loss and invalid-room paths. Also inspect production title/description and any social preview copy. Pass only when all website-facing strings use Spanish, player-facing verbs use consistent voseo, instructions remain understandable and narration follows the decision-only teasing rule. English fallback labels such as “Loading”, “Mute”, “GAME OVER” or “HIGH SCORE” fail this check. Automated string assertions can catch known defaults; manual review verifies natural Salvadoran phrasing and covers dynamic narration.

## Demo sequence

1. Open the production spectator URL on the large screen, show the Spanish explanation and QR, and unlock sound locally if desired. Keep other devices muted.
2. Join on two independent devices, including one phone, through the visible URL/QR. Show both nicknames in the lobby without authentication prompts.
3. In an approved deterministic price fixture, have the crowd pick the same option and one player choose the alternative. During choosing, show that spectator and opponent screens do not disclose those picks.
4. Let the server deadline expire. Reveal the distribution and the authored explanation of why following the crowd cost money. Point to exact dollar changes and matching ranking on phone/projector; leave reveal visible for the configured interval.
5. Continue the finite run to the crown, using an approved short demo run configuration if provided. Do not pretend a skipped round was played or fake a live outcome. Show the final result, then start another run from the player interface and confirm the projector follows it.
6. Separately demonstrate the labeled solo fallback and reconnect sequence if they would interrupt the main narrative. Record their evidence under gate C/E.

## Implementation slices aligned to gates

- **A:** agree on evidence format and verify public join, environment and metadata with section 01; spectator UI is not required yet.
- **B:** add the critical independent-session/security/concurrency checks and phone rehearsal around the real price round. This is the first playable submission candidate once production evidence passes.
- **C:** extend checks to finite runs, no-choice/ties, solo fallback, best tracking and replay isolation.
- **D:** implement the approved spectator route, QR, readable phase presentation and optional local audio; verify degraded asset/network behavior.
- **E:** run the production matrix against the release, fix failures with owners and record the full demo. Integrator performs deployment and Git operations for each accepted slice.

## Unresolved decisions

- Section 02/integrator: final snapshot/RPC signatures, spectator access/advance permission, room limit, late-join rules and exact phase deadline semantics.
- Sections 02/03/04: replay coordination, personal-best persistence scope, no-choice/disconnected/bot eligibility and deterministic tie ordering.
- Sections 01/03: canonical join and spectator routes; how a public verification run is isolated without adding multi-room product scope.
- Sections 04/06: deterministic crowd-mistake fixture and short demo run configuration; projector audio default, mute persistence and event identity/dedup contract.
- Integrator: final owned implementation/evidence paths and release evidence location. Values and paths above remain proposals until reconciled.
