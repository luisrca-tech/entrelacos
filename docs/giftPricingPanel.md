# Gift pricing

## Current policy (Pagar.me, 2026-12, real settlement days)

The guest pays every cost; the couple receives 100% of the gift value they registered. The panel explains this fixed policy instead of asking who pays. `PATCH /v1/sites/:siteId/gift-pricing-settings` only accepts `BUYER_GROSS_UP` and never rewrites old quotes or purchase snapshots.

All numbers come from one table, `GIFT_PLATFORM_TARIFFS` in `packages/contracts/src/giftTariffs.ts`. The API quote, the couple's preview in the panel and the public landing example all call `quoteGiftV2` / `listGiftV2Options` in `packages/contracts/src/giftPricingV2.ts`, so they cannot drift apart. New quotes carry `settlementVersion = "PLATFORM_ACCOUNT_SPLIT_V2"`.

### Formula

The quote is frozen when the guest opens the payment. With `V` = gift value in cents:

- `comm = round(V × 2%)` (`GIFT_COMMISSION_BASIS_POINTS = 200`).
- Fixed fees per transaction: card `99` (gateway 55 + antifraud 44), Pix `PIX_FIXED_CENTS = 55` (still to confirm with Pagar.me whether the gateway fee applies to Pix).
- Card schedule, for a quote priced on São Paulo civil day `D` (`pricedOn`):
  - `anticipatedOn = D + 2 settlement days`;
  - installment `i` is due on `dueOn_i = next settlement day on or after D + 30·i calendar days`;
  - `days_i = max(dueOn_i − anticipatedOn, 30·i − 2)` calendar days. The floor keeps the price at or above the reference schedule, so a calendar error can only overcharge the guest by cents, never short the couple.
