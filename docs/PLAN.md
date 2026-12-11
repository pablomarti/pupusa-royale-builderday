# Pupusa Royale build plan

## Product

Run a pupusería from your phone. Pick in secret, read the room, and watch the money move when everyone's choices are revealed. Spanish-first, original Salvadoran arcade personality, one-thumb play. A spectator should understand the reveal without an explanation.

Language requirement: conversations with the user are in English; every website-facing string is Spanish with Salvadoran voseo and natural caliche. Cover gameplay, buttons, instructions, errors, loading/reconnect, sound controls, accessible labels, page metadata and link previews. Prefer elegí/poné/vendés, with va pues/puchica/qué chivo/cabal where natural. Keep instructions understandable and reserve stronger sarcasm for decision-focused narration. Translate arcade labels too, e.g. FIN DE LA PARTIDA and OTRA PARTIDA. Internal identifiers/specs may remain English.

## Current approved delivery scope

The user approved these scope cuts. They define the first playable and take precedence over any broader requirement elsewhere in this plan or in section specs.

**First playable (the target now):**

- One run of exactly **three Precio (price-only) rounds**, using the existing Precio scenario definitions and the existing final-round ×2 rule. Section 02/04 pin the three-round manifest within the current contracts; the UI says e.g. “Ronda 1 de 3”.
- **Real hosted multiplayer**: independent sessions join the deployed app, choose in secret and settle through the hosted database. Local fixtures, mocks or a single-tab demo do not count.
- **Winner and replay**: the finished run shows the final ranking and champion (including shared/zero-score cases already specified) and an explicit replay into a new run.
- **Keep what is merged**: the delivered art, audio and authored Spanish narration stay integrated, with the existing text-first fallbacks when assets fail.

**Required before broad cold sharing** (posting the public URL to people who are not in the room): a lone visitor can play against honestly labeled computer opponents, as already specified in 02/04. Computers are never presented as humans or recorded players. This is not a prerequisite for verifying the first playable with real players.

**Deferred, not part of the first playable:** Lugar, Evento and every other non-Precio round type, six- or ten-round runs, persistent records/personal bests and their RÉCORD presentation, share/result cards and advanced social images, recorded ghosts, avatar selection, and extra polish (richer reveal animation, money flights, stall/food icons, host animation, branded QR treatment). Do not block or expand the first playable for them.

**Contracts stay intact:** these cuts change what must ship and be verified, not the APIs. Existing RPCs, snapshot fields (including a nullable `record`), schema, privacy/RLS rules, server deadlines, integer-cent scoring and settlement idempotency remain as specified; deferred features may leave fields null or unused rather than removing them. Security and correctness gates are unchanged.

**Status:** the first production welcome page is live at https://pupusa-royale.vercel.app. Gameplay has not been verified in production; do not claim a playable release until section 07 records production evidence for the first playable.

## Delivery method

Use evidence gates rather than time estimates. Finish the smallest playable loop before extending it. Every gate ends with verification evidence, a short test instruction, and a commit pushed by Codex. Scaffold alone goes directly to main; subsequent work goes through branches, isolated worktrees and PRs. Production gates require deployed production evidence after integration. Submit once one main feature works and the page explains the game. Never wait for all seven sections to finish before deploying.

This session integrates and collects shared spec drafts into a documentation PR. Each implementation session owns a branch/worktree and submits a PR; Codex executes all commits/pushes, including Claude-assisted work. Shared contracts are reconciled here and implementation is authorized for all sections (see “Implementation handoff”). The art session's approved deliverables are merged; further art is deferred. Preserve existing thread IDs when attaching terminals in Herdr tabs, and verify communication after attaching. Do not duplicate active sessions or restart their work to change layout.

The user authorizes creating and merging section PRs without a review stage or further approval. PRs organize changes and expose conflicts. Run relevant verification, sync with main, resolve conflicts, then create/merge and report the PR URL/merge SHA to the coordinator and dependent sections. Preserve actual required checks and repository protections. Codex executes all merges and commits. Completed work must not wait for a discretionary coordinator review.

## Seven sections and ownership

