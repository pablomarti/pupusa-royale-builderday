# 04 — Rounds and narration

## Purpose

Make a secret choice, understand the crowd's mistake at reveal, and finish a replayable run with a clear result. Spanish is authored product copy, not a generated translation. This document proposes reference rules for integration; section 02 owns authoritative database scoring, validation, deadlines and settlement.

## Must-have and stretch

Must-have: an exact Precio rule, integer-cent payouts, stable scenario/option IDs, visible ties, explicit no-choice behavior, a finite run, a forgiving opener, a higher-stakes final, labeled computer opponents, and deterministic Spanish reveal/result copy. Lugar and Evento reuse the established choice/reveal screen after Precio passes gate B.

Stretch: ten-round runs, more authored scenarios, alternate narration, and cosmetic titles. Auctions, rumors, risk mechanics, elimination and generated narration remain deferred. No art or audio assets are created here.

## Responsibilities and owned paths

- Specification ownership: only `docs/specs/04-rounds.md` during this phase.
- Proposed future ownership: scenario/content definitions and a pure scoring reference, under paths agreed by the integrator before implementation. The reference supplies test vectors; it is never a client authority.
- Section 02 owns the database implementation and authoritative snapshots. Section 03 owns rendering and personal-best presentation; 05 owns art; 06 maps presentation cues to audio; 07 verifies complete runs.

## Interfaces and dependencies

Proposed scenario definition: `scenario_id`, immutable `rules_version`, `type` (`precio`, `lugar`, `evento`), Spanish prompt/help, ordered options with stable `option_id`, public pool parameters, and integer `payout_multiplier`. A Precio option additionally has `price_cents` and `demand_units_per_participant`. These are modeled sales pools, not a simulation of individual customers or inventory. Option order is presentation only.

Proposed round snapshot adds frozen `participant_count`, scenario/version, multiplier and the complete public pool amounts during choosing. A reveal contains, for every option, submission count, pool cents, base payout per chooser, discarded remainder cents, and final payout per chooser. Each participant result contains `choice_option_id` or null, `base_award_cents`, `award_cents`, updated total and shared rank. Choice IDs become public only at reveal.

Database values are the source for the UI, narration and reference comparisons. Do not recalculate a displayed award from a client-side count. Section 02 decides exact storage/RPC names; these field names are contract proposals. Scenario versions are pinned at run creation so content edits cannot change an ongoing run.

## Exact scoring reference

### Shared settlement rules

1. Freeze the scoring roster before the first choice opens. `N` is its size, including labeled computer opponents. It stays fixed throughout the run, even if someone disconnects or makes no choice. Late visitors spectate until the next run; section 02 must reconcile this roster policy.
2. Each participant can submit exactly one valid option per round. First accepted submission is final. Invalid, duplicate and late requests follow section 02's rejection/idempotency contract; they never create another counted choice.
3. For each option `o`, count its accepted submissions as `n[o]`. No-choice participants are excluded from every `n[o]`, but remain in `N`.
4. The public sales pool `pool[o]` is a nonnegative integer number of cents. If `n[o] > 0`, `base[o] = floor(pool[o] / n[o])`; otherwise `base[o] = 0`. Every chooser of that option receives the same base award. `remainder[o] = pool[o] - n[o] * base[o]` for a chosen option. For an unchosen option the entire pool is unclaimed. Remainders and unclaimed pools are discarded; no participant gets a tie-breaking extra cent.
5. Award `base[o] * payout_multiplier` cents to a chooser, and zero to a no-choice participant. Apply the multiplier **after** division and flooring. Add the award once to the participant's run total. There are no fees, negative awards, debt, eliminations or hidden bonuses.
6. The multiplier is 1 except for the final, where it is 2. Explain it before submission. Never multiply the previous run total, and never carry unused pools into another round.

All inputs, intermediate products, division and totals use exact integer arithmetic. Section 02 must bound roster size and monetary fields so its chosen database integer type and client transport preserve exact values; the reference uses integer arithmetic rather than binary floating-point dollars.

