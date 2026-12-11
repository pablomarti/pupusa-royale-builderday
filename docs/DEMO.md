# Pupusa Royale demo and verification

Demo instructions and dated evidence for the shipped scope. Each row below names who ran what. A check is only verified if it appears in the evidence record.

## Shipped scope

- One run of exactly **three Precio (price-only) rounds**. The final round pays ×2. The run ends with a ranking and a winner, and players can replay into a new run.
- Deferred and not demonstrated: records/RÉCORD, share cards, Lugar/Evento and other round types, longer runs and audio polish.
- Phase timing: section 02's latest report sets **every default-room phase (lobby, choosing, reveal) to 3 seconds**. This is a configured requirement. The 2026-12-11 browser smoke ran on a separate one-Precio fixture whose timings were not changed, so it does not verify the new default timings.

## Demo script

Production: https://pupusa-royale.vercel.app

1. Open `/projector?room=<room-uuid>` on the big screen. It is read-only: it never joins, submits, advances or restarts. At least one joined player must stay connected so the server keeps moving the run forward.
2. Players open `/?room=<room-uuid>` (QR or visible link), type a nickname and tap **Abrir mi pupusería**. On-screen copy is Spanish with voseo.
3. Each player follows the instruction “Elegí un precio. El dinero que aparece debajo se reparte entre quienes elijan lo mismo.” and picks in secret. Before the reveal, a player sees only their own receipt.
4. When the server closes the round, phones and projector show the same distribution, payouts and ranking. The reveal stays up until its server deadline.
5. Play through round 3 (×2) to **FIN DE LA PARTIDA** and the winner. Then tap **Otra vez** on a phone to start a new run.

## Shipped checks

- `node --test tests/integration/projector*.test.mjs`: local fixture tests for the spectator projection, phase gating, countdown, Realtime refresh and reconnect. These do not prove server authorization.
- `node --test tests/integration/price-loop.live.test.mjs`: hosted single-Precio-round test. It skips by default, and a skip means **not verified**. To opt in, run it in a private environment against a disposable room (never the public demo room) with only the publishable Supabase URL/key, `PUPUSA_TEST_ROOM_ID` and `PUPUSA_LIVE_TEST=isolated-room`. Never record env values, tokens or raw payloads.
- `PUPUSA_PUBLIC_URL=https://<public-host>/ node --test tests/integration/public-site.live.test.mjs`: credential-free HTTP checks for public access, metadata, icon, the projector route and art.
- Per user direction, no further suites or reviews are planned for this release.

## Evidence record

| Check | Source / release | Date | Result |
| --- | --- | --- | --- |
| Two-session browser smoke in production: real nickname form → **Abrir mi pupusería** → real choice buttons → same reveal and ranking in both contexts; each context saw only its own receipt before the reveal | Section 07; production, frontend release `57d0d7c`; two fresh headless Chrome contexts at 390×844 and 360×844; dedicated **one-Precio-round** fixture. Screenshots `phone-1-reveal.png` and `phone-2-reveal.png` are kept privately | 2026-12-11 00:58:50 UTC | Passed |
| Hosted API: all 3 Precio rounds, final ×2, winner, concurrent replay | **Reported by section 02** (their test, not section 07's browser smoke) | 2026-12-11 UTC | Passed (attributed) |
| Public HTTP: metadata, icon, projector route, art | Production | 2026-12-11 UTC | Passed |
| Local projector + reference tests (20), build, typecheck, lint | Local, before merging PR #11 | Before PR #11 merge | Passed |

The browser smoke covered a single Precio round. It did **not** cover the three-round run, the ×2 final, the winner screen or replay. Section 02's API test is the only evidence for those.

## Not verified

- A real physical phone (the smoke used headless Chrome at phone sizes).
- Projector readability at viewing distance and scanning the QR code.
- Audio: listening, gesture start, mute.
- The 3-second default-room lobby/choosing/reveal timings. They are configured, but the smoke fixture did not use them.
- Solo play against labeled computer opponents, which is required before broad cold sharing.