| Section | Spec | Future implementation boundary | Depends on |
| --- | --- | --- | --- |
| 01 Foundation and deployment | specs/01-foundation.md | package/config, app shell, env template, deployment | Shared contract |
| 02 Database and multiplayer | specs/02-multiplayer.md | Supabase migrations/config, generated DB types, RPC adapter | Shared contract; 04 scoring rules |
| 03 Player experience | specs/03-player-experience.md | join/play/results components, game hook, responsive styling | 02 API; 04 content; 05 visual tokens |
| 04 Rounds and narration | specs/04-rounds.md | scenario definitions, pure scoring reference, Spanish narrator copy | Shared contract; alignment with 02 |
| 05 Art and visual direction | specs/05-art.md | public/art and art manifest | Existing arts session; 03 layout requirements |
| 06 Music and sound | specs/06-audio.md | public/audio and isolated audio module | Shared event names; 03 user gesture |
| 07 Projector and verification | specs/07-verification.md | spectator components, integration checks, demo instructions | 01–06, incrementally |

Paths are ownership proposals for implementation, not permission to edit them during specification. Only the integrator edits shared plan/contracts or resolves ownership conflicts. Section specs record proposed changes and open questions instead of silently changing contracts.

## High-level architecture

One Next.js TypeScript app deployed to Vercel; Supabase anonymous Auth, Postgres and Realtime. Database functions validate choices, server deadlines, scoring and transitions. Money is integer cents. Clients cannot edit scores or see other players' unrevealed choices. No separate always-on game server. A missed Realtime notification is recoverable from a fresh snapshot.

## Shared contract baseline (draft v0)

- One shared room first; room identity is still explicit in calls so unrelated runs cannot mix.
- A run has a stable ID and progresses through lobby, choosing, reveal, finished. A round has its own ID and index. The approved first playable run is three Precio rounds; round count stays configurable, and longer runs are deferred.
- Choosing and reveal each have server-owned deadlines. Reveal must stay visible before the next round; settlement must not instantly hide it.
- Auth identity persists across refresh. Joining is idempotent for the same player/run. Define late-join behavior and repeat-run behavior explicitly in 02/03.
- Proposed API capabilities: join room with nickname; fetch authoritative snapshot with server time; submit one option ID for a round; advance due transition. Exact signatures belong in 02 and must be reviewed here before coding.
- Snapshot separates public room/round/ranking/results from the caller's private submitted choice. Never transport hidden choices in public events.
- Any joined client can request an advance. Database locking, deadlines and idempotency enforce one settlement. A reveal-to-next transition must also be recoverable without a host.
- Realtime prompts refresh of authoritative state. Reconnection and tab visibility changes also refresh. UI estimates server-clock offset; it never decides whether a choice is accepted.
- Stable option IDs, never array indexes as identity. Currency displayed in dollars; stored/scored as cents. Score ties have an explicit consistent presentation.
- No human history exists at launch: use clearly labeled computer opponents as the initial solo fallback, required before broad cold sharing. Recorded-player ghosts are a later addition and must be labeled honestly.
- Proposed presentation events: round-open, choice-accepted, countdown-tick, reveal, money-awarded, run-finished. Audio is local presentation only and never controls game state.
- Browser receives only Supabase URL and publishable key. No admin keys, personal tokens or private event context enter Git.

## Delivery gates

### A. Public foundation

Production page explains the game and supports real anonymous join. Confirm new Supabase project, deployed env vars, page metadata and mobile rendering. Status: the welcome page is live in production; real anonymous join is not yet recorded as production-verified.

### B. Multiplayer vertical slice

Two independent sessions choose in the same price round; choices stay private; server rejects duplicate/late submission; exactly one settlement awards money; both see identical reveal and ranking. Refresh restores state. Reveal remains on screen for a defined interval. This is an internal step toward the first playable, not the submission target by itself.

### C. First playable (approved scope)

A run of exactly three Precio rounds on the real hosted backend ends in the final ranking, a clear winner (or the specified shared/no-champion result) and explicit replay into a new run. Ties, no-choice players, disconnected players and replay behavior follow the existing 02/04 rules. Merged art, audio and authored narration are integrated with text-first fallbacks. Deploy and verify in production with two independent sessions including a phone. This is the first playable milestone and submission candidate.

Before broad cold sharing, gate C also requires the labeled solo fallback: a lone visitor plays the same three-round run against honestly labeled computer opponents. Personal bests/records, Lugar/Evento rounds and longer runs are not part of gate C; where section specs list them under gate C, this plan supersedes them and they move to later scope.

