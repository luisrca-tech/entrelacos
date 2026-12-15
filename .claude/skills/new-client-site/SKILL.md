---
name: new-client-site
description: Create, deploy, link and verify a new couple's wedding site from an existing template (Letters or Botanical) for a wedding already created in the panel. Use when the user hands over a couple's context (names, date, times, venue, dress code, colors, invitation, photos) and asks for their site, or asks to adjust or re-verify an existing client site.
---

# New client site

Turns a couple's context into `apps/weddings/<slug>`, publishes it at `https://<slug>.entrelacosbr.site`, links it to the wedding the operator created in the panel, and proves that the site and the API work together. Reference run: Luis Gustavo & Isabelly (`apps/weddings/luis-e-isabelly`, Letters, December 2026), PRs #139 and #141.

Each client Worker is connected to GitHub through Cloudflare Workers Builds (step 8). After that, every push to `main` rebuilds and deploys it, including template changes, like the demos. Only the first deploy is manual.

## Quality bar

The operator's feedback on the first run, turned into rules. Check every item before showing the site.

**Fidelity to the chosen template**
- The demo of the template (`apps/wedding-demo-cartas`, `apps/wedding-demo-botanico`) is the visual spec. Copy its section order, wrappers, headings and components, and swap only the content and palette. Do not invent a "simpler" custom section when a template component exists. If a template rule blocks real content (the Letters schedule used to require two events), relax the rule in the template with a test instead of working around it in the host.
- Fix template-level problems in the template, so the demo improves too: missing motion, clipped text. Verify the demo after the change.
- Paired blocks must stay balanced with the couple's real content, not the demo's. A shorter letter must not leave the story photo taller than the letter card: Letters stretches the photo to the card's height on desktop. Re-check such pairs whenever the copy length differs from the demo.
- Compare the client page with the demo side by side (step 6) and look for spacing that depended on a section hidden on the client site. Example: the Letters reply card had no bottom margin because the demo's gift section followed it.

**Use the materials the couple provided**
- The invitation is the brand source. Take the palette, the verse and invitation lines, the event naming ("Recepção 12:00") and above all the **monogram** from it. The monogram goes in the cover badge (`monogramImage`) and the favicon, never text initials when artwork exists.
- **Colors and typography come from the couple's context**, not from the template defaults and not from a "safe" approximation. Sources, in order: the invitation or save-the-date, colors the couple named ("verde e branco"), the photos' mood. Sample hex values from the artwork, map each to a role (names, monogram, frames, accents, small text, buttons) and keep the invitation's own hue wherever contrast allows; darken only where it is needed for small text. Identify the invitation's typefaces (display face for the names, text face) and pick the closest open font. Before shipping, put the hero next to the invitation and ask: would the couple recognize their invitation? Report any color or font that still differs and why.
- Names in the order the couple asks for, everywhere (title, letter signature, SEO, alt text, footer, monogram badge). Confirm the order: it may differ from the invitation.
- A map pin or venue link is the venue source. Use the exact coordinates for the map and directions.

**Photos**
- Check the resolution first. WhatsApp images around 1300×2000 are enough; do not upscale. Only enhance what is actually degraded.
- Frame for the template's crops, not the original. Letters crops the cover 4:5 on mobile and 5:4 on wide screens, centered. Pre-crop a square centered on the couple, with the faces in the upper third and some sky or context above. Check both the mobile and the desktop captures.
- Photo pairs (an older photo and a recent one of the same pose, "then and now"): use `photoComparisons` in the letter content, which turns the cover and/or story photo into a `BeforeAfterSlider`. Use the highest-resolution originals. Crop both photos of a pair to the same square with the faces at the same point and size (measure the face midpoint and head width on each original with a coordinate grid, scale the crop boxes by the head-width ratio, and check a 50/50 blend). Keep the faces near the vertical middle, since the slot crops the square to 4:5, 5:4 or 4:3, and keep the knob off them with `knobTop`. Test the drag on desktop and touch, and that a vertical swipe over the slider still scrolls the page.
- Light sharpening only. Do not use median or other denoise filters, which make hair look painted.

**Copy and sections**
- Never invent story, events, addresses or facts. Use the couple's and the invitation's words. Mark anything approximate (a reverse-geocoded address) and ask the operator to confirm it.
- Every section has one purpose. Do not repeat the same information in an eyebrow, heading and description.
- Guest features follow the product rules: RSVP is always visible. Gifts stay hidden until receiving is ready and a gift is published. The mural stays hidden until the couple enables it. When a section is hidden, its navigation and footer links are hidden too. No error toast or "paused" state may be shown while a section is hidden.

