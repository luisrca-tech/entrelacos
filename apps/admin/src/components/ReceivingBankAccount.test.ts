// @vitest-environment jsdom
import type {
  ReceivingBankAccountView,
  SiteAccess,
} from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import { ReceivingBankAccount } from "./ReceivingBankAccount";

const access: SiteAccess = {
  siteId: "site-one",
  userId: "holder-one",
  membershipId: "membership-one",
  membershipRole: "SITE_ADMIN",
  capabilities: {
    configureReceiving: true,
    manageCatalog: true,
    manageInvitations: true,
    manageMessages: true,
    manageTeam: true,
    readFinance: true,
    requestWithdrawal: true,
  },
};
const current: ReceivingBankAccountView = {
  siteId: "site-one",
  mode: "sandbox",
  maskedAccount: "Conta **** 2345",
  destinationVersion: 1,
  bankState: "VERIFIED",
  isHolder: true,
  holderName: "Fixture Holder",
  changeBlock: null,
  account: {
    bankCode: "341",
    branch: "1234",
    maskedNumber: "•••• 45-1",
    type: "checking",
    holderName: "FIXTURE HOLDER",
  },
  recipient: {
    name: "Fixture Holder",
    maskedDocument: "***.456.789-**",
    email: "holder@example.test",
    maskedPhone: "(21) *****-0000",
    city: "Fictional City",
    state: "RJ",
  },
};
const changed: ReceivingBankAccountView = {
  ...current,
  maskedAccount: "Conta **** 6125",
  destinationVersion: 2,
  bankState: "PENDING",
  account: {
    bankCode: "260",
    branch: "0001",
    maskedNumber: "•••• 25-0",
    type: "savings",
    holderName: "FIXTURE HOLDER",
  },
};
const token = `fr1.${"a".repeat(80)}.${"b".repeat(43)}`;
const clock = Date.parse("2026-12-03T15:00:00.000Z");

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function type(element: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype =
    element instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(
    element,
    value,
  );
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}
function field(name: string) {
  const element = container.querySelector(`[name="${name}"]`);
  if (
    !(element instanceof HTMLInputElement) &&
    !(element instanceof HTMLSelectElement)
  )
    throw new Error(`missing field ${name}`);
  return element;
}
function button(label: string) {
  const found = [...container.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === label,
  );
  if (!found) throw new Error(`missing button ${label}`);
  return found;
}
const text = () => container.textContent ?? "";

