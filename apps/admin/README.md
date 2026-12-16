# `@entrelacos/admin`

Central TanStack Start/React panel on Cloudflare Workers. Block 2 provides
controlled login, activation/recovery, an OWNER wedding chooser, a scoped
SITE_ADMIN view, lifecycle and access controls, and administrative site handoff.

Copy `.dev.vars.example` to the ignored `.dev.vars` for local Vite execution.
`API_BASE_URL` selects the fixed backend; `ADMIN_ORIGIN` must exactly match the
browser origin. Both values are server-only. The API must be running with the
same admin origin and a verified database target. No database code runs here.

Tutorial clips come from the production R2 folder by default
(`https://media.entrelacosbr.site/tutorials/v1/`); a non-empty
`VITE_TUTORIAL_VIDEO_BASE_URL` (public) points the build at another folder.
Pages show discreet "▶ Ver como faz · 45 s" links (headers,
receiving setup steps, payment history, gift site visibility) and the "Ajuda"
area (`/sites/:siteId/help`) lists clips by topic, only for clips that resolve
from that folder and the shared catalog in `@entrelacos/ui/tutorial-video`.
Without any published clip, no link renders, the menu has no "Ajuda" item and
the route redirects home. The placement map lives in
`src/components/panelTutorials.ts`.

## Routes and commands

Routes: `/`, `/login`, `/activate`, `/recover`, `/sites/:siteId`, `/handoff`,
and the server-only `/api/$` BFF. Activation/recovery links carry their manual
one-use token in the fragment; successful consumption still requires login.

Use `bun run dev`, `bun run build`, `bun run typecheck`, or `bun run preview`.
`bun run deploy` builds and invokes Wrangler only when publication is explicitly
authorized; provider accounts, domains, and secrets remain external settings.

TanStack Router generates `src/routeTree.gen.ts`. See `docs/block2Panel.md` and
`docs/block2Validation.md` from the repository root for transport and evidence.
