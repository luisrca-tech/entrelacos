// @vitest-environment jsdom
import {
  type MeResponse,
  receivingSetupDisclosure,
} from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest, safePanelReturn } from "../lib/apiClient";
import { Panel } from "./Panel";
import { panelActorOwner } from "./panelActor";
import { ReceivingAccountSetup } from "./ReceivingAccountSetup";

vi.mock("../lib/apiClient", async (original) => ({
  ...(await original<typeof import("../lib/apiClient")>()),
  apiRequest: vi.fn(),
}));
vi.mock("./AdminShell", () => ({
  AdminShell: ({ children }: { children: React.ReactNode }) => children,
  ShellLoading: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("./SiteWorkspace", () => ({
  SiteWorkspace: (props: React.ComponentProps<typeof ReceivingAccountSetup>) =>
    createElement(ReceivingAccountSetup, { ...props, section: "details" }),
}));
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

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new Error("Missing test fixture value");
  return value;
}

const actor: MeResponse = {
  user: {
    id: "holder-one",
    role: "SITE_ADMIN",
    name: "Test Holder",
    email: "holder@example.test",
  },
  session: { id: "session-one", expiresAt: "2026-10-19T12:00:00.000Z" },
  siteId: "site-one",
  memberships: [
    {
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
    },
  ],
};
const setup = {
  siteId: "site-one",
  mode: "sandbox",
  policyVersion: "policy-v1",
  holder: { userId: "holder-one", name: "Test Holder" },
  isHolder: true,
  consentRecorded: false,
  disclosure: receivingSetupDisclosure,
  accountState: "NOT_CREATED",
  providerStatus: null,
};
let root: Root;
let container: HTMLDivElement;
function visibility(value: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}
beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-16T12:00:00.000Z"));
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    value: "visible",
  });
  vi.mocked(apiRequest).mockImplementation(async (path) => {
    if (path === "/v1/me") return actor as never;
    return { setup } as never;
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(Panel, { siteId: "site-one", area: "receiving" }),
    );
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  panelActorOwner.invalidate(false);
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.useRealTimers();
});

