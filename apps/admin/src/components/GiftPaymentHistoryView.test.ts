// @vitest-environment jsdom

import type {
  FinancialOverview,
  GiftPurchaseHistoryDetailPage,
  GiftPurchaseHistoryPage,
  MeResponse,
  SiteAccess,
} from "@entrelacos/contracts";
import { toast } from "@entrelacos/ui";
import {
  act,
  createElement,
  Fragment,
  StrictMode,
  useInsertionEffect,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toReleaseLine } from "./cardRelease";
import {
  GiftPaymentHistoryView,
  historySampleStatus,
} from "./GiftPaymentHistoryView";
import type { HistoryPorts } from "./giftPaymentHistory";
import { createPanelActorOwner } from "./panelActor";

const now = Date.parse("2026-10-13T16:00:00Z");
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
const actor: MeResponse = {
  user: {
    id: "admin-a",
    name: "Admin",
    email: "admin@example.test",
    role: "SITE_ADMIN",
  },
  session: { id: "session-a", expiresAt: "2026-10-20T16:00:00Z" },
  siteId: access.siteId,
  memberships: [access],
};
const original = {
  siteId: access.siteId,
  mode: "sandbox" as const,
  orderId: "order-a",
  quoteId: "quote-a",
  giftId: "gift-a",
  titleSnapshot: "Lua de mel privada",
  method: "PIX" as const,
  currency: "BRL" as const,
  purchasedAtMicros: "100",
  destinationVersion: 1,
  policyVersion: "policy-a",
  binding: "AVAILABLE" as const,
  quoted: {
    nominalCents: 10000,
    commissionCents: 1000,
    processingCents: 0,
    totalCents: 11000,
  },
};
const page: GiftPurchaseHistoryPage = {
  scope: { siteId: access.siteId, mode: "sandbox", policy: "SITE_HISTORY" },
  consistency: "PER_READ",
  readObservedAtMicros: "10000",
  currentKnowledge: "UNKNOWN",
  sourceOrdering: "UNAVAILABLE",
  items: [original],
  nextCursor: null,
};
const { items: _items, ...envelope } = page;
const detail: GiftPurchaseHistoryDetailPage = {
  ...envelope,
  originalPurchase: original,
  coverage: {
    payments: "AVAILABLE",
    receipts: "AVAILABLE",
    reversals: "UNAVAILABLE",
    bankSettlement: "UNAVAILABLE",
  },
  retainedPayments: [
    {
      paymentId: "payment-a",
      attemptId: "attempt-a",
      orderId: "order-a",
      currency: "BRL",
      recordedState: "RESTRICTED",
      createdAtMicros: "200",
      observedAtMicros: null,
      grossCents: null,
      processingCents: 0,
      commissionCents: null,
      recipientNetCents: null,
    },
  ],
  validatedHistoricalReceipts: [
    {
      effectId: "effect-a",
      paymentId: "payment-earlier",
      orderId: "order-a",
      currency: "BRL",
      recipientCreditCents: 10000,
      postedAtMicros: "400",
      sourceObservedAtMicros: "300",
      source: "CORRELATED_STORED_POSTING",
    },
  ],
};
const roots: Root[] = [],
  owners: ReturnType<typeof createPanelActorOwner>[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  for (const owner of owners.splice(0)) owner.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
async function mounted(strict = false, initialHistory = page) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const owner = createPanelActorOwner({
    request: async () => structuredClone(actor),
    now: () => now,
  });
  owners.push(owner);
  await owner.load();
  let reply: unknown = { history: initialHistory };
  const request = vi.fn(async () => reply);
  const ports: HistoryPorts = { owner, request, now: () => now };
  let props = {
    siteId: access.siteId,
    access: structuredClone(access) as SiteAccess | null,
    sessionEpoch: owner.getSnapshot().sessionEpoch,
    ports,
  };
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  roots.push(root);
  const beforeEffects: string[] = [];
  function BeforeEffects() {
    useInsertionEffect(() => {
      beforeEffects.push(node.textContent ?? "");
    });
    return null;
  }
  async function render(next = props) {
    props = next;
    await act(async () =>
      root.render(
        strict
          ? createElement(
              StrictMode,
              null,
              createElement(
                Fragment,
                null,
                createElement(GiftPaymentHistoryView, props),
                createElement(BeforeEffects),
              ),
            )
          : createElement(
              Fragment,
              null,
              createElement(GiftPaymentHistoryView, props),
              createElement(BeforeEffects),
            ),
      ),
    );
  }
  await render();
  return {
    node,
    owner,
    request,
    ports,
    props,
    render,
    beforeEffects,
    setReply(value: unknown) {
      reply = value;
    },
  };
}
async function click(node: HTMLElement, label: string) {
  const button = [...node.querySelectorAll("button")].find(
    (value) =>
      value.textContent === label || value.getAttribute("aria-label") === label,
  );
  expect(button, label).toBeTruthy();
  await act(async () => button?.click());
}
describe("mounted gift history", () => {
  it.each([
    ["platformAdjustmentOwedCents", "a creditar"],
    ["platformAdjustmentFundedCents", "creditado"],
  ] as const)(
    "shows actual fees and %s for a recorded receipt",
    async (field, label) => {
      const history = structuredClone(detail);
      const receipt = history.validatedHistoricalReceipts[0];
      history.retainedPayments = [
        {
          ...history.retainedPayments[0],
          paymentId: receipt.paymentId,
          observedAtMicros: receipt.sourceObservedAtMicros,
          recordedState: "RECEIVED",
          grossCents: 11000,
          processingCents: 100,
          commissionCents: 1000,
          recipientNetCents: 9900,
          [field]: 100,
        },
      ];
      receipt.recipientCreditCents = 9900;
      const f = await mounted();
      f.setReply({ history });
      await click(f.node, "Ver detalhes de Lua de mel privada");
      expect(document.body.textContent).not.toContain("Taxas registradas");
      expect(document.body.textContent).toContain(
        `Ajuste do Entrelaços ${label} · R$ 1,00`,
      );
    },
  );

  it("shows the combined fees in purchase details without changing the couple's net", async () => {
    const purchase = structuredClone(detail);
    purchase.originalPurchase.quoted.processingCents = 321;
    purchase.originalPurchase.quoted.totalCents = 11321;
    const f = await mounted(false, {
      ...page,
      items: [purchase.originalPurchase],
    });
    f.setReply({ history: purchase });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    const total = [...document.querySelectorAll("dt")].find(
      (node) => node.textContent === "Total da compra",
    );
    expect(total?.nextElementSibling?.textContent).toMatch(/R\$\s*113,21/);
    expect(document.body.textContent).not.toContain(
      "Os valores acima vêm da cotação da compra",
    );
    const row = [...document.querySelectorAll("dt")].find(
      (node) => node.textContent === "Taxas",
    );
    expect(row?.nextElementSibling?.textContent).toMatch(/− R\$\s*13,21/);
    expect(document.body.textContent).not.toMatch(/Comissão|Processamento/);
    const net = [...document.querySelectorAll("dt")].find(
      (node) => node.textContent === "Para vocês",
    );
    expect(net?.nextElementSibling?.textContent).toMatch(/R\$\s*100,00/);
  });
  it("does not announce an API failure during a successful initial mount", async () => {
    const error = vi.spyOn(toast, "error");
    await mounted(true);
    expect(document.body.textContent).toContain("Lua de mel privada");
    expect(error).not.toHaveBeenCalled();
  });
  it("denies SSR private data and props-only authority", () => {
    const html = renderToStaticMarkup(
      createElement(GiftPaymentHistoryView, {
        siteId: access.siteId,
        access,
        sessionEpoch: 7,
      }),
    );
    expect(html).toContain("Acesso financeiro restrito");
    expect(html).not.toMatch(/Lua de mel|R\$|<button/);
  });
  it("mounts once under StrictMode and separates quote, samples, receipts and unknown current state", async () => {
    const f = await mounted(true);
    expect(f.request).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("Lua de mel privada");
    f.setReply({ history: detail });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Detalhes do presente");
    expect(f.node.querySelector("thead")?.textContent).toContain(
      "Total da compra",
    );
    expect(document.body.textContent).not.toContain("Convidado pagou");
    expect(document.body.textContent).toContain(
      "Pagamento estornado ou cancelado",
    );
    expect(document.body.textContent).not.toContain(
      "Crédito registrado para vocês",
    );
    expect(document.body.textContent).toContain(
      "O saldo disponível e os saques ficam na visão geral de Recebimentos.",
    );
    expect(document.body.textContent).not.toContain("Consultas deste contexto");
    expect(document.body.textContent).toContain("Data não registrada");
    expect(document.body.textContent).toContain("0,00");
    expect(document.body.textContent).toContain("110,00");
    expect(document.body.textContent).toContain("100,00");
    expect(f.node.querySelector("[data-selected=true]")).toBeTruthy();
    expect(
      f.node.querySelector("[aria-expanded=true]")?.getAttribute("aria-label"),
    ).toBe("Ver detalhes de Lua de mel privada");
    await vi.waitFor(() =>
      expect(document.activeElement?.id).toBe("gift-payment-detail-title"),
    );
    expect(document.body.textContent).not.toMatch(
      /Saldo disponível|Reembolso disponível|Recebido no banco/,
    );
  });
  it("does not present the stored quote as an event when no financial observation is available", async () => {
    const f = await mounted();
    f.setReply({
      history: {
        ...detail,
        retainedPayments: [],
        validatedHistoricalReceipts: [],
      },
    });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    expect(document.body.textContent).toContain("Total da compra");
    expect(document.body.textContent).toContain(
      "Nenhum pagamento ou crédito registrado nesta consulta.",
    );
    expect(document.body.textContent).not.toMatch(
      /Compra registrada|Pagamento confirmado|Pagamento recebido/,
    );
  });
  it("retains receipt after close/reopen, retry and explicit navigation restart", async () => {
    const f = await mounted();
    f.setReply({ history: detail });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    // The retained detail stays visible through its recorded payment.
    expect(document.body.textContent).toContain(
      "Pagamento estornado ou cancelado",
    );
    expect(document.body.textContent).not.toContain(
      "Consultar histórico novamente",
    );
    expect(document.body.textContent).not.toContain("Fechar detalhe");
    await click(document.body, "Fechar");
    f.setReply({
      history: {
        ...detail,
        retainedPayments: [],
        validatedHistoricalReceipts: [],
      },
    });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    // The retained detail stays visible through its recorded payment.
    expect(document.body.textContent).toContain(
      "Pagamento estornado ou cancelado",
    );
    await click(document.body, "Fechar");
    f.request.mockRejectedValueOnce(new Error("private upstream secret"));
    await click(f.node, "Ver detalhes de Lua de mel privada");
    // The retained detail stays visible through its recorded payment.
    expect(document.body.textContent).toContain(
      "Pagamento estornado ou cancelado",
    );
    expect(document.body.textContent).not.toContain("private upstream");
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error("Missing payment dialog");
    await click(dialog, "Tentar consulta novamente");
    // The retained detail stays visible through its recorded payment.
    expect(document.body.textContent).toContain(
      "Pagamento estornado ou cancelado",
    );
  });
  it("masks before effects on site/access/session replacement and native invalidation", async () => {
    const f = await mounted();
    expect(document.body.textContent).toContain("Lua de mel privada");
    await f.render({
      ...f.props,
      access: {
        ...access,
        capabilities: { ...access.capabilities, readFinance: false },
      },
    });
    expect(f.beforeEffects.at(-1)).not.toMatch(/Lua de mel|R\$/);
    expect(document.body.textContent).not.toMatch(/Lua de mel|R\$/);
    expect(document.body.textContent).toContain("Acesso financeiro restrito");
    await f.render(f.props);
    await act(async () => f.owner.invalidate(false));
    expect(document.body.textContent).not.toMatch(/Lua de mel|R\$/);
  });
  it("rebinds same-object ports until an authoritative refresh resets admissions", async () => {
    const f = await mounted(true);
    f.ports.request = vi.fn(async () => ({ history: { ...page, items: [] } }));
    await f.render();
    expect(document.body.textContent).toContain("Lua de mel privada");
    await click(f.node, "Atualizar lista");
    expect(document.body.textContent).not.toContain("Lua de mel privada");
    expect(f.ports.request).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain("de 64");
  });
  it("masks late native-getter access changes in the committed DOM before effects", async () => {
    let exercised = 0;
    for (let boundary = 1; boundary <= 20; boundary++) {
      const f = await mounted();
      const native = f.owner.getSnapshot;
      let reads = 0,
        changed = false;
      Object.defineProperty(f.owner, "getSnapshot", {
        configurable: true,
        get() {
          if (++reads === boundary) {
            changed = true;
            if (f.props.access) f.props.access.capabilities.readFinance = false;
          }
          return native;
        },
      });
      await f.render();
      if (changed) {
        exercised++;
        expect(
          f.beforeEffects.at(-1),
          `render native getter ${boundary}`,
        ).not.toMatch(/Lua de mel|R\$/);
        expect(document.body.textContent).not.toMatch(/Lua de mel|R\$/);
      }
    }
    expect(exercised).toBeGreaterThan(1);
  });
  it("shows totals from the financial overview and never invents them", async () => {
    const f = await mounted();
    expect(document.body.textContent).toContain("Presentes com pagamento1");
    expect(document.body.textContent).toContain(
      "Pago pelos convidadosIndisponível",
    );
    await f.render({
      ...f.props,
      totals: {
        loading: false,
        overview: {
          siteId: access.siteId,
          currency: "BRL",
          nominalReceivedCents: 1000,
          netReceivedCents: 881,
          processingCents: 99,
          commissionCents: 20,
          awaitingReleaseCents: 52600,
          availableCents: null,
          pendingCommitmentsCents: 0,
          withdrawnCents: 0,
          refundedCents: 0,
          synchronizedAt: null,
          availability: "UNKNOWN",
          mode: "sandbox",
        },
      },
    } as typeof f.props);
    expect(document.body.textContent).toMatch(
      /Pago pelos convidadosR\$\s10,00em presentes já pagos/,
    );
    expect(document.body.textContent).not.toContain("já liberados");
    expect(document.body.textContent).not.toContain("Você recebe");
    expect(document.body.textContent).toContain(
      "Disponível para saqueIndisponível",
    );
    // The to-release card states the overview's figure, with no date.
    expect(f.node.querySelectorAll("dl > div")).toHaveLength(4);
    expect(f.node.querySelector("dl")?.textContent).toMatch(
      /A liberarR\$\s526,00$/,
    );
  });
  it("keeps the to-release card pending until the overview arrives", async () => {
    const f = await mounted();
    expect(f.node.querySelector("dl")?.textContent).toContain(
      "A liberarIndisponível",
    );
    await f.render({
      ...f.props,
      totals: { loading: true, overview: null },
    } as typeof f.props);
    expect(f.node.querySelector("dl")?.textContent).toContain(
      "A liberarConsultando…",
    );
  });
  it("shows the overview's to-release total as a 4th card with no date, even with card money held", async () => {
    const overview: FinancialOverview = {
      siteId: access.siteId,
      currency: "BRL",
      nominalReceivedCents: 1180,
      netReceivedCents: 1180,
      processingCents: 0,
      commissionCents: 0,
      awaitingReleaseCents: 0,
      cardAwaitingReleaseCents: 1180,
      nextRelease: { date: "2026-12-03", amountCents: 1180 },
      allPendingSameDate: true,
      availableCents: 0,
      pendingCommitmentsCents: 0,
      withdrawnCents: 0,
      refundedCents: 0,
      synchronizedAt: "2026-12-02T12:00:00.000Z",
      availability: "CURRENT",
      mode: "sandbox",
    };
    const f = await mounted();
    await f.render({
      ...f.props,
      totals: { loading: false, overview },
    } as typeof f.props);
    expect(document.body.textContent).toMatch(/Disponível para saqueR\$\s0,00/);
    const cards = [...f.node.querySelectorAll("dl > div")].map(
      (card) => card.textContent,
    );
    expect(cards).toHaveLength(4);
    // The same figure as the "A liberar" line on the overview.
    expect(cards[3]).toBe("A liberarR$\u00a011,80");
    expect(toReleaseLine(overview, "2026-12-02")?.text).toBe(
      cards[3]?.replace("A liberar", "A liberar "),
    );
    const totals = f.node.querySelector("dl")?.textContent ?? "";
    expect(totals).not.toMatch(/previsto|próxima|até|03\/12/);
    expect(
      f.node.querySelector("dl > div:last-child dd")?.className,
    ).not.toContain("success");
  });
  it("shows a zero to-release card when nothing is pending and drops the quote footer", async () => {
    const f = await mounted();
    await f.render({
      ...f.props,
      totals: {
        loading: false,
        overview: {
          siteId: access.siteId,
          currency: "BRL",
          nominalReceivedCents: 1180,
          netReceivedCents: 1180,
          processingCents: 0,
          commissionCents: 0,
          awaitingReleaseCents: 0,
          availableCents: 1180,
          pendingCommitmentsCents: 0,
          withdrawnCents: 0,
          refundedCents: 0,
          synchronizedAt: "2026-12-02T12:00:00.000Z",
          availability: "CURRENT",
          mode: "sandbox",
        },
      },
    } as typeof f.props);
    expect(document.body.textContent).toMatch(
      /Disponível para saqueR\$\s11,80/,
    );
    expect([...f.node.querySelectorAll("dl > div")].at(-1)?.textContent).toBe(
      "A liberarR$\u00a00,00",
    );
    expect(document.body.textContent?.match(/A liberar/g)).toHaveLength(1);
    expect(document.body.textContent).not.toContain(
      "Valores conforme a cotação do momento da compra",
    );
  });
  it("marks every row with a decorative details icon inside its one button", async () => {
    const history = structuredClone(page);
    history.items = [
      original,
      {
        ...original,
        orderId: "order-b",
        quoteId: "quote-b",
        giftId: "gift-b",
        purchasedAtMicros: "90",
        titleSnapshot: "Jantar a dois",
      },
    ];
    const f = await mounted(false, history);
    expect(f.node.querySelector("thead th:last-child")?.textContent).toBe(
      "Detalhes",
    );
    const rows = [...f.node.querySelectorAll("tbody tr")];
    expect(rows).toHaveLength(2);
    for (const [index, row] of rows.entries()) {
      const icons = row.querySelectorAll("svg.lucide-eye");
      expect(icons).toHaveLength(1);
      expect(icons[0].getAttribute("aria-hidden")).toBe("true");
      expect(icons[0].closest("button")).toBeNull();
      // Still one focusable target per row, named after the gift.
      const buttons = row.querySelectorAll("button");
      expect(buttons).toHaveLength(1);
      expect(buttons[0].getAttribute("aria-label")).toBe(
        `Ver detalhes de ${history.items[index].titleSnapshot}`,
      );
    }
  });
  it("does not traverse empty fresh cursors automatically", async () => {
    const f = await mounted();
    f.setReply({ history: { ...page, items: [], nextCursor: "gh1.next" } });
    await click(f.node, "Atualizar lista");
    expect(f.request).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain(
      "Nenhum presente com pagamento nesta consulta.",
    );
    expect(document.body.textContent).toContain("Carregar mais presentes");
  });
  it("treats transient read-port failure as unavailable and restores retained receipts without another read", async () => {
    const f = await mounted();
    f.setReply({ history: detail });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    const request = f.ports.request;
    let unavailable = true;
    Object.defineProperty(f.ports, "request", {
      configurable: true,
      get() {
        if (unavailable) throw new Error("private port failure");
        return request;
      },
    });
    await f.render();
    expect(document.body.textContent).toContain(
      "Histórico de presentes indisponível",
    );
    expect(document.body.textContent).not.toContain(
      "Acesso financeiro restrito",
    );
    expect(document.body.textContent).not.toMatch(
      /Lua de mel|R\$|private port failure/,
    );
    expect(f.owner.getSnapshot().status).toBe("verified");
    unavailable = false;
    await f.render();
    // The retained detail stays visible through its recorded payment.
    expect(document.body.textContent).toContain(
      "Pagamento estornado ou cancelado",
    );
    expect(document.body.textContent).not.toContain("de 64");
    expect(request).toHaveBeenCalledTimes(2);
  });
});

