# Pagar.me operation

How the API takes guest payments through Pagar.me v5, what the operator configures in the dashboard, and what to do when money moves backwards. Pricing rules live in `packages/contracts/src/giftTariffs.ts` and `giftPricingV2.ts`.

## Settings (API)

| Variable | Notes |
|---|---|
| `PAGARME_MODE` | `disabled`, `test` (stored as the `sandbox` financial environment) or `live` (production only). |
| `PAGARME_SECRET_KEY` | `sk_test_…` in test, live key in live. Used as the Basic auth username (empty password). Never logged. |
| `PAGARME_PLATFORM_RECIPIENT_ID` | `rp_…` of the Entrelaços default recipient. It is the `liable` recipient on every split. |
| `PAGARME_WEBHOOK_BASIC_USER` / `PAGARME_WEBHOOK_BASIC_PASSWORD` | Credentials Pagar.me sends on each webhook. Password: 32+ random printable characters, different per environment (`openssl rand -base64 36`). Only a sha256 of `user:password` stays in memory. |
| `PAGARME_BACKGROUND_PROCESSING` | `true` runs the payment worker outside production too. |
| `CARD_SETTLEMENT_ALERTS_ENABLED` | `true` lets the card release and anticipation checks open `ANTICIPATION_DENIED` alerts. Default `false`: the checks still run and record states, but open no alert. Enable it only after a real anticipated payable confirmed the classifier. |

## Card release and anticipation checks

Pagar.me v5 sends no payable or anticipation webhook, so the payment worker loop checks them on a schedule (no extra cron or service). Two queues share the loop and its `nextDueAt`:

- `gift_card_settlement`: one row per credited card charge, created in the transaction that posts the credit (in a savepoint: a failure never undoes the credit, and a catch-up sweep adds missing rows on the worker's first cycle, then again no sooner than 6 h after a success or 10 min after a failure, as the loop wakes up). `expected_release_on` is the São Paulo capture date + 2 business days (Mon–Fri outside the national bank holidays of `settlementCalendar.ts`; municipal holidays are covered by the 1-day tolerance). The first read is `GET /payables?recipient_id=&charge_id=&size=100` at 10:00 (São Paulo) on that date. All couple payables dated on or before it plus 1 business day (holiday tolerance): `ANTICIPATED`, read again at 18:00 on the latest payment date to confirm `paid` (`RELEASED`). Any payable later than that, still late after 2 more business-day reads: `NOT_ANTICIPATED`, alert `ANTICIPATION_DENIED` (`details.reason = PAYABLE_NOT_ANTICIPATED`) and a recipient check. Provider errors back off 1 h, 6 h, then 24 h; 7 days without a valid read alert `CHECK_UNAVAILABLE`.
- `receiving_anticipation_check`: one row per Pagar.me account, due 5 minutes after the recipient is created or reconciled and again on each `recipient.updated`. It expects `automatic_anticipation_settings` = enabled, type `1025`, delay `1`, volume 100% (or absent). The PATCH is re-sent (retries at 1 h, 6 h, 24 h) only when our own PATCH failed; any other divergence is `MISMATCH` with `reason = RECIPIENT_SETTINGS_MISMATCH` and nothing is sent.

Alerts open only with `CARD_SETTLEMENT_ALERTS_ENABLED=true`, at most one open per environment, kind and charge (or recipient). The tables hold only ids, amounts, dates, statuses and settings.

One exception: a final read (`ANTICIPATED` or `RELEASED`) whose couple payables net below the promised gift always opens a critical alert, flag or not, since those amounts are measured, not classified. It is stored as `ANTICIPATION_DENIED` with `payment_reference = card-shortfall:<chargeId>` and `details = { promisedCents, netCents, shortfallCents, anticipationFeeCents, impliedAnticipationDays, predictedAnticipationDays }`, and listed as "Recebível abaixo do presente" (`CARD_RECEIVABLE_SHORTFALL`).

Card prices (tariff `pagarme-proposal-2026-12-worst-case-days`) cover a worst-case anticipation window per installment: from D+1 settlement day to one settlement day after the predicted due date, floored at the `pagarme-proposal-2026-12-settlement-days` prediction (D+2 to the next settlement day from D+30·i). Quotes of that version and of `pagarme-proposal-2026-11` keep re-validating with their own schedule.

### Real card fees

The first `ANTICIPATED` or `RELEASED` read of a charge, when the amounts are final, also reads `GET /payables?recipient_id={PAGARME_PLATFORM_RECIPIENT_ID}&charge_id=` with the same client and records, once (migration `0035_card_settlement_fees.sql`, nullable columns, no backfill):

| Column | Content |
|---|---|
| `couple_fee_cents` | Σ `fee` of the couple payables |
| `couple_net_cents` | Σ (`amount` − `fee` − `anticipation_fee`) of the couple payables |
| `platform_amount_cents`, `platform_fee_cents`, `platform_anticipation_fee_cents` | The platform payables of the same charge |
| `predicted_anticipation_days` | `days_i` frozen with the quote (null for a legacy quote: 30·i − 2) |
| `fees_observed_at` | When they were recorded |

`anticipation_fee_cents` stays the couple's anticipation, and the couple net subtracts it only when the couple payables total `V + A` (a payable already net of the anticipation totals `V`). The platform fees are recorded only when its payables add up to its whole split (`G − C`). A failed, unrecognized or incomplete platform read records nothing, never changes the release state and emits `card_settlement_fee_read_failed` (code and attempt); a measurement-only read follows 3 h later, up to 3 retries (`fee_read_attempts`, `fee_retry_at`), even after `RELEASED`. An unset `PAGARME_PLATFORM_RECIPIENT_ID` is reported once per process with `PLATFORM_RECIPIENT_UNSET`. `NOT_ANTICIPATED` charges have no anticipation to measure and are never measured.

`card_settlement_platform_anticipation_above_model` warns when the platform's measured anticipation fee exceeds the modelled one (pricing takes it on the MDR-net base, as the CET table does), with both values in cents.

Deploy order: apply migration `0035_card_settlement_fees.sql` before the API, because the new check reads the new columns.

Two structured warnings carry only the payment id, the shortfall in cents and the anticipation days implied by the couple's `anticipation_fee` against the days priced with the quote:

- `card_settlement_couple_shortfall` when `couple_net_cents` < the nominal (Σ `recipientSplitCents`);
- `card_settlement_platform_shortfall` when `platform_amount − platform_fee − platform_anticipation_fee − 99` < the commission. Assumption: the R$ 0.99 fixed fees do not show on the payables.

Charges where the couple netted less than promised:

```sql
SELECT s.payment_id, s.expected_release_on, s.installments,
       p.recipient_net_cents AS predicted_couple_net, s.couple_net_cents,
       s.anticipation_fee_cents, s.couple_fee_cents,
       s.platform_amount_cents, s.platform_fee_cents, s.platform_anticipation_fee_cents,
       s.predicted_anticipation_days
FROM gift_card_settlement s JOIN gift_payment_record p ON p.id = s.payment_id
WHERE s.fees_observed_at IS NOT NULL
  AND s.couple_net_cents < p.recipient_net_cents;
```

To confirm on the first real reads: whether the anticipation discount comes in `anticipation_fee` or in `fee` on a type 1025 payable (both are recorded), and whether the payable carries the original due date (if so, add it to `installments` as `originalPaymentOn`).

## Webhook setup

1. Dashboard → Configurações → Webhooks → new webhook, one per environment:
   - local: `https://<cloudflared tunnel>/v1/webhooks/pagarme`
   - dev / prod: `https://<api host>/v1/webhooks/pagarme`
2. Enable HTTP Basic authentication with the user and password from the table above.
3. Subscribe to: `order.paid`, `order.payment_failed`, `order.canceled`, `charge.paid`, `charge.refunded`, `charge.partial_canceled`, `chargeback.received` and `recipient.updated`. `chargeback.received` replaces `charge.chargedback`, which the Pagar.me event reference marks as discontinued (migration by 2026-09-30); the API still accepts `charge.chargedback` and `charge.chargeback`. A `chargeback.received` body carries a dispute that names the charge (`chargeId`); the API routes it through the stored payment of that charge. Confirm the body shape once in the sandbox.

What the endpoint does:

- Missing or wrong credentials → `401` (constant-time comparison of digests). Nothing is stored.
- Events of other types → `200`, ignored.
- Each event is stored once in `financial_event_inbox`, keyed by the Pagar.me event id. A redelivery returns `200` and posts nothing new.
- An event that matches no checkout or recipient → `200` plus one open `UNROUTABLE_PLATFORM_EVENT` operator alert per foreign order, charge or recipient (not per event). `recipient.updated` for the platform recipient is ignored.
- Storage failure → `503`, so Pagar.me retries.
- The webhook body is never trusted for money or status. The worker re-reads `GET /orders/{id}` (or the recipient) and only then writes the ledger.

## Guest checkout

`POST /v1/public/sites/:siteId/gift-checkouts` takes `{ quoteId, requestId, recoveryToken, method, installments, cardToken?, billingAddress?, buyer }` and returns `{ checkoutId, status, pix? }`. The card is tokenized in the browser with the public key. Any raw card field (`number`, `cvv`, …) is rejected with `400`. Card checkouts must also send the cardholder `billingAddress` (`zipCode`, `street`, `streetNumber`, optional `complement`, `neighborhood`, `city`, `state`); Pix must not. Tokens do not carry an address and the gateway refuses a token order without one (`billing | "value" is required`, sandbox 2026-11-19), so the API forwards it as `credit_card.card.billing_address` (`line_1` = "number, street, neighborhood", `line_2` = complement, `country` `BR`). Address text is NFC-normalized and trimmed, and control characters are refused, the same rule as the recipient address. The API never stores or logs it. Once the guest types 8 digits, the browser sends the CEP to ViaCEP (which also sees the guest IP), with no referrer, to prefill street, neighborhood, city and UF; the form says so next to the address. The answer only fills fields the guest has not edited since that lookup started, the lookup gives up after 5 seconds and is aborted when the CEP changes or the form closes, and an unknown CEP and an unavailable service get different messages. Manual entry always works. `requestId` + `recoveryToken` make retries return the same checkout and authorize `POST …/gift-checkouts/status`.

Release order: the card contract requires `billingAddress`, so published couple sites must be rebuilt with the new `wedding-features` together with the API deploy; an older site gets `400 QUOTE_INVALID` on every card checkout.

Known follow-up: a Pagar.me `4xx` caused by the billing address (for example a CEP that does not match the city) closes the attempt like any other rejection, so the guest starts over and retypes card and address; it is not yet reported as a recoverable form error.

The API sends `POST /orders` with `code = checkoutId` and `Idempotency-Key = checkoutId`:

- One item of `G` (the frozen quote total), customer `individual` with CPF and mobile phone, `closed: true`.
- Pix: `pix.expires_in` = seconds left on the quote. Card: `card_token`, `installments` (1–6), `statement_descriptor: "ENTRELACOS"`, `operation_type: "auth_and_capture"`.
- Split: the platform recipient gets the rest of the charge (`liable`, `charge_processing_fee`, `charge_remainder_fee` on), and the couple recipient gets the flat couple amount with every option off. In `charge_total` mode the rules are `G − C` and `C`. In `per_installment` mode both rules are stated per installment: the installment is `ceil(G / n)`, the couple gets `ceil(C / n)` of it and the platform the rest. `GIFT_PLATFORM_TARIFFS.couplesSplitMode` switches the mode; reconciliation expects the same amounts.

Refused before dispatch: expired quote (`409 QUOTE_EXPIRED`), quote from another provider (`409 PROVIDER_UNAVAILABLE`), more than 6 installments (`422 INSTALLMENTS_UNAVAILABLE`), method or installments differing from the quote (`422 QUOTE_MISMATCH`), and a couple recipient that is missing, not active or equal to the platform recipient (`409 RECEIVING_NOT_READY`). A Pagar.me `4xx` closes the attempt (`422`). A `5xx` or timeout leaves it `OUTCOME_UNKNOWN` for reconciliation.

### Ledger effects

| Re-read order/charge | Effect |
|---|---|
| `paid` with the expected amount and couple split | One `gift_payment_record` per charge (gross `G`, commission, couple net `V`, couple rule amount, platform share `G − C`) and one `GIFT_RECEIVED` credit of `V`. |
| `failed` / `canceled`, never paid | Checkout closes unpaid (`FAILED`, `CANCELED`, or `EXPIRED` for a Pix past its expiry). No ledger entry. |
| `canceled` after payment (v5 has no `refunded` charge status: the last transaction reads `refunded`), `refunded`, `chargedback` | Payment marked `REFUNDED` / `CHARGEBACK`, one `GIFT_REFUNDED` / `GIFT_CHARGEBACK` debit compensating the credit, and an operator alert (refund: warning; chargeback: critical). |
| Partial refund or cancel (`partial_refunded`, `partial_canceled`, `canceled_amount` below the total) | No automatic debit. `ORDER_MISMATCH` critical alert (`PARTIAL_REVERSAL`); the operator decides the couple debit. |
| A paid order later read as closed | No change. `ORDER_MISMATCH` critical alert (`CLOSED_AFTER_PAYMENT_*`). |
| Different code, amount, installments or split | No credit. Opens an `ORDER_MISMATCH` critical alert. |

### Reconciliation

Every checkout still unresolved 10 minutes after creation (pending order, unknown creation outcome or lost dispatch lease) gets an `ORDER_RECONCILE` inbox event, at most once every 10 minutes for 7 days. Every paid order not yet reversed is re-read once a day for 120 days, so a refund or chargeback whose webhook was lost still posts its debit and alert. The worker re-reads `GET /orders/{id}`, or `GET /orders?code=<checkoutId>` when the order id is unknown, and applies the table above. An attempt with no order 10 minutes after its quote expired is closed as `FAILED` (`ORDER_NOT_FOUND`).

#### Extra charges under the checkout code

The order lookup can miss money: two `POST /orders` with the same `Idempotency-Key` created two paid charges in the sandbox (2026-11-25, below), and `GET /orders?code=` may list only one order. So every `ORDER_RECONCILE` re-read (the 10-minute sweep and the daily re-read of paid orders) also reads `GET /charges?code=<checkoutId>` (`findChargesByCode`, same strict parsing as the order client: `size=100`, at most 100 charges, exact code match; a listed charge without a code, or a page whose `paging` says more charges exist, makes the lookup unreadable). Whether the list filters by code and echoes `code` on every charge is still unconfirmed in the sandbox. Webhook events do not run it.

| Re-read | Judged against | Alert when |
|---|---|---|
| Order read | Charge ids of that order | A charge with the code is not one of them (any status), or more than one charge was paid |
| No order with the code, about to close the attempt as `FAILED` | Nothing | Any charge with the code |
| Order read failed (the event retries) | Paid count only | More than one charge was paid |

A charge counts as paid when its status is `paid` or it reports a `paid_amount` (a later refund keeps it counted). Nothing extra is credited: the ledger still posts only the known order's single charge. The alert is critical and written once per checkout: no other re-read reopens it, not even after an operator resolves it. The kind check has no extra-charge kind, and a migration applied after the code would make every insert fail, so it is stored as `ORDER_MISMATCH` with `payment_reference = extra-charge:<checkoutId>` and `details = { reason: "EXTRA_PROVIDER_CHARGE", cause: "FOREIGN_CHARGE" | "MULTIPLE_PAID_CHARGES", providerOrderId, chargeCount, foreignChargeCount, paidChargeCount, amountCents, foreignChargeIds }` (`amountCents` is what was paid beyond the one expected charge; at most 8 ids, comma-separated). The owner finance panel lists it as "Cobrança extra no Pagar.me" (`EXTRA_PROVIDER_CHARGE`). The operator refunds the extra charge (`cancelCharge`, see Refunds) and resolves the alert with a note.

A failed or unreadable charge lookup, or a failed alert write, never changes the order reconciliation and never resolves anything: it logs `gift_extra_charge_check_failed` (`CHARGE_LOOKUP_UNAVAILABLE`, `CHARGE_LOOKUP_REJECTED` or `EXTRA_CHARGE_ALERT_UNAVAILABLE`) and the next cycle reads again. A new alert also logs `gift_extra_charge_detected` (level error, with the cause). Known gap: an attempt closed as `FAILED` (`ORDER_NOT_FOUND`) or a reversed payment leaves the sweep, so a lookup that fails on that last re-read is not retried. Open alerts:
`SELECT * FROM financial_operator_alert WHERE resolved_at IS NULL AND payment_reference LIKE 'extra-charge:%' ORDER BY created_at;`

A card decided in the creating call (paid or declined) is applied before the create response, so the guest sees the decision right away.

## Identity

The Entrelaços account is a Pagar.me pass-through account ("Conta de Passagem"): individual recipients go through no Pagar.me liveness check (no selfie, document or `kyc_link`). Identity is the marketplace's responsibility. Before anything is sent, the API itself refuses (`400 VALIDATION_ERROR` at the route, `409 RECEIVING_SETUP_INVALID_INPUT` in the service) a CPF with wrong check digits, a holder younger than 18 on the reference date, and any bank holder document other than the recipient CPF (the form has no such field; `holder_document` is always the CPF, and a created recipient whose bank document differs is refused). The holder also accepts disclosure `pagarme-receiving-v2`, declaring they own the CPF and the bank account, are 18 or older and that the data is true; the version, time, session and holder are stored in `receiving_setup_holder`. A recipient created under `pagarme-receiving-v1` keeps operating; any new registration requires v2.

The recipient may still take time to activate, or be refused, blocked or suspended. Status changes arrive through `recipient.updated`, and the worker re-reads `GET /recipients/{id}`; `kyc_details` is still read and shown. An unexpected request for documents (`partially_denied`) is shown as needing attention with a pointer to Entrelaços support. Recipient ids may be `rp_`, `re_` or, for recipients created after the 2026-07-14 API change, a `pp_` `payment_profile_id`; all three are accepted.

Recipient data is checked before Pagar.me is called: valid CPF check digits and an adult holder (18+). `register_information.address.complementary` is always sent (`POST /recipients` answers `422` without it); an empty complement becomes `Sem complemento`.

## Withdrawals

- Fee: R$ 3,67 per withdrawal, shown before confirming and recorded with the withdrawal.
- Withdrawals use [Transfers](https://docs.pagar.me/reference/criando-uma-transfer%C3%AAncia.md): Pagar.me deprecated `POST /recipients/{id}/withdrawals` in favour of `POST /transfers` with `{ amount, recipient_id }`. It is sent with `Idempotency-Key = withdrawal:<operationId>` (documented on this route), only from inside the dispatch guard (locks, budget, destination, consent, quote and lease). If the guard refuses before the POST leaves, the withdrawal fails with a local `rejected_<hash>` proof and the hold is released.
- A transfer is read with `GET /transfers/{id}`; its integer id is stored as a decimal string. Statuses: `pending_transfer`, `processing`, `transferred` (completed), `failed` and `canceled` (released). A transfer whose `source_id` or `recipient_id` is another recipient is refused. When Pagar.me names the recipient in a format other than the stored one, the recipient is read and the transfer is accepted only if the named id is one of its own ids (`id`, `payment_profile_id` or `gateway_recipients[].pgid`, covering `rp_`, `pp_` and `re_`). Withdrawals recorded before the move (`with_` ids) are still read through the old route; `tran_` ids are charge transactions and are refused as transfer ids.
- Recovery never replays the POST. A transfer whose response was lost is looked up in `GET /transfers?recipient_id=&count=1000`, keeping those created since the request (one match by net amount). An unreadable item (bad shape or no creation date) is skipped and logged as `pagarme_transfer_list_item_skipped` with a count only, so the others still reconcile. Only the first page is read: a full page (1000 items) cannot prove the window is complete, so the lookup stays unresolved and the hold is kept. With no single match after 1 hour, the hold stays and a `WITHDRAWAL_UNRESOLVED` critical alert opens for an operator. Pagar.me sends no transfer webhooks, so the status is polled.
- A definitive refusal (`400`, `404`, `412`, `422`, and a `403` whose message says insufficient balance, such as the sandbox's `{"message":"Saldo insuficiente."}` of 2026-11-28, which created no transfer) fails the withdrawal and releases the reserved balance. Pagar.me created nothing in that case, so the failure proof carries a local `rejected_<hash>` reference. `401`, any other `403`, `409`, `429`, `5xx` and timeouts keep the hold until a lookup resolves it.
- Pagar.me sends no transfer webhooks and documents `bank_response` only as "the reason when the transfer fails", with no list of bank messages (live example, 2026-12-03: `"A agência ou conta do destino estão incorretas. Por favor, confira os dados e tente novamente"`). The POST, GET and list readers reduce it to one line of plain text (lone surrogates and invisible format characters dropped, control characters replaced by spaces, whitespace collapsed, at most 240 characters by code point). It is kept in the custody observation (`withdrawal_provider_observation.payload.observation.withdrawal.bankResponse`) only on a `failed` transfer; a missing, `null`, blank or non-text value is left out. New failed observations of a provider transfer carry `bankResponseRead: true`, so a failure without `bank_response` (`PROVIDER_FAILED`) is told apart from an observation recorded before this field existed, which gets no code. The text is operator-only evidence and may echo bank data, so treat observation payloads as sensitive. A local refusal also records its cause in `payload.observation.rejection`: `{ cause: "NOT_SENT" }`, or `{ cause: "REFUSED", httpStatus, message }` with the provider message cleaned of invisible characters, redacted (numbers, quoted values, e-mails and capitalized runs removed) and then reduced the same way. The reduction is idempotent, which the custody capture relies on when it re-reads a stored text.
- Every FAILED or CANCELLED withdrawal gets a reason code (`apps/api/src/pagarmeWithdrawalFailure.ts`), exposed as `failureReason` on the withdrawal. Provider text never reaches the couple: the admin derives its copy from the code and from `withdrawalFailureOutcome` in `@entrelacos/contracts` (attribution, action, retryable). `bank_response` is read by accent- and case-insensitive keywords, one sentence at a time (a period ends a sentence only before a space or the end, so `Pagar.me` and `12.345-6` stay whole). Sentences naming the source or platform account (`conta [bancária] de origem`, `do recebedor`, `da Pagar.me`, `source account`) are dropped. A problem only counts near its subject, never across a comma and not right after a negation (`não está inativa`): closed or inactive within five words, `bloqueada`/`cancelada` only right after the account (otherwise it usually describes the transfer), invalid within three. Across sentences the order is closed, holder mismatch, invalid; any other text is `BANK_REJECTED`.

  | Code | Trigger | Attribution | Alert |
  | --- | --- | --- | --- |
  | `DESTINATION_ACCOUNT_INVALID` | `failed`, `bank_response` names the branch or account (or its type or check digit) as incorrect, invalid, nonexistent, not found or wrong | Couple (fix the bank account) | warning |
  | `DESTINATION_ACCOUNT_CLOSED` | `failed`, `bank_response` says the account is closed, blocked, inactive or cancelled | Couple (fix the bank account) | warning |
  | `DESTINATION_HOLDER_MISMATCH` | `failed`, `bank_response` says the CPF, CNPJ, document, holder or payee diverges or does not match | Couple (fix the bank account) | warning |
  | `BANK_REJECTED` | `failed` with any other `bank_response` | Platform | warning |
  | `PROVIDER_FAILED` | `failed` without `bank_response` (new observations only) | Platform | warning |
  | `PROVIDER_CANCELLED` | `canceled` (state CANCELLED) | Platform | warning |
  | `PROVIDER_BALANCE_UNAVAILABLE` | POST answered `403` insufficient balance | Platform | critical |
  | `PROVIDER_REJECTED` | POST answered `400`, `404`, `412` or `422` | Platform | critical, with `providerStatus` and the redacted `providerMessage` |
  | `NOT_SENT` | The dispatch guard refused before the POST (quote, destination, budget, consent, lease) | Platform, can be requested again | none |

  A FAILED or CANCELLED withdrawal is only read with its reservation released, so the couple is told the amount is back in the available balance (or that nothing was debited when the request never left). A local refusal recorded before causes were kept has no code and keeps the generic message. `UNKNOWN` (401, other 403, 409, 429, 5xx, timeouts) keeps the hold; the couple is told the result is being confirmed and the amount stays reserved.
- The alert is opened after the observation is recorded and before the failure is posted, one per withdrawal. The kind check has no failure kind, and a migration applied after the code would make every insert fail (keeping holds stuck), so it is stored as `WITHDRAWAL_UNRESOLVED` with `payment_reference = withdrawal-failed:<operationId>` and `details = { reason: "WITHDRAWAL_FAILED", reasonCode, attribution, withdrawalId, amountCents, providerStatus?, providerMessage? }`; the owner finance panel lists it as "Saque não concluído" (`WITHDRAWAL_FAILED`). For a provider transfer, a failed alert write keeps the lookup unresolved and the hold until the next poll writes it. A local refusal has nothing to look up, so its alert is best effort and a failed write is only logged (`withdrawal_failure_alert_unwritten`). Open alerts:
  `SELECT * FROM financial_operator_alert WHERE resolved_at IS NULL AND payment_reference LIKE 'withdrawal-failed:%';`

- The fee of a transfer the bank refused is the couple's (registration and edit warn about it). Pagar.me reverses only the net and keeps `fee`: the failed observation keeps that `fee` (never above the quoted one) and the failure posts one `WITHDRAWAL_FAILED_FEE` debit (effect key `withdrawal.failed-fee.v1:<hash>`) in the transaction that releases the hold. The overview counts it in `withdrawnCents` (the balance arithmetic) and publishes it apart as `keptWithdrawalFeeCents`, so the money-flow bar shows it as "Tarifa de saque não devolvida", never as "Já sacado" (transfers only) nor as "Taxas" (guest-paid fees). The history says the fee was charged by Pagar.me and is not refunded, and how much returned to the balance. On API start, a failure recorded before fees were read gets the same debit once, after a read-only `GET /transfers/{id}` confirms it still failed, for the same net, with a fee within the quoted one (`withdrawal_failed_fee_repair` log, count only).
- The history's first page (page load or "Atualizar") reads the site's in-flight withdrawals at Pagar.me at once, at most one read per withdrawal per 60 s across instances (`verification` rows of namespace `withdrawal-provider-refresh-v1`). A limited, slow (4 s) or failed read answers from the database. The worker cadence is unchanged: every 30 s for 10 min after the dispatch lease, every 10 min until 1 h, then every 30 min. Each poll of a transfer in flight costs one `GET /transfers/{id}` and about five row writes (claim, custody row, intent, operation, reschedule).
- "A liberar" is only scheduled card releases: Pagar.me releases a payable whole and in date order, so the held part is the suffix of the schedule that best explains the balance. Whatever the balance still lacks against the ledger opens one warning per site account, stored as `WITHDRAWAL_UNRESOLVED` with `payment_reference = ledger-gap:<siteId>:<accountId>` and `details = { reason: "LEDGER_BALANCE_GAP", shortfallCents, ledgerAvailableCents, providerAvailableCents, scheduledCardCents }`, listed as "Saldo divergente do Pagar.me" (`LEDGER_BALANCE_GAP`). A balance above the ledger is not reported.

## Refunds and chargebacks

- Refunds are operator-only and refund the whole charge: `DELETE /charges/{chargeId}` (`createPagarmeOrderClient(...).cancelCharge(chargeId, "refund:<chargeId>")`). Do not refund from the dashboard without opening the matching alert.
- Chargebacks are absorbed by the platform recipient (`liable`). The debit and the alert appear automatically.
- A refunded or charged-back payment stops blocking withdrawals and the finance overview once its debit is in the ledger and the account ledger is not negative. If the couple already withdrew and the ledger is negative, withdrawals stay blocked until later gifts cover it, or until an operator settles the difference and resolves the `GIFT_REFUNDED` / `GIFT_CHARGEBACK` alert with a note (`resolved_at` set), which is the explicit write-off.
- Open alerts: `SELECT * FROM financial_operator_alert WHERE resolved_at IS NULL ORDER BY created_at;`

## Recipient bank account change

The receiving holder changes the payout account on the settings page (`/sites/:siteId/receiving/settings#bank-account`). `GET /v1/sites/:siteId/receiving/bank-account` returns the masked account (bank code, branch, `•••• 45-6`, type, holder name) and the masked registration data shown under "Dados do recebedor" (name, `***.456.789-**`, email, `(21) *****-7568`, city/UF); the API never returns the full account number, CPF or phone. `POST` changes the account with `{ bankAccount, reauthenticationToken, confirmSameHolderDocument: true, confirmBankCheckDigit? }` and a fresh `CONFIGURE_RECEIVING` password proof.

### What Pagar.me lets us edit

| Field | Editable | Source |
| --- | --- | --- |
| Default bank account (bank, branch, account, digits, type) | Yes, `PATCH /recipients/{id}/default-bank-account` | [Pagar.me reference](https://docs.pagar.me/reference/atualizar-conta-bancária-do-recebedor-1); body shape from the official SDK source (`bank_account` + `payment_mode: "bank_transfer"`), not in the public reference index |
| Bank account holder name, type and document | Not by the holder: copied from the recipient; Pagar.me requires the recipient's own CPF/CNPJ | Same reference |
| Name, email, phone, address, income, occupation, birth date | No: `PUT /recipients/{id}` only fills empty `register_information` fields | Pagar.me API reference, "Editar recebedor" (`PUT /recipients/{id}`) |
| CPF and recipient type | Never | Same reference |

So "Dados do recebedor" is read-only, with the support WhatsApp link for corrections.

### Flow

- Provider call: `PATCH /recipients/{id}/default-bank-account` with `{ bank_account: { holder_name, holder_type, holder_document, bank, branch_number, branch_check_digit?, account_number, account_check_digit, type }, payment_mode: "bank_transfer" }` and `Idempotency-Key = recipient-bank-account:<accountId>:<changeId>`. The API reads the recipient first and copies holder name, type and document from it; a recipient whose current account holder differs from its document is refused before the PATCH. The route needs the IP allow list, so live works only from Railway.
- Only the receiving holder may change it (`403 RECIPIENT_REQUIRED` otherwise); the platform owner cannot.
- Our rule, because Pagar.me does not document the effect on transfers in flight: the change is refused with `409 BANK_ACCOUNT_CHANGE_BLOCKED` while any withdrawal intent holds balance or is not final, a withdrawal operation is not final, a reviewed withdrawal request is still open, or a `WITHDRAWAL_UNRESOLVED` alert is open. The check runs under the same site row lock the withdrawal dispatch guard holds through its POST, and the PATCH is sent while that lock is held.
- On `200`, one transaction demotes the current `receiving_destination` (never otherwise changed), inserts the next version as current with `bank_reference` = the new `default_bank_account.id`, the `Conta **** 1234` mask and `bank_state = PENDING` (as at recipient creation), and writes the `CHANGED` audit row. The recipient is then observed again so the new version gets its verification evidence and readiness returns. Withdrawals reviewed against the old version are refused by the dispatch guard.
- Errors: `400`/`412`/`422` → `422 BANK_ACCOUNT_CHANGE_REJECTED` with the redacted provider reason; `401`/`403`/`404` → `502 BANK_ACCOUNT_CHANGE_PLATFORM_ERROR` (key, allow list or recipient: support only). `409`, `429`, `5xx`, timeouts, an unreadable answer or a failed local write after a `200` are an unknown outcome: the PATCH is never repeated; the API reads `GET /recipients/{id}` and records the account Pagar.me holds when it differs (attributed to the holder when bank and last digits match the typed account), otherwise answers `202 CONFIRMING`. The admin then reads the account again and says "verificando" until it sees the new account; it says "Nada foi alterado" only for answers that prove it (any `4xx`, `502`, and the `503` codes of steps before the PATCH), and keeps "Editar conta bancária" disabled while the outcome is unknown, until a check asked by the holder reads the previous account back unchanged. `CHANGED` is answered only for the account the holder sent; any other account a read shows is recorded but the change stays `CONFIRMING`. A failure while reading the recipient before the PATCH, or a holder mismatch found there, is reported by the client as not sent: `502 BANK_ACCOUNT_CHANGE_PLATFORM_ERROR` when only support can fix it (401/403/404, a current account under another document, a recipient answer in an unexpected shape), otherwise `503 BANK_ACCOUNT_CHANGE_UNAVAILABLE`. A letter account check digit (X) is sent to Pagar.me as `0`, so the masks this flow produces stay digits only. Registration still sends the digit as typed (follow-up).
- Every read of the bank account section runs the same reconciliation, so a change whose answer was lost, or one made in the Pagar.me dashboard, converges as a `RECONCILED` audit row. An account under another holder document is never adopted (`receiving.bank_account_change.holder_mismatch`, level error).

### Audit

`receiving_bank_account_change` records every attempt and its result: actor, site, time, outcome (`CHANGED`, `RECONCILED`, `CONFIRMING`, `REJECTED`, `BLOCKED`, `DENIED`, `PLATFORM_ERROR`, `UNAVAILABLE`), bank code and the last 2 account digits, provider status or error code, and, when a destination version was created, the previous/new versions and their `Conta **** 1234` masks (the same masks `receiving_destination` already stores). Never the full account number. Failed-attempt rows are best effort and never block the answer.

### Bank account rules

`packages/contracts/src/bankAccountRules.ts` (no runtime dependency) checks the account before it is sent, in the registration form, the change form and the API contract (`400 VALIDATION_ERROR` with `fields: [{ field, code }]`). Letter check digits (X, P) are typed as `0`, as Pagar.me expects.

| Bank | Rule | Result |
| --- | --- | --- |
| 001 Banco do Brasil | Branch 4 + DV (mod 11, weights 5–2; 10 → X, 11 → 0); account up to 8 + DV (mod 11, weights 9–2) | Blocking |
| 237 Bradesco | Branch 4 + DV (10 → P); account 7 + DV (weights 2,7,6,5,4,3,2; remainder 1 → P) | Blocking |
| 341 Itaú | Branch 4, no DV; account 5 + DV (mod 10 over branch + account) | Blocking |
| 033 Santander, 041 Banrisul | Account DV per the bank's published weights | Blocking |
| 104 Caixa | Operation (3) + account (8) + DV | Blocking |
| 104 Caixa NSGD (12 digits), `1288` + 9 | DV checked where known | Warning only |
| 260 Nubank | Branch `0001`; account DV per Verhoeff | Mismatch needs "Conferi no app do banco" (`confirmBankCheckDigit: true`) |
| Others | Format only (branch up to 4 + optional DV, account up to 13 + DV) | Blocking on format |

Test vectors live in `bankAccountRules.test.ts`, cross-checked against `@brazilian-utils/brazilian-utils` (dev dependency only). The Nubank and Caixa NSGD algorithms are inferred, not published by the banks: that is why they never block.

### Not relied on

Not documented by Pagar.me: a KYC re-check after the change and the effect on pending transfers. The `recipient.updated` and `bank_account.updated` webhooks exist but are not consumed yet; the read-time reconciliation covers them.

### Migration

`0036_receiving_bank_account_change` adds the audit table. It must be applied manually on Neon (`bun run db:migrate`) before deploying this change.

## Database migrations

Apply schema changes only with `bun run db:migrate`, never `drizzle-kit push`. Migration 0031 adds the Pagar.me withdrawal-observation check as `NOT VALID` so rows written before the switch keep their identifiers; Drizzle cannot express `NOT VALID`, and a push would try to validate it against those rows.

Rows from before the switch are kept: the previous provider's receiving accounts (with their encrypted sub-account credentials and webhook state), withdrawal-authorization custody and Pix preparation rows. Code reads only `PAGARME` accounts for setup and nomination; naming a new holder turns the old account into history (`is_current = false`). Withdrawal history still lists withdrawals made through the old account, and recovery leaves its in-flight withdrawals to an operator. Before running 0031 in production, confirm the old sub-account balances are zero or export the encrypted credentials.

## Sandbox

`tsx apps/api/scripts/pagarmeSandboxProbe.ts <command> [flags]`, run with `PAGARME_MODE=test`, `sk_test_` and the platform `rp_`, plus either `PAGARME_PUBLIC_KEY` (`pk_test_`) or `PAGARME_TEST_CARD_TOKEN` for card orders:

```
recipient [--repeat-idempotency]
order [--recipient rp_...] [--method card|pix] [--installments 1-6] [--gift-cents n] [--no-split] [--repeat-idempotency]
all [--recipient rp_...] [order flags]
balance --recipient rp_...
transfer --recipient rp_... --amount <cents>
transfers --recipient rp_...
```

- `recipient` creates an individual recipient (transfers off), prints its status and `kyc_details` status, whether the anticipation PATCH applied and the read-back `automatic_anticipation_settings`.
- `order` places a gift (default R$ 100,00 in 6x by card, Pix in one installment) with the split and prints each recipient's payables for the charge, with amounts, fees and payment dates. `--no-split` is accepted only with `--method pix`, and then needs no `--recipient`.
- `--repeat-idempotency` re-POSTs the same body with the same `Idempotency-Key` and prints `SAME`, `DIFFERENT` or `ERROR`.
- `balance`, `transfer` and `transfers` read a recipient's balance, request a transfer and list its transfers.

A rejection prints the provider's status and reason. The script never prints keys, tokens or card data.

The browser key `PUBLIC_PAGARME_PUBLIC_KEY` is publishable (`pk_test_…` in development, `pk_…` in production), can only tokenize cards, and is committed in `scripts/showcaseBuildEnvironment.ts` so Cloudflare Builds do not depend on a dashboard variable. Secret keys (`sk_…`), the webhook credentials and recipient ids stay out of source; `PAGARME_SECRET_KEY` is a Worker secret.

Confirmed in the sandbox (2026-11-25):

- Split mode `charge_total` is right. A 6x card charge split 859 (platform) / 11031 (couple) echoed the same split in `last_transaction.split`, and the couple's `waiting_funds` balance was exactly 11031 = `C`, with no cent difference. The couple carries no fee (`liable`, `charge_processing_fee` and `charge_remainder_fee` off for it). Keep `couplesSplitMode: "charge_total"`.
- Pix without a split is created and paid by the simulator (`paid`). Pix with a split stays covered only by the payload tests.
- Recipient `birthdate` as `DD/MM/YYYY` is accepted and echoed as sent.
- `transfer_settings.transfer_interval` is not case-sensitive: `daily`, `weekly`, `Weekly` and `MONTHLY` were accepted and echoed normalized (`Daily`, `Weekly`, `Monthly`).
- `POST /recipients` honours `Idempotency-Key`: a repeat with the same key and body returned the same recipient (tested with a body without custom anticipation, see the limits below).
- `POST /orders` did not honour `Idempotency-Key` while the orders service answered 500: two POSTs with the same key each answered 500 and each created a separate paid charge. The app posts an order once per checkout attempt and reconciles an unknown outcome with `GET /orders?code=`; never re-POST an order to resolve an unknown outcome. Reconciliation also reads `GET /charges?code=` to catch such a second charge (see "Extra charges under the checkout code").
- Real charge bodies (card paid, Pix) match the webhook and worker fixtures under `apps/api/src/__fixtures__/pagarme/` field path for field path.

Confirmed in the sandbox (2026-11-28):

- `POST /recipients` with `automatic_anticipation_settings` `{enabled: true, type: "1025", delay: 1}` answers 412 `action_forbidden` ("… the minimum is 29"). Without the block it answers 200 (`re_cmx0z62p1003t0l9txz8ulbkx`), status `active`, echoing the default `{enabled: false, type: "full", volume_percentage: 0, delay: 365}`.
- `PATCH /recipients/{id}/automatic-anticipation-settings` with `delay: 1` answers 412 ("The automatic anticipation settings could not be updated."); with `delay: 29` it answers 200 and the recipient reads back `{enabled: true, type: "1025", delay: 29}`. The sandbox minimum delay is 29.
- Split card orders to that recipient were paid and echoed the split exactly (`or_AqyX6KvfZF30Ylm4` 6x, `or_kGEV2qAUz6SDJyoP` 1x).

Recipient creation is therefore two steps: `POST /recipients` without anticipation, then the PATCH with `type: "1025"`, `delay: 1` (`Idempotency-Key: recipient-anticipation:<code>`), also retried when a lost create is recovered by code. A failed PATCH never fails the create: the recipient is kept and the API logs `pagarme_recipient_anticipation_not_applied` (error when refused, warn when the outcome is unknown) with only the status and provider code. The operator then sets anticipation in the dashboard. In the sandbox every PATCH with `delay: 1` fails this way.

Still open:

- Production via API: the dashboard accepted 1025 / delay 1 on 2026-11-25, but the PATCH with `delay: 1` is unverified until the first real recipient; check its `automatic_anticipation_settings` and the absence of the event. D+1 payable dates and who carries the anticipation fee also stay open. A 412 `action_forbidden` on create still shows the platform-permission message with the support link and logs `pagarme_recipient_platform_permission_denied`.
- Transfers. `POST /transfers` and `GET /transfers/{id}` answer 401 "IP de origem não autorizado a realizar essa operação." (Pagar.me IP Allow List), so these stay open: whether a transfer's `fee` is charged on top of `amount` (assumed) or deducted from it; which recipient id format `source_id` echoes (any of the recipient's own ids is accepted; an unlisted id leaves the hold to an operator); and the sort order and `x-cursor-nextpage` paging of `GET /transfers` (only the first page is read today). In production the API's egress IP must be on the Pagar.me allow list before couples can withdraw; a 401 keeps the hold and raises the unresolved-withdrawal alert after an hour.
- `POST /orders` idempotency when the orders service is healthy (only tested during the 500 outage).

Sandbox limits seen on 2026-11-25: for hours `POST /orders`, `GET /orders/{id}`, `GET /orders?code=` and `GET /payables` answered 500 while `POST /orders` still created the charge (visible through `GET /charges?code=`) and `GET /charges/{id}` worked; card transactions ended `with_error` (gateway 500). The webhook → worker → ledger path was therefore checked by `apps/api/src/giftPaymentPagarme.db.test.ts` (10/10 locally, plus the CI database job), not against a real sandbox webhook.

Test cards (Pagar.me v5 simulator):

| Card | Result |
|---|---|
| `4000000000000010` | approved |
| `4000000000000028` | declined (`order.payment_failed`) |
| `4000000000000069` | approved, then chargeback |

The simulator does not accept Pix with a split; test Pix end to end with `--no-split`.