**Motion and rendering**
- The cover must animate in (staggered intro), like the demo.
- Check large display type for clipped descenders (g, j, p, q, y) after animations end. Couple names differ from demo names.

## Inputs to collect

Ask only for what is missing and blocking:

- Couple names **and display order**; the URL slug (`<name>-e-<name>` in that order).
- Date, every event with its time, venue name, address or map pin.
- Dress code, the invitation (PDF or image), photos, template (`letters` or `botanical`).

## 1. Read the production record (read only)

Run a small `pg` script with `railway run -e production -s @entrelacos/api bun <script>` from `apps/api`. It selects `id, repository_slug, is_demo, public_url, lifecycle, mural_enabled` and the `site_origin` rows. Record the site **id** (UUID) and the **repository_slug** (the panel slug). The panel slug cannot be edited after creation, so the registry stores it separately as `panelSlug`. Also check `display_name`, `partner_one_name` and `partner_two_name` against the couple's chosen order and full names. The panel shows them, and the operator may have typed them in another order. Fix them with the site update service (`updateSite` from `apps/api/src/sites.ts`, fields `displayName` and `coupleNames`): read first, then apply, after the operator confirms.

## 2. Register and scaffold

1. Add the entry to `scripts/clientSiteBuildEnvironment.ts` (`directory: "weddings/<slug>"`, `template`, `panelSlug`, `siteIds.production`). Client sites live in `apps/weddings/<slug>` (a root workspace glob); demos stay in `apps/wedding-demo-*`. One folder deeper than the demos, so relative paths (`@source` in `tailwind.css`, template imports in tests) need one more `../`.
2. Copy the host config from the matching demo: `astro.config.mjs`, `tsconfig.json`, `src/env.d.ts`, `src/localPublicEnv.ts` (set the site ID), `src/styles/tailwind.css`, and `package.json` renamed to `@entrelacos/wedding-<slug>`. Do not copy `DemoSwitch`, `demo={true}` or `liveDemoSiteId`.
3. Write `src/siteContent.ts` (site, SEO with `noindex, nofollow`, navigation, footer, letter, schedule, venue), `src/pages/index.astro` and `src/components/GuestFeatures.astro`.
4. Write `wrangler.jsonc`: `name: <slug>`, `workers_dev: false`, one custom-domain route `<slug>.entrelacosbr.site`.
5. Add `README.md` and `.env.example`, run `bun install`; `bun run check:workspaces` must pass.

### Letters structure (mirror `apps/wedding-demo-cartas`)

- `LetterComposition`, with `monogramImage` from the invitation.
- The `.letter-event` wrapper:
  - `ScheduleSection` (one event or more, attire under `guidance`);
  - the venue `<section>` with an h2. Two venues go in a two-column grid with one `VenueSection` each. A single venue uses heading left and card right, like the schedule, so the map keeps the demo's proportions.
- `GuestFeatures`:
  - the `demo-reply` RSVP section;
  - `GiftSection` with `GiftRegistry`, without `demo`;
  - `<section id="mural" hidden data-mural-section>` with `<MessageMural hiddenUntilEnabled>`.
- In the host `tailwind.css`:
  - the palette, as CSS variables only, under `:root[data-wedding-theme="letters"]`. Check text contrast ≥4.5:1 on ivory and paper, and ≥3:1 for input borders; do not stop at a "darker version" of the invitation color: use the invitation's own hue for the names (`h1`, large text needs only ≥3:1), the monogram and the frames, and keep the darker shade for small text and buttons. Sample the colors from the invitation image instead of guessing;
  - the typography: match the invitation's display face for the names and headings (for a light, high-contrast serif, self-host Cormorant Garamond under `public/fonts` with its OFL and override `.font-template-serif`); body text keeps the template's sans serif. Compare the hero side by side with the invitation;
  - a bottom margin for `.demo-reply`.
- **Venue with only a map pin:**
  - map embed: `maps.google.com/maps?q=<lat>,<lng>&z=16&output=embed`;
  - directions: `google.com/maps/dir/?api=1&destination=<lat>,<lng>`;
  - "Abrir no mapa": the couple's own link;
  - address: reverse geocoded with OpenStreetMap Nominatim (coordinates only, generic User-Agent), flagged as approximate.
- The `v1` entry exports `.astro` files that Vitest cannot parse, so app tests import validators from the template's `src/content.ts` and `src/letterContent.ts`.

