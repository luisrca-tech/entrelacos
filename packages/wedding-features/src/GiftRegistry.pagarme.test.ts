// @vitest-environment jsdom
import { allocateGiftInstallmentCents } from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GiftRegistry } from "./GiftRegistry";

const siteId = "wedding-a";
const apiOrigin = "https://api.example.test";
const gift = {
  id: "gift-1",
  siteId,
  title: "Jantar especial",
  description: "Simbólico",
  nominalCents: 10_000,
  currency: "BRL",
  image: null,
  sortOrder: 0,
};
const catalog = {
  siteId,
  mode: "sandbox",
  page: 1,
  pageSize: 20,
  q: "",
  total: 1,
  totalPages: 1,
  hasNext: false,
  gifts: [gift],
};
const totals = [10_521, 10_870, 11_010];
function quote(method: "PIX" | "CREDIT_CARD", installmentCount = 1) {
  const options = totals.map((totalCents, index) => ({
    installmentCount: index + 1,
    totalCents,
    installmentSurchargeCents: totalCents - totals[0],
    installmentCents: allocateGiftInstallmentCents(totalCents, index + 1),
  }));
  const selected = options[installmentCount - 1];
  return {
    quote: {
      id: `quote-${method}-${installmentCount}`,
      giftId: gift.id,
      siteId,
      title: gift.title,
      method,
      currency: "BRL",
      nominalCents: 10_000,
      commissionBasisPoints: 200,
      commissionCents: 200,
      processingCents: (selected?.totalCents ?? totals[0]) - 10_200,
      totalCents: method === "PIX" ? totals[0] : selected?.totalCents,
      feeAllocation: "BUYER_GROSS_UP",
      settlementVersion: "PLATFORM_ACCOUNT_SPLIT_V2",
      policyVersion: "policy-1",
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      mode: "sandbox",
      ...(method === "CREDIT_CARD" && selected
        ? { ...selected, installmentOptions: options }
        : {}),
    },
  };
}
const pix = {
  qrCode: "00020101021226820014br.gov.bcb.pix",
  qrCodeUrl: "https://api.pagar.me/core/v5/qr.png",
  expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
};

type Call = { url: string; init?: RequestInit };
let calls: Call[];
let statusState: string;
function fetcher(options: {
  checkoutStatus: string;
  withPix?: boolean;
  decline?: { reason: string; noCaptureConfirmed: boolean };
}) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith("https://api.pagar.me/core/v5/tokens"))
      return Response.json({ id: "token_card123", type: "card" });
    const resource = new URL(url).pathname.split("/").slice(5).join("/");
    if (resource === "gifts")
      // The catalog reader accepts only a native byte stream.
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              Uint8Array.from(
                new TextEncoder().encode(JSON.stringify(catalog)),
              ),
            );
            controller.close();
          },
        }),
        { headers: { "Content-Type": "application/json" } },
      );
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (resource === "gift-quotes")
      return Response.json(quote(body.method, body.installmentCount ?? 1));
    if (resource === "gift-checkouts")
      return Response.json({
        checkoutId: "checkout-1",
        status: options.checkoutStatus,
        ...(options.withPix ? { pix } : {}),
        ...(options.decline ? { decline: options.decline } : {}),
      });
    if (resource === "gift-checkouts/status")
      return Response.json({
        status: {
          siteId,
          quoteId: body.quoteId,
          requestId: body.requestId,
          checkoutId: "checkout-1",
          method: options.withPix ? "PIX" : "CREDIT_CARD",
          mode: "sandbox",
          state: statusState,
          observedAt: new Date().toISOString(),
          closedReason: null,
          mayStartNewAttempt: false,
          pix:
            statusState === "AWAITING_PAYMENT" && options.withPix ? pix : null,
        },
      });
    return Response.json({ code: "NOT_FOUND" }, { status: 404 });
  });
}

let root: Root;
let surface: HTMLElement;
const toasts: string[] = [];
const recordToast = (event: Event) =>
  toasts.push((event as CustomEvent<{ message: string }>).detail.message);
