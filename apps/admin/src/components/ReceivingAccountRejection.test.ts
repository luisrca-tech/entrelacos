// @vitest-environment jsdom
import {
  meResponseSchema,
  type ReceivingSetupContext,
  receivingSetupDisclosure,
  type SiteAccess,
} from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import { ReceivingAccountSetup } from "./ReceivingAccountSetup";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to: _to,
    params: _params,
    hash: _hash,
    ...props
  }: {
    children: React.ReactNode;
    to: string;
    params?: unknown;
    hash?: string;
  }) => createElement("a", props, children),
}));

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
    requestWithdrawal: false,
  },
};
const values: Record<string, string> = {
  name: "Fixture Holder",
  cpf: "123.456.789-09",
  birthDate: "1990-04-12",
  email: "holder@example.test",
  mobilePhone: "(21) 99464-7568",
  monthlyIncome: "5000",
  professionalOccupation: "Professora",
  zipCode: "20021-130",
  street: "Rua Fixture",
  streetNumber: "10",
  neighborhood: "Centro",
  city: "Rio de Janeiro",
  state: "RJ",
  accountType: "checking",
  bank: "341",
  branch: "1234",
  accountNumber: "12345",
  accountCheckDigit: "1",
  holderName: "FIXTURE HOLDER",
};
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("__APP_ENV__", "production");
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