### Precio

Prompt: **“Poné precio. La venta de cada precio se reparte entre quienes lo elijan.”** Each option displays its price and total sales pool before choosing. The price is a choice label and pool input, not an amount charged to the player.

For each option, `pool[o] = N * price_cents[o] * demand_units_per_participant[o]`. Demand parameters are public scenario constants, fixed before choices open. They do not depend on current submissions, leaderboard position or private player history.

| Scenario / option ID | Price cents | Demand units per participant | Pool cents |
| --- | ---: | ---: | ---: |
| `precio-apertura-v1` / `precio-100` | 100 | 6 | `600 * N` |
| `precio-apertura-v1` / `precio-150` | 150 | 4 | `600 * N` |
| `precio-apertura-v1` / `precio-200` | 200 | 3 | `600 * N` |
| `precio-mercado-v1` / `precio-100` | 100 | 6 | `600 * N` |
| `precio-mercado-v1` / `precio-150` | 150 | 4 | `600 * N` |
| `precio-mercado-v1` / `precio-250` | 250 | 2 | `500 * N` |

The opener has equal pools, a short explanation and no deduction for any choice. Every accepted choice earns money under the supported roster bounds. It teaches sharing before introducing unequal demand. It does not guarantee a win or expose anyone's pending choice.

Worked vectors, all at multiplier 1 unless stated:

| Inputs | Exact settlement |
| --- | --- |
| Mercado, `N=4`; two choose 100, one 150, one 250 | Pools 2400 / 2400 / 2000; awards 1200 / 1200 / 2400 / 2000 cents. The $1.50 chooser wins this round. |
| Mercado, `N=4`; all four choose 100 | Each earns `floor(2400/4)=600` cents. Four-way round tie. |
| Mercado, `N=4`; three choose 250, one makes no choice | Each chooser earns `floor(2000/3)=666` cents; two cents discarded. No-choice earns 0; unused 100/150 pools pay nobody. |
| Same previous inputs, final multiplier 2 | Each chooser earns `666*2=1332` cents. Do not use `floor(4000/3)=1333`. |
| Apertura, `N=4`; one chooses each option, one makes no choice | Each chooser earns 2400 cents; no-choice earns 0. Three-way round tie. |
| Any scenario, nobody submits | Every award is 0; all pools unclaimed. No round winner is announced. |

### Lugar, after Precio

Prompt: **“¿Dónde abrís el puesto? La venta del lugar se reparte entre quienes lleguen.”** Scenario `lugar-salida-v1` has stable options `lugar-parque` (**Parque**, `600*N` cents), `lugar-mercado` (**Mercado**, `750*N`), and `lugar-terminal` (**Terminal**, `450*N`). Display all three pools up front; there is no hidden travel cost or location persistence.

Use the shared division rule directly. Example: `N=4`, counts Parque 1 / Mercado 2 / Terminal 1 gives awards 2400 / 1500 each / 1800 cents. A busier market can lose to a quieter park. Previous prices have no effect on this round.

### Evento, after Lugar

Prompt: **“Hay fiesta en la colonia. ¿Qué preparás? La venta de cada especialidad se reparte.”** Scenario `evento-fiesta-v1` uses `evento-queso` (**Queso**, `600*N` cents), `evento-revueltas` (**Revueltas**, `750*N`), and `evento-frijol` (**Frijol con queso**, `450*N`). The event is public before choosing; no hidden random event changes payouts after a choice.

Use the same shared division rule. Example: `N=4`, counts Queso 2 / Revueltas 1 / Frijol con queso 1 gives awards 1200 each / 3000 / 1800 cents. Each round is independent; ingredients are labels, with no inventory or dietary claims.

## Finite run, opponents and results

Gate B can use a single Precio round and then finish. Gate C proposes exactly six rounds: Apertura → Mercado → Lugar → Mercado → Evento → Mercado final. The run manifest pins this order and its versions. UI shows **“Ronda 1 de 6”**, and the final displays **“Última ronda · ganancias ×2”** before choices open. Ten rounds remain a tunable extension.

