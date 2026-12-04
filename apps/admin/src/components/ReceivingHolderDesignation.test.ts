// @vitest-environment jsdom
import {
  type ReceivingSetupContext,
  receivingSetupDisclosure,
  type SiteAccess,
} from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import { ReceivingAccountSetupView } from "./ReceivingAccountSetup";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) =>
    createElement("a", null, children),
}));

const access: SiteAccess = {
  siteId: "site-one",
  userId: "bride-one",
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
const unassigned: ReceivingSetupContext = {
  siteId: "site-one",
  mode: "sandbox",
  policyVersion: "policy-v1",
  holder: null,
  isHolder: false,
  consentRecorded: false,
  disclosure: receivingSetupDisclosure,
  accountState: "NOT_CREATED",
  providerStatus: null,
  holderCandidates: [
    { userId: "bride-one", name: "Fictitious One", email: "one@example.test" },
    { userId: "groom-one", name: "Fictitious Two", email: "two@example.test" },
  ],
};
const proof = `fr1.${"a".repeat(80)}.${"b".repeat(43)}`;
const clock = Date.parse("2026-12-04T12:00:00.000Z");
const designateGuard = {
  isCurrent: () => true,
  validate: async () => true,
  subscribeInvalidation: () => () => {},
};

let root: Root;
let node: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__APP_ENV__", "development");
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
  const request = vi.fn(async () => {
    events.push("password");
    return password();
  });
  const onDesignate = vi.fn((holder: string, token?: string | null) => {
    events.push(`designate:${holder}:${token}`);
  });
  await act(async () =>
    root.render(
      createElement(ReceivingAccountSetupView, {
        scope: { siteId: "site-one", access, sessionEpoch: 1 },
        state: { status: "ready", setup: unassigned, message: null },
        designateGuard,
        ports: { request, now: () => clock },
        onDesignate,
        section: "holder",
      }),
    ),
  );
  return { events, onDesignate };
}
const dialog = () => document.querySelector('[role="dialog"]');
function designate() {
  const found = [...node.querySelectorAll("button")].find(
    (button) => button.textContent === "Designar titular",
  );
  if (!found) throw new Error("missing designation button");
  return found;
}
async function choose(value: string) {
  const select = node.querySelector("select");
  if (!select) throw new Error("missing holder select");
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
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
const verified = async () => ({
  reauthenticationToken: proof,
  expiresAt: new Date(clock + 240_000).toISOString(),
});

describe("holder designation with one confirmation", () => {
  it("designates from one button and one password dialog, password first", async () => {
    const f = await render(verified);
    expect(node.querySelector('input[type="password"]')).toBeNull();
    await act(async () => designate().click());
    expect(dialog()).toBeNull();
    await choose("groom-one");
    await act(async () => designate().click());
    expect(dialog()?.textContent).toContain("Fictitious Two");
    await submitPassword();
    expect(f.events).toEqual(["password", `designate:groom-one:${proof}`]);
    expect(dialog()).toBeNull();
  });

  it("designates nobody after a wrong password", async () => {
    const f = await render(async () => {
      throw new ApiError(403, "RECENT_AUTH_REQUIRED");
    });
    await choose("groom-one");
    await act(async () => designate().click());
    await submitPassword();
    expect(f.onDesignate).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("Senha incorreta");
  });
});
