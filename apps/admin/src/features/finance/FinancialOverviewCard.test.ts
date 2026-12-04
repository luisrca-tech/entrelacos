import type { FinancialOverview, SiteAccess } from "@entrelacos/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FinancialOverviewCard } from "./FinancialOverviewCard";

const access: SiteAccess = {
  siteId: "site-a",
  userId: "admin-a",
  membershipId: "membership-a",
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
const overview: FinancialOverview = {
  siteId: "site-a",
  currency: "BRL",
  nominalReceivedCents: 10000,
  netReceivedCents: 10000,
  processingCents: 100,
  commissionCents: 200,
  awaitingReleaseCents: 10000,
  availableCents: null,
  pendingCommitmentsCents: 0,
  withdrawnCents: 0,
  refundedCents: 0,
  synchronizedAt: null,
  availability: "UNKNOWN",
  mode: "sandbox",
};
function render(
  props: Partial<Parameters<typeof FinancialOverviewCard>[0]> = {},
) {
  return renderToStaticMarkup(
    createElement(FinancialOverviewCard, {
      siteId: "site-a",
      access,
      overview,
      onRetry: vi.fn(),
      // "Today" in São Paulo, injected: never the real clock.
      today: "2026-12-02",
      ...props,
    }),
  );
}

describe("financial overview card", () => {
  it("shows financial amounts to an OWNER with explicit read-only site access", () => {
    const html = render({
      access: {
        ...access,
        userId: "owner-one",
        membershipRole: "OWNER",
        membershipId: null,
        capabilities: {
          ...access.capabilities,
          configureReceiving: false,
          requestWithdrawal: false,
        },
      },
    });
    expect(html).toContain("Disponível para saque");
    expect(html).toContain("Para onde foi o dinheiro");
    expect(html).toContain("100,00");
    expect(html).not.toMatch(/<form|<input|Solicitar saque|Confirme sua senha/);
    expect(html).not.toContain("Sacar para minha conta");
  });
  it("keeps private amounts hidden from missing, owner, assistant and other-site access", () => {
    for (const value of [
      null,
      { ...access, membershipRole: "OWNER" as const },
      { ...access, membershipRole: "SITE_ASSISTANT" as const },
      { ...access, siteId: "site-b" },
      { ...access, membershipId: null },
      {
        ...access,
        capabilities: { ...access.capabilities, readFinance: false },
      },
    ]) {
      const html = render({ access: value });
      expect(html).toContain("Acesso financeiro restrito");
      expect(html).not.toContain("Presentes recebidos");
      expect(html).not.toContain("100,00");
      expect(html).not.toContain("<button");
    }
  });

  it("never invents a zero balance while unavailable, loading or failed", () => {
    for (const props of [
      { overview: null },
      { overview: null, loading: true },
      { error: true },
    ]) {
      const html = render(props);
      expect(html).not.toContain("0,00");
      expect(html).not.toContain("Sacar para minha conta");
    }
    expect(render({ error: true })).toContain("Tentar novamente");
    expect(render({ overview: null })).toContain(
      "Resumo financeiro indisponível",
    );
    expect(render({ overview: null, loading: true })).toContain(
      "Consultando o saldo",
    );
  });

  it("keeps unknown/stale available funds distinct from recorded receipts and labels sandbox", () => {
    const html = render();
    expect(html).toContain("Presentes recebidos");
    expect(html).toContain("pagos pelos convidados · vocês recebem 100%");
    expect(html).not.toContain("já liberados");
    expect(html).toContain("103,00");
    expect(html).toContain("100,00");
    expect(html).toContain("Saldo indisponível");
    expect(html).toContain("Ainda não confirmado pela Pagar.me");
    expect(html).not.toMatch(/text-admin-success-text[^"]*">R\$\s0,00/);
    expect(html).not.toContain("Atualizado às");
    expect(html).toContain("Sandbox");
    const stale = render({
      overview: {
        ...overview,
        availability: "STALE",
        synchronizedAt: "2026-10-12T12:00:00.000Z",
      },
    });
    expect(stale).toContain("Saldo desatualizado");
    expect(stale).toContain("Saldo indisponível");
  });

  it("shows a current provider balance only from the valid matching projection", () => {
    const html = render({
      overview: {
        ...overview,
        availableCents: 5000,
        synchronizedAt: "2026-10-12T12:00:00.000Z",
        availability: "CURRENT",
        mode: "live",
      },
      withdrawAction: createElement(
        "a",
        { href: "/withdrawals" },
        "Sacar para minha conta",
      ),
    });
    expect(html).toContain("50,00");
    expect(html).toContain("Atualizado às 09:00");
    expect(html).toContain("Sacar para minha conta");
    expect(html).not.toContain("Sandbox");
    expect(html).not.toContain("<form");
  });

  it("shows pending withdrawals and refunds in the flow only when present", () => {
    const quiet = render();
    expect(quiet).not.toContain("Saques em andamento");
    expect(quiet).not.toContain("Reembolsado");
    const busy = render({
      overview: {
        ...overview,
        pendingCommitmentsCents: 1500,
        refundedCents: 700,
      },
    });
    expect(busy).toContain("Saques em andamento");
    expect(busy).toContain("15,00");
    expect(busy).toContain("Reembolsado");
    expect(busy).toContain("7,00");
  });

  it("shows where an unconfirmed balance went so the flow adds up to the gifts", () => {
    const html = render({
      overview: {
        ...overview,
        nominalReceivedCents: 15000,
        netReceivedCents: 15000,
        processingCents: 2478,
        commissionCents: 300,
        awaitingReleaseCents: 0,
      },
    });
    expect(html).toContain("R$\u00a0177,78");
    expect(html).toContain("Total acompanhado: R$\u00a0177,78");
    expect(html).toContain("Saldo ainda não confirmado");
    expect(html).toContain("R$\u00a0150,00");
    expect(html).not.toMatch(/Disponível para saque<\/dt>/);
  });

  it("shows the net under review when the current balance is zero", () => {
    const html = render({
      overview: {
        ...overview,
        nominalReceivedCents: 45000,
        netReceivedCents: 45000,
        processingCents: 2928,
        commissionCents: 900,
        awaitingReleaseCents: 0,
        availableCents: 0,
        synchronizedAt: "2026-11-04T09:31:00.000Z",
        availability: "CURRENT",
      },
    });
    expect(html).toContain("Total acompanhado: R$\u00a0488,28");
    // Not reported as available nor as released later: under review.
    expect(html).toContain("Em conferência");
    expect(html).not.toContain("Ainda não liberado pela Pagar.me");
    expect(html).toContain("R$\u00a0450,00");
    expect(html).toContain("bg-admin-text-secondary/30");
  });

  it("shows what is still to be released once, as an amount with no date", () => {
    const card = {
      ...overview,
      nominalReceivedCents: 1180,
      netReceivedCents: 1180,
      processingCents: 0,
      commissionCents: 0,
      awaitingReleaseCents: 0,
      cardAwaitingReleaseCents: 1180,
      nextRelease: { date: "2026-12-03", amountCents: 1180 },
      allPendingSameDate: true,
      availableCents: 0,
      synchronizedAt: "2026-12-02T12:00:00.000Z",
      availability: "CURRENT" as const,
    };
    const html = render({
      overview: card,
      datesLink: createElement("a", { href: "/payments" }, "ver datas"),
    });
    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("A liberar R$\u00a011,80");
    expect(text).not.toMatch(/previsto até|próxima liberação|03\/12/);
    expect(html).toContain('<a href="/payments">ver datas</a>');
    expect(text).not.toMatch(/Mais R\$|aguardando liberação|cerca de 2 dias/);
    const released = render({
      overview: {
        ...card,
        cardAwaitingReleaseCents: undefined,
        nextRelease: undefined,
        allPendingSameDate: undefined,
        availableCents: 1180,
      },
    }).replace(/<[^>]+>/g, "");
    expect(released).not.toContain("A liberar R$");
    const undated = render({
      overview: { ...overview, awaitingReleaseCents: 500 },
    }).replace(/<[^>]+>/g, "");
    expect(undated).toContain("A liberar R$\u00a05,00");
    expect(undated).not.toContain("previsto até");
    const undatedWithLink = render({
      overview: { ...overview, awaitingReleaseCents: 500 },
      datesLink: createElement("a", { href: "/payments" }, "ver datas"),
    });
    expect(undatedWithLink).not.toContain("ver datas");
  });

  it("states no date for the total and links to each gift's date when dates differ", () => {
    const html = render({
      overview: {
        ...overview,
        nominalReceivedCents: 3180,
        netReceivedCents: 3180,
        processingCents: 0,
        commissionCents: 0,
        awaitingReleaseCents: 0,
        cardAwaitingReleaseCents: 3180,
        nextRelease: { date: "2026-12-03", amountCents: 1180 },
        allPendingSameDate: false,
        availableCents: 0,
        synchronizedAt: "2026-12-02T12:00:00.000Z",
        availability: "CURRENT",
      },
      datesLink: createElement("a", { href: "/payments" }, "ver datas"),
    });
    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("A liberar R$\u00a031,80");
    expect(html).toContain('<a href="/payments">ver datas</a>');
    expect(text).not.toMatch(/previsto até|próxima liberação|03\/12/);
  });

  it("points to the gifts whose anticipation is pending, only when there are any", () => {
    const link = createElement("a", { href: "/payments" }, "ver presentes");
    const text = (count: number) =>
      render({ anticipationPending: { count, link } }).replace(/<[^>]+>/g, "");
    expect(text(1)).toContain("1 presente com antecipação pendente");
    expect(text(2)).toContain("2 presentes com antecipação pendente");
    expect(render({ anticipationPending: { count: 1, link } })).toContain(
      '<a href="/payments">ver presentes</a>',
    );
    expect(text(0)).not.toContain("antecipação pendente");
    expect(render().replace(/<[^>]+>/g, "")).not.toContain(
      "antecipação pendente",
    );
  });

  it("never states a generic release delay", () => {
    expect(render().replace(/<[^>]+>/g, "")).not.toMatch(
      /cerca de|é antecipado|dias úteis|em até \d+ dias/,
    );
  });

  it("rejects contradictory, cross-site or private financial response fields", () => {
    for (const invalid of [
      { ...overview, siteId: "site-b" },
      { ...overview, availableCents: 5000 },
      { ...overview, walletId: "private-account" },
    ]) {
      const html = render({ overview: invalid as FinancialOverview });
      expect(html).toContain("Resumo financeiro indisponível");
      expect(html).not.toContain("100,00");
      expect(html).not.toContain("private-account");
    }
  });
});

beforeEach(() => vi.stubGlobal("__APP_ENV__", "development"));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["development", "sandbox", true],
  ["production", "sandbox", false],
  ["development", "live", false],
  ["production", "live", false],
] as const)(
  "gates private notices by application and provider mode (%s, %s)",
  (environment, mode, visible) => {
    vi.stubGlobal("__APP_ENV__", environment);
    expect(
      render({ overview: { ...overview, mode } }).includes("Sandbox"),
    ).toBe(visible);
  },
);
