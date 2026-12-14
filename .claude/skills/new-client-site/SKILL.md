---
name: new-client-site
description: Create, deploy and link a new couple's wedding site from an existing template (Letters or Botanical) for a wedding already created in the panel. Use when the user hands over a couple's context (names, date, times, venue, dress code, colors, invitation, photos) and asks for their site.
---

# New client site

Turns a couple's context into `apps/wedding-<slug>`, publishes it at `https://<slug>.entrelacosbr.site` and links it to the wedding the operator already created in the panel. First run: Luis Gustavo & Isabelly (`apps/wedding-luis-e-isabelly`, Letters, December 2026). The client site is not built by Cloudflare Workers Builds: redeploy it by hand after every merge that touches it or its template.

## Inputs to collect

Ask only for what is missing and blocking:

- Couple names **and their display order** (the order on the printed invitation may not be the one they want).
- Date, every event with its time, venue name and **full address** (without an address, render no map section).
- Dress code, palette (usually from the invitation), the invitation PDF and the photos.
- Template: `letters` (Cartas do Nosso Sim) or `botanical` (Cinema Botânico).
- URL slug, usually `<first-name>-e-<first-name>` in the display order. It may differ from the panel slug.

Never invent a story, events, addresses or facts. Use the invitation's own text (verse, invitation line) for the letter.

## 1. Read the production record (read only)

```sh
cd apps/api && railway run -e production -s @entrelacos/api bun <scratchpad>/readSites.ts
```

The script selects `id, repository_slug, is_demo, public_url, lifecycle` and `site_origin` rows from `site`. Record the site **id** (UUID) and **repository_slug**. The panel slug cannot be edited after creation (the site update API has no such field), so `panelSlug` is stored separately in the registry.

## 2. Register and scaffold

1. Add the entry to `scripts/clientSiteBuildEnvironment.ts` (`directory`, `template`, `panelSlug`, `siteIds.production`). Tests in `scripts/clientSiteBuildEnvironment.test.ts` check the shape and that the app exists.
2. Copy the host config from the matching demo (`apps/wedding-demo-cartas` or `apps/wedding-demo-botanico`): `astro.config.mjs`, `tsconfig.json`, `src/env.d.ts`, `src/localPublicEnv.ts` (set the site ID), `src/styles/tailwind.css`, and `package.json` renamed to `@entrelacos/wedding-<slug>`. Do not copy `DemoSwitch`, `demo={true}` or `liveDemoSiteId`.
3. Write `src/siteContent.ts` (site, SEO with `noindex, nofollow`, navigation, footer, letter/home content), `src/pages/index.astro` and `src/components/GuestFeatures.astro` (GuestAccess, GiftSection + GiftRegistry **without** `demo`, MessageMural).
4. Write `wrangler.jsonc`: `name: <slug>`, `workers_dev: false`, one custom-domain route `<slug>.entrelacosbr.site`.
5. Add `README.md` and `.env.example`, then run `bun install` (updates `bun.lock`; `bun run check:workspaces` must pass).

### Template notes (Letters)

- Mirror the demo's structure: `LetterComposition`, then the `.letter-event` wrapper with `ScheduleSection` (one event or more) and a venue `<section>` (h2 + one `VenueSection` per venue, in a two-column grid when there are two), then `GuestFeatures`.
- A venue needs a name, an address, a map embed and directions. With only a Google Maps pin, use its coordinates (`maps.google.com/maps?q=<lat>,<lng>&z=16&output=embed`, `dir/?api=1&destination=<lat>,<lng>`), reverse geocode the address with OpenStreetMap and tell the operator it is approximate.
- `monogramImage` shows the couple's monogram from the invitation in the cover badge. Recolor it to the palette's olive on a transparent background (sharp raw pixels: alpha from the distance to the paper color), trim it and also use it as the favicon.
- Wrap the mural in `<section id="mural" hidden data-mural-section>` and pass `hiddenUntilEnabled`. It appears, already working, once the couple enables it in the panel, and the layout hides the `#mural` links while it is hidden. Gifts behave the same way: they appear once receiving is ready and a gift is published.
- The layout gives the `demo-reply` card no bottom margin, because the demo's gift section follows it. Client sites add it in `tailwind.css`, so the card never touches the mural divider or the footer.
- Accepts 2–3 photos. The cover crops to 4:5 on mobile and 5:4 at ≥1280px, centered. Pre-crop each photo to a square centered on the couple, with the faces in the upper third and a little sky above.
- The `@entrelacos/template-*/v1` entry exports `.astro` files that Vitest cannot parse. Tests import the validators from the template's `src/content.ts` and `src/letterContent.ts`.
- The palette changes only the CSS variables, in the host `tailwind.css` under `:root[data-wedding-theme="letters"]`. Check text contrast against ivory and paper (≥4.5:1; ≥3:1 for input borders). Light sage or gold from an invitation is decorative only.

