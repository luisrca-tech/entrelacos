import type {
  SiteAccess,
  WithdrawalIntent,
  WithdrawalNotReceivedReport,
} from "@entrelacos/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupportSite } from "../lib/supportContact";
import { SupportSiteProvider } from "./SupportLink";
import {
  RecentWithdrawals,
  WithdrawalHistoryView,
} from "./WithdrawalHistoryView";
import type { WithdrawalHistoryResult } from "./withdrawalHistory";

const access: SiteAccess = {
  siteId: "wedding-a",
  userId: "admin-a",
  membershipId: "member-a",
  membershipRole: "SITE_ADMIN",
  capabilities: {
    manageInvitations: true,
    manageMessages: true,
    manageCatalog: true,
    manageTeam: true,
    readFinance: true,
    configureReceiving: true,
    requestWithdrawal: false,
  },
};

const withdrawal: WithdrawalIntent = {
  id: "withdrawal-private-id",
  siteId: "wedding-a",
  amountCents: 10000,
  feeCents: 200,
  netCents: 9800,
  currency: "BRL",
  destinationVersion: 7,
  state: "PROCESSING",
  createdAt: "2026-10-12T10:00:00.000Z",
  updatedAt: "2026-10-12T11:00:00.000Z",
  mode: "live",
};

function render(
  result: WithdrawalHistoryResult,
  options: {
    siteId?: string;
    access?: SiteAccess | null;
    onRefresh?: () => void;
    now?: () => number;
    onReportNotReceived?: (
      withdrawalId: string,
    ) => Promise<WithdrawalNotReceivedReport>;
    site?: SupportSite | null;
  } = {},
) {
  return renderToStaticMarkup(
    createElement(
      SupportSiteProvider,
      { site: options.site ?? null },
      createElement(WithdrawalHistoryView, {
        siteId: options.siteId ?? "wedding-a",
        access: options.access === undefined ? access : options.access,
        result,
        onRefresh: options.onRefresh,
        now: options.now,
        onReportNotReceived: options.onReportNotReceived,
      }),
    ),
  );
}

