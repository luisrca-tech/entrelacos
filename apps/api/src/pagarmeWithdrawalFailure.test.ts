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
    "Agência ou conta do favorecido inválida",
    "Dados bancários incorretos",
    "Conta salário não aceita TED",
    "Conta do favorecido não é válida",
    "A conta de destino não foi encontrada",
    "A conta não existe",
    "Agência ou conta do favorecido divergente",
    "Invalid account",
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
    "Agência encerrada",
    "Contas encerradas",
    "CONTA İNATIVA",
    "Account closed",
    "A conta de destino informada está encerrada",
    "Encerrada a conta do favorecido",
    "Conta não está ativa",
    "Conta destino encerrada, valor devolvido à origem",
    "Conta encerrada. Titular não está bloqueado",
    "Conta de destino encerrada. Valor devolvido para a conta de origem",
    "A conta 12.345-6 está encerrada",
    "Sua conta não se encontra ativa",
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
    "CPF do favorecido diverge do titular da conta",
    "A conta corrente não está inativa, mas o CPF não confere",
    "Favorecido inválido",
    "Dados do favorecido incorretos",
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
    "Transferência cancelada pelo banco. Conta corrente de origem sem saldo",
    "Conta de origem com saldo bloqueado",
    "Valor bloqueado na conta por segurança",
    "Favorecido com pendência",
    "Saldo insuficiente na conta. Transferência cancelada",
    "Conta sem saldo. Operação cancelada pelo banco",
    "A conta não permite transferências acima do limite",
    "Horário não permite transferência. Conta ok",
    "O banco não aceita transferências de conta de pessoa jurídica",
    "Valor divergente do saldo da conta",
    "Conta do recebedor bloqueada",
    "Conta da Pagar.me bloqueada",
    "Conta bancária de origem inativa",
    "Transferência para a conta do favorecido foi cancelada pelo banco",
    "Transferência para a conta foi bloqueada por suspeita de fraude",
    "Saldo da conta insuficiente, valor inválido",
    "Valor inválido para o documento",
    "Source account blocked",
    "Documento não está inválido",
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

  it("blames the provider for a failed transfer read without bank response", () => {
    expect(
      pagarmeWithdrawalFailureReason(
        { ...transfer, status: "failed" },
        undefined,
        true,
      ),
    ).toBe("PROVIDER_FAILED");
  });

  it("gives no reason to a failed transfer recorded before bank responses were kept", () => {
    expect(
      pagarmeWithdrawalFailureReason({ ...transfer, status: "failed" }),
    ).toBeNull();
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
