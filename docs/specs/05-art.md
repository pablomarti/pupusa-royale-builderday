# 05 — Art and visual direction

## Purpose and current direction

Give Pupusa Royale a recognizable Salvadoran arcade personality while preserving fast, readable one-thumb choices. The reveal, countdown and narrator line take priority over illustration.

The user approved both the initial art sheet and the expanded five-character roster as the foundation for the entire game and its branding. This approval covers the visual direction and cast. Clean production exports of the branding, all five host expressions and the five cosmetic avatars are delivered and merged (see the delivery status below); in-context checks inside the deployed game remain with sections 03/07. Preserve the approved art rather than redesigning it during integration.

## Delivery status

Art delivery for the approved first-playable scope is complete. Three merged art PRs delivered, in order:

1. Branding and first host slice: `brand.wordmark`, `brand.emblem` with native small-icon variants `brand.emblem.16`, `brand.emblem.32`, `brand.emblem.48`, La Jefa `host.neutral` and `host.welcoming`, the v1 manifest and the archived reference sheets.
2. Remaining host expressions `host.skeptical`, `host.delighted`, `host.sympathetic`, and the five cosmetic avatar IDs `avatar.jefa`, `avatar.pilas`, `avatar.mera-mera`, `avatar.tranqui`, `avatar.chispa`.
3. Integration notes in `public/art/README.md` and accessibility of the Spanish preview page `public/art/preview.html`.

`public/art/manifest.json` is the source of truth for delivered IDs and dimensions. These assets are delivered, not outstanding. Item icons (pupusa, coin, crown, curtido, salsa), the stall scene, host animation and share/social card art are not delivered and are deferred under the approved scope in `docs/PLAN.md`; they create no mandatory art work for the first playable.

The initial sheet establishes a red-apron pupusera, four bust reactions, a striped street stall, browned pupusas, curtido, salsa, a coin and a crown. The expanded sheet establishes the five-character ensemble and matching bust avatars. Retain both as canonical visual references, not production sprite sheets. They have composed backgrounds, uneven sprite bounds and some soft shading; production assets need isolated exports and a consistent pixel grid. Both sheets are archived unchanged as `public/art/reference/concept-01.png` and `public/art/reference/roster-02.png`; they are excluded from the manifest. Do not copy session metadata or private reference material into the repository, and do not load these large sheets during gameplay.

The host is an original, experienced, self-assured pupusera with dark tied-back hair, a cream shirt and red apron. Her attitude comes from her eyebrows and reactions. Preserve that identity between expressions. Pupusas are flat round corn cakes with irregular toasted patches; do not substitute folded tacos, burgers or generic bread. Curtido and tomato salsa provide local specificity without decorative flags or caricature.

## Approved cast and brand foundation

| Character | Stable proposed ID | Recognizable design | Role |
| --- | --- | --- | --- |
| La Jefa | `jefa` | Tied-back dark hair, gold earrings, red apron, spatula, raised eyebrow | Narrator and primary brand face |
| El Pilas | `pilas` | Lanky silhouette, unruly curls, green apron, eager grin, plate of pupusas | Cosmetic rival/player-avatar candidate |
| La Mera Mera | `mera-mera` | Gray high bun, rectangular glasses, yellow apron, notebook, knowing smile | Cosmetic rival/player-avatar candidate |
| El Tranqui | `tranqui` | Broad silhouette, dark mustache, red neck bandana, cream apron, curtido jar | Cosmetic rival/player-avatar candidate |
| La Chispa | `chispa` | Short dark bob, red headband and shirt, green apron, salsa bowl, confident grin | Cosmetic rival/player-avatar candidate |

The cast is approved and its avatar exports are delivered, but character selection is not an implemented feature and is deferred. Characters are cosmetic and confer no scoring advantage. Keep La Jefa's narrator identity distinct from player nicknames. If avatar selection is later added, allow repeated characters in a room; nickname and player ID remain authoritative identity. Until a selection contract is agreed, the game can use La Jefa alone while preserving the rest of the cast for subsequent integration. Do not silently add avatar fields to database/API contracts.

Apply the same approved visual language to join, choosing, reveal, ranking, results, projector, title treatment, icon/favicon, link preview, and promotional material:

- Chunky expressive pixel characters, dark stepped outlines, warm food colors, square geometry and restrained hard offset shadows. Preserve facial proportions, clothing colors and signature silhouettes when deriving new poses.
- The wordmark direction is the approved yellow/cream `PUPUSA ROYALE` block lettering with a comal-dark outline and offset shadow. Derive a clean standalone transparent wordmark from this direction; keep a live accessible title wherever the wordmark is used. Do not substitute an unrelated type-only brand treatment or a new mascot.
- Masa cream is the default art backdrop; comal-dark panels and tomato/curtido/cheese accents extend it into readable UI. The illustration's gentle shading may remain in character/brand art; do not convert it into glossy 3D, smooth vector illustration or photorealism. UI panels remain flat.
- La Jefa is the primary identity anchor; the ensemble supports the broader brand. Pupusa/crown/coin motifs are supporting cues, not mandatory decoration on every control.
- At favicon scale, derive a simple pupusa/crown emblem rather than squeezing the whole wordmark or ensemble into a square. At social-preview scale, use the wordmark, La Jefa or the ensemble, and a short readable message; crop for each target rather than stretching a sheet.
- Production cleanup may improve alpha, spacing, pixel consistency and export size without another concept approval. Material character redesign, new dominant colors, a different rendering style or a replacement brand mark requires user direction.

Delivered brand and cast inventory: `brand.wordmark` (transparent PNG, 768 × 160 display master), `brand.emblem` (transparent PNG, 128 × 128) with native `brand.emblem.16`, `brand.emblem.32` and `brand.emblem.48` variants, and `avatar.jefa`, `avatar.pilas`, `avatar.mera-mera`, `avatar.tranqui`, `avatar.chispa` (transparent PNG, common 128 × 128 canvases). `avatar.jefa` is a manifest alias of `/art/host/neutral.png`, not a separate file; the other avatars live under `/art/avatars/`. Bare cast IDs map to `avatar.<castId>`. Actual app metadata files remain owned by foundation/integration, which may consume the emblem variants. A 1200 × 630 social-preview composition and share/result cards are deferred. The wordmark is a layout master rather than a native game-sprite grid.

## Scope, responsibilities and boundaries

- Must have (delivered): visual tokens, a stable asset manifest, graceful asset fallback rules, all five host expressions, brand wordmark/emblem and the five cosmetic avatar exports.
- Remaining for the first playable: none on the art side. Consumers (03/07) integrate the delivered assets with the fallbacks below and verify them in context.
- Deferred: pupusa/coin/crown/curtido/salsa icons, the stall scene, two-frame host animation, result/share-card and social-preview illustration. AI art generation, cropping or animation never blocks playable delivery.
- Implementation ownership: `public/art/**`, including `public/art/manifest.json`.
- Section 03 owns layout, component behavior, CSS token implementation and accessible labels; section 07 owns spectator layout. Section 05 supplies values, dimensions and assets rather than editing those files.
- Section 04 owns narrator text and outcome semantics. Art renders a supplied expression hint; it must not derive game outcomes or scoring.
- The integrator reconciles shared contracts and collects this shared specification into the documentation PR. Art implementation uses an isolated branch/worktree and PR; Codex executes commits/pushes. Do not alter shared plan or another section's files.

## Visual tokens (proposal for section 03)

| Token | Value | Use |
| --- | --- | --- |
| `--color-comal` | `#211E1B` | Text, outlines, dark panels |
| `--color-masa` | `#FFF0C8` | Primary light surface, text on dark |
| `--color-tomato` | `#BC3328` | Urgency, accents, selected emphasis |
| `--color-curtido` | `#677827` | Secondary accent and positive indicators |
| `--color-queso` | `#FFD15B` | Money, crown, prominent highlights |
| `--color-muted` | `#6B5846` | Secondary text on masa |
| `--border-arcade` | `3px solid var(--color-comal)` | Panels and controls |
| `--shadow-arcade` | `4px 4px 0 var(--color-comal)` | Solid offset depth |
| `--radius-arcade` | `0` | Square arcade geometry |

The palette family is approved through the art; these exact hex values remain proposed production translations rather than sampled or individually approved values. Use comal text on light surfaces and masa text on comal/tomato; test actual combinations before assigning semantic styles. Green and yellow are accents, not default small-text colors. Never communicate selected, winning or urgent states through color alone.

Use the foundation's selected pixel face for short titles, timer and money; propose Press Start 2P if none is chosen. Use a readable sans-serif for questions, buttons and narrator lines, with system fallbacks. Pixel lettering must support Spanish accents, `¿`, `¡`, `$` and decimal values. Do not rasterize gameplay text into artwork. Avoid layered textures, gradients and heavy scanlines in playable screens. Use short stepped motion for decoration, with reduced-motion support owned by section 03.

## Production asset inventory

