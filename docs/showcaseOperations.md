# Showcase operations

The independent hosts are apps/wedding-demo-botanico, apps/wedding-demo-cartas and apps/wedding-demo-exclusivo. Their visual packages are packages/templates/cinema-botanico, packages/templates/cartas-do-nosso-sim and packages/templates/rota-do-sim. The fixture consumes the Botanical public entrypoint. Each host must be built and deployed separately.

| Host | Database site | Production Worker | Development Worker | Local port |
| --- | --- | --- | --- | --- |
| Cinema Botânico | demo-wedding | demo | demo-dev | 4321 |
| Cartas do Nosso Sim | demo-wedding-cartas | demo-cartas | demo-cartas-dev | 4322 |
| Rota do Sim (Exclusive example) | none yet (in-browser preview) | demo-exclusivo | demo-exclusivo-dev (prepared, not deployed) | 4325 |

The production Worker of Rota do Sim was first deployed by hand on 2026-12-18 at https://demo-exclusivo.entrelacosbr.site/. The owner chose production only, so the development landing links to a host that does not exist. With no tenant yet, its RSVP, gifts and mural run as an in-browser preview that sends nothing. The steps to provision the tenant are in apps/wedding-demo-exclusivo/README.md.

The existing Botanical Worker and site identity are preserved. Public Worker origins follow the existing entrelacos.workers.dev convention; a prepared name is not proof that deployment succeeded.

## Reproducible public builds

Run from the repository root with an explicit app and environment:

```sh
bun scripts/buildShowcase.ts botanical development
bun scripts/buildShowcase.ts letters development
bun scripts/buildShowcase.ts exclusive development
bun scripts/buildShowcase.ts landing development
```

Replace `development` with `production` only for a production build. The checked-in public environment map overrides inherited public values and rejects unknown targets. It binds each artifact to its API, site, Dashboard and public origins. Each production showcase build sets `PUBLIC_LIVE_DEMO_SITE_ID` to its own tenant only: `demo-wedding` for Botanical and `demo-wedding-cartas` for Letters. Development retains sandbox behavior and the landing never receives a live opt-in. The public value must match a backend entry in `PAGARME_LIVE_DEMO_SITE_ID`. This does not change receiving eligibility, financial consent, backend live-site policy, quote or checkout guards.

Cloudflare Builds must use the repository root, not the removed `apps/wedding-demo` directory. A build that bypasses `scripts/buildShowcase.ts` (for example `bun run build` inside an app) does not receive the checked-in public values, including the Pagar.me key. For Botanical, use `bun scripts/buildShowcase.ts botanical production` (or `development`) as the build command and `bunx wrangler deploy --config apps/wedding-demo-botanico/wrangler.jsonc --keep-vars` (append `--env dev` for development) as the deploy command. Build-system credentials belong in the service configuration, never in source. Confirm branch and service identity before updating a build trigger.

The requested rename to `demo-botanico` / `demo-botanico-dev` is not yet applied. Preserve the existing URLs until the new origins, tenant admission, build integration and compatibility links are verified together. An authenticated manual publish does not establish permission to edit Workers Builds; the latter currently returns HTTP 403 for the designated profile.

## Payment configuration

Guests pay through Pagar.me with a transparent checkout: the card is tokenized in the browser and Pix shows its QR code in the site's own modal. Each showcase build needs:

| Variable | Local | Development | Production |
| --- | --- | --- | --- |
| `PUBLIC_PAGARME_PUBLIC_KEY` | `pk_test_…` in `.env` | `pk_test_…`, set by `scripts/showcaseBuildEnvironment.ts` | live `pk_…`, set by `scripts/showcaseBuildEnvironment.ts` |
| `PUBLIC_GIFT_PAYMENTS_ENABLED` | unset (on) | unset (on) | unset (on); `false` pauses the public checkout and the receiving area |

The admin also reads the API `mode` (receiving readiness) and keeps "Recebimentos" and the setup steps closed while it is `disabled`, so production can keep the flag on before accreditation.

The public key belongs to the Entrelaços account, is the same for every couple site and can only tokenize cards. Each site origin (`*.entrelacosbr.site`, `localhost` for tests) may need to be allowed in the Pagar.me dashboard. The public key is a publishable key that reaches the browser bundle anyway, so it is checked in with the other `PUBLIC_` values in `scripts/showcaseBuildEnvironment.ts`: `bun scripts/buildShowcase.ts botanical|letters <environment>` sets it and overrides any inherited or dashboard value, so Cloudflare Builds need no variable for it. Only Botanical and Letters bundle the card checkout; the landing receives an empty value. Local `astro dev` still reads it from `.env` (empty by default). Secret keys (`sk_…`) are never committed: `PAGARME_SECRET_KEY` stays a Worker secret, and a test fails if any value in the map starts with `sk_`. Rotating the public key is a code change to that file.

