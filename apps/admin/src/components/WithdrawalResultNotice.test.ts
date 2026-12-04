import { withdrawalFailureReasons } from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import {
  bankAccountHref,
  withdrawalResultCopy,
} from "./WithdrawalResultNotice";

describe("withdrawal result copy", () => {
  const amounts = { feeCents: 367, netCents: 1630 };

  it("tells the couple an unconfirmed result is being checked on our side", () => {
    expect(withdrawalResultCopy({ state: "UNKNOWN", ...amounts })).toEqual({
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
      expect(withdrawalResultCopy({ state, ...amounts })).toBeNull();
  });

  it("never claims an amount is back when the reason is unknown", () => {
    for (const state of ["FAILED", "CANCELLED"] as const)
      expect(withdrawalResultCopy({ state, ...amounts })).toEqual({
        summary: null,
        detail: "Confira no saldo disponível o valor que voltou.",
        editBankAccount: false,
      });
  });

  it("states the amount reversed and the fee the bank keeps after a bank refusal", () => {
    // Incident 2026-12-03: R$ 19,97 debited, R$ 16,30 reversed, R$ 3,67 kept.
    expect(
      withdrawalResultCopy({
        state: "FAILED",
        failureReason: "DESTINATION_ACCOUNT_INVALID",
        ...amounts,
        keptFeeCents: 367,
      })?.detail,
    ).toBe(
      "Precisa de ajuste nos seus dados bancários. Voltaram R$\u00a016,30 para o saldo disponível. A tarifa de R$\u00a03,67 foi cobrada pela Pagar.me e não é devolvida. Depois de corrigir, solicite de novo.",
    );
  });

  it("states the fee Pagar.me kept and the net returned whenever both are known", () => {
    for (const failureReason of [undefined, "PROVIDER_FAILED"] as const)
      expect(
        withdrawalResultCopy({
          state: "FAILED",
          ...(failureReason ? { failureReason } : {}),
          ...amounts,
          keptFeeCents: 367,
        })?.detail,
      ).toMatch(
        /Voltaram R\$\u00a016,30 para o saldo disponível\. A tarifa de R\$\u00a03,67 foi cobrada pela Pagar\.me e não é devolvida\.$/,
      );
  });

  it("prefers the fee Pagar.me actually kept over the quoted one", () => {
    expect(
      withdrawalResultCopy({
        state: "FAILED",
        failureReason: "DESTINATION_ACCOUNT_INVALID",
        feeCents: 367,
        netCents: 1630,
        keptFeeCents: 300,
      })?.detail,
    ).toContain("A tarifa de R$\u00a03,00 foi cobrada pela Pagar.me");
  });

  it("never states a fee as charged before the kept fee is known", () => {
    // Without the debit the API read from Pagar.me, the quoted fee is a
    // guess: only the returned net is stated.
    expect(
      withdrawalResultCopy({
        state: "FAILED",
        failureReason: "DESTINATION_ACCOUNT_INVALID",
        ...amounts,
      })?.detail,
    ).toBe(
      "Precisa de ajuste nos seus dados bancários. Voltaram R$\u00a016,30 para o saldo disponível. Depois de corrigir, solicite de novo.",
    );
  });

  it("omits the fee sentence when no fee was charged", () => {
    expect(
      withdrawalResultCopy({
        state: "FAILED",
        failureReason: "BANK_REJECTED",
        feeCents: 0,
        netCents: 1630,
      })?.detail,
    ).toBe(
      "Não conseguimos identificar o motivo informado pelo banco; vamos verificar. Voltaram R$\u00a016,30 para o saldo disponível.",
    );
  });

  it("gives every reason a summary, a side and a balance note", () => {
    for (const failureReason of withdrawalFailureReasons) {
      const copy = withdrawalResultCopy({
        state: failureReason === "PROVIDER_CANCELLED" ? "CANCELLED" : "FAILED",
        failureReason,
        ...amounts,
      });
      expect(copy?.summary).toMatch(/\.$/);
      expect(copy?.detail).toMatch(
        /^(Precisa de ajuste|Problema do nosso lado|Não houve problema|Não conseguimos identificar).*(saldo disponível|seu saldo|que voltou|não é devolvida)\.( .+\.)?$/,
      );
      expect(copy?.detail).not.toContain("O valor voltou");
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
