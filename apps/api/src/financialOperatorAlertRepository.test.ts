import { describe, expect, it } from "vitest";
import {
  CARD_RECEIVABLE_SHORTFALL_ALERT_PREFIX,
  LEDGER_BALANCE_GAP_ALERT_PREFIX,
  listedOperatorAlertKind,
  WITHDRAWAL_FAILED_ALERT_PREFIX,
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