it("keeps payment filters local and refreshes only through the refresh action", async () => {
  const f = await mounted();
  expect(f.request).toHaveBeenCalledTimes(1);
  await click(f.node, "Cartão");
  expect(f.node.textContent).toContain(
    "Nenhum presente carregado corresponde aos filtros.",
  );
  expect(f.node.querySelector('[aria-pressed="true"]')?.textContent).toBe(
    "Cartão",
  );
  expect(f.request).toHaveBeenCalledTimes(1);
  await click(f.node, "Atualizar lista");
  expect(f.request).toHaveBeenCalledTimes(2);
  expect(f.node.querySelector('[aria-pressed="true"]')?.textContent).toBe(
    "Cartão",
  );
  await click(f.node, "Pix");
  expect(f.node.textContent).toContain("Lua de mel privada");
  await click(f.node, "Todos");
  expect(f.request).toHaveBeenCalledTimes(2);
});

const at = (iso: string) => String(Date.parse(iso) * 1000);
function cardRelease(
  settlement: GiftPurchaseHistoryPage["items"][number]["settlement"],
  options: { method?: "PIX" | "CREDIT_CARD"; installmentCount?: number } = {},
) {
  // Paid Tuesday 2026-12-01 at 22:19 in Brasília (01:19 UTC on the 2nd).
  const purchase = {
    ...original,
    method: options.method ?? ("CREDIT_CARD" as const),
    ...(options.installmentCount
      ? { installmentCount: options.installmentCount }
      : {}),
    purchasedAtMicros: at("2026-12-02T01:18:00.000Z"),
    quoted: {
      nominalCents: 1180,
      commissionCents: 24,
      processingCents: 90,
      totalCents: 1294,
    },
    ...(settlement ? { settlement } : {}),
  };
  const read = at("2026-12-03T15:00:00.000Z");
  const list: GiftPurchaseHistoryPage = {
    ...page,
    readObservedAtMicros: read,
    items: [purchase],
  };
  const observed = at("2026-12-02T01:19:00.000Z");
  const history: GiftPurchaseHistoryDetailPage = {
    ...detail,
    readObservedAtMicros: read,
    originalPurchase: purchase,
    retainedPayments: [
      {
        paymentId: "payment-a",
        attemptId: "attempt-a",
        orderId: "order-a",
        currency: "BRL",
        recordedState: "RECEIVED",
        createdAtMicros: observed,
        observedAtMicros: observed,
        grossCents: 1294,
        processingCents: 90,
        commissionCents: 24,
        recipientNetCents: 1180,
        expectedRecipientSplitCents: 1180,
      },
    ],
    validatedHistoricalReceipts: [
      {
        effectId: "effect-a",
        paymentId: "payment-a",
        orderId: "order-a",
        currency: "BRL",
        recipientCreditCents: 1180,
        postedAtMicros: at("2026-12-02T01:20:00.000Z"),
        sourceObservedAtMicros: observed,
        source: "CORRELATED_STORED_POSTING",
      },
    ],
  };
  return { list, history };
}
const removedCopy =
  /Crédito registrado para vocês|Taxas registradas|Os valores acima vêm da cotação|Pagamentos consultados|Pagamento recebido/;