describe("withdrawal history view", () => {
  it.each([
    ["missing access", null],
    ["another site", { ...access, siteId: "wedding-b" }],
    ["owner role", { ...access, membershipRole: "OWNER" }],
    ["assistant role", { ...access, membershipRole: "SITE_ASSISTANT" }],
    ["missing membership", { ...access, membershipId: null }],
    [
      "missing finance capability",
      {
        ...access,
        capabilities: { ...access.capabilities, readFinance: false },
      },
    ],
  ])("hides records and money with %s", (_reason, candidate) => {
    const html = render(
      { status: "ready", withdrawals: [withdrawal] },
      { access: candidate as SiteAccess | null },
    );

    expect(html).toContain("Acesso financeiro restrito");
    expect(html).not.toContain("R$");
    expect(html).not.toContain(withdrawal.id);
    expect(html).not.toContain("<button");
  });

  it.each([
    [{ status: "loading" }, "Consultando o histórico de saques"],
    [{ status: "unavailable" }, "Histórico de saques indisponível"],
    [{ status: "error" }, "Não foi possível consultar o histórico de saques."],
  ] as const)(
    "keeps %s distinct from a successful empty history",
    (result, message) => {
      const html = render(result as WithdrawalHistoryResult, {
        onRefresh: vi.fn(),
      });

      expect(html).toContain(message);
      expect(html).not.toContain("Ainda não há saques registrados");
      expect(html).not.toContain("R$");
      expect(html).not.toContain("0,00");
      expect(html).toContain(">Atualizar</button>");
      expect(html).not.toContain("Tentar novamente");
      if ((result as WithdrawalHistoryResult).status === "loading")
        expect(html).toContain('disabled=""');
    },
  );

  it("shows a separate empty state only for a successful empty history", () => {
    const html = render({ status: "ready", withdrawals: [] });

    expect(html).toContain("Ainda não há saques registrados.");
    expect(html).not.toContain("indisponível");
    expect(html).not.toContain("R$");
  });

  it.each([
    ["REQUESTED", "Solicitado"],
    ["AWAITING_AUTHORIZATION", "Aguardando autorização"],
    ["PROCESSING", "Em processamento"],
    ["COMPLETED", "Concluído pelo provedor"],
    // Ended or unconfirmed: the badge names it and the details explain it.
    ["FAILED", "Não concluído"],
    ["CANCELLED", "Cancelado"],
    ["UNKNOWN", "Em verificação"],
  ] as const)("shows the observed %s state as %s", (state, label) => {
    const html = render({
      status: "ready",
      withdrawals: [{ ...withdrawal, state }],
    });

    expect(html).toContain(label);
  });

  const bankAccountLink =
    'href="/sites/wedding-a/receiving/settings#bank-account"';

  it("tells the couple a wrong destination account is theirs to fix", () => {
    const html = render({
      status: "ready",
      withdrawals: [
        {
          ...withdrawal,
          state: "FAILED",
          failureReason: "DESTINATION_ACCOUNT_INVALID",
        },
      ],
    });

    expect(html).toContain("Não concluído");
    expect(html).toContain(
      "O banco recusou a transferência: a agência ou a conta de destino está incorreta.",
    );
    expect(html).toContain(
      "Precisa de ajuste nos seus dados bancários. Voltaram R$\u00a098,00 para o saldo disponível. Depois de corrigir, solicite de novo.",
    );
    expect(html).toContain(bankAccountLink);
    expect(html).toContain("Corrigir conta bancária</a>");
    // The summary replaces the generic status row.
    expect(html).not.toContain("Falha informada");
    expect(html).not.toContain("vamos verificar");
  });

  it.each([
    [
      "DESTINATION_ACCOUNT_CLOSED",
      "O banco recusou a transferência: a conta de destino está encerrada ou bloqueada.",
    ],
    [
      "DESTINATION_HOLDER_MISMATCH",
      "O banco recusou a transferência: a conta de destino não está no CPF ou CNPJ de quem recebe.",
    ],
  ] as const)("explains the couple's %s", (failureReason, summary) => {
    const html = render({
      status: "ready",
      withdrawals: [{ ...withdrawal, state: "FAILED", failureReason }],
    });

    expect(html).toContain(summary);
    expect(html).toContain("Precisa de ajuste nos seus dados bancários.");
    expect(html).toContain(bankAccountLink);
  });

  it.each([
    [
      "FAILED",
      "PROVIDER_FAILED",
      "A transferência não foi concluída.",
      "Problema do nosso lado, não nos seus dados — vamos verificar. Confira no saldo disponível o valor que voltou.",
    ],
    [
      "CANCELLED",
      "PROVIDER_CANCELLED",
      "A transferência foi cancelada.",
      "Problema do nosso lado, não nos seus dados — vamos verificar. Confira no saldo disponível o valor que voltou.",
    ],
    [
      "FAILED",
      "PROVIDER_REJECTED",
      "O pedido de transferência foi recusado.",
      "Problema do nosso lado, não nos seus dados — vamos verificar. Nada foi debitado do seu saldo.",
    ],
  ] as const)(
    "tells the couple %s/%s is on our side",
    (state, failureReason, summary, detail) => {
      const html = render({
        status: "ready",
        withdrawals: [{ ...withdrawal, state, failureReason }],
      });

      expect(html).toContain(summary);
      expect(html).toContain(detail);
      expect(html).not.toContain("Corrigir conta bancária");
    },
  );

  it("does not claim a generic bank refusal is unrelated to the couple's data", () => {
    const html = render({
      status: "ready",
      withdrawals: [
        { ...withdrawal, state: "FAILED", failureReason: "BANK_REJECTED" },
      ],
    });

    expect(html).toContain("O banco recusou a transferência.");
    expect(html).toContain(
      "Não conseguimos identificar o motivo informado pelo banco; vamos verificar. Voltaram R$\u00a098,00 para o saldo disponível.",
    );
    expect(html).not.toContain("não nos seus dados");
  });

  it("tells the couple an unreleased balance is a matter of time", () => {
    const html = render({
      status: "ready",
      withdrawals: [
        {
          ...withdrawal,
          state: "FAILED",
          failureReason: "PROVIDER_BALANCE_UNAVAILABLE",
        },
      ],
    });

    expect(html).toContain("Esse valor ainda não foi liberado para saque.");
    expect(html).toContain(
      "Não houve problema nos seus dados. Nada foi debitado do seu saldo. Tente de novo mais tarde.",
    );
    expect(html).not.toContain("Problema do nosso lado");
  });

  it("tells the couple a withdrawal never sent can be requested again", () => {
    const html = render({
      status: "ready",
      withdrawals: [
        { ...withdrawal, state: "FAILED", failureReason: "NOT_SENT" },
      ],
    });

    expect(html).toContain("O saque não foi enviado.");
    expect(html).toContain(
      "Não houve problema nos seus dados; você pode solicitar de novo. Nada foi debitado do seu saldo.",
    );
    expect(html).not.toContain("vamos verificar");
    expect(html).not.toContain("Corrigir conta bancária");
  });

  it("claims no amount back for a failure recorded without a reason", () => {
    const html = render({
      status: "ready",
      withdrawals: [{ ...withdrawal, state: "FAILED" }],
    });

    expect(html).toContain("Não concluído");
    expect(html).not.toContain("Falha informada");
    expect(html).toContain("Confira no saldo disponível o valor que voltou.");
    expect(html).not.toContain("O valor voltou");
    expect(html).not.toContain("recusou");
    expect(html).not.toContain("vamos verificar");
  });

  it("tells the couple an unconfirmed result is being checked on our side", () => {
    const html = render({
      status: "ready",
      withdrawals: [{ ...withdrawal, state: "UNKNOWN" }],
    });

    expect(html).toContain(
      "Estamos confirmando o resultado da transferência. O valor fica reservado até lá.",
    );
    // The badge already says it is being checked.
    expect(html).not.toContain("Resultado em verificação");
  });

  it("shows BRL amount, fee, net, São Paulo date and hides private identifiers", () => {
    const html = render({ status: "ready", withdrawals: [withdrawal] });

    expect(html).toContain("R$");
    expect(html).toContain("100,00");
    expect(html).toContain("2,00");
    expect(html).toContain("98,00");
    expect(html).toContain("12/10/2026");
    expect(html).toContain("07:00");
    expect(html).toContain("Atualizado em");
    expect(html).toContain("08:00");
    expect(html).not.toContain(withdrawal.id);
    expect(html).not.toContain("destinationVersion");
    expect(html).not.toContain("conta bancária");
  });

  it("clearly marks sandbox values as test money", () => {
    const html = render({
      status: "ready",
      withdrawals: [{ ...withdrawal, mode: "sandbox" }],
    });

    expect(html).toContain("Sandbox");
    expect(html).toContain("valores de teste");
  });

  it("does not present provider completion as bank receipt", () => {
    const html = render({
      status: "ready",
      withdrawals: [{ ...withdrawal, state: "COMPLETED" }],
    });

    expect(html).toContain("Concluído pelo provedor");
    expect(html).toContain("não confirma o crédito na conta bancária");
  });

  it("shows only the read refresh action", () => {
    const html = render(
      { status: "ready", withdrawals: [withdrawal] },
      { onRefresh: vi.fn() },
    );

    expect(html).toContain(">Atualizar</button>");
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).not.toContain("Solicitar saque");
    expect(html).not.toContain("Repetir saque");
  });

  it.each([
    [
      "private provider data",
      [{ ...withdrawal, providerReference: "private-provider-payload" }],
    ],
    ["another site", [{ ...withdrawal, siteId: "wedding-b" }]],
    ["duplicate records", [withdrawal, { ...withdrawal }]],
    ["contradictory fee and net", [{ ...withdrawal, netCents: 9900 }]],
    [
      "an update before creation",
      [{ ...withdrawal, updatedAt: "2026-10-12T09:59:59.000Z" }],
    ],
    ["invalid timestamps", [{ ...withdrawal, createdAt: "tomorrow" }]],
  ] as const)(
    "replaces ready data with %s by a generic error",
    (_reason, records) => {
      const html = render({
        status: "ready",
        withdrawals: records as unknown as WithdrawalIntent[],
      });

      expect(html).toContain(
        "Não foi possível consultar o histórico de saques.",
      );
      expect(html).not.toContain("private-provider-payload");
      expect(html).not.toContain("R$");
    },
  );
});

