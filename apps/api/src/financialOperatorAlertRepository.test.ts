import { describe, expect, it } from "vitest";
import {
  CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX,
  EXTRA_PROVIDER_CHARGE_ALERT_PREFIX,
  LEDGER_BALANCE_GAP_ALERT_PREFIX,
  ledgerBalanceGapAlert,
  listedOperatorAlertKind,
  WITHDRAWAL_FAILED_ALERT_PREFIX,
  WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX,
} from "./financialOperatorAlertRepository";

describe("listedOperatorAlertKind", () => {
  it("lists a stored kind as itself without a known prefix", () => {
    expect(listedOperatorAlertKind("ANTICIPATION_DENIED", "ch_abc")).toBe(
      "ANTICIPATION_DENIED",
    );
    expect(listedOperatorAlertKind("WITHDRAWAL_UNRESOLVED", null)).toBe(
      "WITHDRAWAL_UNRESOLVED",
    );
  });

  it("tells prefixed alerts apart from the kind they are stored under", () => {
    expect(
      listedOperatorAlertKind(
        "WITHDRAWAL_UNRESOLVED",
        `${WITHDRAWAL_FAILED_ALERT_PREFIX}op-1`,
      ),
    ).toBe("WITHDRAWAL_FAILED");
    expect(
      listedOperatorAlertKind(
        "ANTICIPATION_DENIED",
        `${CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX}ch_abc`,
      ),
    ).toBe("CARD_RECEIVABLE_SHORTFALL");
    expect(
      listedOperatorAlertKind(
        "WITHDRAWAL_UNRESOLVED",
        `${LEDGER_BALANCE_GAP_ALERT_PREFIX}site-1:account-1`,
      ),
    ).toBe("LEDGER_BALANCE_GAP");
    expect(
      listedOperatorAlertKind(
        "WITHDRAWAL_UNRESOLVED",
        `${WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX}withdrawal-1`,
      ),
    ).toBe("WITHDRAWAL_NOT_RECEIVED");
    expect(
      listedOperatorAlertKind(
        "ORDER_MISMATCH",
        `${EXTRA_PROVIDER_CHARGE_ALERT_PREFIX}checkout-1`,
      ),
    ).toBe("EXTRA_PROVIDER_CHARGE");
    expect(listedOperatorAlertKind("ORDER_MISMATCH", "or_abc")).toBe(
      "ORDER_MISMATCH",
    );
    expect(WITHDRAWAL_NOT_RECEIVED_ALERT_PREFIX).toBe(
      "withdrawal-not-received:",
    );
  });

  it("never lists a prefix under a different stored kind", () => {
    expect(
      listedOperatorAlertKind(
        "ANTICIPATION_DENIED",
        `${LEDGER_BALANCE_GAP_ALERT_PREFIX}site-1:account-1`,
      ),
    ).toBe("ANTICIPATION_DENIED");
  });
});

describe("ledgerBalanceGapAlert", () => {
  it("keys one open alert per site account, with amounts only", () => {
    expect(
      ledgerBalanceGapAlert(
        {
          provider: "PAGARME",
          siteId: "site-1",
          accountBindingId: "account-1",
          accountReference: "rp_fixtureRecipient01",
          environment: "live",
        },
        {
          shortfallCents: 370,
          ledgerAvailableCents: 2_000,
          providerAvailableCents: 1_630,
          scheduledCardCents: 0,
        },
      ),
    ).toEqual({
      kind: "WITHDRAWAL_UNRESOLVED",
      severity: "warning",
      environment: "live",
      siteId: "site-1",
      accountId: "account-1",
      paymentReference: `${LEDGER_BALANCE_GAP_ALERT_PREFIX}site-1:account-1`,
      details: {
        reason: "LEDGER_BALANCE_GAP",
        amountCents: 370,
        shortfallCents: 370,
        ledgerAvailableCents: 2_000,
        providerAvailableCents: 1_630,
        scheduledCardCents: 0,
      },
    });
  });
});
