// @vitest-environment jsdom
import { toast } from "@entrelacos/ui";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "../lib/apiClient";
import { AccessForm } from "./AccessForm";

vi.mock("@entrelacos/ui", async (original) => ({
  ...(await original<object>()),
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}));
vi.mock("../lib/apiClient", () => ({ apiRequest: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) =>
    createElement("a", null, children),
}));

const token = "a".repeat(43);
const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};
let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  vi.mocked(apiRequest).mockResolvedValue({ email: "ana@example.test" });
  window.history.replaceState(null, "", `/activation#token=${token}`);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(createElement(AccessForm, { purpose: "activation" })),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.clearAllMocks();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
});

async function submit(password: string, confirmation = password) {
  const field = (name: string) => {
    const input = container.querySelector<HTMLInputElement>(
      `input[name="${name}"]`,
    );
    if (!input) throw new Error(`Missing ${name} field`);
    return input;
  };
  const form = field("password").closest("form");
  if (!form) throw new Error("Missing access form");
  await act(async () => {
    field("password").value = password;
    field("confirmation").value = confirmation;
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
  });
}

describe("first-access password bounds", () => {
  it("explains the 6 to 128 character range without capping typing", () => {
    expect(container.textContent).toContain("Use de 6 a 128 caracteres.");
    for (const input of container.querySelectorAll("input[type=password]"))
      expect(input.hasAttribute("maxlength")).toBe(false);
  });

  it.each([11, 128])("sends a %i character password in full", async (size) => {
    const password = "Ab1!".repeat(32).slice(0, size);
    await submit(password);
    expect(toast.error).not.toHaveBeenCalled();
    expect(apiRequest).toHaveBeenCalledWith("/v1/auth/activation/consume", {
      method: "POST",
      body: { token, password },
    });
  });

  it("refuses a 129 character password with a visible message", async () => {
    await submit("a".repeat(129));
    expect(toast.error).toHaveBeenCalledWith(
      "A senha pode ter no máximo 128 caracteres.",
    );
    expect(apiRequest).not.toHaveBeenCalled();
  });

  it("refuses a 5 character password with a visible message", async () => {
    await submit("a".repeat(5));
    expect(toast.error).toHaveBeenCalledWith(
      "A senha precisa ter pelo menos 6 caracteres.",
    );
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