## 3. Assets

Use sharp from `apps/api` (`node --input-type=module -e ...`; sharp resizes before it composites, so overlay grids in two steps).

- **Photos:**
  - EXIF rotate;
  - overlay a coordinate grid to locate the couple;
  - square crop as in the quality bar;
  - `sharpen({ sigma: 0.7, m1: 0.4, m2: 1.2 })`;
  - WebP q≈86 at native size;
  - a 1200×630 `social.jpg`, cropped by hand from the source photo: WhatsApp
    and other chats show a centered square of it, so put the faces in the
    middle third horizontally and vertically, with the whole head and some
    sky above it. Check the centered 630×630 crop before shipping. When you
    replace a published image, give it a new file name so chat caches fetch it
    again.
- **Monogram:**
  - extract the invitation's embedded image with PyMuPDF (`fitz`), or rasterize the page, and crop the monogram region with margin. Check the whole glyph is inside, including the swashes;
  - build alpha from the distance to the paper color and fill with the monogram's own color sampled from the invitation;
  - dilate the alpha by about 2px so hairlines survive at 40–64px;
  - trim, pad by 8px, PNG. Use it as `monogramImage` and as the favicon.

## 4. Verify locally

```sh
bunx vitest run apps/weddings/<slug> packages/templates packages/wedding-features scripts apps/api/scripts
bun scripts/buildClientSite.ts <slug> production
bun run --cwd apps/weddings/<slug> typecheck
bunx biome check apps/weddings/<slug> scripts
```

If the template changed, also build and typecheck its demo (`bun scripts/buildShowcase.ts letters production`, `bun run --cwd apps/wedding-demo-cartas typecheck`).

## 5. Visual check

1. Serve `dist/` (`python3 -m http.server <port>`, started with `setsid`; a broad `pkill -f http.server` can kill your own shell).
2. Capture desktop 1440 and mobile 390 full pages with Playwright. **Scroll the whole page first**, because sections reveal on scroll.
3. Capture the cover intro at about 150, 500 and 1500 ms on both the client site and the demo.
4. Capture the demo's equivalent sections for comparison.
5. Check against the quality bar.

Locally the API rejects `localhost`, so gift and mural errors there are expected.

## 6. Council review

Run the `council` skill in `lite` mode:
- seat A (correctness, Opus);
- seat V (visual, Opus), with the screenshots, the demo reference, the invitation assets and the operator's requests as a checklist.

Fix blockers and shoulds, decline template-wide nits that also exist in the demo as follow-ups, and repeat until both approve.

## 7. Ship the code

Branch `feat/site-<slug>` (or `fix/<slug>-feedback`). Open a PR to `main` with the council table and wait for `quality`. Merge, then open a PR `main` → `development` and merge it. The repo uses merge commits.

## 8. Deploy

The Worker lives in the **EntreLaços** Cloudflare account `3086b81259d579221678570ffa156ebc` (zone `entrelacosbr.site`); ignore stale `wrangler-account.json` caches. If `wrangler whoami` shows another account, ask for an API token through a secret request (Workers Scripts edit, Workers Routes edit, zone read, Workers Builds edit).

**First deploy (manual, creates the Worker and its custom domain):**

```sh
CLOUDFLARE_API_TOKEN="$(cat <secret-file>)" CLOUDFLARE_ACCOUNT_ID=3086b81259d579221678570ffa156ebc \
  bunx wrangler deploy --config apps/weddings/<slug>/wrangler.jsonc
```

**Connect to GitHub (Workers Builds), after the site is merged to `main`.** The build command needs `apps/weddings/<slug>` to exist on `main`.

1. Read the demo's trigger to reuse its repository connection and build token:
   - `GET /accounts/<account>/workers/services/demo-cartas` → `default_environment.script.tag`;
   - `GET /accounts/<account>/builds/workers/<tag>/triggers` → `repo_connection.repo_connection_uuid` (`entrelacos` on GitHub) and `build_token_uuid`.
2. Get the client Worker's tag the same way: `GET /accounts/<account>/workers/services/<slug>`.
3. Create the trigger, with `POST /accounts/<account>/builds/triggers` and this body:

   ```json
   {
     "external_script_id": "<client tag>",
     "repo_connection_uuid": "<from the demo>",
     "build_token_uuid": "<from the demo>",
     "trigger_name": "<slug> production",
     "build_command": "bun scripts/buildClientSite.ts <slug> production",
     "deploy_command": "node apps/weddings/<slug>/node_modules/wrangler/bin/wrangler.js deploy --config apps/weddings/<slug>/wrangler.jsonc",
     "root_directory": "/",
     "branch_includes": ["main"],
     "branch_excludes": [],
     "path_includes": ["*"],
     "path_excludes": [],
     "build_caching_enabled": false
   }
   ```

   `path_includes: ["*"]` also rebuilds the site when the template changes.