describe("couple-facing release status", () => {
  // "Today" for these mounts is 13/10/2026 (the injected clock).
  const twoInstallments = (
    first: { availableOn: string; released?: true; cents?: number },
    second: { availableOn: string; cents?: number },
  ) => [
    {
      installment: 1,
      recipientNetCents: first.cents ?? 197,
      availableOn: first.availableOn,
      ...(first.released ? { released: true as const } : {}),
    },
    {
      installment: 2,
      recipientNetCents: second.cents ?? 197,
      availableOn: second.availableOn,
    },
  ];
  it.each([
    {
      name: "AWAITING_RELEASE 1x card",
      alert: false,
      fixture: cardRelease({
        state: "AWAITING_RELEASE",
        expectedBy: "2026-12-03",
      }),
      // One term, the badge's words: the date is said once, in the pill.
      pill: "A liberar · até\u00a003/12",
      steps: ["Liberação pela Pagar.me"],
      absent: ["03/12", "Aguardando"],
      badge: "A liberar · até\u00a003/12",
      available: "depois da liberação",
    },
    {
      name: "RELEASED card",
      alert: false,
      fixture: cardRelease({
        state: "RELEASED",
        expectedBy: "2026-12-03",
        releasedOn: "2026-12-03",
      }),
      pill: "Disponível para saque",
      steps: ["Liberação pela Pagar.me", "liberado em\u00a003/12"],
      absent: [],
      badge: null,
      available: null,
    },
    {
      name: "DELAYED 6x card with one installment paid",
      alert: true,
      fixture: cardRelease(
        {
          state: "DELAYED",
          expectedBy: "2026-12-03",
          installments: twoInstallments(
            { availableOn: "2027-01-04", released: true },
            { availableOn: "2027-02-01" },
          ),
        },
        { installmentCount: 6 },
      ),
      pill: "Liberação em parcelas · próxima em\u00a001/02/2027",
      steps: [
        "Liberação pela Pagar.me",
        // Paid installments are marked; other years show the year.
        "✓R$\u00a01,97 liberado em\u00a004/01/2027",
        "R$\u00a01,97 em\u00a001/02/2027",
      ],
      absent: [],
      badge: "A liberar · próxima em\u00a001/02/2027",
      // What Pagar.me already released is already withdrawable.
      available: "R$\u00a01,97 já liberado",
    },
    {
      name: "unpaid installment with a past date",
      alert: true,
      fixture: cardRelease(
        {
          state: "DELAYED",
          expectedBy: "2026-09-03",
          installments: twoInstallments(
            { availableOn: "2026-10-01" },
            { availableOn: "2026-11-02" },
          ),
        },
        { installmentCount: 2 },
      ),
      pill: "Liberação em parcelas · próxima em\u00a002/11",
      // The past date is no forecast: amount only.
      steps: ["Liberação pela Pagar.me", "R$\u00a01,97 em\u00a002/11"],
      absent: ["01/10"],
      badge: "A liberar · próxima em\u00a002/11",
      available: "depois da liberação",
    },
    {
      name: "anticipated card with receivables on different dates",
      alert: false,
      fixture: cardRelease({
        state: "AWAITING_RELEASE",
        expectedBy: "2026-10-15",
        installments: twoInstallments(
          { availableOn: "2026-11-02" },
          { availableOn: "2026-12-01" },
        ),
      }),
      pill: "Liberação em parcelas · próxima em\u00a002/11",
      steps: ["R$\u00a01,97 em\u00a002/11", "R$\u00a01,97 em\u00a001/12"],
      absent: ["até"],
      badge: "A liberar · próxima em\u00a002/11",
      available: "depois da liberação",
    },
    {
      name: "DELAYED card with all money paid and a zero receivable",
      alert: false,
      fixture: cardRelease({
        state: "DELAYED",
        expectedBy: "2026-09-03",
        installments: twoInstallments(
          { availableOn: "2026-10-01", released: true, cents: 1180 },
          { availableOn: "2026-11-02", cents: 0 },
        ),
      }),
      pill: "Disponível para saque",
      steps: ["Liberação pela Pagar.me"],
      absent: ["A liberar", "02/11"],
      badge: null,
      available: null,
    },
    {
      name: "Pix",
      alert: false,
      fixture: cardRelease(undefined, { method: "PIX" }),
      pill: "Disponível para saque",
      steps: [],
      absent: [],
      badge: null,
      available: null,
    },
  ])(
    "renders the $name status, steps and table badge",
    async ({ fixture, pill, steps, absent, badge, available, alert }) => {
      const f = await mounted(false, fixture.list);
      const row = f.node.querySelector("tbody")?.textContent ?? "";
      // Only a card Pagar.me did not anticipate (contract DELAYED) is flagged.
      expect(row.includes("Antecipação pendente")).toBe(alert);
      // Each gift carries its own release date in the badge.
      if (badge) expect(row).toContain(badge);
      else expect(row).not.toContain("A liberar");
      f.setReply({ history: fixture.history });
      await click(f.node, "Ver detalhes de Lua de mel privada");
      const dialog = document.querySelector('[role="dialog"]');
      const text = dialog?.textContent ?? "";
      expect(dialog?.querySelector("[data-release-status]")?.textContent).toBe(
        pill,
      );
      expect(!!dialog?.querySelector("[data-anticipation-alert]")).toBe(alert);
      const items = [...(dialog?.querySelectorAll("ol > li") ?? [])].map(
        (item) => item.textContent ?? "",
      );
      expect(items[0]).toContain("Pago pelo convidado");
      expect(items[0]).toContain("01/12/2026, 22:19");
      // The header states the same confirmed payment time as the first step.
      expect(
        dialog?.querySelector("[data-paid-at]")?.textContent ?? "",
      ).toContain("01/12/2026, 22:19");
      if (steps.length) {
        expect(items).toHaveLength(3);
        for (const step of steps) expect(items[1]).toContain(step);
        for (const value of absent) expect(items[1]).not.toContain(value);
      } else {
        expect(items).toHaveLength(2);
        expect(text).not.toContain("Liberação pela Pagar.me");
      }
      expect(items.at(-1)).toContain("Disponível para saque");
      if (available) expect(items.at(-1)).toContain(available);
      else expect(items.at(-1)).toBe("Disponível para saque");
      expect(text).not.toContain("Aguardando liberação");
      expect(text).not.toMatch(removedCopy);
      expect(text).not.toMatch(/erro|falh|negad/i);
    },
  );

  it("alerts above the release list and opens WhatsApp with the gift's context", async () => {
    const fixture = cardRelease({
      state: "DELAYED",
      expectedBy: "2026-12-03",
      installments: [
        { installment: 1, recipientNetCents: 1180, availableOn: "2027-01-04" },
      ],
    });
    const f = await mounted(false, fixture.list);
    // The row pill opens the same gift modal as the row.
    const pill = [...f.node.querySelectorAll("tbody span")].find(
      (node) => node.textContent === "Antecipação pendente",
    );
    expect(pill?.closest("button")?.getAttribute("aria-label")).toBe(
      "Ver detalhes de Lua de mel privada",
    );
    f.setReply({ history: fixture.history });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    const dialog = document.querySelector('[role="dialog"]');
    const alert = dialog?.querySelector("[data-anticipation-alert]");
    expect(alert?.textContent).toContain(
      "A antecipação deste presente não aconteceu no prazo",
    );
    expect(alert?.textContent).toContain(
      "O valor continua registrado e será liberado nas datas informadas pela Pagar.me. Fale com a gente para resolvermos.",
    );
    // Above the release steps and their dates.
    const steps = dialog?.querySelector("ol");
    expect(
      alert && steps
        ? alert.compareDocumentPosition(steps) &
            Node.DOCUMENT_POSITION_FOLLOWING
        : 0,
    ).toBeTruthy();
    const link = [...(alert?.querySelectorAll("a") ?? [])].find(
      (node) => node.textContent === "Falar com o Entrelaços no WhatsApp",
    );
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
    const url = new URL(link?.getAttribute("href") ?? "");
    expect(url.origin + url.pathname).toBe("https://wa.me/5562991339861");
    // No site in context here: the message names no site. The amount is the
    // "Para vocês" figure and the date the confirmed payment time.
    expect(url.searchParams.get("text")).toBe(
      'Olá! Sou responsável por um site no Entrelaços. O presente "Lua de mel privada", de R$ 11,80, pago em 01/12/2026, não foi antecipado no prazo e está com liberação prevista para 04/01/2027. Podem verificar? Referência: payment-',
    );
  });

  it("dates the WhatsApp message from the receivables, never with a past date", async () => {
    // "Today" for these mounts is 13/10/2026.
    const message = async (
      installments: NonNullable<
        GiftPurchaseHistoryPage["items"][number]["settlement"]
      >["installments"],
    ) => {
      const fixture = cardRelease(
        { state: "DELAYED", expectedBy: "2026-09-03", installments },
        { installmentCount: installments?.length ?? 1 },
      );
      const f = await mounted(false, fixture.list);
      f.setReply({ history: fixture.history });
      await click(f.node, "Ver detalhes de Lua de mel privada");
      const href =
        document
          .querySelector('[role="dialog"] [data-anticipation-alert] a')
          ?.getAttribute("href") ?? "";
      // A fresh mount for the next case, as between tests.
      await act(async () => {
        for (const root of roots.splice(0)) root.unmount();
      });
      for (const owner of owners.splice(0)) owner.dispose();
      document.body.replaceChildren();
      return new URL(href).searchParams.get("text") ?? "";
    };
    const part = (
      installment: number,
      availableOn: string,
      released?: true,
    ) => ({
      installment,
      recipientNetCents: 590,
      availableOn,
      ...(released ? { released } : {}),
    });
    // The earliest unpaid installment from today on; the past one is skipped.
    expect(
      await message([
        part(1, "2026-09-01", true),
        part(2, "2026-10-01"),
        part(3, "2026-11-02"),
      ]),
    ).toContain(
      "está com liberação em 3 parcelas (próxima em 02/11/2026). Podem verificar?",
    );
    // A 1x card whose date already passed: no date rather than a past one.
    expect(
      await message([
        { installment: 1, recipientNetCents: 1180, availableOn: "2026-10-01" },
      ]),
    ).toContain("não foi antecipado no prazo. Podem verificar?");
  });

  it("keeps the amounts of paid and unpaid installments in one column", async () => {
    const fixture = cardRelease(
      {
        state: "DELAYED",
        expectedBy: "2026-12-03",
        installments: twoInstallments(
          { availableOn: "2027-01-04", released: true },
          { availableOn: "2027-02-01" },
        ),
      },
      { installmentCount: 2 },
    );
    const f = await mounted(false, fixture.list);
    f.setReply({ history: fixture.history });
    await click(f.node, "Ver detalhes de Lua de mel privada");
    const rows = [
      ...(document.querySelectorAll('[role="dialog"] [data-receivable]') ?? []),
    ];
    expect(rows).toHaveLength(2);
    // Every row reserves the same mark slot, filled only when paid.
    const marks = rows.map((row) => row.querySelector("[data-mark]"));
    expect(marks.every(Boolean)).toBe(true);
    expect(marks.map((mark) => mark?.className)).toEqual([
      marks[0]?.className,
      marks[0]?.className,
    ]);
    expect(marks.map((mark) => mark?.textContent)).toEqual(["✓", ""]);
  });
});

