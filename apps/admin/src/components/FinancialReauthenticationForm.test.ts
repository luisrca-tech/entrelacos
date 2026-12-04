import type { SiteAccess } from "@entrelacos/contracts";
import { toast } from "@entrelacos/ui";
import { act, createElement, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import {
  FinancialReauthenticationForm,
  FinancialReauthenticationView,
  mountFinancialReauthenticationController,
  submitFinancialPassword,
} from "./FinancialReauthenticationForm";
import type {
  FinancialReauthenticationScope,
  FinancialReauthenticationState,
} from "./financialReauthenticationClient";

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
const scope: FinancialReauthenticationScope = {
  siteId: "wedding-a",
  access,
  action: "CONFIGURE_RECEIVING",
  sessionEpoch: 1,
};
const now = Date.parse("2026-10-12T18:00:00.000Z");
const guard = {
  isCurrent: () => true,
  validate: async () => true,
  subscribeInvalidation: () => () => {},
};
const token = `fr1.cHJvb2Y.${"A".repeat(43)}`;
const label = "Confirmar ação financeira";
const actionProps = { label, onVerified: () => {} };
async function mount(
  run: (context: { node: HTMLDivElement; root: Root }) => Promise<void>,
) {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const node = document.createElement("div");
  document.body.append(node);
  const root = createRoot(node);
  try {
    await run({ node, root });
  } finally {
    await act(async () => root.unmount());
    node.remove();
  }
}
function findTrigger(node: HTMLElement, text = label) {
  const found = [...node.querySelectorAll("button")].find(
    (button) => button.textContent === text,
  );
  if (!found) throw Error("Missing dialog trigger");
  return found;
}
const dialogElement = () => document.querySelector('[role="dialog"]');
async function submitPassword(password = "synthetic-password") {
  const input = document.querySelector<HTMLInputElement>(
    '[role="dialog"] input[type="password"]',
  );
  if (!input) throw Error("Missing password dialog");
  input.value = password;
  await act(async () =>
    input
      .closest("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}
function render(state: FinancialReauthenticationState, candidate = scope) {
  return renderToStaticMarkup(
    createElement(FinancialReauthenticationView, {
      scope: candidate,
      state,
      ready: true,
      now,
      onSubmit: vi.fn(),
    }),
  );
}
describe("financial password confirmation form", () => {
  it("retains the verified proof when fresh context validation rerenders its parent", async () => {
    await mount(async ({ node, root }) => {
      const clock = () => now;
      const request = vi.fn(async () => ({
        reauthenticationToken: token,
        expiresAt: new Date(now + 180000).toISOString(),
      }));
      const events: string[] = [];
      const seen: (string | null)[] = [];
      function Parent() {
        const [revision, setRevision] = useState(0);
        const reviewed = useRef({
          ...guard,
          async validate() {
            events.push("validate");
            setRevision((value) => value + 1);
            await Promise.resolve();
            return true;
          },
        }).current;
        return createElement(
          "div",
          { "data-context-revision": revision },
          createElement(FinancialReauthenticationForm, {
            ...scope,
            action: "REQUEST_WITHDRAWAL",
            guard: reviewed,
            request,
            now: clock,
            label,
            onVerified: (consume) => {
              events.push("action");
              seen.push(consume(), consume());
            },
          }),
        );
      }
      await act(async () => root.render(createElement(Parent)));
      await act(async () => findTrigger(node).click());
      await submitPassword();
      expect(node.querySelector('[data-context-revision="1"]')).not.toBeNull();
      expect(events).toEqual(["validate", "action"]);
      expect(seen).toEqual([token, null]);
      expect(dialogElement()).toBeNull();
      expect(request).toHaveBeenCalledTimes(1);
    });
  });
  it("accepts the first password confirmation when the server clock is slightly ahead", async () => {
    await mount(async ({ node, root }) => {
      const request = vi.fn(async () => ({
        reauthenticationToken: token,
        expiresAt: new Date(now + 300250).toISOString(),
      }));
      const seen: (string | null)[] = [];
      const onVerified = vi.fn((consume: () => string | null) => {
        seen.push(consume(), consume());
      });
      await act(async () =>
        root.render(
          createElement(FinancialReauthenticationForm, {
            ...scope,
            action: "REQUEST_WITHDRAWAL",
            guard,
            request,
            now: () => now,
            label,
            onVerified,
          }),
        ),
      );
      await act(async () => findTrigger(node).click());
      await submitPassword();
      expect(request).toHaveBeenCalledTimes(1);
      expect(onVerified).toHaveBeenCalledTimes(1);
      expect(seen).toEqual([token, null]);
      expect(dialogElement()).toBeNull();
    });
  });
  it("explains a wrong password inside the withdrawal dialog and allows a retry", async () => {
    await mount(async ({ node, root }) => {
      const request = vi
        .fn()
        .mockRejectedValueOnce(new ApiError(403, "RECENT_AUTH_REQUIRED"))
        .mockResolvedValueOnce({
          reauthenticationToken: token,
          expiresAt: new Date(now + 180000).toISOString(),
        });
      const failure = vi.spyOn(toast, "error");
      const seen: (string | null)[] = [];
      const onVerified = vi.fn((consume: () => string | null) => {
        seen.push(consume());
      });
      try {
        await act(async () =>
          root.render(
            createElement(FinancialReauthenticationForm, {
              ...scope,
              action: "REQUEST_WITHDRAWAL",
              guard,
              request,
              now: () => now,
              label,
              onVerified,
            }),
          ),
        );
        await act(async () => findTrigger(node).click());
        await submitPassword("wrong-password");
        const dialog = dialogElement();
        expect(dialog).not.toBeNull();
        expect(dialog?.querySelector('[role="alert"]')?.textContent).toBe(
          "Senha incorreta. Tente novamente.",
        );
        const input = dialog?.querySelector<HTMLInputElement>(
          'input[type="password"]',
        );
        expect(input?.disabled).toBe(false);
        expect(input?.value).toBe("");
        expect(
          dialog?.querySelector<HTMLButtonElement>('button[type="submit"]')
            ?.disabled,
        ).toBe(false);
        expect(failure).not.toHaveBeenCalled();
        expect(onVerified).not.toHaveBeenCalled();
        await submitPassword("right-password");
        expect(request).toHaveBeenCalledTimes(2);
        expect(onVerified).toHaveBeenCalledTimes(1);
        expect(seen).toEqual([token]);
        expect(dialogElement()).toBeNull();
      } finally {
        failure.mockRestore();
      }
    });
  });
  it.each([
    ["CONFIGURE_RECEIVING", "Salvar destino Pix"],
    ["REQUEST_WITHDRAWAL", "Confirmar saque"],
  ] as const)(
    "passes %s proof to the action after the password and stops parent form submission",
    async (action, actionLabel) => {
      await mount(async ({ node, root }) => {
        const parentSubmit = vi.fn();
        const request = vi.fn(async () => ({
          reauthenticationToken: token,
          expiresAt: new Date(now + 180000).toISOString(),
        }));
        const seen: (string | null)[] = [];
        const onVerified = vi.fn((consume: () => string | null) => {
          seen.push(consume(), consume());
        });
        await act(async () =>
          root.render(
            createElement(
              "form",
              { onSubmit: parentSubmit },
              createElement(FinancialReauthenticationForm, {
                ...scope,
                action,
                guard,
                request,
                now: () => now,
                label: actionLabel,
                summary: "Fictitious action summary.",
                onVerified,
              }),
            ),
          ),
        );
        expect(document.querySelector('input[type="password"]')).toBeNull();
        await act(async () => findTrigger(node, actionLabel).click());
        const dialog = dialogElement();
        expect(dialog).not.toBeNull();
        expect(dialog?.getAttribute("aria-labelledby")).toBeTruthy();
        expect(dialog?.getAttribute("aria-describedby")).toBeTruthy();
        expect(
          document.getElementById(dialog?.getAttribute("aria-labelledby") ?? "")
            ?.textContent,
        ).toBe(actionLabel);
        expect(
          document.getElementById(
            dialog?.getAttribute("aria-describedby") ?? "",
          )?.textContent,
        ).toBe("Fictitious action summary.");
        const input = dialog?.querySelector<HTMLInputElement>(
          'input[type="password"]',
        );
        expect(input).toBeTruthy();
        if (!input) throw Error("Missing password dialog");
        expect(document.activeElement).toBe(input);
        expect(
          dialog?.querySelector<HTMLButtonElement>('button[type="submit"]')
            ?.textContent,
        ).toBe(actionLabel);
        await submitPassword();
        expect(parentSubmit).not.toHaveBeenCalled();
        expect(request).toHaveBeenCalledTimes(1);
        expect(onVerified).toHaveBeenCalledTimes(1);
        expect(seen).toEqual([token, null]);
        expect(dialogElement()).toBeNull();
      });
    },
  );
  it.each(["Cancelar", "Escape"])(
    "closes a pending password check on %s and never runs the action with its late proof",
    async (way) => {
      await mount(async ({ node, root }) => {
        let resolve!: (value: unknown) => void;
        const request = vi.fn(
          () =>
            new Promise((resolveValue) => {
              resolve = resolveValue;
            }),
        );
        const onVerified = vi.fn();
        await act(async () =>
          root.render(
            createElement(FinancialReauthenticationForm, {
              ...scope,
              guard,
              request,
              now: () => now,
              label,
              onVerified,
            }),
          ),
        );
        await act(async () => findTrigger(node).click());
        await submitPassword();
        // Only the password is being checked: no action was sent yet.
        if (way === "Cancelar") {
          const cancel = [...document.querySelectorAll("button")].find(
            (button) => button.textContent === "Cancelar",
          );
          expect(cancel?.disabled).toBe(false);
          await act(async () => cancel?.click());
        } else
          await act(async () =>
            document
              .querySelector('[role="dialog"] input[type="password"]')
              ?.dispatchEvent(
                new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
              ),
          );
        await vi.waitFor(() => expect(dialogElement()).toBeNull());
        await act(async () =>
          resolve({
            reauthenticationToken: token,
            expiresAt: new Date(now + 180000).toISOString(),
          }),
        );
        expect(request).toHaveBeenCalledTimes(1);
        expect(onVerified).not.toHaveBeenCalled();
        // A new attempt starts clean and asks for the password again.
        await act(async () => findTrigger(node).click());
        expect(
          document.querySelector<HTMLInputElement>('input[type="password"]')
            ?.value,
        ).toBe("");
      });
    },
  );
  it("keeps the dialog open while the confirmed action runs, then closes", async () => {
    await mount(async ({ node, root }) => {
      let finish!: () => void;
      const onVerified = vi.fn(
        () =>
          new Promise<void>((resolveValue) => {
            finish = resolveValue;
          }),
      );
      await act(async () =>
        root.render(
          createElement(FinancialReauthenticationForm, {
            ...scope,
            guard,
            request: async () => ({
              reauthenticationToken: token,
              expiresAt: new Date(now + 180000).toISOString(),
            }),
            now: () => now,
            label,
            onVerified,
          }),
        ),
      );
      await act(async () => findTrigger(node).click());
      await submitPassword();
      expect(onVerified).toHaveBeenCalledTimes(1);
      const cancel = [...document.querySelectorAll("button")].find(
        (button) => button.textContent === "Cancelar",
      );
      expect(cancel?.disabled).toBe(true);
      await act(async () =>
        document
          .querySelector('[role="dialog"] input[type="password"]')
          ?.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          ),
      );
      expect(dialogElement()).not.toBeNull();
      await act(async () => finish());
      await vi.waitFor(() => expect(dialogElement()).toBeNull());
    });
  });
  it("never runs the action with a late proof after its owner unmounts", async () => {
    await mount(async ({ node, root }) => {
      let resolve!: (value: unknown) => void;
      const request = vi.fn(
        () =>
          new Promise((resolveValue) => {
            resolve = resolveValue;
          }),
      );
      const onVerified = vi.fn();
      await act(async () =>
        root.render(
          createElement(FinancialReauthenticationForm, {
            ...scope,
            guard,
            request,
            now: () => now,
            label,
            onVerified,
          }),
        ),
      );
      await act(async () => findTrigger(node).click());
      await submitPassword();
      await act(async () => root.render(createElement("div")));
      await act(async () =>
        resolve({
          reauthenticationToken: token,
          expiresAt: new Date(now + 180000).toISOString(),
        }),
      );
      expect(request).toHaveBeenCalledTimes(1);
      expect(onVerified).not.toHaveBeenCalled();
    });
  });
  it("closes on Escape, clears the password and returns focus to its trigger", async () => {
    await mount(async ({ node, root }) => {
      const request = vi.fn();
      const onVerified = vi.fn();
      await act(async () =>
        root.render(
          createElement(FinancialReauthenticationForm, {
            ...scope,
            guard,
            request,
            now: () => now,
            label,
            onVerified,
          }),
        ),
      );
      const trigger = findTrigger(node);
      await act(async () => trigger.click());
      const input = document.querySelector<HTMLInputElement>(
        'input[type="password"]',
      );
      if (!input) throw Error("Missing password dialog");
      input.value = "discard-this-password";
      await act(async () =>
        input.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
      );
      await vi.waitFor(() => expect(dialogElement()).toBeNull());
      expect(document.activeElement).toBe(trigger);
      expect(input.value).toBe("");
      expect(request).not.toHaveBeenCalled();
      expect(onVerified).not.toHaveBeenCalled();
      await act(async () => trigger.click());
      expect(
        document.querySelector<HTMLInputElement>('input[type="password"]')
          ?.value,
      ).toBe("");
    });
  });
  it("does not mount a password action without the reviewed context guard", () => {
    const html = renderToStaticMarkup(
      createElement(FinancialReauthenticationForm, {
        ...scope,
        ...actionProps,
      }),
    );
    expect(html).not.toContain('name="password"');
    expect(html).toContain("restrito");
  });
  it("creates a working controller for StrictMode setup-cleanup-setup", async () => {
    const holder: Parameters<
      typeof mountFinancialReauthenticationController
    >[0] = { current: null };
    const request = vi.fn().mockResolvedValue({
      reauthenticationToken: `fr1.cHJvb2Y.${"A".repeat(43)}`,
      expiresAt: "2026-10-12T18:03:00.000Z",
    });
    const options = { request, now: () => now };
    const firstCleanup = mountFinancialReauthenticationController(
      holder,
      scope,
      vi.fn(),
      options,
    );
    firstCleanup();
    const secondCleanup = mountFinancialReauthenticationController(
      holder,
      scope,
      vi.fn(),
      options,
    );
    if (!holder.current) throw new Error("Expected active mounted controller");
    await holder.current.submit("dummy-password");
    expect(request).toHaveBeenCalledTimes(1);
    expect(holder.current.getState().status).toBe("verified");
    secondCleanup();
  });
  it("never lets obsolete cleanup dispose a replacement controller", async () => {
    const holder: Parameters<
      typeof mountFinancialReauthenticationController
    >[0] = { current: null };
    const request = vi.fn().mockResolvedValue({
      reauthenticationToken: `fr1.cHJvb2Y.${"A".repeat(43)}`,
      expiresAt: "2026-10-12T18:03:00.000Z",
    });
    const options = { request, now: () => now };
    const firstCleanup = mountFinancialReauthenticationController(
      holder,
      scope,
      vi.fn(),
      options,
    );
    const first = holder.current;
    const secondCleanup = mountFinancialReauthenticationController(
      holder,
      scope,
      vi.fn(),
      options,
    );
    expect(holder.current).not.toBe(first);
    firstCleanup();
    if (!holder.current) throw new Error("Expected replacement controller");
    await holder.current.submit("dummy-password");
    expect(request).toHaveBeenCalledTimes(1);
    secondCleanup();
    expect(holder.current).toBeNull();
  });
  it("requires current password and protected POST without rendering proof fields or operation actions", () => {
    const html = render({ status: "idle" });
    expect(html).toContain('method="post"');
    expect(html).toContain(
      'action="/api/v1/sites/wedding-a/financial-reauthentication"',
    );
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect(html).not.toMatch(/maxlength/i);
    expect(html).toContain('type="password"');
    expect(html).toContain("Confirmar senha");
    expect(html).toContain(
      "não altera o responsável financeiro nem movimenta valores",
    );
    expect(html).not.toMatch(
      /name="(?:token|reauthenticationToken|sessionId)"|fr1\.|<button[^>]*>(?:Solicitar saque|Configurar recebimento)/,
    );
  });
  it.each([
    ["CONFIGURE_RECEIVING", "Confirmação para configurar o recebimento"],
    ["REQUEST_WITHDRAWAL", "Confirmação para solicitar um saque"],
  ] as const)("clearly shows the %s confirmation purpose", (action, text) => {
    expect(render({ status: "idle" }, { ...scope, action })).toContain(text);
  });
  it.each([
    ["loading", "Confirmando sua senha"],
    ["error", "Não foi possível confirmar a senha"],
    ["unavailable", "Confirmação de senha indisponível"],
    ["expired", "Esta confirmação não está mais válida"],
    ["consumed", "Confirmação utilizada"],
    ["session_expired", "Sua sessão expirou"],
    ["rate_limited", "Muitas tentativas"],
    ["denied", "Acesso financeiro restrito"],
  ] as const)(
    "shows truthful %s state without asserting confirmation",
    (status, text) => {
      const html = render({ status });
      expect(html).toContain(text);
      expect(html).not.toContain("Senha confirmada para esta finalidade");
      if (status === "denied" || status === "session_expired")
        expect(html).not.toContain('name="password"');
    },
  );
  it("shows nothing for a verified password, which runs the action at once", () => {
    const html = render({
      status: "verified",
      expiresAt: "2026-10-12T18:03:00.000Z",
    });
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain("Senha confirmada");
    expect(html).not.toContain("fr1.");
  });
  it.each(["invalid", "2026-10-12T17:59:00.000Z"])(
    "does not render confirmation with invalid or already expired dates",
    (expiresAt) => {
      const html = render({ status: "verified", expiresAt });
      expect(html).toContain("Esta confirmação não está mais válida");
      expect(html).not.toContain("Senha confirmada para esta finalidade");
    },
  );
  it.each([
    null,
    { ...access, siteId: "wedding-b" },
    { ...access, membershipRole: "OWNER" },
    { ...access, membershipRole: "SITE_ASSISTANT" },
  ])(
    "hides the password form and claimed proof for unauthorized access",
    (candidate) => {
      const html = render(
        { status: "verified", expiresAt: "2026-10-12T18:03:00.000Z" },
        { ...scope, access: candidate as SiteAccess | null },
      );
      expect(html).toContain("Acesso financeiro restrito");
      expect(html).not.toMatch(
        /name="password"|Senha confirmada|Confirmar senha/,
      );
    },
  );
  it("renders only a disabled trigger and no password control before hydration", () => {
    const html = renderToStaticMarkup(
      createElement(FinancialReauthenticationForm, {
        ...scope,
        guard,
        ...actionProps,
      }),
    );
    expect(html).not.toContain('name="password"');
    expect(html).not.toMatch(/<input/);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toMatch(
      new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`),
    );
    expect(html).not.toContain('value="dummy-password"');
  });
  it("remounts secret ownership on site, access, purpose or session changes", () => {
    const initial = FinancialReauthenticationForm({
      ...scope,
      guard,
      ...actionProps,
    });
    for (const candidate of [
      {
        ...scope,
        siteId: "wedding-b",
        access: { ...access, siteId: "wedding-b" },
      },
      { ...scope, action: "REQUEST_WITHDRAWAL" as const },
      { ...scope, sessionEpoch: 2 },
      { ...scope, access: { ...access, userId: "admin-b" } },
    ])
      expect(
        FinancialReauthenticationForm({ ...candidate, guard, ...actionProps })
          .key,
      ).not.toBe(initial.key);
  });
  it("clears the DOM password before waiting for server confirmation", async () => {
    const input = { value: "dummy-password" };
    let resolve!: () => void;
    const submit = vi.fn((password: string) => {
      expect(password).toBe("dummy-password");
      expect(input.value).toBe("");
      return new Promise<void>((yes) => {
        resolve = yes;
      });
    });
    const pending = submitFinancialPassword({ submit }, input);
    expect(input.value).toBe("");
    expect(submit).toHaveBeenCalledTimes(1);
    resolve();
    await pending;
  });
});
// @vitest-environment jsdom