beforeEach(() => vi.stubGlobal("__APP_ENV__", "development"));
afterEach(() => vi.unstubAllGlobals());

it("shows actual terminal debit and fee with the unused maximum returned", () => {
  const html = render({
    status: "ready",
    withdrawals: [
      {
        ...withdrawal,
        state: "COMPLETED",
        feeSemantics: "MAXIMUM",
        settlement: {
          totalDebitCents: 9800,
          feeCents: 0,
          netCents: 9800,
          releasedCents: 200,
        },
      },
    ],
  });
  expect(html).toContain("Valor do saque");
  expect(html).not.toContain("Taxa efetiva");
  expect(html).toContain("Reserva liberada");
});

it("shows the actual higher live net after settlement without changing the consent minimum", () => {
  const html = render({
    status: "ready",
    withdrawals: [
      {
        ...withdrawal,
        state: "COMPLETED",
        feeSemantics: "MAXIMUM_WITH_MINIMUM_NET",
        settlement: {
          totalDebitCents: 10000,
          feeCents: 100,
          netCents: 9900,
          releasedCents: 0,
        },
      },
    ],
  });
  expect(html).toContain("99,00");
  expect(html).not.toContain("98,00");
});
it("labels the live pre-settlement net as a minimum", () => {
  const html = render({
    status: "ready",
    withdrawals: [{ ...withdrawal, feeSemantics: "MAXIMUM_WITH_MINIMUM_NET" }],
  });
  expect(html).toContain("Líquido mínimo");
  expect(html).toContain("Taxa máxima");
});

