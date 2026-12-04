import { describe, expect, it } from "vitest";
import { withdrawalIntentSchema } from "./internalGifts";
import { ownerFinanceAlertKinds } from "./ownerFinance";
import {
  type WithdrawalFailureReason,
  withdrawalFailureOutcome,
  withdrawalFailureReasons,
} from "./withdrawalFailure";

const failed = {
  id: "withdrawal-1",
  siteId: "site-1",
  amountCents: 2000,
  feeCents: 367,
  netCents: 1633,
  feeSemantics: "MAXIMUM",
  currency: "BRL",
  destinationVersion: 1,
  state: "FAILED",
  mode: "live",
  createdAt: "2026-12-03T12:00:00.000Z",
  updatedAt: "2026-12-03T12:30:00.000Z",
};

const failedReasons = withdrawalFailureReasons.filter(
  (reason) => reason !== "PROVIDER_CANCELLED",
);

describe("withdrawal failure reason", () => {
  it("keeps a failed withdrawal without a reason readable", () => {
    expect(withdrawalIntentSchema.parse(failed)).not.toHaveProperty(
      "failureReason",
    );
  });

  it.each(failedReasons)(
    "accepts the %s reason on a failed withdrawal",
    (failureReason) => {
      expect(
        withdrawalIntentSchema.parse({ ...failed, failureReason }),
      ).toMatchObject({ failureReason });
    },
  );

  it("carries the fee Pagar.me kept only on a failed withdrawal, within its fee", () => {
    expect(
      withdrawalIntentSchema.parse({ ...failed, keptFeeCents: 367 }),
    ).toMatchObject({ keptFeeCents: 367 });
    for (const change of [
      { keptFeeCents: 368 },
      { keptFeeCents: 0 },
      { keptFeeCents: 367, state: "CANCELLED" },
      { keptFeeCents: 367, state: "COMPLETED" },
    ])
      expect(
        withdrawalIntentSchema.safeParse({ ...failed, ...change }).success,
      ).toBe(false);
  });

  it("accepts a provider cancellation only on a cancelled withdrawal", () => {
    expect(
      withdrawalIntentSchema.safeParse({
        ...failed,
        state: "CANCELLED",
        failureReason: "PROVIDER_CANCELLED",
      }).success,
    ).toBe(true);
    expect(
      withdrawalIntentSchema.safeParse({
        ...failed,
        failureReason: "PROVIDER_CANCELLED",
      }).success,
    ).toBe(false);
    expect(
      withdrawalIntentSchema.safeParse({
        ...failed,
        state: "CANCELLED",
        failureReason: "BANK_REJECTED",
      }).success,
    ).toBe(false);
  });

  it("refuses provider text or a reason on a withdrawal that did not end", () => {
    expect(
      withdrawalIntentSchema.safeParse({
        ...failed,
        failureReason: "A agência ou conta do destino estão incorretas",
      }).success,
    ).toBe(false);
    for (const state of ["COMPLETED", "UNKNOWN", "PROCESSING", "REQUESTED"])
      expect(
        withdrawalIntentSchema.safeParse({
          ...failed,
          state,
          failureReason: "BANK_REJECTED",
        }).success,
      ).toBe(false);
  });
});

describe("withdrawal failure outcome", () => {
  it.each([
    ["DESTINATION_ACCOUNT_INVALID", "COUPLE", "EDIT_BANK_ACCOUNT", false],
    ["DESTINATION_ACCOUNT_CLOSED", "COUPLE", "EDIT_BANK_ACCOUNT", false],
    ["DESTINATION_HOLDER_MISMATCH", "COUPLE", "EDIT_BANK_ACCOUNT", false],
    ["BANK_REJECTED", "PLATFORM", null, false],
    ["PROVIDER_FAILED", "PLATFORM", null, false],
    ["PROVIDER_CANCELLED", "PLATFORM", null, false],
    ["PROVIDER_BALANCE_UNAVAILABLE", "PLATFORM", null, false],
    ["PROVIDER_REJECTED", "PLATFORM", null, false],
    ["NOT_SENT", "PLATFORM", null, true],
  ] as const)(
    "attributes %s to %s with action %s",
    (reason, attribution, action, retryable) => {
      expect(withdrawalFailureOutcome(reason)).toEqual({
        attribution,
        action,
        retryable,
      });
    },
  );

  it("covers every reason", () => {
    for (const reason of withdrawalFailureReasons)
      expect(
        withdrawalFailureOutcome(reason as WithdrawalFailureReason),
      ).toBeDefined();
  });
});

describe("owner finance alert kinds", () => {
  it("lists every withdrawal alert an operator must act on", () => {
    expect(ownerFinanceAlertKinds).toEqual(
      expect.arrayContaining(["WITHDRAWAL_UNRESOLVED", "WITHDRAWAL_FAILED"]),
    );
  });
});