### D. Room presentation

Builds on the first playable without blocking it. The approved host art, original music and narration are already merged; keep music gesture-started and mutable, and keep readable defaults when assets/audio fail. A big readable countdown and reveal remain core. The projector view with join URL/QR is section 07 scope and may ship when ready; it is not a prerequisite for gate C. Richer animation is deferred polish.

### E. Demo confidence

Verify production on two sessions and a phone; secret-choice isolation, server scoring, simultaneous advancement, reconnect, solo play, replay, no-login public URL, room join limits, title/description/icon and public repo. Fix failures before adding scope. Rehearse the join → crowd mistake → crown sequence.

## Scope cuts, in order

The user-approved cuts in “Current approved delivery scope” apply first. Also defer AI narrator, elimination/customer mode, recorded ghosts, auction/rumor/risk rounds, multiple rooms and advanced share images. Use deterministic authored narration. Keep the merged art/music work; add more only after the first playable is verified. If a blocker repeats, simplify the feature while keeping the core loop real.

## Approved art foundation

The user approved both reference sheets and all five characters for the game and branding. Use and adapt that work; do not restart art direction. Section 05 is the canonical visual specification: La Jefa narrates; El Pilas, La Mera Mera, El Tranqui and La Chispa are cosmetic cast members. Their approval does not add gameplay powers or an avatar-selection API.

Adopt section 05's proposed palette tokens and public `/art/manifest.json` schema v1. Map authored narrator IDs to host expressions locally, with neutral/no-image fallbacks; no database field is needed. Art owns `public/art/**`; foundation owns app metadata/icon files; UI and projector own layout. Codex executes every commit and push, even when Claude assists.

Delivered and merged art (listed in `public/art/manifest.json`; not outstanding work):

- Branding and first host slice: `brand.wordmark`, `brand.emblem` plus `brand.emblem.16/32/48` small-icon variants, and La Jefa `host.neutral` and `host.welcoming`.
- All five host expressions: `host.neutral`, `host.welcoming`, `host.skeptical`, `host.delighted`, `host.sympathetic`.
- Five cosmetic avatar IDs: `avatar.jefa` (a manifest alias of `/art/host/neutral.png`, not a separate file), `avatar.pilas`, `avatar.mera-mera`, `avatar.tranqui`, `avatar.chispa`. Narration uses `host.*`; avatars add no selection feature or API field.
- Integration notes in `public/art/README.md` and an accessible Spanish preview page at `/art/preview.html`.

Pupusa/coin/crown/curtido/salsa item icons, the stall scene and host animation are not delivered and are deferred; they add no mandatory art work for the first playable.

## Implementation handoff

All seven sections now have implementation authorization. Adopt the aligned 02/03/04 RPC and snapshot contracts, frozen roster, explicit replay, 5-second lobby, 15-second choice and 6-second reveal, floor-before-final-multiplier scoring and labeled solo bots. Deliver join and a single price round, then the approved three-Precio-round run with winner and replay; solo bots before broad cold sharing.

Implementation boundaries: 02 owns `supabase/**`, `src/lib/game-client/**`, `src/lib/game-types.ts`; 04 owns `src/lib/game-content/**`; 03 owns `src/features/player/**` and app home/styles after syncing scaffold; 07 owns `src/features/projector/**`, `app/projector/page.tsx`, `tests/integration/**`, `docs/DEMO.md`; 05 owns `public/art/**`; 06 owns `public/audio/**`, `src/lib/audio/**`. Scaffold owns dependencies/config and the initial main push. Consumers coordinate adapter exports directly. No section waits for another discretionary spec review. Use isolated worktrees; verify, PR, resolve conflicts and merge through Codex.

## Spec format

Each section writes: purpose; must-have versus stretch; responsibilities and owned paths; interfaces and dependencies; concrete behavior and edge cases; acceptance criteria; minimal meaningful verification; implementation slices aligned to gates; unresolved decisions. No hour/minute promises. Specs should be detailed enough to implement, short enough to act on.

## Private source

The supplied event context is a private reference outside this repository. Do not copy it into public docs or include personal setup/account/project details. These specs describe the product we intend to build.