/** Opens the bank data review and checks it, so the next submit sends. */
async function reviewBankData() {
  // Type what was set, so React state follows it (the holder name is
  // controlled and the review re-renders the form).
  await act(async () => {
    for (const input of container.querySelectorAll<
      HTMLInputElement | HTMLSelectElement
    >("input[name], select[name]")) {
      if (input instanceof HTMLInputElement && input.type === "checkbox")
        continue;
      const prototype =
        input instanceof HTMLSelectElement
          ? HTMLSelectElement.prototype
          : HTMLInputElement.prototype;
      const value = input.value;
      // Through the element first, so React sees the next value as a change.
      input.value = "";
      Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(
        input,
        value,
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await act(async () => {
    required(container.querySelector("form")).dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
  const check = [...container.querySelectorAll("label")]
    .find((label) =>
      label.textContent?.includes("Conferi esses dados no app do meu banco"),
    )
    ?.querySelector<HTMLInputElement>("input");
  await act(async () => required(check).click());
}

describe("panel session resume with a mounted receiving form", () => {
  it.each([401, "expired", 403, 503] as const)(
    "redirects only an unauthenticated identity response %s to login with a safe return",
    async (outcome) => {
      await act(async () => root.unmount());
      root = createRoot(container);
      panelActorOwner.invalidate(false);
      const replace = vi.fn();
      const pathname = "/sites/site-one/receiving";
      const search = "?tab=setup";
      vi.stubGlobal(
        "window",
        new Proxy(window, {
          get(target, key) {
            if (key === "location") return { pathname, search, replace };
            const value = Reflect.get(target, key, target);
            return ["addEventListener", "removeEventListener"].includes(
              String(key),
            )
              ? value.bind(target)
              : value;
          },
        }),
      );
      if (outcome === "expired")
        vi.mocked(apiRequest).mockResolvedValueOnce({
          ...actor,
          session: {
            ...actor.session,
            expiresAt: new Date(Date.now() - 1).toISOString(),
          },
        });
      else
        vi.mocked(apiRequest).mockRejectedValueOnce(
          new ApiError(outcome, outcome === 401 ? "UNAUTHORIZED" : "FORBIDDEN"),
        );
      await act(async () => {
        root.render(
          createElement(Panel, { siteId: "site-one", area: "receiving" }),
        );
      });
      expect(panelActorOwner.getSnapshot().actor).toBeNull();
      expect(panelActorOwner.getSnapshot().sessionEpoch).toBeNull();
      expect(container.querySelector("form")).toBeNull();
      if (outcome === 401 || outcome === "expired") {
        expect(replace).toHaveBeenCalledExactlyOnceWith(
          `/login?next=${encodeURIComponent(pathname + search)}`,
        );
        const next = new URL(
          replace.mock.calls[0][0],
          "https://admin.example.test",
        ).searchParams.get("next");
        expect(safePanelReturn(next)).toBe(pathname + search);
      } else expect(replace).not.toHaveBeenCalled();
    },
  );

  it("loads identity in an initially hidden tab while keeping its form suspended", async () => {
    await act(async () => root.unmount());
    root = createRoot(container);
    panelActorOwner.invalidate(false);
    vi.mocked(apiRequest).mockClear();
    visibility("hidden");
    await act(async () => {
      root.render(
        createElement(Panel, { siteId: "site-one", area: "receiving" }),
      );
    });
    expect(panelActorOwner.getSnapshot().status).toBe("verified");
    expect(panelActorOwner.isSuspended()).toBe(true);
    expect(apiRequest).toHaveBeenCalledWith("/v1/me");
    const name =
      container.querySelector<HTMLInputElement>('input[name="name"]');
    const form = name?.form;
    if (!name || !form) throw new Error("Missing receiving setup form");
    expect(name.matches(":disabled")).toBe(false);
    const reachedForm = vi.fn();
    const reachedButton = vi.fn();
    const submit = form.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    );
    if (!submit) throw new Error("Missing receiving submit button");
    form.addEventListener("submit", reachedForm);
    submit.addEventListener("click", reachedButton);
    await act(async () => {
      submit.click();
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
    expect(reachedForm).not.toHaveBeenCalled();
    expect(reachedButton).not.toHaveBeenCalled();
    expect(
      vi
        .mocked(apiRequest)
        .mock.calls.some(([, options]) => options?.method === "POST"),
    ).toBe(false);
  });

  it("keeps visible controls enabled in the first resume event before React commits", async () => {
    const fieldset = container.querySelector("fieldset");
    const input =
      container.querySelector<HTMLInputElement>('input[name="name"]');
    if (!fieldset || !input)
      throw new Error("Missing panel receiving controls");
    await act(async () => visibility("hidden"));
    expect(panelActorOwner.isSuspended()).toBe(true);
    await act(async () => {
      visibility("visible");
      expect(panelActorOwner.isSuspended()).toBe(false);
      expect(fieldset.disabled).toBe(false);
      expect(fieldset.hasAttribute("inert")).toBe(false);
      expect(input.matches(":disabled")).toBe(false);
    });
  });

  it("preserves real input nodes and values while hidden, pending and revalidated", async () => {
    const name = required(
      container.querySelector<HTMLInputElement>('input[name="name"]'),
    );
    const address = required(
      container.querySelector<HTMLInputElement>('input[name="street"]'),
    );
    expect(name).not.toBeNull();
    name.value = "Filled holder";
    address.value = "Test Street";
    const snapshot = panelActorOwner.getSnapshot();
    let resolve!: (value: MeResponse) => void;
    vi.mocked(apiRequest).mockImplementationOnce(
      () =>
        new Promise((yes) => {
          resolve = yes as never;
        }),
    );
    await act(async () => visibility("hidden"));
    expect(container.querySelector('input[name="name"]')).toBe(name);
    await act(async () => {
      visibility("visible");
      window.dispatchEvent(new Event("focus"));
    });
    expect(container.querySelector('input[name="name"]')).toBe(name);
    expect(name.matches(":disabled")).toBe(false);
    expect(container.textContent).not.toContain("Verificando sessão");
    await act(async () => resolve(structuredClone(actor)));
    await flush();
    expect(panelActorOwner.getSnapshot()).toBe(snapshot);
    expect(container.querySelector('input[name="name"]')).toBe(name);
    expect(name.value).toBe("Filled holder");
    expect(address.value).toBe("Test Street");
    expect(name.matches(":disabled")).toBe(false);
  });

  it("accepts the first visible submit while background identity revalidation is pending", async () => {
    const values = {
      name: "Fictional Person",
      email: "person@example.test",
      cpf: "12345678909",
      mobilePhone: "11999999999",
      birthDate: "1990-01-01",
      monthlyIncome: "1000",
      professionalOccupation: "Engineer",
      zipCode: "12345678",
      street: "Fictional Road",
      streetNumber: "1",
      neighborhood: "District",
      city: "Fictional City",
      state: "SP",
      referencePoint: "Near the park",
      bank: "341",
      branch: "1234",
      accountNumber: "12345",
      accountCheckDigit: "1",
      holderName: "FICTIONAL PERSON",
    };
    for (const [key, value] of Object.entries(values)) {
      // "bank" is a select; the other fields are inputs.
      const input = container.querySelector<
        HTMLInputElement | HTMLSelectElement
      >(`[name="${key}"]`);
      if (!input) throw new Error(`Missing receiving field ${key}`);
      input.value = value;
    }
    const consent = container.querySelector<HTMLInputElement>(
      'input[name="consent"]',
    );
    if (!consent) throw new Error("Missing receiving consent");
    consent.checked = true;
    await reviewBankData();
    let resolve!: (value: MeResponse) => void;
    vi.mocked(apiRequest).mockImplementation(async (path, options) => {
      if (path === "/v1/me") return actor as never;
      if (options?.method === "POST") return { state: "STORED" } as never;
      return { setup } as never;
    });
    vi.mocked(apiRequest).mockImplementationOnce(
      () =>
        new Promise((yes) => {
          resolve = yes as never;
        }),
    );
    await act(async () => visibility("hidden"));
    const form = container.querySelector("form");
    const name = container.querySelector('input[name="name"]');
    if (!form || !name) throw new Error("Missing receiving setup form");
    const submit = form.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    );
    if (!submit) throw new Error("Missing receiving submit button");
    await act(async () => {
      visibility("visible");
      expect(name.matches(":disabled")).toBe(false);
      expect(form.checkValidity()).toBe(true);
      expect(submit.disabled).toBe(false);
      submit.click();
    });
    await act(async () => resolve(structuredClone(actor)));
    expect(
      vi
        .mocked(apiRequest)
        .mock.calls.filter(([, options]) => options?.method === "POST"),
    ).toHaveLength(1);
  });

  it.each([401, 403, "membership", "session", "expiry"])(
    "clears mounted personal fields on %s",
    async (change) => {
      const input = required(
        container.querySelector<HTMLInputElement>('input[name="name"]'),
      );
      input.value = "Private draft";
      await act(async () => visibility("hidden"));
      if (typeof change === "number") {
        vi.mocked(apiRequest).mockRejectedValueOnce(
          new ApiError(change, "DENIED"),
        );
      } else {
        const changed = structuredClone(actor);
        if (change === "membership") changed.memberships = [];
        if (change === "session") changed.session.id = "session-two";
        if (change === "expiry")
          changed.session.expiresAt = new Date(Date.now() - 1).toISOString();
        vi.mocked(apiRequest).mockResolvedValueOnce(changed);
      }
      await act(async () => visibility("visible"));
      await flush();
      expect(input.isConnected).toBe(false);
      expect(input.value).toBe("");
      expect(container.textContent).not.toContain("Private draft");
    },
  );

  it.each(["identity", "holder"])(
    "blocks an already-started submission paused while checking %s",
    async (stage) => {
      const values = {
        name: "Fictional Person",
        email: "person@example.test",
        cpf: "12345678909",
        mobilePhone: "11999999999",
        birthDate: "1990-01-01",
        monthlyIncome: "1000",
        professionalOccupation: "Engineer",
        zipCode: "12345678",
        street: "Fictional Road",
        streetNumber: "1",
        neighborhood: "District",
        city: "Fictional City",
        state: "SP",
        referencePoint: "Near the park",
        bank: "341",
        branch: "1234",
        accountNumber: "12345",
        accountCheckDigit: "1",
        holderName: "FICTIONAL PERSON",
      };
      for (const [key, value] of Object.entries(values))
        required(
          container.querySelector<HTMLInputElement | HTMLSelectElement>(
            `[name="${key}"]`,
          ),
        ).value = value;
      required(
        container.querySelector<HTMLInputElement>('input[name="consent"]'),
      ).checked = true;
      await reviewBankData();
      let resolve!: (value: unknown) => void;
      if (stage === "holder")
        vi.mocked(apiRequest).mockResolvedValueOnce(actor);
      vi.mocked(apiRequest).mockImplementationOnce(
        () =>
          new Promise((yes) => {
            resolve = yes as never;
          }),
      );
      await act(async () => {
        required(container.querySelector("form")).dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
      });
      expect(resolve).toBeTypeOf("function");
      await act(async () => visibility("hidden"));
      await act(async () => resolve(stage === "identity" ? actor : { setup }));
      expect(
        vi
          .mocked(apiRequest)
          .mock.calls.some(([, options]) => options?.method === "POST"),
      ).toBe(false);
      expect(container.querySelector('input[name="name"]')).not.toBeNull();
    },
  );
});