const actor = meResponseSchema.parse({
  user: {
    id: "holder-one",
    role: "SITE_ADMIN",
    name: "Fixture Holder",
    email: "holder@example.test",
  },
  session: { id: "session-one", expiresAt: "2026-10-25T20:00:00.000Z" },
  siteId: "site-one",
  memberships: [access],
});
const setup: ReceivingSetupContext = {
  siteId: "site-one",
  mode: "live",
  policyVersion: "policy-v1",
  holder: { userId: "holder-one", name: "Fixture Holder" },
  isHolder: true,
  consentRecorded: true,
  disclosure: receivingSetupDisclosure,
  accountState: "UNKNOWN",
  providerStatus: null,
};
/** The holder's panel; `post` answers the registration submit. */
async function renderPanel(post: () => Promise<unknown>) {
  const snapshot = { status: "verified", sessionEpoch: 1, actor };
  const owner = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    reportFailure: vi.fn(),
    isSuspended: () => false,
  };
  const request = vi.fn(
    async (
      path: string,
      options?: { method?: string; body?: unknown },
    ): Promise<unknown> => {
      if (path === "/v1/me") return actor;
      if (options?.method === "POST") return post();
      return { setup: { ...setup, accountState: "PENDING" } };
    },
  );
  await act(async () => {
    root.render(
      createElement(ReceivingAccountSetup, {
        siteId: "site-one",
        access,
        sessionEpoch: 1,
        ports: {
          owner: owner as never,
          request,
          now: () => Date.parse("2026-10-24T20:00:00.000Z"),
        },
        section: "details",
      }),
    );
  });
  await vi.waitFor(() =>
    expect(container.querySelector("form")).not.toBeNull(),
  );
  return {
    owner,
    request,
    posts: () =>
      request.mock.calls.filter(([, options]) => options?.method === "POST"),
  };
}
async function fill(entries: Record<string, string> = values) {
  await act(async () => {
    for (const [name, value] of Object.entries(entries))
      type(field(name), value);
    const consent = field("consent") as HTMLInputElement;
    if (!consent.checked) consent.click();
  });
}
function reviewCheck() {
  return [...container.querySelectorAll("label")]
    .find((label) =>
      label.textContent?.includes("Conferi esses dados no app do meu banco"),
    )
    ?.querySelector<HTMLInputElement>('input[type="checkbox"]');
}
async function dispatchSubmit() {
  await act(async () => {
    container
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
}
/** Reviews the bank data, checks it and sends; stops at a field error. */
async function submit() {
  await dispatchSubmit();
  const check = reviewCheck();
  if (!check || !container.querySelector("[data-bank-review]")) return;
  if (!check.checked) await act(async () => check.click());
  await dispatchSubmit();
}
function sendButton() {
  return [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Enviar cadastro à Pagar.me",
  );
}
const holderRefusal = () =>
  new ApiError(422, "RECEIVING_PROVIDER_REJECTED", {
    code: "RECEIVING_PROVIDER_REJECTED",
    provider: {
      message: "The request is invalid.",
      fields: [
        {
          field: "default_bank_account.holder_name",
          messages: [
            "Bank account holder name must be lower than 30 characters",
          ],
        },
      ],
    },
  });

describe("registration refused by Pagar.me", () => {
  it("keeps the typed data and names the fields to fix", async () => {
    const { owner, posts } = await renderPanel(async () => {
      throw new ApiError(422, "RECEIVING_PROVIDER_REJECTED", {
        code: "RECEIVING_PROVIDER_REJECTED",
        provider: {
          message: null,
          fields: [
            {
              field: "register_information.birthdate",
              messages: ["must be dd/mm/yyyy"],
            },
          ],
        },
      });
    });
    await fill();
    await submit();
    await vi.waitFor(() =>
      expect(container.textContent).toContain("A Pagar.me recusou o cadastro"),
    );
    expect(posts()).toHaveLength(1);
    expect(container.textContent).toContain(
      "Data de nascimento: use uma data válida; o titular precisa ter 18 anos ou mais.",
    );
    expect(field("birthDate").getAttribute("aria-invalid")).toBe("true");
    for (const [name, value] of Object.entries(values))
      expect(field(name).value).toBe(value);
    expect(owner.reportFailure).not.toHaveBeenCalled();
  });

  it("explains the holder name refusal, highlights its field and keeps every value while the send is pending", async () => {
    let refuse!: (error: unknown) => void;
    const { posts } = await renderPanel(
      () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    );
    await fill();
    await submit();
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
    // The send is in flight: the form stays with what was typed.
    expect(container.querySelector("form")).not.toBeNull();
    await act(async () => refuse(holderRefusal()));
    await vi.waitFor(() =>
      expect(container.textContent).toContain(
        "Nome do titular da conta: use até 29 caracteres, como aparece no banco.",
      ),
    );
    expect(container.textContent).not.toContain("must be lower than");
    expect(field("holderName").getAttribute("aria-invalid")).toBe("true");
    expect(field("name").getAttribute("aria-invalid")).toBeNull();
    for (const [name, value] of Object.entries(values))
      expect(field(name).value).toBe(value);
    expect((field("consent") as HTMLInputElement).checked).toBe(true);
  });
});

describe("bank account holder name in the form", () => {
  it("shows the field error before sending a 30-character holder name", async () => {
    const { posts } = await renderPanel(async () => ({ state: "STORED" }));
    await fill({ ...values, holderName: "MARIA APARECIDA DOS SANTOS LIM" });
    await submit();
    expect(posts()).toHaveLength(0);
    expect(field("holderName").getAttribute("aria-invalid")).toBe("true");
    expect(container.textContent).toContain(
      "Nome do titular da conta: use de 2 a 29 caracteres",
    );
    expect(field("holderName").value).toBe("MARIA APARECIDA DOS SANTOS LIM");
  });

  it("labels the holder name field with the 29-character limit", async () => {
    await renderPanel(async () => ({ state: "STORED" }));
    expect(container.textContent).toContain(
      "Nome do titular da conta (como está no banco, até 29 caracteres)",
    );
  });

  it("sends the holder name apart from the full name", async () => {
    const { request, posts } = await renderPanel(async () => ({
      state: "STORED",
    }));
    await fill({
      ...values,
      name: "Fixture Aparecida Fernanda da Silva Holder",
      holderName: "fixture  a f da s holder",
    });
    await submit();
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
    const body = request.mock.calls.find(
      ([, options]) => options?.method === "POST",
    )?.[1]?.body as { account: Record<string, Record<string, unknown>> };
    expect(body.account.name).toBe(
      "Fixture Aparecida Fernanda da Silva Holder",
    );
    expect(body.account.bankAccount.holderName).toBe("FIXTURE A F DA S HOLDER");
  });

  it("suggests the holder name from the full name until it is edited", async () => {
    await renderPanel(async () => ({ state: "STORED" }));
    await fill({ name: "Maria Aparecida Fernanda Silva Santos" });
    expect(field("holderName").value).toBe("MARIA A F S SANTOS");
    await fill({ name: "Luis Felipe Da Rocha" });
    expect(field("holderName").value).toBe("LUIS FELIPE DA ROCHA");
    // 30 characters: one over the bank limit, so it is abbreviated.
    await fill({ name: "Maria Eduarda dos Santos Silva" });
    expect(field("holderName").value).toBe("MARIA E DOS S SILVA");
    await fill({ name: "Luis Felipe Da Rocha" });
    await fill({ holderName: "LUIS F ROCHA" });
    await fill({ name: "Luis Felipe Da Rocha Neto" });
    expect(field("holderName").value).toBe("LUIS F ROCHA");
  });
});

describe("Brazilian formats in the registration form", () => {
  it("masks the CPF, mobile phone and CEP while the holder types", async () => {
    await renderPanel(async () => ({}));
    await act(async () => {
      type(field("cpf"), "12345678909");
      type(field("mobilePhone"), "21994647568");
      type(field("zipCode"), "20021130");
    });
    expect(field("cpf").value).toBe("123.456.789-09");
    expect(field("mobilePhone").value).toBe("(21) 99464-7568");
    expect(field("zipCode").value).toBe("20021-130");
    for (const [name, length] of [
      ["cpf", 14],
      ["mobilePhone", 15],
      ["zipCode", 9],
    ] as const)
      expect((field(name) as HTMLInputElement).maxLength).toBe(length);
  });
});

describe("bank data review before the registration is sent", () => {
  it("warns about the fee and says how to copy each field", async () => {
    await renderPanel(async () => ({ state: "STORED" }));
    const text = container.textContent ?? "";
    expect(text).toContain(
      "Confira com atenção. Se o banco, a agência ou a conta estiverem errados, o banco devolve o saque, mas a tarifa de transferência (hoje R$ 3,67) não volta.",
    );
    expect(text).toContain("Copie banco, agência e conta do app do seu banco.");
    expect(text).toContain("sem o dígito. Não acrescente zeros.");
    expect(text).toContain("Só o dígito.");
  });

  it("shows the bank data in full and sends nothing until it is checked", async () => {
    const { posts } = await renderPanel(async () => ({ state: "STORED" }));
    await fill();
    await dispatchSubmit();
    const review = container.querySelector("[data-bank-review]");
    expect(
      [...(review?.querySelectorAll("dl > div") ?? [])].map((row) => [
        row.querySelector("dt")?.textContent,
        row.querySelector("dd")?.textContent,
      ]),
    ).toEqual([
      ["Banco", "Itaú (341)"],
      ["Agência", "1234"],
      ["Conta", "12345"],
      ["Dígito", "1"],
      ["Tipo", "Conta corrente"],
      ["Titular", "FIXTURE HOLDER"],
    ]);
    expect(sendButton()?.disabled).toBe(true);
    // A submit that skips the disabled button is refused too.
    await dispatchSubmit();
    expect(posts()).toHaveLength(0);
    await act(async () => reviewCheck()?.click());
    expect(sendButton()?.disabled).toBe(false);
    await dispatchSubmit();
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
  });

  it("clears the confirmation when the holder goes back to edit", async () => {
    const { posts } = await renderPanel(async () => ({ state: "STORED" }));
    await fill();
    await dispatchSubmit();
    await act(async () => reviewCheck()?.click());
    await act(async () =>
      [...container.querySelectorAll("button")]
        .find((button) => button.textContent === "Voltar e editar")
        ?.click(),
    );
    expect(container.querySelector("[data-bank-review]")).toBeNull();
    expect(field("accountNumber").value).toBe("12345");
    await dispatchSubmit();
    expect(reviewCheck()?.checked).toBe(false);
    expect(sendButton()?.disabled).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it("remembers the reviewed account for the first withdrawal, without its digits", async () => {
    window.localStorage.clear();
    const { posts } = await renderPanel(async () => ({ state: "STORED" }));
    await fill();
    await submit();
    await vi.waitFor(() => expect(posts()).toHaveLength(1));
    const stored = window.localStorage.getItem(
      "entrelacos.bankAccountReview.v1:site-one:holder-one",
    );
    expect(stored).toBeTruthy();
    expect(stored).not.toContain("12345");
  });
});