- Card in `n` installments: `G = ceil((V + comm + 99) / (1 − CET[n] − Δ))`, where `CET[n]` is the D+2 effective cost for `n` (MDR, automatic anticipation and chargeback guarantee) calibrated on the reference schedule, and `Δ = (1 − MDR[n]) × m × (Σdays_i − Σ(30·i − 2)) / (30·n)` adds only the extra anticipation days (`m` = 2.72% monthly anticipation rate).
- Pix: `G = ceil((V + comm + PIX_FIXED_CENTS) / (1 − Pix MDR))`. No schedule, no change.
- Couple split amount: card `C = ceil(V / (1 − m × Σdays_i / (30·n)))`; Pix `C = V` (Pix is never anticipated).
- Everything is computed in `bigint` with the exact denominator `10000 × 10000 × 30 × n`, so with the reference schedule (`days_i = 30·i − 2`, `Δ = 0`) the closed form equals the 2026-11 policy.
- Rounding guard (`modelCardSettlementNets`): Pagar.me rounds fees per installment, so the closed form can leave the couple 1–2 cents short on 3x–6x. Starting from the closed form, `C` rises cent by cent until the couple nets at least `V` with each installment's anticipation fee rounded up, and then `G` rises until the platform keeps at least `comm` with its MDR and anticipation (taken net of the MDR, as the CET table prices it) rounded half-up per installment, minus the 99 fixed. Both remainder conventions (remainder on the first or on the last installment) are checked because the one Pagar.me uses is unknown. Over every day of 2026–2027 and only options actually offered, the guard adds up to 6 cents to `C` (R$ 25.92 in 6x) and up to 0.16% to `G` over the closed form; against the previous price (`pagarme-proposal-2026-11`), real days plus the guard raise `G` by up to 0.54% (R$ 9.38 in 1x priced on 2026-12-01: 1113 → 1119). Legacy snapshots (`pagarme-proposal-2026-11`) are re-read with the closed form only.
- Platform anticipation base (decision to confirm with the fee measurement of #124): the model charges the platform's anticipation on the MDR-net base (`G − MDR`), as the CET table does (1x: 264 + 272 × 28/30 × (1 − 0.0264) = 511.2 ≈ 511 bp; the gross base would give 517.9). If Pagar.me uses the gross base instead, the couple is unaffected (its split is guarded on its own), but the platform keeps less than its commission: about 4–5% of the commission in 1x (8 cents on R$ 100) and about 15% in 6x (33 cents on R$ 100, R$ 15.00 on R$ 5,000).

Settlement days come from `packages/contracts/src/settlementCalendar.ts`: Monday to Friday outside the national bank holidays (01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12, plus 31/12 without banking hours, Carnival Monday and Tuesday, Good Friday and Corpus Christi from Easter by the Meeus algorithm). Ash Wednesday counts as a settlement day. The API's `addSaoPauloBusinessDays` (card release date) uses the same calendar.

Worked examples (R$ 10, `V = 1000`, unless noted):

| Priced on | Anticipated on | Due | days | C | G |
|---|---|---|---|---|---|
| Reference schedule (no `pricedOn`) | — | — | 28 | 1027 | 1180 |
| 2026-12-01 | 2026-12-03 | 2026-12-31 → 2027-01-04 | 32 | 1030 | 1184 |
| 2026-12-02 | 2026-12-04 | 2027-01-01 → 2027-01-04 | 31 | 1029 | 1183 |
| 2027-01-07 | 2027-01-11 | 2027-02-06 → 2027-02-10 (Carnival) | 30 | 1028 | 1182 |
| 2027-01-15 | 2027-01-19 | 2027-02-14 → 2027-02-15 | 27 → 28 | 1027 | 1180 |
| R$ 120 in 6x, 2026-12-01 | 2026-12-03 | … | 32, 60, 88, 118, 148, 179 | 13256 (closed form 13252) | 14262 |

### Quote day and versions

- `pricedOn` is the São Paulo civil day of the quote. A quote is valid for 5 minutes but never past the next São Paulo midnight, so a quote created at 23:58 expires at 00:00 and the guest quotes again; the quote day is the capture day. The day is derived from the signed quote (the instant just before `expiresAt`) and checked against the snapshot.
- The settlement snapshot of a current quote (`tariffVersion = "pagarme-proposal-2026-12-settlement-days"`) stores `pricedOn` and, on card, `anticipatedOn` and `anticipationDays` (the effective `days_i`). Readers recompute and reject a snapshot whose fields do not match.
- Snapshots of `LEGACY_TARIFF_VERSIONS` (`"pagarme-proposal-2026-11"`) are read on the reference schedule without those fields, so old payments keep their values in the panel. A live legacy quote is not charged after the deploy: checkout answers `QUOTE_EXPIRED` and the guest quotes again.
- The landing example, the couple's preview and the demo call the pricing without a schedule: they show the reference (minimum) card price. Checkout can charge up to about 0.4% more on dates around holidays. The "from" price is Pix, which does not change.

`G` is what the guest pays, split into equal installments with the remainder on the last one. After Pagar.me anticipates the couple's receivables, the couple nets `V`. The platform keeps `G − costs − C`, which the tests keep at or above `comm` for every installment count.

### Installments and limits

- Card: 1x to 6x (`maxInstallments: 6`). There is no 7–12x tier. Each installment must be at least R$5.00 (`minimumInstallmentCents: 500`); options below that are not offered.
- Pix: a single payment, available immediately after confirmation.
- Card: the whole value is available to the couple in about 2 days, for any installment count, because the couple recipient has automatic anticipation on.
- New and updated gift values must be at least R$5.00. Smaller historical gifts stay readable but cannot be published or quoted until corrected.

### Split

Each order carries the split decided in D2:

- Platform recipient (`PAGARME_PLATFORM_RECIPIENT_ID`): `G − couple amount`, with `liable`, `charge_processing_fee` and `charge_remainder_fee` on. It absorbs MDR, fixed fees, chargebacks and rounding.
- Couple recipient: flat amount `C` with every option off. Whether `C` is sent once (`charge_total`, default) or per installment (`per_installment`) is set by `GIFT_PLATFORM_TARIFFS.couplesSplitMode`, pending the sandbox payables test in [Pagar.me operation](pagarmeOperation.md).

### Couple receiving and withdrawal

- Identity verification: the owner opens **Verificar identidade** in the panel; the API returns a Pagar.me KYC link and QR code valid for about 20 minutes and never stores them. Receiving starts only after the recipient is approved.
- Withdrawal: R$3.67 per withdrawal (`withdrawalFeeCents: 367`), with no exemption claimed for any bank. The fee is shown before confirming and deducted from the couple's balance; it is not part of the gift price.

### Panel and guest surfaces

- **Simular taxas e parcelamento** (gift editor and pricing screen) calls `POST /v1/sites/:siteId/gift-pricing-preview` and shows the guest total for Pix and each card option. Picking an installment count there is a simulation only; the guest chooses at checkout.
- The couple sees one `Taxas` amount: commission plus processing plus anticipation, all paid by the guest.
- Guests see the server-calculated price with fees included. A missing price never falls back to the nominal amount. Changing method or installments produces a fresh quote before confirmation.
- The public FAQ (`apps/landing/src/faqContent.ts`) and its pricing table (`apps/landing/src/components/PricingExample.astro`) read the installment limit, the withdrawal fee and every amount from the same contracts.

## Settings storage and endpoints

Migration `0025_gift_pricing_settings.sql` adds a three-column table keyed to the site. Private endpoints:

- `GET /v1/sites/:siteId/gift-pricing-settings`
- `PATCH /v1/sites/:siteId/gift-pricing-settings` with `{ feeAllocation, revision }`
- `POST /v1/sites/:siteId/gift-pricing-preview` with `{ nominalCents, feeAllocation }`

Settings use an atomic revision comparison and the same site lock as checkout reservation. Access is checked again after waiting for the lock.

Catalog mutations pass their transaction through the readiness binding, so the post-lock eligibility check reads stored receiving context in that transaction without starting a provider refresh on a second connection (which used to deadlock against the site lock). Stale stored evidence still rejects the mutation.

## Environment

API: `PAGARME_MODE`, `PAGARME_SECRET_KEY`, `PAGARME_PLATFORM_RECIPIENT_ID`, `PAGARME_WEBHOOK_BASIC_USER`, `PAGARME_WEBHOOK_BASIC_PASSWORD`, `PAGARME_BACKGROUND_PROCESSING`, `PAGARME_LIVE_DEMO_SITE_ID`. Couple sites: `PUBLIC_PAGARME_PUBLIC_KEY` (publishable key that tokenizes cards in the browser; checked in per environment in `scripts/showcaseBuildEnvironment.ts`, never an `sk_` key) and the existing `PUBLIC_GIFT_PAYMENTS_ENABLED`. Values per environment are in [Pagar.me operation](pagarmeOperation.md) and [showcase operations](showcaseOperations.md).

## Listening

- Real anticipation days (2026-12): days are floored at `30·i − 2` instead of using the real days both ways, so a calendar error never takes money from the couple. The extra cost is added as `Δ` over the table CET rather than decomposing `G` into MDR plus anticipation, because the 2x–6x CET carries about 15 bp that cannot be explained and decomposing would change prices on every date. The price is not recomputed at capture: the guest pays the quoted total, and capping the quote at midnight keeps the quote day equal to the capture day.

- The CET for each installment count was chosen over summing MDR and anticipation separately: it keeps the price conservative and auditable against a single published number per count.
- 7–12x was dropped by product decision; the card tariff table only defines CET values for 1–6x.
- The couple gets a fixed split amount instead of a percentage so that their receipt never depends on processing fees; the platform recipient absorbs the variance as `liable`.
- Earlier provider-specific rollouts (selectable fee responsibility, platform compensation transfers, hosted checkout) are recorded in Git history and in the [decision register](decisionRegister.md); they no longer describe current behavior.