## 3. Photos

Use sharp from `apps/api` (`node --input-type=module -e ...`). Apply EXIF rotate, then extract a square crop centered on the couple (overlay a coordinate grid to find it; sharp resizes before it composites, so do it in two steps). Add a light `sharpen` and save as WebP q≈86 at native size. Skip `median`, which makes hair look painted. Also make a 1200×630 `social.jpg` (`fit: cover, position: attention`). WhatsApp photos around 1300×2000 need no upscaling. Name the files `<names>-<subject>.webp`.

## 4. Verify locally

```sh
bunx vitest run apps/wedding-<slug> scripts apps/api/scripts
bun scripts/buildClientSite.ts <slug> production
bun run --cwd apps/wedding-<slug> typecheck
bunx biome check apps/wedding-<slug> scripts
```

For visuals, serve `dist/` (`python3 -m http.server`) and capture desktop 1440 and mobile 390 with Playwright. **Scroll the whole page before the full-page capture**, because the letter and RSVP reveal on scroll. Locally, the API rejects `localhost`, so the gift and mural errors there are expected.

## 5. Deploy (outward-facing, needs the operator's go-ahead)

The Worker lives in the **EntreLaços** Cloudflare account `3086b81259d579221678570ffa156ebc`, the one with the `entrelacosbr.site` zone. Ignore stale `wrangler-account.json` caches. If `wrangler whoami` shows another account, ask for an API token (Workers Scripts edit, Workers Routes edit, zone read) through a secret request, then:

```sh
CLOUDFLARE_API_TOKEN="$(cat <secret-file>)" CLOUDFLARE_ACCOUNT_ID=3086b81259d579221678570ffa156ebc \
  bunx wrangler deploy --config apps/wedding-<slug>/wrangler.jsonc
```

## 6. Link to the production wedding

This sets `public_url` and adds the exact origin to `site_origin`. It is idempotent, keeps origins added by hand and refuses demos, a slug mismatch or a different existing URL:

```sh
cd apps/api && ENTRELACOS_DATABASE_TARGET=production ENTRELACOS_SITE_ID=<uuid> \
  ENTRELACOS_SITE_SLUG=<panelSlug> ENTRELACOS_SITE_PUBLIC_URL=https://<slug>.entrelacosbr.site/ \
  ENTRELACOS_SITE_LINK_CONFIRM='LINK production <panelSlug>' \
  railway run -e production -s @entrelacos/api bun run site:link
```

The operator can make the same change by hand in the panel's site settings.

## 7. Smoke test

```sh
curl -s -o /dev/null -w "%{http_code}\n" https://<slug>.entrelacosbr.site/
curl -s -D - -o /dev/null -H "Origin: https://<slug>.entrelacosbr.site" \
  https://api.entrelacosbr.site/v1/public/sites/<uuid>/mural | grep -i access-control-allow-origin
```

Before receiving is ready, `/gifts` returns `409 RECEIVING_NOT_READY`. The gift section then stays hidden, with no toast, until receiving is ready and at least one gift is published, and opens automatically after that.

## 8. Ship

Branch `feat/site-<slug>`, open a PR to `main`, merge, then open a PR from `main` to `development` and merge it. Mention these follow-ups to the operator: the site is still `DRAFT` (review/activation lives in the panel), the mural is off until enabled, and add the origin in Pagar.me if card checkout requires it.