Dimensions below are pixel-art source canvases. Deliver PNGs at these native dimensions; the consumer scales with `image-rendering: pixelated`, using integer multiples where layout permits. Keep all assets sRGB and strip unnecessary metadata. No SVG trace or full-resolution concept crop is a substitute for a clean sprite.

| Stable asset ID | File under `public/art/` | Native size | Status |
| --- | --- | --- | --- |
| `host.neutral` | `host/neutral.png` | 128 × 128 | Delivered |
| `host.welcoming` | `host/welcoming.png` | 128 × 128 | Delivered |
| `host.skeptical` | `host/skeptical.png` | 128 × 128 | Delivered |
| `host.delighted` | `host/delighted.png` | 128 × 128 | Delivered |
| `host.sympathetic` | `host/sympathetic.png` | 128 × 128 | Delivered |
| `brand.wordmark` | `brand/wordmark.png` | 768 × 160 | Delivered |
| `brand.emblem` | `brand/emblem.png` | 128 × 128 | Delivered |
| `brand.emblem.16` / `.32` / `.48` | `brand/emblem-16.png`, `-32.png`, `-48.png` | 16 / 32 / 48 square | Delivered |
| `avatar.jefa` | alias of `host/neutral.png` | 128 × 128 | Delivered (alias) |
| `avatar.pilas`, `avatar.mera-mera`, `avatar.tranqui`, `avatar.chispa` | `avatars/<castId>.png` | 128 × 128 | Delivered |
| `item.pupusa`, `item.coin`, `item.crown` | `items/<name>.png` | 32 × 32 | Deferred, not in manifest |
| `item.curtido`, `item.salsa` | `items/<name>.png` | 32 × 32 | Deferred, not in manifest |
| `scene.stall` | `scenes/stall.png` | 320 × 160 | Deferred, not in manifest |

All delivered assets are transparent PNGs. Deferred IDs remain reserved names only; consumers must not reference them until they appear in the manifest.

Host canvases share the same head position, shoulder baseline, scale and transparent padding, so swapping expressions causes no movement. Keep at least four source pixels of padding; do not clip hair, hands or expression marks. Bust portraits use no baked speech bubble, caption, frame or scene. If welcoming needs an extended hand, keep it inside the same canvas without shrinking the face. The stall is environmental art only; no text or interactive options are baked into it.

Host expression meaning:

| Expression | Intended moment | Fallback |
| --- | --- | --- |
| `neutral` | Choosing or unknown outcome | No portrait, narrator text retained |
| `welcoming` | Join/lobby, invitation to replay | `neutral` |
| `skeptical` | Crowded choice or questionable business move | `neutral` |
| `delighted` | Positive payout, surprising reveal, winner celebration | `neutral` |
| `sympathetic` | Low/zero payout or losing result; mock sympathy about the play | `neutral` |

These moments describe presentation hints, not logic rules. Section 04/integration supplies the hint matching authored copy. Never infer an expression from nickname, appearance, identity or other personal traits.

## Manifest contract (proposal)

Use a static, public `public/art/manifest.json` with `schemaVersion: 1` and an `assets` object keyed by the IDs above. Every entry contains `src` (same-origin absolute `/art/…` URL), `width`, `height` (native integers), `transparent` (boolean), and `pixelated` (boolean). Only include delivered assets. Example entry:

```json
{
  "schemaVersion": 1,
  "assets": {
    "host.neutral": {
      "src": "/art/host/neutral.png",
      "width": 128,
      "height": 128,
      "transparent": true,
      "pixelated": true
    }
  }
}
```

An empty `assets` object is valid before art ships. Consumers ignore unknown IDs, tolerate a missing/invalid manifest, and use the expression → neutral → no-portrait chain on missing entries or image-load failure. Missing or failed `avatar.*` images fall back directly to no portrait while keeping the nickname text; never substitute the narrator for a player. Never repeatedly retry failed images. Reserve layout space before loading; hide or replace a failed image without breaking the round. Section 03 chooses a component-local/static adapter rather than coupling manifest loading to game networking. Art supplies no runtime package and requires no database, secret, external image host or signed URL.

Proposed narration interface addition for integrator review: optional `hostExpression` with values `neutral | welcoming | skeptical | delighted | sympathetic`. Absent/unrecognized values resolve to `neutral`. The manifest does not require this field to exist in the authoritative snapshot; a presentation adapter can map existing authored narration IDs. Keep all scoring contracts unchanged.

## Placement and progressive integration

