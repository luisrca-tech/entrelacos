# `@entrelacos/wedding-luis-e-isabelly`

Luis Gustavo and Isabelly's wedding site (23 January 2027), built on `@entrelacos/template-cartas-do-nosso-sim/v1` with a sage-green and white palette taken from the printed invitation. Couple content lives in `src/siteContent.ts`; photos and the monogram live in `public/`.

| Item | Value |
| --- | --- |
| Panel site | slug `isabelly-e-luis` (fixed at creation), production only |
| Worker | `luis-e-isabelly` |
| Public URL | https://luis-e-isabelly.entrelacosbr.site/ |

```sh
bun run --cwd apps/wedding-luis-e-isabelly dev --port 4324   # local preview
bun scripts/buildClientSite.ts luis-e-isabelly production     # production build
bunx wrangler deploy --config apps/wedding-luis-e-isabelly/wrangler.jsonc
```

The site is linked to its production record (public URL and trusted origin) with `bun run --filter=@entrelacos/api site:link`; see `.claude/skills/new-client-site/SKILL.md`.

## Listening

The Letters `ScheduleSection` requires at least two events. This wedding has a single civil reception, so `WeddingDetails.astro` renders date, time, venue and attire with the template tokens instead of inventing a second event. The venue has no confirmed address yet, so no map section is rendered. The palette overrides only the template's CSS variables in `src/styles/tailwind.css`; the template package is unchanged.