Proposed choosing deadline: 15 seconds per round; reveal minimum: 6 seconds, both owned by the server. Accepted choices do not shorten either phase. The finished result persists until the next run is explicitly requested; submitting or refreshing cannot silently start another run. Section 02 owns concurrent restart handling. A new run resets run totals and pins a new manifest; it does not overwrite an existing result.

At roster lock, fill to three participants with computers: one human gets two computers, two humans get one, and three or more humans get none. Never start a computer-only run. Label each computer on every roster, reveal and ranking entry, e.g. **“Comal 1 · computadora”**. Say **“Jugás con 2 computadoras”** (or the actual count) before the run. These are neither live humans nor recorded-player ghosts. Gate B may omit computers while testing the initial two-human slice; its frozen `N` still includes exactly the participants present.

Computers follow the same option set, awards and rank rules. Generate their choices once on the server before humans can submit, from a server-only seed and public round definition; select uniformly among valid options. Never read human pending choices or resample to produce a desired outcome. Keep seed and bot choices private until the run finishes; persist choices across retries/reconnects. They receive no special payout or final-round advantage. Public authored rules describe this behavior; a public deterministic seed must not reveal upcoming choices.

Rank by run total descending with competition ranking: totals 5000 / 5000 / 3000 receive ranks 1 / 1 / 3. Round ranks use awards with the same rule. Equal money means equal rank, including human/computer ties. Stable participant ID may order tied rows for rendering only; it cannot choose a winner. A zero-award round has no winner. A run with no positive total has no champion.

Result titles, in this priority order:

| Condition | Title |
| --- | --- |
| Participant submitted no accepted choices | **“El comal te espera”** |
| Positive run total, sole rank 1 | **“La corona del comal”** |
| Positive run total, shared rank 1 | **“Corona compartida”** |
| Any other participant who made a choice | **“Comal con futuro”** |

Titles are cosmetic and describe this run only. Clearly label a computer champion. If only a human-specific summary is shown, still show overall rank and the actual champion. No additional tie-breaker or hidden score exists. Personal best is the human's highest completed-run total, with previous-best equality shown as **“Igualaste tu mejor venta”** and a strict improvement as **“¡Nueva mejor venta!”**. Section 03/02 must agree persistence and identity scope; never promise cross-device history without support.

## Spanish narration and presentation

Use deterministic templates, with authoritative amounts/counts substituted. All website-facing text is Spanish with Salvadoran voseo: **elegí**, **poné**, **vendés**. Keep instructions direct; use caliche such as **va pues**, **puchica**, **qué chivo** and **cabal** naturally in narration, without stuffing every line. Roast decisions only, never a player or identity. Avoid regional caricature, personal insults and claims about what real customers did. Format cents as dollars with two decimal places, e.g. 666 → **$6.66**. Always show text even if art, animations or audio fail. No speech is generated at runtime.

Results use **“FIN DE LA PARTIDA”** and **“RÉCORD”**, never English default headings. Section 03 applies the same language rule to buttons, join/help, countdown, errors, reconnect/loading and accessibility labels; sections 01/07 cover metadata, social and QR text, and 06 covers sound labels. These are coordination requirements, not permission to edit their files.

| Moment / condition | Authored copy |
| --- | --- |
| Opener | **“¡Encendé el comal! Elegí en secreto. Menos puestos compartiendo una venta significa más para cada quien.”** |
| Choice accepted | **“¡Cabal! Tu elección queda guardada.”** |
| Choosing reminder | **“Elegí antes de que cierre la ronda.”** |
| Reveal explanation | **“{opción}: {puestos} puestos compartieron {bolsa}. A cada uno le tocaron {base}.”** |
| Unchosen option | **“{opción} quedó libre. Esa venta no se repartió.”** |
| Crowded option: unique largest count, at least two | **“¡Puchica, se llenó {opción}! La venta se repartió entre {puestos}.”** |
| Positive award tie at first place | **“¡Empate en la venta! {cantidad} puestos ganaron {ganancia} cada uno.”** |
| No accepted choice, personal message | **“Esta ronda te quedaste sin elegir. Ganaste $0.00; seguís en la partida.”** |
| Nobody chose | **“Nadie eligió esta ronda. El comal sigue: vamos a la próxima.”** |
| Final opens | **“¡Va pues, última vuelta al comal! Esta ronda paga el doble.”** |
| Final award | **“Tu venta: {base} × 2 = {ganancia}.”** |
| Run ends without positive scores | **“El comal quedó esperando. ¿Probamos otra partida?”** |

