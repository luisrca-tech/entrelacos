# `@entrelacos/wedding-luis-e-isabelly`

Luis Gustavo and Isabelly's wedding site (23 January 2027), built on `@entrelacos/template-cartas-do-nosso-sim/v1` with a sage-green and white palette taken from the printed invitation. Couple content lives in `src/siteContent.ts`; photos and the monogram live in `public/`.

| Item | Value |
| --- | --- |
| Panel site | "Luis Gustavo & Isabelly", slug `isabelly-e-luis` (fixed at creation), production only |
| Worker | `luis-e-isabelly` |
| Public URL | https://luis-e-isabelly.entrelacosbr.site/ |
| Deploy | Cloudflare Workers Builds, on every push to `main` |

```sh
bun run --cwd apps/weddings/luis-e-isabelly dev --port 4324   # local preview
bun scripts/buildClientSite.ts luis-e-isabelly production     # production build (Workers Builds runs the same)
```

The site is linked to its production record (public URL and trusted origin) with `bun run --filter=@entrelacos/api site:link`; see `.claude/skills/new-client-site/SKILL.md`.

## Listening

The page mirrors the Letters demo: letter, schedule (one civil reception), the venue with its map, RSVP, gifts and mural. The venue address comes from reverse geocoding the couple's map pin, because the street has no name in map data. The map and directions use the exact coordinates. Gifts and the mural stay hidden until the couple finishes receiving setup and publishes a gift, or enables the mural. The cover badge uses the monogram from the printed invitation, recolored to the palette. The palette overrides only the template's CSS variables in `src/styles/tailwind.css`.
