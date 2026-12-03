import { describe, expect, it } from "vitest";
import {
  alertsOperator,
  classifyPagarmeBankResponse,
  pagarmeWithdrawalFailureReason,
} from "./pagarmeWithdrawalFailure";

// Live answer of GET /core/v5/transfers/544399917 (2026-12-03).
const liveRejection =
  "A agência ou conta do destino estão incorretas. Por favor, confira os dados e tente novamente";

describe("Pagar.me bank_response classification", () => {
  it.each([
    liveRejection,
    "AGENCIA/CONTA INVALIDA OU INEXISTENTE",
    "Agência inválida",
    "Conta destino inexistente",
    "Número da conta incorreto",
    "Conta não encontrada no banco de destino",
    "Tipo de conta inválido",
    "Dígito verificador da conta inválido",
  ])("reads %j as an invalid destination account", (text) => {
    expect(classifyPagarmeBankResponse(text)).toBe(
      "DESTINATION_ACCOUNT_INVALID",
    );
  });

  it.each([
    "Conta encerrada",
    "CONTA DESTINO ENCERRADA",
    "Conta bloqueada",
    "Conta inativa",
    "Conta de destino cancelada",
  ])("reads %j as a closed or blocked destination account", (text) => {
    expect(classifyPagarmeBankResponse(text)).toBe(
      "DESTINATION_ACCOUNT_CLOSED",
    );
  });

  it.each([
    "CPF do favorecido divergente",
    "CNPJ/CPF do titular não confere",
    "Documento do titular inválido",
    "Titularidade divergente",
    "A conta não pertence ao CPF informado",
  ])("reads %j as a holder or document mismatch", (text) => {
    expect(classifyPagarmeBankResponse(text)).toBe(
      "DESTINATION_HOLDER_MISMATCH",
    );
  });

  it.each([
    "Transferência recusada pelo banco",
    "Erro no processamento da TED",
    "Horário não permitido",
    "Limite excedido",
  ])("falls back to a generic bank refusal for %j", (text) => {
    expect(classifyPagarmeBankResponse(text)).toBe("BANK_REJECTED");
  });

  it("gives no reason without text", () => {
    expect(classifyPagarmeBankResponse(undefined)).toBeNull();
    expect(classifyPagarmeBankResponse("")).toBeNull();
    expect(classifyPagarmeBankResponse("   ")).toBeNull();
  });
});

describe("Pagar.me withdrawal failure reason", () => {
  const transfer = {
    id: "544399917",
    amountCents: 1630,
    updatedAt: "2026-12-03T14:35:00.000Z",
  };
  const local = { ...transfer, id: `rejected_${"a".repeat(32)}` };

  it("classifies a failed transfer by its bank response", () => {
    expect(
      pagarmeWithdrawalFailureReason({
        ...transfer,
        status: "failed",
        bankResponse: liveRejection,
      }),
    ).toBe("DESTINATION_ACCOUNT_INVALID");
  });

  it("blames the provider for a failed transfer without bank response", () => {
    expect(
      pagarmeWithdrawalFailureReason({ ...transfer, status: "failed" }),
    ).toBe("PROVIDER_FAILED");
  });

  it("reads a canceled transfer as a provider cancellation", () => {
    expect(
      pagarmeWithdrawalFailureReason({ ...transfer, status: "canceled" }),
    ).toBe("PROVIDER_CANCELLED");
  });

  it("gives no reason while the transfer is not over", () => {
    for (const status of ["pending_transfer", "processing", "transferred"])
      expect(
        pagarmeWithdrawalFailureReason({
          ...transfer,
          status,
          bankResponse: liveRejection,
        }),
      ).toBeNull();
  });

  it("reads local rejections from the recorded cause", () => {
    const failedLocally = { ...local, status: "failed" };
    expect(
      pagarmeWithdrawalFailureReason(failedLocally, { cause: "NOT_SENT" }),
    ).toBe("NOT_SENT");
    expect(
      pagarmeWithdrawalFailureReason(failedLocally, {
        cause: "REFUSED",
        httpStatus: 403,
      }),
    ).toBe("PROVIDER_BALANCE_UNAVAILABLE");
    for (const httpStatus of [400, 404, 412, 422])
      expect(
        pagarmeWithdrawalFailureReason(failedLocally, {
          cause: "REFUSED",
          httpStatus,
          message: "invalid amount",
        }),
      ).toBe("PROVIDER_REJECTED");
  });

  it("gives no reason to a local rejection recorded before causes were kept", () => {
    expect(
      pagarmeWithdrawalFailureReason({ ...local, status: "failed" }),
    ).toBeNull();
  });

  it("alerts an operator for every reason except a withdrawal never sent", () => {
    expect(alertsOperator("NOT_SENT")).toBe(false);
    for (const reason of [
      "DESTINATION_ACCOUNT_INVALID",
      "DESTINATION_ACCOUNT_CLOSED",
      "DESTINATION_HOLDER_MISMATCH",
      "BANK_REJECTED",
      "PROVIDER_FAILED",
      "PROVIDER_CANCELLED",
      "PROVIDER_BALANCE_UNAVAILABLE",
      "PROVIDER_REJECTED",
    ] as const)
      expect(alertsOperator(reason)).toBe(true);
  });
});
