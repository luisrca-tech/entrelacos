import { withdrawalFailureReasons } from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import {
  bankAccountHref,
  withdrawalResultCopy,
} from "./WithdrawalResultNotice";

describe("withdrawal result copy", () => {
  it("tells the couple an unconfirmed result is being checked on our side", () => {
    expect(withdrawalResultCopy({ state: "UNKNOWN" })).toEqual({
      summary: null,
      detail:
        "Estamos confirmando o resultado da transferência. O valor fica reservado até lá.",
      editBankAccount: false,
    });
  });

  it("has nothing to add while the withdrawal is pending or completed", () => {
    for (const state of [
      "REQUESTED",
      "AWAITING_AUTHORIZATION",
      "PROCESSING",
      "COMPLETED",
    ] as const)
      expect(withdrawalResultCopy({ state })).toBeNull();
  });

  it("says the amount is back for an ended withdrawal without a reason", () => {
    for (const state of ["FAILED", "CANCELLED"] as const)
      expect(withdrawalResultCopy({ state })).toEqual({
        summary: null,
        detail: "O valor voltou para o saldo disponível.",
        editBankAccount: false,
      });
  });

  it("gives every reason a summary, a side and a balance note", () => {
    for (const failureReason of withdrawalFailureReasons) {
      const copy = withdrawalResultCopy({
        state: failureReason === "PROVIDER_CANCELLED" ? "CANCELLED" : "FAILED",
        failureReason,
      });
      expect(copy?.summary).toMatch(/\.$/);
      expect(copy?.detail).toMatch(
        /^(Precisa de ajuste|Problema do nosso lado|Não houve problema|Não conseguimos identificar).*(saldo disponível|seu saldo)\.( .+\.)?$/,
      );
      expect(copy?.editBankAccount).toBe(
        failureReason.startsWith("DESTINATION_"),
      );
    }
  });

  it("links to the bank account section of the receiving settings", () => {
    expect(bankAccountHref("wedding a")).toBe(
      "/sites/wedding%20a/receiving/settings#bank-account",
    );
  });
});
