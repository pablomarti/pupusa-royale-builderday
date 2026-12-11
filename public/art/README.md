# Approved art foundation

The original art direction and five-character roster are user-approved foundations for Pupusa Royale and its branding. La Jefa is the narrator and primary brand face. El Pilas, La Mera Mera, El Tranqui and La Chispa are cosmetic character designs; this asset set adds no avatar-selection feature or game rules.

## First production slice

- `host/neutral.png`, `host/welcoming.png`: transparent 128 × 128 La Jefa portraits. Shared canvas and shoulder baseline; render at 64–128 CSS pixels on phones or 256 CSS pixels (2× native) on the projector, with pixelated scaling.
- `brand/wordmark.png`: transparent 768 × 160 wordmark with padding. Preserve aspect ratio and accompany it with an accessible game title.
- `brand/emblem.png`: transparent 128 × 128 crowned pupusa. Native 16/32/48-pixel variants use manifest IDs `brand.emblem.16`, `brand.emblem.32`, and `brand.emblem.48` for metadata integration by foundation; no app metadata files are changed here.
- `manifest.json`: schema version 1; only delivered production PNGs are listed, with actual native dimensions, same-origin paths, transparency and pixelated-rendering flags.
- `reference/`: approved original sheets, preserved unchanged for design reference. These are not runtime dependencies and are excluded from the manifest.

Open `/art/preview.html` through the Next development server or a static server whose document root is `public/` to inspect assets at intended sizes against both brand surfaces. This intentionally public review page uses relative file paths; it is a visual reference, not a runtime manifest loader or a manifest validation test. Manifest `src` values are same-origin absolute URLs and require `public/` as the static document root. Missing or failed `host.*` expressions fall back to `host.neutral`, then text-only presentation. Missing or failed `avatar.*` images fall back directly to no portrait while preserving nickname text; never substitute the narrator for a player. Do not preload reference sheets during gameplay.

## Production method and prompt record

Built-in image generation used the approved initial concept as an identity/style reference, with real alpha transparency requested. ImageMagick performed nearest-neighbor export sizing, wordmark margin trimming/padding and metadata stripping; no character redesign or vector replacement was used.

Portrait brief: preserve La Jefa's tied-back dark hair, gold earrings, cream shirt, red apron, warm skin, dark stepped outlines and chunky arcade style; centered chest-up portrait, no props/text/frame/background. Neutral uses a wry smile and raised eyebrow; welcoming uses a cheerful open smile.

Wordmark brief: faithfully redraw only the approved single-line PUPUSA ROYALE block lettering, cheese yellow/masa highlights, dark stepped outline and hard shadow; no other art, text or background.

Emblem brief: one flat round toasted Salvadoran pupusa with a simple three-point yellow crown and red jewel, heavy stepped outline, readable small silhouette, no face/text/frame/background.

The original generated outputs remain retained by the arts session; these public files are optimized delivery exports. The complete delivered reaction and cast inventory is described below.

## Cast and reaction slice

Adds `host/skeptical.png`, `host/delighted.png`, and `host/sympathetic.png`, all transparent 128 × 128 portraits derived by editing only La Jefa's facial expression. The approved neutral portrait was the identity reference, preserving hair, clothing and pose. Expressions convey doubtful business judgment, delighted surprise and friendly mock sympathy about a play.

The five cosmetic avatar IDs are `avatar.jefa`, `avatar.pilas`, `avatar.mera-mera`, `avatar.tranqui`, and `avatar.chispa`. La Jefa's avatar aliases `/art/host/neutral.png` in the manifest to avoid duplicate downloads; the other avatars live in `/art/avatars/`. Bare cast IDs (`jefa`, `pilas`, `mera-mera`, `tranqui`, `chispa`) map to manifest keys using `avatar.<castId>`. Narrator rendering uses `host.*`; `avatar.jefa` is for cosmetic cast displays. Consumers should resolve IDs through the manifest rather than guess filenames. No avatar selection, server field or scoring rule is introduced.

Avatar generation brief: faithfully isolate the specified approved roster character as a chest-up portrait, preserving face, hairstyle, apron and expression; no hands, props, text, frames or background. El Pilas retains unruly curls and green apron; La Mera Mera retains gray bun, glasses and yellow apron; El Tranqui retains mustache, red bandana and cream apron; La Chispa retains bob, red headband/shirt and green apron. Nearest-neighbor sizing, binary-alpha edge cleanup and common canvas/baseline exports match the first slice. All PNGs use the same v1 manifest contract. The preview displays every reaction and cast member on light and dark surfaces.
