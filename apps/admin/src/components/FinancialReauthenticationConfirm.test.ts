// @vitest-environment jsdom
import type { SiteAccess } from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import { FinancialReauthenticationForm } from "./FinancialReauthenticationForm";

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
    requestWithdrawal: true,
  },
};
const now = Date.parse("2026-12-04T12:00:00.000Z");
const token = `fr1.cHJvb2Y.${"A".repeat(43)}`;
const guard = {
  isCurrent: () => true,
  validate: async () => true,
  subscribeInvalidation: () => () => {},
};

let root: Root;
let node: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  node = document.createElement("div");
  document.body.append(node);
  root = createRoot(node);
});
afterEach(async () => {
  await act(async () => root.unmount());
  node.remove();
  vi.unstubAllGlobals();
});

function setup(
  options: {
    request?: (path: string) => Promise<unknown>;
    onVerified?: (consumeProof: () => string | null) => Promise<unknown>;
    beforeOpen?: () => boolean;
    guard?: typeof guard;
  } = {},
) {
  const events: string[] = [];
  const request = vi.fn(async (path: string) => {
    events.push("password");
    return options.request
      ? options.request(path)
      : {
          reauthenticationToken: token,
          expiresAt: new Date(now + 240_000).toISOString(),
        };
  });
  const onVerified = vi.fn(
    options.onVerified ??
      (async (consumeProof: () => string | null) => {
        events.push(`action:${consumeProof()}`);
      }),
  );
  return {
    events,
    request,
    onVerified,
    render: (disabled = false) =>
      act(async () =>
        root.render(
          createElement(FinancialReauthenticationForm, {
            siteId: "wedding-a",
            access,
            action: "REQUEST_WITHDRAWAL",
            sessionEpoch: 1,
            guard: options.guard ?? guard,
            disabled,
            request,
            now: () => now,
            label: "Confirmar saque",
            summary: createElement("p", null, "Chegam R$ 97,50."),
            beforeOpen: options.beforeOpen,
            onVerified,
          }),
        ),
      ),
  };
}
const dialog = () => document.querySelector('[role="dialog"]');
const trigger = () => {
  const found = [...node.querySelectorAll("button")].find(
    (button) => button.textContent === "Confirmar saque",
  );
  if (!found) throw new Error("missing trigger");
  return found;
};
async function open() {
  await act(async () => trigger().click());
}
function password() {
  const input = document.querySelector<HTMLInputElement>(
    '[role="dialog"] input[type="password"]',
  );
  if (!input) throw new Error("missing password field");
  return input;
}
async function submit() {
  const input = password();
  input.value = "synthetic-password";
  await act(async () =>
    input
      .closest("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}

describe("financial password dialog that runs the action", () => {
  it("verifies the password, then runs the action with that fresh proof, once", async () => {
    const f = setup();
    await f.render();
    await open();
    expect(dialog()?.textContent).toContain("Chegam R$ 97,50.");
    await submit();
    expect(f.events).toEqual(["password", `action:${token}`]);
    expect(f.onVerified).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("never runs the action after a wrong password, and says so in the dialog", async () => {
    const f = setup({
      request: async () => {
        throw new ApiError(403, "RECENT_AUTH_REQUIRED");
      },
    });
    await f.render();
    await open();
    await submit();
    expect(f.onVerified).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("Senha incorreta");
  });

  it("runs one action for a double submit", async () => {
    let finish = () => {};
    const f = setup({
      onVerified: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    await f.render();
    await open();
    await submit();
    const form = document.querySelector('[role="dialog"] form');
    await act(async () =>
      form?.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    );
    expect(f.request).toHaveBeenCalledTimes(1);
    expect(f.onVerified).toHaveBeenCalledTimes(1);
    await act(async () => finish());
  });

  it("does not open while the caller still needs something on the page", async () => {
    const f = setup({ beforeOpen: () => false });
    await f.render();
    await open();
    expect(dialog()).toBeNull();
  });

  it("moves focus into the dialog, and Escape cancels with no side effect", async () => {
    const f = setup();
    await f.render();
    await open();
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await act(async () =>
      password().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    );
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(f.request).not.toHaveBeenCalled();
    expect(f.onVerified).not.toHaveBeenCalled();
  });

  it("closes after an action that fails, and a new attempt asks for the password again", async () => {
    const f = setup({
      onVerified: async () => {
        throw new Error("Fictitious failure");
      },
    });
    await f.render();
    await open();
    await submit();
    expect(dialog()).toBeNull();
    expect(trigger().disabled).toBe(false);
    await open();
    expect(password().value).toBe("");
    expect(password().disabled).toBe(false);
  });

  it("never runs the action for a context that changed during the check, and says why", async () => {
    let current = true;
    const f = setup({
      guard: { ...guard, isCurrent: () => current },
      request: async () => {
        current = false;
        return {
          reauthenticationToken: token,
          expiresAt: new Date(now + 240_000).toISOString(),
        };
      },
    });
    await f.render();
    await open();
    await submit();
    expect(f.onVerified).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("Acesso financeiro restrito");
    const cancel = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "Cancelar",
    );
    expect(cancel?.disabled).toBe(false);
  });

  it("closes when what it restates stops holding before the submit", async () => {
    const f = setup();
    await f.render();
    await open();
    await f.render(true);
    expect(dialog()).toBeNull();
    expect(f.request).not.toHaveBeenCalled();
    expect(trigger().disabled).toBe(true);
  });

  it("puts focus back on the password after a wrong one", async () => {
    const f = setup({
      request: async () => {
        throw new ApiError(403, "RECENT_AUTH_REQUIRED");
      },
    });
    await f.render();
    await open();
    await submit();
    expect(document.activeElement).toBe(password());
    expect(password().getAttribute("aria-invalid")).toBe("true");
  });

  it("never lets a closed, late password check unlock the action of a new one", async () => {
    const pending: ((value: unknown) => void)[] = [];
    let finish = () => {};
    const f = setup({
      request: () => new Promise((resolve) => pending.push(resolve)),
      onVerified: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const proof = {
      reauthenticationToken: token,
      expiresAt: new Date(now + 240_000).toISOString(),
    };
    await f.render();
    await open();
    await submit();
    const cancel = () =>
      [...document.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) => button.textContent === "Cancelar",
      );
    await act(async () => cancel()?.click());
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await open();
    await submit();
    await act(async () => pending[1]?.(proof));
    expect(f.onVerified).toHaveBeenCalledTimes(1);
    expect(cancel()?.disabled).toBe(true);
    // The first, abandoned check answers late.
    await act(async () => pending[0]?.(proof));
    expect(cancel()?.disabled).toBe(true);
    expect(f.onVerified).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    await vi.waitFor(() => expect(dialog()).toBeNull());
  });
});
