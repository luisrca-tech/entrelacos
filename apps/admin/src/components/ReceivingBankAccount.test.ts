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
  maskedAccount: "Conta **** 3456",
  destinationVersion: 1,
  bankState: "VERIFIED",
  isHolder: true,
  changeBlock: null,
};
const changed: ReceivingBankAccountView = {
  ...current,
  maskedAccount: "Conta **** 8901",
  destinationVersion: 2,
  bankState: "PENDING",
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
) {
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
      if (options?.method === "POST") return change();
      return { bankAccount: view };
    },
  );
  await act(async () => {
    root.render(
      createElement(ReceivingBankAccount, {
        siteId: "site-one",
        access,
        sessionEpoch: 1,
        request,
        now: () => clock,
      }),
    );
  });
  await vi.waitFor(() => expect(text()).toContain(view.maskedAccount ?? ""));
  return {
    request,
    changes: () =>
      request.mock.calls.filter(
        ([path, options]) =>
          options?.method === "POST" && path.endsWith("/bank-account"),
      ),
  };
}
async function openAndFill() {
  await act(async () => button("Alterar conta bancária").click());
  await act(async () => {
    type(field("bank"), "260");
    type(field("accountType"), "savings");
    type(field("branch"), "0001");
    type(field("account"), "1234567890-1");
  });
  await act(async () => button("Revisar alteração").click());
}
async function confirmPassword() {
  const password = container.querySelector(
    'input[name="password"]',
  ) as HTMLInputElement;
  await act(async () => {
    type(password, "fixture-password");
    password.form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  await vi.waitFor(() =>
    expect(text()).toContain("Senha confirmada para esta finalidade"),
  );
}

describe("receiving settings bank account", () => {
  it("shows the masked account in use under the #bank-account anchor", async () => {
    await render(current);
    const section = container.querySelector("#bank-account");
    expect(section?.tagName).toBe("SECTION");
    expect(section?.textContent).toContain("Conta bancária");
    expect(section?.textContent).toContain("Conta **** 3456");
    expect(section?.textContent).toContain("Verificada");
    expect(button("Alterar conta bancária").disabled).toBe(false);
    // The bank form stays closed until the holder asks for it.
    expect(container.querySelector('[name="account"]')).toBeNull();
  });

  it("disables the change with the reason while a withdrawal is in flight", async () => {
    await render({ ...current, changeBlock: "WITHDRAWAL_IN_FLIGHT" });
    const action = button("Alterar conta bancária");
    expect(action.disabled).toBe(true);
    const reason = container.querySelector(
      `#${CSS.escape(action.getAttribute("aria-describedby") ?? "")}`,
    );
    expect(reason?.textContent).toBe(
      "Há um saque em andamento. Você poderá alterar a conta quando ele for concluído.",
    );
  });

  it("offers no change to anyone but the receiving holder", async () => {
    await render({ ...current, isHolder: false });
    expect(text()).toContain(
      "Só o titular do recebimento pode alterar a conta bancária.",
    );
    expect(
      [...container.querySelectorAll("button")].some(
        (element) => element.textContent === "Alterar conta bancária",
      ),
    ).toBe(false);
  });

  it("opens the registration's bank fields without the holder name, under the same-CPF rule", async () => {
    await render(current);
    await act(async () => button("Alterar conta bancária").click());
    for (const name of ["bank", "accountType", "branch", "account"])
      expect(field(name)).toBeTruthy();
    expect(container.querySelector('[name="holderName"]')).toBeNull();
    expect(text()).toContain(
      "A nova conta precisa estar no mesmo CPF do titular do recebimento.",
    );
  });

  it("points invalid inputs at the registration hints before any review", async () => {
    const { changes } = await render(current);
    await act(async () => button("Alterar conta bancária").click());
    await act(async () => {
      type(field("bank"), "260");
      type(field("accountType"), "savings");
      type(field("branch"), "12345");
      type(field("account"), "12");
    });
    await act(async () => button("Revisar alteração").click());
    expect(text()).toContain(
      "Agência: use até 4 números; o dígito, se houver, vai depois do hífen.",
    );
    expect(text()).not.toContain("Confira a nova conta");
    expect(changes()).toEqual([]);
  });

  it("confirms bank, branch and 'Conta X, dígito Y' before sending, after the password", async () => {
    const { changes } = await render(current);
    await openAndFill();
    expect(text()).toContain("Confira a nova conta");
    expect(text()).toContain("Nubank (260)");
    expect(text()).toContain("0001");
    expect(text()).toContain("Conta 1234567890, dígito 1");
    expect(text()).toContain("Conta poupança");

    await act(async () => button("Confirmar alteração").click());
    expect(text()).toContain("Confirme sua senha antes de alterar a conta.");
    expect(changes()).toEqual([]);

    await confirmPassword();
    await act(async () => button("Confirmar alteração").click());
    expect(changes()).toEqual([
      [
        "/v1/sites/site-one/receiving/bank-account",
        {
          method: "POST",
          body: {
            bankAccount: {
              bank: "260",
              branchNumber: "0001",
              accountNumber: "1234567890",
              accountCheckDigit: "1",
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
        "Conta bancária alterada. Os próximos saques vão para Conta **** 8901.",
      ),
    );
    expect(text()).toContain("Em verificação");
    expect(text()).not.toContain("Confira a nova conta");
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
    await confirmPassword();
    await act(async () => button("Confirmar alteração").click());
    await vi.waitFor(() =>
      expect(text()).toContain(
        "A Pagar.me recusou a nova conta. Nada foi alterado",
      ),
    );
    expect((field("account") as HTMLInputElement).value).toBe("1234567890-1");
    expect(field("account").getAttribute("aria-invalid")).toBe("true");
    expect(text()).toContain("Conta **** 3456");
  });

  it("says the change is being confirmed when the outcome is unknown", async () => {
    await render(current, async () => ({ outcome: "CONFIRMING" }));
    await openAndFill();
    await confirmPassword();
    await act(async () => button("Confirmar alteração").click());
    await vi.waitFor(() =>
      expect(text()).toContain(
        "A Pagar.me ainda não confirmou a alteração. Estamos conferindo: não envie de novo.",
      ),
    );
  });

  it("explains a platform error without blaming the typed data", async () => {
    await render(current, async () => {
      throw new ApiError(502, "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR");
    });
    await openAndFill();
    await confirmPassword();
    await act(async () => button("Confirmar alteração").click());
    await vi.waitFor(() =>
      expect(text()).toContain(
        "não por um dado seu. Nada foi alterado. Fale com o suporte",
      ),
    );
    expect(text()).toContain("Conta **** 3456");
  });

  it("explains a withdrawal that started during the review", async () => {
    await render(current, async () => {
      throw new ApiError(409, "BANK_ACCOUNT_CHANGE_BLOCKED");
    });
    await openAndFill();
    await confirmPassword();
    await act(async () => button("Confirmar alteração").click());
    await vi.waitFor(() =>
      expect(text()).toContain("Há um saque em andamento."),
    );
  });
});
