# `@entrelacos/wedding-demo-exclusivo`

Marina and Caio's illustrative **Rota do Sim** showcase: the example of the Site
Exclusivo plan, for a wedding in another city or country. It consumes only
`@entrelacos/template-rota-do-sim/v1`, ui, contracts and wedding-features. The
couple, the venue and the hotel code are fictional; facts about real places were
checked on 2026-12-17 and their sources are named on the page.

| Page | Content |
| --- | --- |
| `/` | Full-photo cover with a boarding pass, postcard invitation, weekend itinerary with an `.ics` download, venue map, guide teaser, RSVP, gifts, mural |
| `/guia/` | Guest travel guide: live clocks, airport and transfers, where to stay, a documents checklist saved in the browser, climate and packing, outings |

## Run

```sh
bun run dev:exclusive                         # this demo on :4325 and the landing on :4323, linked
bun run --cwd apps/wedding-demo-exclusivo dev # this demo alone on :4325
bun scripts/buildShowcase.ts exclusive development
```

## Guest features without a tenant

The showcase has no database site yet. While `PUBLIC_SITE_ID` is empty, RSVP,
gifts and mural use `src/preview/previewApi.ts`: an in-browser stand-in for the
public API that answers the same routes with contract-valid shapes. Any valid
phone with any six-digit PIN opens an example invitation; answers and messages stay
in the tab's `sessionStorage`; gifts are a demonstration catalog without
checkout. Nothing leaves the browser; the footer says the couple is fictional.

To make the features real, provision the tenant and rebuild:

1. Create the site `demo-wedding-exclusivo` (isDemo) in each environment and
   register the exact origins `https://demo-exclusivo-dev.entrelacosbr.site` and
   `https://demo-exclusivo.entrelacosbr.site`.
2. Set `PUBLIC_SITE_ID` for `exclusive` in `scripts/showcaseBuildEnvironment.ts`
   (and the live opt-in rule, if the gifts should accept payments).
3. Create the static Workers `demo-exclusivo` and `demo-exclusivo-dev` from
   `wrangler.jsonc` and their custom domains. Build command:
   `bun scripts/buildShowcase.ts exclusive production` (or `development`);
   deploy command:
   `bunx wrangler deploy --config apps/wedding-demo-exclusivo/wrangler.jsonc --keep-vars`
   (append `--env dev` for development).

Only the production Worker and its domain exist (first deployed by hand on
2026-12-18). The tenant and the development Worker do not.

## Media

Photos are copies of the approved fictional Marina & Caio set
(`docs/block6MediaRegister.md`). Everything else (stamps, route map, board,
icons) is drawn in code by the template.