Reveal selection priority: nobody chose → positive first-place tie → uniquely most-crowded option → generic **“¡Se destapó la venta!”**. Personal no-choice text and option payout breakdown remain visible regardless of headline. A crowded option is not automatically called a mistake or a losing option; the actual payout decides. For the final nobody-chose case replace “vamos a la próxima” with **“Terminó la partida.”**

Render nicknames as escaped plain text in separate ranking elements; templates do not interpret user text as markup. Narration cannot delay settlement or define state. Presentation events remain the plan's `round-open`, `choice-accepted`, `countdown-tick`, `reveal`, `money-awarded`, and `run-finished`; deduplicate replayed reveal/award effects using run and round IDs.

## Acceptance criteria and minimal meaningful verification

- Section 02's authoritative Precio settlement matches every worked vector above exactly, including the two-cent remainder and final multiplier order. Repeated/concurrent settlement never adds another award.
- All three round types expose public pools before choosing and return an option-by-option explanation whose awards sum to the authoritative participant deltas. In each group, total awards cannot exceed its pool times the multiplier.
- With no choices, disconnected participants, equal choices and tied totals, a run advances and finishes without inventing a winner, exposing pending choices or eliminating anyone.
- A six-round manifest opens with equal-pool Precio, announces final ×2 before submission, ends after exactly six settlements and yields the specified title/rank. Replay starts at zero with a new run ID.
- In a solo run two computers are visibly labeled throughout. Inspect server behavior to establish that bot choices are fixed before human submission and unchanged by retries; compare their payouts against identical human choices.
- Verify one phone-width reveal with a crowded choice, shared first place, a no-choice result and the longest authored option label. Amounts and explanation remain readable without audio or art.
- Reference verification should be table-driven over these vectors plus one Lugar and Evento vector, with roster/per-option zero-count boundaries. Database integration checks belong to 02/07; do not substitute a client-only calculation for them.

## Implementation slices aligned to gates

- **B:** pin the two Precio scenarios and version, implement reference vectors, agree server parity with 02, and supply choosing/reveal text to 03. Ship one authoritative round first.
- **C:** pin six-round manifest, final multiplier, Lugar/Evento definitions, computer policy, tie ranks and result titles. Verify a full solo and multiplayer run plus restart.
- **D:** connect existing approved art/audio through presentation events; preserve readable authored fallback copy and stable awards.
- **E:** use the worked vectors and crowd/tie/no-choice situations in 07's production verification. Report production evidence separately; this specification makes no deployment claim.

## Proposed contract changes and unresolved decisions

Integrator review required before implementation:

1. Adopt the sales-pool model and floor-before-multiplier rule; expose public pools during choosing and reveal breakdown/remainders afterward. These are new draft-v0 details, not existing API guarantees.
2. Adopt frozen roster and spectator-only late joining, six-round gate-C manifest, 15-second choosing / 6-second reveal, and explicit replay request. Section 02 reconciles these with lifecycle ownership and room capacity.
3. Agree computer creation/seed/commit storage ownership in 02. The reference/content module must not receive secret future bot choices or seeds through public snapshots.
4. Agree personal-best persistence, access boundary and comparison scope. Different run manifests/roster sizes yield different totals; until normalized scoring is designed, compare personal best only within the same rules version, manifest and roster size. Label this scope in results help.
5. Integrator selects future content/reference paths and shared field types. No other section's files or the shared plan are changed here.