- Phone choosing: reserve the clock, question and choice buttons first. A 64 CSS-pixel host is optional only where it fits; omit on short screens instead of shrinking controls or introducing scroll. Never place a scene behind choices or countdown.
- Phone reveal: a 64–96 CSS-pixel portrait may sit beside the narrator line. Results bars, dollar change and line remain ordinary readable UI. Keep narrator space stable when the portrait changes.
- Join/results: 96–128 CSS-pixel host. The title remains accessible HTML; a logo image is optional decoration. (A deferred stall may be added later only if it fits without pushing the join/replay action off screen.)
- Projector: use the same portrait at 256 CSS pixels where space allows; enlarge the written line, clock and ranking independently. Do not enlarge the whole phone screen or place art across join QR/URL or results. Stall framing is deferred.
- Treat portraits/icons beside equivalent text as decorative (`alt=""`). Essential meaning always appears in text. Financial values, time, option labels, QR and join URL are never image-only.
- Do not delay joining, accepting a choice, revealing results or replaying while art loads. Load only the current host first; preload other small portraits after interactive content. The scene is low priority and may be lazy loaded.
- Proposal for initial budgets: each host PNG ≤ 25 KB, each icon ≤ 5 KB, stall ≤ 80 KB; initial art transfer ≤ 150 KB. A budget exception needs measurement and integrator review, not silent upscaling. Keep fonts outside this art budget and avoid duplicate font requests.

## Implementation slices and gates

1. Gates A/B (done on the art side): token values and manifest agreed; the playable loop never depends on art loading.
2. Asset delivery (done): branding, all five host expressions, five avatar IDs, manifest, README integration notes and accessible Spanish preview are merged. No further art export is required for the first playable.
3. Gate C, first playable (consumer-owned): sections 03/07 integrate the delivered host portraits and brand assets through the manifest, one portrait first, then expression swaps, confirming layout and fallbacks. Art changes only if a delivered asset fails these checks.
4. Gate E: verify production art paths, phone/projector legibility and asset-blocked fallback on the deployed app. Deferred icons, stall and animation follow only after the first playable is verified and must preserve static/reduced-motion behavior.

## Acceptance criteria and minimal meaningful verification

- The approved character reads as the same person across expressions; pupils, eyebrows and mouth distinguish reactions at 64 CSS pixels. Check a single contact sheet and in-context reveal, rather than judging large source images alone.
- Wherever depicted (currently the emblem; deferred icons later), pupusas, curtido and salsa are recognizable; the host is original and no copyrighted character, real person or borrowed slogan is introduced. No private references, machine paths or account details enter public artifacts or metadata.
- Inspect alpha on both light and dark backgrounds: genuinely transparent corners, no checkerboard baked into the PNG, no white fringe and no clipped edges. Dimensions match the manifest and the common host anchor remains fixed.
- Validate the manifest schema and that every listed local file exists with matching dimensions; an image decode check suffices. No test of scoring or game state belongs in the art section.
- At a 320 × 568 CSS-pixel viewport, choices, clock and primary action stay reachable without art-induced scrolling. Test the normal and missing-art states. Sections 03/07 own any broader viewport checks.
- At 1920 × 1080, projector narration and join instructions remain readable with portraits present. Art does not overlap result bars, countdown or QR.
- Block `/art/` requests once: joining, choosing, reveal and replay still work; fallback does not leave broken-image symbols or repeated network requests. Verify one expression swap causes no layout jump. Check reduced motion if animation is added.
- Check contrast for actual text/background pairs and verify selected/winning states retain text or shape indicators. Art approval alone does not establish UI accessibility.
- Compare the game, title treatment, small brand emblem and any social preview with the two approved reference sheets. The same palette family, host identity and pixel character style carry across surfaces. Cast names/designs stay consistent and no cosmetic character changes scoring.

## Decisions for integration

- Token values, source sizes and the static manifest location are adopted by the plan; section 03 applies the token values.
- Confirm whether section 04 supplies an explicit expression hint or integration maps narrator IDs. Neutral fallback works either way.
- The user approved both sheets, all five characters and their use as the game-wide brand foundation. Production exports are delivered; only in-context checks in the deployed game remain, owned by 03/07. Do not produce a full sprite atlas.
- The delivered avatar/brand inventory is recorded in the manifest. Approval of the cast does not itself add avatar selection, per-character powers or new game modes.
- Share/result cards, final social preview composition, item icons, stall and animated sprite sheets are deferred under the approved scope and would need their own implementation contracts. A textual title and foundation metadata ship first while retaining the approved brand direction.