4. Prove it: run `POST /accounts/<account>/builds/triggers/<trigger_uuid>/builds` with `{"branch":"main"}`, then poll `GET /accounts/<account>/builds/builds/<build_uuid>` until `status` is `stopped` and `build_outcome` is `success`. The build can wait in the queue behind PR builds for several minutes.

## 9. Link to the production wedding

This sets `public_url` and adds the exact origin to `site_origin`. It is idempotent, keeps origins added by hand and refuses demos, a slug mismatch or a different existing URL:

```sh
cd apps/api && ENTRELACOS_DATABASE_TARGET=production ENTRELACOS_SITE_ID=<uuid> \
  ENTRELACOS_SITE_SLUG=<panelSlug> ENTRELACOS_SITE_PUBLIC_URL=https://<slug>.entrelacosbr.site/ \
  ENTRELACOS_SITE_LINK_CONFIRM='LINK production <panelSlug>' \
  railway run -e production -s @entrelacos/api bun run site:link
```

## 10. Integration check (site + API), then reset

This proves the live site and the production API work together, and leaves the wedding exactly as it was. It writes to production, so the operator must ask for it or approve it. Every step runs from `apps/api` with `railway run -e production -s @entrelacos/api` and `ENTRELACOS_DATABASE_TARGET=production ENTRELACOS_SITE_ID=<uuid>`.

1. **Snapshot (read only):** `ENTRELACOS_MURAL_CHECK_STEP=snapshot bun run site:mural-check`. Save the output; it has `updatedAt` and the mural row counts.
2. **Enable:** `ENTRELACOS_MURAL_CHECK_STEP=enable ENTRELACOS_MURAL_CHECK_CONFIRM='MURAL CHECK production <uuid>' bun run site:mural-check`. It refuses if the mural is already on or has messages, and prints `since`.
3. **Post through the real public API, with the site's Origin:**

   ```sh
   curl -s -X POST -H "Origin: https://<slug>.entrelacosbr.site" -H "content-type: application/json" \
     --data '{"requestId":"<uuid v4>","authorName":"Teste Entrelaços","text":"Mensagem de teste da integração do site com a API. Será removida em seguida."}' \
     https://api.entrelacosbr.site/v1/public/sites/<uuid>/mural
   ```

   Expect `201` and `access-control-allow-origin` equal to the site origin.
4. **Capture:** `PLAYWRIGHT_MODULE=<playwright path> node .claude/skills/new-client-site/scripts/captureGuestSections.cjs https://<slug>.entrelacosbr.site <uuid> <outDir>`.
   - The script logs that both sections and their navigation links are visible and saves `gifts-*` and `mural-*` at desktop and mobile widths.
   - The mural comes from the real API. The **gift catalog is the only simulated response.** Receiving readiness comes from a real Pagar.me account, and production runs `PAGARME_MODE=live`, so never fake receiving or financial rows in production. Before receiving is set up, the real `/gifts` answer must be `409 RECEIVING_NOT_READY`.
5. **Reset:** `ENTRELACOS_MURAL_CHECK_STEP=reset ENTRELACOS_MURAL_CHECK_CONFIRM='MURAL CHECK production <uuid>' ENTRELACOS_MURAL_CHECK_SINCE=<since> ENTRELACOS_SITE_UPDATED_AT=<updatedAt from step 1> bun run site:mural-check`. It deletes the mural rows created since `enable`, turns the mural off and restores `updated_at`.
6. **Confirm:**
   - run the snapshot again; it must equal step 1;
   - the public `/mural` must answer `{"enabled":false,...}`;
   - re-run the capture: the mural must be hidden and the "Mural" link gone.

## 11. Hand-off

Send the operator:
- the live URL;
- the section screenshots;
- what was simulated;
- the follow-ups:
  - the site is still `DRAFT` (review and activation live in the panel);
  - the mural is off until they enable it;
  - gifts appear after receiving is set up and a gift is published;
  - confirm any approximate content (address);
  - allow the origin in Pagar.me if card checkout requires it;
  - revoke any deploy token they created.