async function flush() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}
async function settle() {
  await act(async () => {
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flush();
  });
}
beforeEach(() => {
  calls = [];
  toasts.length = 0;
  statusState = "AWAITING_PAYMENT";
  window.sessionStorage.clear();
  window.addEventListener("entrelacos:toast", recordToast);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const name of ["showModal", "close"] as const)
    Object.defineProperty(HTMLDialogElement.prototype, name, {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = name === "showModal";
        if (name === "close") this.dispatchEvent(new Event("close"));
      },
    });
  surface = document.createElement("section");
  surface.dataset.giftSection = "";
  document.body.append(surface);
  root = createRoot(surface);
});
afterEach(async () => {
  await act(async () => root.unmount());
  surface.remove();
  window.removeEventListener("entrelacos:toast", recordToast);
  vi.unstubAllGlobals();
});

async function mount(fetch: typeof globalThis.fetch) {
  // Tokenization never reuses the site's API fetcher: it goes to Pagar.me
  // through the browser's own fetch.
  vi.stubGlobal("fetch", fetch);
  await act(async () =>
    root.render(
      createElement(GiftRegistry, {
        siteId,
        apiOrigin,
        fetcher: fetch,
        pagarmePublicKey: "pk_test_public1",
      }),
    ),
  );
  await settle();
}
async function clickButton(label: string) {
  const button = [...surface.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === label,
  );
  if (!button) throw new Error(`Missing button ${label}`);
  await act(async () => button.click());
  await settle();
}
async function type(label: string, value: string) {
  const input = [...surface.querySelectorAll("label")]
    .find((element) => element.textContent?.trim() === label)
    ?.querySelector("input");
  if (!input) throw new Error(`Missing field ${label}`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function fillBuyer() {
  await type("Nome completo", "Ana Souza");
  await type("CPF", "529.982.247-25");
  await type("E-mail", "ana@example.com");
  await type("Celular", "11 98765-4321");
}
async function fillBilling() {
  await type("CEP", "01310-100");
  await type("Rua", "Avenida Paulista");
  await type("Número", "1000");
  await type("Bairro", "Bela Vista");
  await type("Cidade", "São Paulo");
  const uf = [...surface.querySelectorAll("label")].find(
    (element) => element.textContent?.trim() === "UF",
  )?.control;
  if (!(uf instanceof HTMLSelectElement)) throw new Error("Missing UF");
  await act(async () => {
    uf.value = "SP";
    uf.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function submit() {
  const button = [...surface.querySelectorAll("button")].find(
    (element) => element.getAttribute("type") === "submit",
  );
  if (!button) throw new Error("Missing submit");
  await act(async () => button.click());
  await settle();
}

describe("transparent checkout on the couple site", () => {
  it("tokenizes the card with Pagar.me and sends our API only the token", async () => {
    statusState = "RECEIVED";
    const fetch = fetcher({ checkoutStatus: "RECEIVED" });
    await mount(fetch);
    await clickButton("Escolher presente");
    await clickButton("Cartão de crédito");
    await fillBuyer();
    await type("Número do cartão", "4000 0000 0000 0010");
    await type("Nome impresso no cartão", "ANA SOUZA");
    await type("Validade", "12/30");
    await type("CVV", "123");
    await fillBilling();
    await submit();

    const token = calls.find((call) => call.url.includes("api.pagar.me"));
    expect(token?.url).toBe(
      "https://api.pagar.me/core/v5/tokens?appId=pk_test_public1",
    );
    const checkout = calls.find((call) => call.url.endsWith("/gift-checkouts"));
    const body = JSON.parse(String(checkout?.init?.body));
    expect(body).toMatchObject({
      method: "CREDIT_CARD",
      installments: 1,
      cardToken: "token_card123",
      buyer: { cpf: "52998224725", phone: "11987654321" },
      billingAddress: {
        zipCode: "01310100",
        street: "Avenida Paulista",
        streetNumber: "1000",
        neighborhood: "Bela Vista",
        city: "São Paulo",
        state: "SP",
      },
    });
    // The address only travels with the order: it is not kept for recovery.
    expect(JSON.stringify({ ...window.sessionStorage })).not.toMatch(
      /01310100|Paulista|Bela Vista/,
    );
    const ownApi = calls
      .filter((call) => call.url.startsWith(apiOrigin))
      .map((call) => String(call.init?.body ?? ""))
      .join("\n");
    expect(ownApi).not.toContain("4000000000000010");
    expect(ownApi).not.toMatch(/"cvv"|"number"|"holder_name"/);
    expect(JSON.stringify({ ...window.sessionStorage })).not.toMatch(
      /4000000000000010|cvv|token_card123|52998224725/,
    );
    expect(toasts).toContain("Pagamento confirmado. Obrigado pelo presente!");
  });

  it("shows a declined card as an alert until the card or the method changes", async () => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
    const fetch = fetcher({
      checkoutStatus: "CLOSED_UNPAID",
      decline: { reason: "ISSUER", noCaptureConfirmed: true },
    });
    await mount(fetch);
    await clickButton("Escolher presente");
    await clickButton("Cartão de crédito");
    await fillBuyer();
    await type("Número do cartão", "4000 0000 0000 0010");
    await type("Nome impresso no cartão", "ANA SOUZA");
    await type("Validade", "12/30");
    await type("CVV", "123");
    await fillBilling();
    await submit();

    const alert = () =>
      surface.querySelector<HTMLElement>("[data-gift-card-decline]");
    expect(alert()?.getAttribute("role")).toBe("alert");
    expect(alert()?.textContent).toContain("O banco recusou o pagamento.");
    expect(document.activeElement).toBe(alert());
    expect(toasts).toEqual([]);
    // The fresh quote keeps the alert; editing the card clears it.
    await type("CVV", "124");
    expect(alert()).toBeNull();

    await submit();
    expect(alert()?.textContent).toContain("O banco recusou o pagamento.");
    await clickButton("Pagar com Pix");
    expect(alert()).toBeNull();
    expect(
      [...surface.querySelectorAll("button")]
        .find((element) => element.textContent?.trim() === "Pix")
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  });

  it("shows the Pix QR right after creation and keeps the recovery identity only", async () => {
    const fetch = fetcher({
      checkoutStatus: "AWAITING_PAYMENT",
      withPix: true,
    });
    await mount(fetch);
    await clickButton("Escolher presente");
    await clickButton("Pix");
    await fillBuyer();
    await submit();
    expect(calls.some((call) => call.url.includes("api.pagar.me"))).toBe(false);
    const dialog = surface.querySelector<HTMLDialogElement>(
      'dialog[aria-labelledby="gift-payment-heading"]',
    );
    expect(dialog?.open).toBe(true);
    expect(dialog?.textContent).toContain("Pix copia e cola");
    expect(dialog?.innerHTML).toContain(pix.qrCodeUrl);
    const stored = JSON.parse(
      window.sessionStorage.getItem(
        "entrelacos:pending-gift-checkout:wedding-a",
      ) ?? "{}",
    );
    expect(Object.keys(stored).sort()).toEqual(
      [
        "giftId",
        "method",
        "mode",
        "quoteId",
        "recoveryToken",
        "requestId",
      ].sort(),
    );
  });

  async function fillCard() {
    await type("Número do cartão", "4000 0000 0000 0010");
    await type("Nome impresso no cartão", "ANA SOUZA");
    await type("Validade", "12/30");
    await type("CVV", "123");
    await fillBilling();
  }
  function quoteDialog() {
    return surface.querySelector<HTMLDialogElement>(
      'dialog[aria-labelledby="gift-quote-heading"]',
    );
  }
  async function pressEscape(dialog: HTMLDialogElement | null) {
    await act(async () => {
      dialog?.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await settle();
  }
  function delayed(
    base: ReturnType<typeof fetcher>,
    matches: (url: string) => boolean,
  ) {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (matches(String(input))) await gate;
      return base(input, init);
    });
    return { fetch, release: () => release() };
  }

  it("keeps the dialog and the attempt when Esc is pressed during card tokenization", async () => {
    statusState = "AWAITING_PAYMENT";
    const slow = delayed(
      fetcher({ checkoutStatus: "AWAITING_PAYMENT" }),
      (url) => url.startsWith("https://api.pagar.me/"),
    );
    await mount(slow.fetch);
    await clickButton("Escolher presente");
    await clickButton("Cartão de crédito");
    await fillBuyer();
    await fillCard();
    await submit();
    await pressEscape(quoteDialog());
    expect(quoteDialog()?.open).toBe(true);
    await act(async () => slow.release());
    await settle();
    const created = calls.filter((call) =>
      call.url.endsWith("/gift-checkouts"),
    );
    expect(created).toHaveLength(1);
    // The created order is remembered and its status is shown.
    const stored = JSON.parse(
      window.sessionStorage.getItem(
        "entrelacos:pending-gift-checkout:wedding-a",
      ) ?? "{}",
    );
    expect(stored.requestId).toBe(
      JSON.parse(String(created[0].init?.body)).requestId,
    );
    expect(
      surface.querySelector<HTMLDialogElement>(
        'dialog[aria-labelledby="gift-payment-heading"]',
      )?.open,
    ).toBe(true);
  });

  it("shows the result of an order created after the dialog was closed during submission", async () => {
    statusState = "AWAITING_PAYMENT";
    const slow = delayed(
      fetcher({ checkoutStatus: "AWAITING_PAYMENT" }),
      (url) => url.endsWith("/gift-checkouts"),
    );
    await mount(slow.fetch);
    await clickButton("Escolher presente");
    await clickButton("Cartão de crédito");
    await fillBuyer();
    await fillCard();
    await submit();
    await pressEscape(quoteDialog());
    expect(quoteDialog()?.open).toBe(true);
    // Even a forced close (no cancel event) keeps the attempt.
    await act(async () => quoteDialog()?.close());
    await settle();
    await act(async () => slow.release());
    await settle();
    expect(
      calls.filter((call) => call.url.endsWith("/gift-checkouts")),
    ).toHaveLength(1);
    expect(
      window.sessionStorage.getItem(
        "entrelacos:pending-gift-checkout:wedding-a",
      ),
    ).not.toBeNull();
    expect(
      surface.querySelector<HTMLDialogElement>(
        'dialog[aria-labelledby="gift-payment-heading"]',
      )?.open,
    ).toBe(true);
  });

  it("never calls our API when tokenization fails, and tokenizes again on retry", async () => {
    let tokenCalls = 0;
    const base = fetcher({ checkoutStatus: "AWAITING_PAYMENT" });
    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      if (String(input).startsWith("https://api.pagar.me/")) {
        tokenCalls++;
        calls.push({ url: String(input), init });
        if (tokenCalls === 1)
          return Response.json({ message: "invalid card" }, { status: 422 });
      }
      return base(input, init);
    });
    await mount(fetch);
    await clickButton("Escolher presente");
    await clickButton("Cartão de crédito");
    await fillBuyer();
    await fillCard();
    await submit();
    expect(calls.some((call) => call.url.endsWith("/gift-checkouts"))).toBe(
      false,
    );
    expect(quoteDialog()?.textContent).toContain("Confira os dados do cartão.");
    await fillCard();
    await submit();
    expect(tokenCalls).toBe(2);
    expect(
      calls.filter((call) => call.url.endsWith("/gift-checkouts")),
    ).toHaveLength(1);
  });

  it("does not reuse the site's API fetcher for the Pagar.me host", async () => {
    statusState = "AWAITING_PAYMENT";
    const site = fetcher({ checkoutStatus: "AWAITING_PAYMENT" });
    const browser = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ id: "token_card123", type: "card" }),
    );
    await act(async () =>
      root.render(
        createElement(GiftRegistry, {
          siteId,
          apiOrigin,
          fetcher: site,
          pagarmePublicKey: "pk_test_public1",
        }),
      ),
    );
    vi.stubGlobal("fetch", browser);
    await settle();
    await clickButton("Escolher presente");
    await clickButton("Cartão de crédito");
    await fillBuyer();
    await fillCard();
    await submit();
    expect(
      browser.mock.calls.some(([input]) =>
        String(input).startsWith("https://api.pagar.me/"),
      ),
    ).toBe(true);
    // Neither Pagar.me nor ViaCEP ever goes through the site's API fetcher.
    expect(
      site.mock.calls.some(([input]) =>
        /api\.pagar\.me|viacep\.com\.br/.test(String(input)),
      ),
    ).toBe(false);
  });
});
