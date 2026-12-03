import { describe, expect, it } from "vitest";
import { withdrawalIntentSchema } from "./internalGifts";
import { ownerFinanceAlertKinds } from "./ownerFinance";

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

describe("withdrawal failure reason", () => {
  it("keeps a failed withdrawal without a reason readable", () => {
    expect(withdrawalIntentSchema.parse(failed)).not.toHaveProperty(
      "failureReason",
    );
  });
  it.each(["DESTINATION_ACCOUNT_INVALID", "BANK_REJECTED"])(
    "accepts the %s reason on a failed withdrawal",
    (failureReason) => {
      expect(
        withdrawalIntentSchema.parse({ ...failed, failureReason }),
      ).toMatchObject({ failureReason });
    },
  );
  it("refuses an unknown reason or a reason on a withdrawal that did not fail", () => {
    expect(
      withdrawalIntentSchema.safeParse({
        ...failed,
        failureReason: "A agência ou conta do destino estão incorretas",
      }).success,
    ).toBe(false);
    for (const state of ["COMPLETED", "CANCELLED", "UNKNOWN", "PROCESSING"])
      expect(
        withdrawalIntentSchema.safeParse({
          ...failed,
          state,
          failureReason: "BANK_REJECTED",
        }).success,
      ).toBe(false);
  });
});

describe("owner finance alert kinds", () => {
  it("lists every withdrawal alert an operator must act on", () => {
    expect(ownerFinanceAlertKinds).toEqual(
      expect.arrayContaining([
        "WITHDRAWAL_UNRESOLVED",
        "WITHDRAWAL_BANK_REJECTED",
      ]),
    );
  });
});
