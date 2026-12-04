// @vitest-environment jsdom
import type { SiteAccess } from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import { ReceivingNominationForm } from "./ReceivingNominationForm";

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
const token = `fr1.cHJvb2Y.${"A".repeat(43)}`;
const clock = Date.parse("2026-12-04T12:00:00.000Z");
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

async function render(password: () => Promise<unknown>) {
  const events: string[] = [];
  const request = vi.fn(async (path: string) => {
    if (path.endsWith("/financial-reauthentication")) {
      events.push("password");
      return password();
    }
    events.push("nomination");
    return {
      nomination: {
        siteId: "wedding-a",
        requestId: "request-a",
        state: "AWAITING_PROVIDER_VERIFICATION",
        createdAt: "2026-12-04T12:00:00.000Z",
        mode: "sandbox",
      },
    };
  });
  await act(async () =>
    root.render(
      createElement(ReceivingNominationForm, {
        siteId: "wedding-a",
        access,
        sessionEpoch: 1,
        requestId: "request-a",
        policyVersion: "server-policy-a",
        guard,
        request,
        now: () => clock,
      }),
    ),
  );
  return { events, request };
}
const dialog = () => document.querySelector('[role="dialog"]');
function confirmButton() {
  const found = [...node.querySelectorAll("button")].find(
    (button) => button.textContent === "Confirmar minha indicação",
  );
  if (!found) throw new Error("missing nomination button");
  return found;
}
async function submitPassword() {
  const input = document.querySelector<HTMLInputElement>(
    '[role="dialog"] input[type="password"]',
  );
  if (!input) throw new Error("missing password dialog");
  input.value = "synthetic-password";
  await act(async () =>
    input.form?.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    ),
  );
}

describe("receiving nomination with one confirmation", () => {
  it("nominates from one button and one password dialog, with no checkbox", async () => {
    const f = await render(async () => ({
      reauthenticationToken: token,
      expiresAt: new Date(clock + 240_000).toISOString(),
    }));
    expect(node.querySelector('input[type="checkbox"]')).toBeNull();
    expect(node.querySelector('button[role="checkbox"]')).toBeNull();
    expect(node.querySelector('input[type="password"]')).toBeNull();
    expect(confirmButton().disabled).toBe(false);
    await act(async () => confirmButton().click());
    await submitPassword();
    await vi.waitFor(() =>
      expect(f.events).toEqual(["password", "nomination"]),
    );
    expect(f.request).toHaveBeenLastCalledWith(
      "/v1/sites/wedding-a/receiving/nomination",
      expect.objectContaining({
        body: expect.objectContaining({
          confirmSelfAsRecipient: true,
          reauthenticationToken: token,
        }),
      }),
    );
    expect(dialog()).toBeNull();
  });

  it("nominates nobody after a wrong password", async () => {
    const f = await render(async () => {
      throw new ApiError(403, "RECENT_AUTH_REQUIRED");
    });
    await act(async () => confirmButton().click());
    await submitPassword();
    expect(f.events).toEqual(["password"]);
    expect(dialog()?.textContent).toContain("Senha incorreta");
  });
});
