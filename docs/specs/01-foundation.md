# 01 · Foundation and deployment

## Purpose

Provide a reproducible Next.js TypeScript app and a Spanish, mobile-first introduction to Pupusa Royale. The foundation must build without Supabase credentials so a missing backend never prevents the welcome screen from rendering.

## Scope and owned paths

Must-have: App Router shell, Spanish metadata and document language, responsive welcome screen, clearly provisional illustration, pinned direct dependencies and npm lockfile, lint/build commands, ignored local secrets, and an environment template. Own `package.json`, `package-lock.json`, `.gitignore`, `.env.example`, `.nvmrc`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, and the initial `app/layout.tsx`, `app/page.tsx`, `app/globals.css`.

Stretch: social preview image and deployment automation after the first playable loop. Do not provision Supabase or duplicate approved art/audio work. Section 03 takes over page composition and styles after the integrator reconciles contracts; section 05 owns final assets.

## Interfaces and dependencies

- Node 24 and npm; `npm ci`, `npm run dev`, `npm run lint`, `npm run build`, `npm start`.
- No runtime environment variables required by the welcome page.
- Reserve `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for section 02's future browser adapter. `.env.example` contains placeholders only; copy to `.env.local` when that adapter exists.
- A publishable key does not replace database authorization. Never expose admin credentials or commit real environment files.
- Final art must arrive through section 05's agreed manifest. The CSS pupusa is explicitly provisional and carries no asset-path contract.

## Behavior and edge cases

The homepage explains secret choices, reveal, and earning money, with a working anchor to the rules. It labels play as coming soon; it must not claim a room was joined or simulate a working multiplayer action. It renders without external fonts, image requests, JavaScript interaction, audio, or backend access. Small screens stack the hero and steps; keyboard navigation has a visible focus style, headings are ordered, and decorative shapes are hidden from assistive technology. Respect reduced-motion preferences for anchor scrolling.

## Acceptance and meaningful verification

1. A clean `npm ci` installs the committed lockfile; all direct dependency versions are exact.
2. `npm run lint` and `npm run build` pass. A production server returns HTTP 200 at `/`, with Spanish title, description, and `lang="es-SV"`.
3. Inspect mobile and desktop layouts, anchor navigation, keyboard focus, and absence of horizontal overflow. Report visual verification separately from build success.
4. Verify `.env.example` is tracked and `.env.local`, `.next`, `node_modules`, local credentials/tool directories, and Vercel linkage are ignored.
5. Keep other sections' work out of the scaffold commit. Subsequent implementation uses isolated worktrees, branches, and PRs under the updated repository workflow.

## Delivery slices and gates

- Foundation slice: install, welcome page, lint/build, scaffold commit and push. This alone does not satisfy Gate A's real anonymous join or production URL requirement.
- Gate A: after section 02 contracts are reconciled, configure a new Supabase project and browser environment values; integrate real anonymous join. Connect the repository to Vercel, use Node 24, npm lockfile installation and Next.js framework defaults. Configure preview and production variables separately. Validate a public deployment without a login wall, metadata, mobile layout, and actual join before claiming Gate A complete.
- Gate B: production build and public-URL smoke checks accompany the multiplayer slice; section 07 owns gameplay verification evidence.
- Later gates: replace placeholder art, add projector path and approved audio incrementally. Keep deploys reversible through a known working deployment and code revision.

## Deployment and environment next steps

The scaffold has no Vercel project linkage or production deployment. The integrator chooses account/team and production hostname before creating hosting resources. Record only public URLs and reproducible commands in Git. Set public backend variables in the hosting environment when the adapter is introduced, redeploy after changes, and verify the resulting deployment rather than treating a successful local build as production evidence.

## Unresolved decisions

Integrator to reconcile section 02's final environment key names and anonymous-auth behavior; section 03's ownership handoff for page/styles; section 05's art manifest; and the hosting project, public hostname, preview access policy, and deployment evidence location. No secret values or personal project/account identifiers belong in this spec.