async function render(
  view: ReceivingBankAccountView,
  change: () => Promise<unknown> = async () => ({
    outcome: "CHANGED",
    bankAccount: changed,
  }),
  settings: {
    access?: SiteAccess;
    afterChange?: ReceivingBankAccountView;
  } = {},
) {
  let posted = false;
  const request = vi.fn(
    async (
      path: string,
      options?: { method?: string; body?: unknown },
    ): Promise<unknown> => {
      if (path.endsWith("/financial-reauthentication"))
        return {
          reauthenticationToken: token,
          expiresAt: new Date(clock + 240_000).toISOString(),
        };
      if (options?.method === "POST") {
        posted = true;
        return change();
      }
      return {
        bankAccount: posted ? (settings.afterChange ?? view) : view,
      };
    },
  );
  await act(async () => {
    root.render(
      createElement(ReceivingBankAccount, {
        siteId: "site-one",
        access: settings.access ?? access,
        sessionEpoch: 1,
        request,
        now: () => clock,
      }),
    );
  });
  await vi.waitFor(() =>
    expect(text()).not.toContain("Carregando a conta bancária"),
  );
  return {
    request,
    changes: () =>
      request.mock.calls.filter(
        ([path, options]) =>
          options?.method === "POST" && path.endsWith("/bank-account"),
      ),
  };
}
async function openAndFill(digit = "0") {
  await act(async () => button("Editar conta bancária").click());
  await act(async () => {
    type(field("bank"), "260");
    type(field("accountType"), "savings");
    type(field("branch"), "0001");
    type(field("accountNumber"), "5216125");
    type(field("accountCheckDigit"), digit);
  });
  await act(async () => button("Revisar troca").click());
}
async function submitDialogPassword() {
  const password = document.querySelector<HTMLInputElement>(
    '[role="dialog"] input[name="password"]',
  );
  if (!password) throw new Error("missing password dialog");
  await act(async () => {
    type(password, "fixture-password");
    password.form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
}

function reviewCheck() {
  const found = [...container.querySelectorAll("label")]
    .find((label) =>
      label.textContent?.includes("Conferi esses dados no app do meu banco"),
    )
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!found) throw new Error("missing review checkbox");
  return found;
}
async function send() {
  if (!reviewCheck().checked) await act(async () => reviewCheck().click());
  await act(async () => button("Confirmar troca").click());
  await submitDialogPassword();
}

describe("receiving settings bank account", () => {
  describe("one confirmation", () => {
    const dialog = () => document.querySelector('[role="dialog"]');
    const order = (request: ReturnType<typeof vi.fn>) =>
      request.mock.calls
        .filter(
          ([path, options]) =>
            path.endsWith("/financial-reauthentication") ||
            (options?.method === "POST" && path.endsWith("/bank-account")),
        )
        .map(([path]) =>
          path.endsWith("/financial-reauthentication") ? "password" : "change",
        );

    it("keeps the review checkbox and sends the change from one password dialog", async () => {
      const { request, changes } = await render(current);
      await openAndFill();
      expect(container.querySelector('input[name="password"]')).toBeNull();
      expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(
        1,
      );
      expect(button("Confirmar troca").disabled).toBe(false);
      await act(async () => button("Confirmar troca").click());
      expect(dialog()).toBeNull();
      const box = reviewCheck();
      const error = document.getElementById(
        box.getAttribute("aria-describedby") ?? "",
      );
      expect(error?.getAttribute("role")).toBe("alert");
      expect(error?.textContent).toBe(
        "Marque “Conferi esses dados no app do meu banco” para trocar a conta.",
      );
      expect(document.activeElement).toBe(box);
      expect(order(request)).toEqual([]);
      await act(async () => box.click());
      await act(async () => button("Confirmar troca").click());
      expect(dialog()?.textContent).toContain(
        "Nubank (260), agência 0001, conta 5216125, dígito 0.",
      );
      await submitDialogPassword();
      await vi.waitFor(() => expect(changes()).toHaveLength(1));
      expect(order(request)).toEqual(["password", "change"]);
      expect(dialog()).toBeNull();
      expect(text()).not.toContain("Senha confirmada");
    });

    it("sends no change after a wrong password", async () => {
      const { request, changes } = await render(current);
      const native = request.getMockImplementation();
      request.mockImplementation(async (path, options) => {
        if (path.endsWith("/financial-reauthentication"))
          throw new ApiError(403, "RECENT_AUTH_REQUIRED");
        return native?.(path, options);
      });
      await openAndFill();
      await act(async () => reviewCheck().click());
      await act(async () => button("Confirmar troca").click());
      await submitDialogPassword();
      expect(changes()).toHaveLength(0);
      expect(dialog()?.textContent).toContain("Senha incorreta");
    });
  });

  it("shows the account in use, masked, under the #bank-account anchor", async () => {
    await render(current);
    const section = container.querySelector("#bank-account");
    expect(section?.tagName).toBe("SECTION");
    const shown = section?.textContent ?? "";
    for (const value of [
      "Conta bancária",
      "Itaú (341)",
      "1234",
      "•••• 45-1",
      "Conta corrente",
      "FIXTURE HOLDER",
      "Verificada",
    ])
      expect(shown).toContain(value);
    expect(button("Editar conta bancária").disabled).toBe(false);
    expect(container.querySelector('[name="accountNumber"]')).toBeNull();
  });

  it("disables the change with the exact reason while a withdrawal is in flight", async () => {
    await render({ ...current, changeBlock: "WITHDRAWAL_IN_FLIGHT" });
    const action = button("Editar conta bancária");
    expect(action.disabled).toBe(true);
    const reason = container.querySelector(
      `#${CSS.escape(action.getAttribute("aria-describedby") ?? "")}`,
    );
    expect(reason?.textContent).toBe(
      "Há um saque em andamento. Você poderá trocar a conta quando ele for concluído.",
    );
  });

  it("shows everyone else the account read-only and who can change it", async () => {
    await render({ ...current, isHolder: false });
    expect(text()).toContain("•••• 45-1");
    expect(text()).toContain(
      "Só Fixture Holder, titular do recebimento, pode trocar esta conta.",
    );
    expect(
      [...container.querySelectorAll("button")].some(
        (element) => element.textContent === "Editar conta bancária",
      ),
    ).toBe(false);
  });

  it("offers no edit to a holder without receiving configuration", async () => {
    await render(current, undefined, {
      access: {
        ...access,
        capabilities: { ...access.capabilities, configureReceiving: false },
      },
    });
    expect(
      [...container.querySelectorAll("button")].some(
        (element) => element.textContent === "Editar conta bancária",
      ),
    ).toBe(false);
  });

  it("edits bank, branch, account and digit apart, with the holder read-only", async () => {
    await render(current);
    await act(async () => button("Editar conta bancária").click());
    for (const name of [
      "bank",
      "accountType",
      "branch",
      "accountNumber",
      "accountCheckDigit",
    ])
      expect(field(name)).toBeTruthy();
    expect(container.querySelector('[name="holderName"]')).toBeNull();
    expect(container.querySelector('[name="cpf"]')).toBeNull();
    expect(text()).toContain("Nova conta");
    expect(text()).toContain("A conta precisa estar no seu CPF");
    expect(text()).toContain("***.456.789-**");
    expect(text()).toContain("FIXTURE HOLDER");
  });

  it("shows the chosen bank's format under the inputs", async () => {
    await render(current);
    await act(async () => button("Editar conta bancária").click());
    await act(async () => type(field("bank"), "341"));
    expect(text()).toContain("4 números, sem o dígito.");
    expect(text()).toContain("5 números, sem o dígito.");
  });

  it("refuses a Banco do Brasil digit that does not match, before any review", async () => {
    const { changes } = await render(current);
    await act(async () => button("Editar conta bancária").click());
    await act(async () => {
      type(field("bank"), "001");
      type(field("accountType"), "checking");
      type(field("branch"), "1584-9");
      type(field("accountNumber"), "00210169");
      type(field("accountCheckDigit"), "7");
    });
    expect(text()).toContain(
      "O dígito da conta não confere com o número. Confira no app do banco.",
    );
    await act(async () => button("Revisar troca").click());
    expect(field("accountCheckDigit").getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(text()).not.toContain("Confira no app do seu banco.");
    expect(changes()).toEqual([]);
  });

  it("asks the holder to check a Nubank digit off the bank pattern, and sends that check", async () => {
    const { changes } = await render(current);
    await openAndFill("1");
    expect(text()).toContain(
      "O dígito não confere com o padrão do Nubank. Confira no app: Perfil › Dados da conta.",
    );
    expect(text()).toContain(
      "Marque “Conferi no app do banco” depois de conferir o dígito.",
    );
    expect(text()).not.toContain("Confira no app do seu banco.");
    await act(async () => {
      (field("confirmBankCheckDigit") as HTMLInputElement).click();
    });
    // A check is for the digit it was given: another digit asks again.
    await act(async () => type(field("accountCheckDigit"), "2"));
    expect((field("confirmBankCheckDigit") as HTMLInputElement).checked).toBe(
      false,
    );
    await act(async () => type(field("accountCheckDigit"), "1"));
    await act(async () => {
      (field("confirmBankCheckDigit") as HTMLInputElement).click();
    });
    await act(async () => button("Revisar troca").click());
    expect(
      container.querySelector("[data-bank-review]")?.textContent,
    ).toContain("Dígito1");
    await send();
    expect(changes()[0]?.[1]?.body).toMatchObject({
      confirmBankCheckDigit: true,
    });
  });

  it("shows the new account in full for review, then sends it after the password", async () => {
    const { changes } = await render(current);
    await openAndFill();
    const review = container.querySelector("[data-bank-review] dl");
    expect(
      [...(review?.querySelectorAll("div") ?? [])].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.textContent,
      ]),
    ).toEqual([
      ["Banco", "Nubank (260)"],
      ["Agência", "0001"],
      ["Conta", "5216125"],
      ["Dígito", "0"],
      ["Tipo", "Conta poupança"],
      ["Titular", "FIXTURE HOLDER"],
    ]);
    expect(button("Voltar")).toBeTruthy();
    // The password is asked in the dialog, after this review.
    expect(container.querySelector('input[name="password"]')).toBeNull();
    expect(changes()).toEqual([]);

    await send();
    expect(changes()).toEqual([
      [
        "/v1/sites/site-one/receiving/bank-account",
        {
          method: "POST",
          body: {
            bankAccount: {
              bank: "260",
              branchNumber: "0001",
              accountNumber: "5216125",
              accountCheckDigit: "0",
              type: "savings",
            },
            reauthenticationToken: token,
            confirmSameHolderDocument: true,
          },
        },
      ],
    ]);
    await vi.waitFor(() =>
      expect(text()).toContain(
        "Conta trocada. Os próximos saques vão para Nubank (260) •••• 25-0.",
      ),
    );
    expect(text()).toContain("Em verificação");
    expect(text()).not.toContain("Conferi esses dados no app do meu banco");
  });

  it("asks for the review before the password, and clears it on Voltar", async () => {
    const { changes } = await render(current);
    await openAndFill();
    expect(reviewCheck().checked).toBe(false);
    await act(async () => button("Confirmar troca").click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain(
      "Marque “Conferi esses dados no app do meu banco” para trocar a conta.",
    );
    await act(async () => reviewCheck().click());
    await act(async () => button("Voltar").click());
    await act(async () => button("Revisar troca").click());
    expect(reviewCheck().checked).toBe(false);
    expect(text()).not.toContain("para trocar a conta.");
    expect(changes()).toEqual([]);
  });

  it("remembers the reviewed account for the first withdrawal, without its digits", async () => {
    window.localStorage.clear();
    await render(current);
    await openAndFill();
    await send();
    await vi.waitFor(() => expect(text()).toContain("Conta trocada"));
    const stored = window.localStorage.getItem(
      "entrelacos.bankAccountReview.v1:site-one:holder-one",
    );
    expect(stored).toBeTruthy();
    expect(stored).not.toContain("5216125");
  });

  it("goes back to the form with what was typed", async () => {
    await render(current);
    await openAndFill();
    await act(async () => button("Voltar").click());
    expect((field("accountNumber") as HTMLInputElement).value).toBe("5216125");
  });

  it("says the change is being saved while it is sent", async () => {
    let finish: (value: unknown) => void = () => {};
    await render(
      current,
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    await openAndFill();
    await send();
    expect(text()).toContain("Trocando a conta…");
    expect(button("Trocando a conta…").disabled).toBe(true);
    await act(async () => finish({ outcome: "CHANGED", bankAccount: changed }));
  });

  it("returns a Pagar.me refusal to the form with the typed data and the field to fix", async () => {
    await render(current, async () => {
      throw new ApiError(422, "BANK_ACCOUNT_CHANGE_REJECTED", {
        code: "BANK_ACCOUNT_CHANGE_REJECTED",
        provider: {
          message: "The request is invalid.",
          fields: [
            {
              field: "bank_account.account_number",
              messages: ["Invalid account."],
            },
          ],
        },
      });
    });
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain(
        "A Pagar.me recusou a nova conta. Nada foi alterado",
      ),
    );
    expect((field("accountNumber") as HTMLInputElement).value).toBe("5216125");
    expect(field("accountNumber").getAttribute("aria-invalid")).toBe("true");
    expect(text()).toContain("•••• 45-1");
  });

  it("does not remember an account Pagar.me refused", async () => {
    window.localStorage.clear();
    await render(current, async () => {
      throw new ApiError(422, "BANK_ACCOUNT_CHANGE_REJECTED", {
        code: "BANK_ACCOUNT_CHANGE_REJECTED",
        provider: { message: "The request is invalid.", fields: [] },
      });
    });
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain("A Pagar.me recusou a nova conta"),
    );
    expect(
      window.localStorage.getItem(
        "entrelacos.bankAccountReview.v1:site-one:holder-one",
      ),
    ).toBeNull();
  });

  it("confirms an unknown outcome by reading the account again", async () => {
    await render(current, async () => ({ outcome: "CONFIRMING" }), {
      afterChange: changed,
    });
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain(
        "Conta trocada. Os próximos saques vão para Nubank (260) •••• 25-0.",
      ),
    );
  });

  it("keeps checking, without claiming nothing changed, while the outcome is unknown", async () => {
    await render(current, async () => {
      throw new TypeError("Failed to fetch");
    });
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain("Estamos verificando se a troca foi feita"),
    );
    expect(text()).not.toContain("Nada foi alterado");
    expect(button("Verificar de novo")).toBeTruthy();
    // Sending again could repeat a change Pagar.me may already hold.
    expect(button("Editar conta bancária").disabled).toBe(true);
  });

  it("lets the holder try again once a new check still shows the previous account", async () => {
    await render(current, async () => {
      throw new TypeError("Failed to fetch");
    });
    await openAndFill();
    await send();
    await vi.waitFor(() => expect(button("Verificar de novo")).toBeTruthy());
    await act(async () => button("Verificar de novo").click());
    await vi.waitFor(() =>
      expect(text()).toContain("A Pagar.me ainda mostra a conta anterior."),
    );
    expect(button("Editar conta bancária").disabled).toBe(false);
  });

  it("keeps checking when the new read cannot show the account", async () => {
    await render(
      current,
      async () => {
        throw new TypeError("Failed to fetch");
      },
      { afterChange: { ...current, account: null } },
    );
    await openAndFill();
    await send();
    await vi.waitFor(() => expect(button("Verificar de novo")).toBeTruthy());
    await act(async () => button("Verificar de novo").click());
    await vi.waitFor(() =>
      expect(text()).toContain("Estamos verificando se a troca foi feita"),
    );
    expect(text()).not.toContain("ainda mostra a conta anterior");
    expect(button("Editar conta bancária").disabled).toBe(true);
  });

  it("needs a new destination version when the old account already looked like the new one", async () => {
    // Same bank, branch, type and last digits: only the version tells them apart.
    const lookalike: ReceivingBankAccountView = {
      ...current,
      account: {
        bankCode: "260",
        branch: "0001",
        maskedNumber: "•••• 25-0",
        type: "savings",
        holderName: "FIXTURE HOLDER",
      },
    };
    await render(lookalike, async () => ({ outcome: "CONFIRMING" }));
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain("Estamos verificando se a troca foi feita"),
    );
    expect(text()).not.toContain("Conta trocada");
  });

  it("explains a platform error without blaming the typed data", async () => {
    await render(current, async () => {
      throw new ApiError(502, "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR");
    });
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain(
        "não por um dado seu. Nada foi alterado. Fale com o suporte",
      ),
    );
    expect(text()).toContain("•••• 45-1");
  });

  it("explains a withdrawal that started during the review", async () => {
    await render(current, async () => {
      throw new ApiError(409, "BANK_ACCOUNT_CHANGE_BLOCKED");
    });
    await openAndFill();
    await send();
    await vi.waitFor(() =>
      expect(text()).toContain(
        "Há um saque em andamento. Você poderá trocar a conta quando ele for concluído.",
      ),
    );
  });

  it("shows the registration data read-only, masked, with the support path", async () => {
    await render(current);
    const section = container.querySelector('[aria-labelledby$="-recipient"]');
    const shown = section?.textContent ?? "";
    for (const value of [
      "Dados do recebedor",
      "Fixture Holder",
      "***.456.789-**",
      "holder@example.test",
      "(21) *****-0000",
      "Fictional City/RJ",
      "Esses dados ficam registrados na Pagar.me e não podem ser alterados por aqui. Para corrigir, fale com o suporte do EntreLaços.",
    ])
      expect(shown).toContain(value);
    expect(section?.querySelector("input, select, button")).toBeNull();
    expect(
      section?.querySelector('a[href^="https://wa.me/"]')?.textContent,
    ).toBeTruthy();
  });

  it("scrolls to the section and focuses its heading on arrival through #bank-account", async () => {
    const scrolls: unknown[] = [];
    Element.prototype.scrollIntoView = (options) => {
      scrolls.push(options);
    };
    vi.stubGlobal(
      "matchMedia",
      (query: string) =>
        ({ matches: query.includes("reduce"), media: query }) as MediaQueryList,
    );
    window.history.replaceState(null, "", "#bank-account");
    try {
      await render(current);
      await vi.waitFor(() => expect(scrolls).toHaveLength(1));
      expect(scrolls[0]).toMatchObject({ behavior: "auto", block: "start" });
      expect(document.activeElement?.textContent).toBe("Conta bancária");
    } finally {
      window.history.replaceState(null, "", "#");
    }
  });
});