it("shows one withdrawal amount without fee or net divisions when there is no fee", () => {
  const html = render({
    status: "ready",
    withdrawals: [
      {
        ...withdrawal,
        feeSemantics: "MAXIMUM_WITH_MINIMUM_NET",
        feeCents: 0,
        netCents: withdrawal.amountCents,
      },
    ],
  });
  expect(html).toContain("Valor do saque");
  expect(html).not.toMatch(
    /Taxa máxima|Débito máximo|Líquido mínimo|Valor líquido/,
  );
});

it("marks each state with a colored badge", () => {
  const html = render({
    status: "ready",
    withdrawals: [
      { ...withdrawal, state: "COMPLETED" },
      { ...withdrawal, id: "withdrawal-b", state: "FAILED" },
    ],
  });
  expect(html).toMatch(/bg-admin-success-subtle[^"]*">Concluído</);
  expect(html).toMatch(/bg-admin-danger-subtle[^"]*">Não concluído</);
  expect(html).toContain("Detalhes");
});

describe("dispatch forecast in the history", () => {
  // Requested 2026-12-03 23:55 in São Paulo, after the 15h cutoff.
  const late = {
    ...withdrawal,
    createdAt: "2026-12-04T02:55:00.000Z",
    updatedAt: "2026-12-04T02:56:00.000Z",
  };
  const text = (html: string) => html.replace(/<[^>]+>/g, " ");

  it("shows when a processing withdrawal is expected to leave", () => {
    const html = render(
      { status: "ready", withdrawals: [late] },
      { now: () => Date.parse("2026-12-04T13:00:00Z") },
    );
    expect(text(html)).toContain("Previsão de envio: sexta, 04/12");
  });

  it("says it was sent, without a new date, once the forecast day passed", () => {
    // Monday 07/12 09:59 in São Paulo: one minute before the late threshold.
    const html = render(
      { status: "ready", withdrawals: [late] },
      { now: () => Date.parse("2026-12-07T12:59:00Z") },
    );
    expect(text(html)).toContain(
      "Enviado ao banco. A confirmação pode levar até 1 dia útil.",
    );
    expect(text(html)).not.toContain("Previsão de envio");
  });

  it("keeps an ambiguous withdrawal visible as its own status, without a forecast", () => {
    // Tracking lives here: an unknown or never-sent outcome stays listed.
    const html = render(
      {
        status: "ready",
        withdrawals: [
          { ...late, state: "UNKNOWN" },
          { ...late, id: "withdrawal-b", state: "REQUESTED" },
        ],
      },
      { now: () => Date.parse("2026-12-04T13:00:00Z") },
    );
    expect(html).toMatch(/">Em verificação</);
    expect(html).toMatch(/">Solicitado</);
    expect(text(html)).not.toContain("Previsão de envio");
    // The one case where the couple must wait, said under the date.
    expect(text(html)).toContain(
      "Aguarde a verificação antes de pedir outro saque.",
    );
  });

  it("offers one discreet 'Não recebi' line once the withdrawal is late", () => {
    const html = render(
      { status: "ready", withdrawals: [late] },
      {
        now: () => Date.parse("2026-12-07T13:00:00Z"),
        onReportNotReceived: vi.fn(),
      },
    );
    expect(text(html)).toContain(
      "O banco pode já ter creditado; a confirmação às vezes atrasa.",
    );
    expect(html).toMatch(/<button type="button"[^>]*>Não recebi<\/button>/);
    // One line replaces the forecast; no second line says the same.
    expect(text(html)).not.toContain("Enviado ao banco");
    expect(text(html)).not.toContain("Previsão de envio");
    expect(html).not.toContain('role="alert"');
  });

  it("explains the delay without the action for a read-only viewer", () => {
    const html = render(
      { status: "ready", withdrawals: [late] },
      { now: () => Date.parse("2026-12-07T13:00:00Z") },
    );
    expect(text(html)).toContain(
      "O banco pode já ter creditado; a confirmação às vezes atrasa.",
    );
    expect(html).not.toContain("Não recebi");
  });

  it("shows when the team was told and a prefilled WhatsApp link", () => {
    const html = render(
      {
        status: "ready",
        withdrawals: [
          {
            ...late,
            notReceivedReport: {
              reportedAt: "2026-12-07T13:30:00.000Z",
              transferReference: "544417786",
            },
          },
        ],
      },
      {
        now: () => Date.parse("2026-12-08T13:00:00Z"),
        onReportNotReceived: vi.fn(),
        site: { displayName: "Ana & Bia" },
      },
    );
    expect(text(html)).toContain("Avisamos nossa equipe em 07/12.");
    expect(html).not.toContain("Não recebi");
    const href = /href="(https:\/\/wa\.me\/[^"]+)"/.exec(html)?.[1];
    expect(href).toBeDefined();
    expect(
      new URL((href ?? "").replaceAll("&amp;", "&")).searchParams.get("text"),
    ).toBe(
      "Olá! Sou do site Ana & Bia. Meu saque de R$ 98,00, pedido em 03/12 (transferência 544417786), ainda não chegou na minha conta.",
    );
    expect(html).toMatch(/>Falar no WhatsApp<\/a>/);
  });

  it("shows no forecast for completed or failed withdrawals", () => {
    const html = render(
      {
        status: "ready",
        withdrawals: [
          { ...late, state: "COMPLETED" },
          { ...late, id: "withdrawal-b", state: "FAILED" },
        ],
      },
      { now: () => Date.parse("2026-12-04T13:00:00Z") },
    );
    expect(text(html)).not.toContain("Previsão de envio");
    expect(text(html)).not.toContain("Enviado ao banco");
  });
});

it("lists only the three latest withdrawals on the overview", () => {
  const withdrawals = ["a", "b", "c", "d"].map((id, index) => ({
    ...withdrawal,
    id: `withdrawal-${id}`,
    netCents: 9800 - index * 100,
    feeCents: 200 + index * 100,
  }));
  const html = renderToStaticMarkup(
    createElement(RecentWithdrawals, {
      siteId: "wedding-a",
      access,
      result: { status: "ready", withdrawals },
      viewAll: createElement("a", { href: "/withdrawals" }, "Ver todos"),
    }),
  );
  expect(html).toContain("Últimos saques");
  expect(html).toContain("Ver todos");
  expect(html.match(/<li\b/g)).toHaveLength(3);
  expect(html).not.toContain("95,00");
  const restricted = renderToStaticMarkup(
    createElement(RecentWithdrawals, {
      siteId: "wedding-a",
      access: null,
      result: { status: "ready", withdrawals },
      viewAll: createElement("a", { href: "/withdrawals" }, "Ver todos"),
    }),
  );
  expect(restricted).not.toContain("R$");
  expect(restricted).not.toContain("Ver todos");
});