describe("history sample status (split V2)", () => {
  const base = {
    recordedState: "CONFIRMED",
    recipientNetCents: null,
    expectedRecipientSplitCents: 10000,
    splitDivergenceBlocked: false,
  } as unknown as Parameters<typeof historySampleStatus>[0];
  it("waits for release while the split has not been settled", () => {
    expect(historySampleStatus(base)).toBe("A liberar");
    expect(historySampleStatus({ ...base, recordedState: "RECEIVED" })).toBe(
      "A liberar",
    );
  });
  it("shows a payment under review when restricted or blocked by a divergence", () => {
    expect(historySampleStatus({ ...base, recordedState: "RESTRICTED" })).toBe(
      "Em análise",
    );
    expect(historySampleStatus({ ...base, splitDivergenceBlocked: true })).toBe(
      "Em análise",
    );
  });
  it("keeps the regular label once the split is recorded or for older payments", () => {
    const released = historySampleStatus({ ...base, recipientNetCents: 10000 });
    expect(released).not.toBe("A liberar");
    const legacy = {
      recordedState: "CONFIRMED",
      recipientNetCents: null,
    } as unknown as Parameters<typeof historySampleStatus>[0];
    expect(historySampleStatus(legacy)).not.toBe("A liberar");
    expect(historySampleStatus(legacy)).not.toBe("Em análise");
  });
});