The API side uses `PAGARME_MODE` (`disabled`, `test` or `live`), `PAGARME_SECRET_KEY`, `PAGARME_PLATFORM_RECIPIENT_ID`, `PAGARME_WEBHOOK_BASIC_USER`, `PAGARME_WEBHOOK_BASIC_PASSWORD`, `PAGARME_BACKGROUND_PROCESSING` and `PAGARME_LIVE_DEMO_SITE_ID` (`demo-wedding` in production once the demo is reconfigured; empty elsewhere). Keep production on `disabled` until accreditation is done and release is approved. Setup, webhook and sandbox steps are in [Pagar.me operation](pagarmeOperation.md); the price formula, 1–6x installments, split and withdrawal fee are in [gift pricing](giftPricingPanel.md).

The couple's identity is verified through a Pagar.me KYC link generated from the panel. A showcase site never inherits another site's recipient or verification.

## Controlled data population

The explicitly invoked API script adds illustrative, persistent records. It verifies database identity and the existing demo-wedding identity, uses one transaction and lock, preserves previous operational rows, copies only active, non-revoked management memberships to Letters and registers that site's exact origins. It never creates user accounts, changes authentication credentials, sends invitations, resets datasets, copies guest data across environments, or changes receiving configuration.

From the repository root, using the existing development .env files:

```sh
ENTRELACOS_DATABASE_TARGET=development \
ENTRELACOS_SHOWCASE_CONFIRM='POPULATE development EntreLacos showcases' \
bun run --cwd apps/api showcase:populate
```

Production requires independently supplied production DATABASE_URL, API/media configuration and APP_ENV=production, plus ENTRELACOS_DATABASE_TARGET=production, ENTRELACOS_SHOWCASE_CONFIRM='POPULATE production EntreLacos showcases' and ENTRELACOS_PRODUCTION_SHOWCASE_AUTHORIZED='POPULATE production showcases'. The script refuses a mismatched application environment, real customer site, unrelated showcase identity or conflicting origin. Select and verify production configuration privately; never print credentials or assume development env files contain it.

The deterministic showcase-v1 IDs provide additive idempotency. Dashboard edits to existing example records are preserved. No DELETE statement exists. Sample RSVP confirmations create audit history. Synthetic reserved telephone numbers and explicit example authors prevent impersonating actual invited people. Gift values are illustrative contributions, not retail quotes or promises to deliver physical goods.

Gift photographs are downloaded from the source pages listed in apps/api/src/showcaseData.ts, decoded through the existing image boundary and published immutably to the configured R2 environment. Stored assets include verified dimensions, bytes and object metadata. Image source credits and the current Unsplash license are recorded in docs/showcaseGiftMedia.md.

## Receiving and public verification

Financial accounts, consent, credentials and verification evidence are never cloned. A persisted gift catalog does not grant payment eligibility. The two designated showcases have an explicit server-authorized demonstration catalog when receiving is unavailable. Admission requires the exact site ID, matching repository slug, isDemo=true, the environment-specific public URL above, and an explicitly selected development or production environment. No client flag, arbitrary is_demo row or other tenant receives this exception.

The public catalog page uses mode="demonstration" and returns published items, nominal example prices and finalized same-site images. The UI clearly labels the demonstration and offers no contribution action or payment-method promise. When normal readiness and live-site policy permit the existing Botanical catalog, its sandbox/live behavior remains unchanged.

For active authorized catalog managers, the receiving/readiness response can include a separate, same-site catalogAccess={siteId, mode:"demonstration"} grant. Financial readiness itself is unchanged. The Dashboard uses this grant to open the existing gift editor; catalog mutations retain capability checks, site locks, lifecycle/term checks, media validation and tenant scoping. Photo upload/finalization retains the existing authorization and immutable storage contracts.

Quotes, checkout, financial setup, withdrawal and receiving evidence never consume the demonstration grant. Published gift lookup for quote creation remains strictly readiness-gated, and checkout revalidates the site's own receiving context. Do not copy the Botanical live opt-in to Letters or alter receiving setup to display gifts.

Release requires the API and all clients that parse the changed public contract, including the Dashboard, both demos and fixture. Publish updated clients before the API when staging compatibility matters: new clients accept the old API; old clients reject the new demonstration mode safely. An old cached Dashboard can require a refresh after the API starts returning the optional grant. API rollback restores the previous not-ready catalog block, with no database migration or financial rollback.

Check the public mural and gift endpoints with the exact registered Origin, and use existing authenticated Dashboard contracts to confirm site visibility, management roles, guest reports and catalog ownership. Inspect payment readiness without executing a real payment or withdrawal. HTTP success and static builds do not establish visual or transactional acceptance.

## Listening

Template ownership and demo dataset ownership are independent. Separate visual packages avoid theme switches in Botanical; feature and API authority remains shared. The additive script was chosen instead of the existing reset procedure so real rows, accounts and previous payment activity survive. Catalog demonstration and financial readiness now have separate contracts. Normal financial readiness remains a payment dependency to verify independently, never an inferred consequence of seeding catalog rows.

## Editorial seed content

`apps/api/src/showcaseData.ts` contains the revised illustrative messages and gift descriptions. Changing this source does not rewrite persisted mural posts or gifts in an existing environment. Do not reset a showcase or rerun broad population merely to refresh copy. Existing real messages and financial records must remain intact; a live copy refresh requires a separately scoped update to the identified illustrative records.
