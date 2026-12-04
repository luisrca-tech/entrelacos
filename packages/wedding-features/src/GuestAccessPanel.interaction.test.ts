// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GuestAccess } from "./GuestAccessPanel";
import { getGuestSessionStorageKey } from "./guestAccess";

vi.mock("@entrelacos/ui/toaster", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const siteId = "casamento-a";
const token = "s".repeat(43);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const guest = {
  id: "guest-a",
  fullName: "Luis Felipe Da Rocha",
  guestType: "ADULT" as const,
};

function rsvpGuest(state: string, revision: number) {
  return { ...guest, state, revision };
}

function memoryStorage() {
  const values = new Map<string, string>([
    [getGuestSessionStorageKey(siteId), token],
  ]);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

function fetcherWithSave(saveResponse: () => Response) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/v1/public/invitation/session"))
      return json({
        siteId,
        invitationId: "invitation-a",
        invitationName: "Luis Felipe Da Rocha",
        guests: [{ ...guest, rsvpState: "PENDING" }],
        expiresAt: "2028-01-01T00:00:00.000Z",
      });
    if (url.endsWith("/v1/public/invitation/rsvp") && init?.method === "POST")
      return saveResponse();
    if (url.endsWith("/v1/public/invitation/rsvp"))
      return json({
        siteId,
        invitationId: "invitation-a",
        invitationName: "Luis Felipe Da Rocha",
        deadlineAt: null,
        deadlineTimezone: null,
        serverNow: "2027-01-01T00:00:00.000Z",
        canEdit: true,
        readOnlyReason: null,
        guests: [rsvpGuest("PENDING", 0)],
      });
    throw new Error(`Unexpected request ${url}`);
  });
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function flush() {
  await act(async () => {
    for (let index = 0; index < 5; index += 1) await Promise.resolve();
  });
}

async function renderAndSave(saveResponse: () => Response) {
  await act(async () => {
    root.render(
      createElement(GuestAccess, {
        siteId,
        apiOrigin: "https://api.example.test",
        fetcher: fetcherWithSave(saveResponse),
        storage: memoryStorage(),
      }),
    );
  });
  await flush();

  const openButton = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Responder presença",
  );
  await act(async () => openButton?.click());
  const dialog = container.querySelector("dialog");
  expect(dialog?.open).toBe(true);

  const select = dialog?.querySelector("select") as HTMLSelectElement;
  await act(async () => {
    select.value = "CONFIRMED";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const saveButton = [...(dialog?.querySelectorAll("button") ?? [])].find(
    (button) => button.textContent === "Salvar respostas",
  );
  await act(async () => saveButton?.click());
  await flush();
  return dialog as HTMLDialogElement;
}

it("shows a neutral heading for single-guest invitations", async () => {
  await renderAndSave(() =>
    json({
      requestId: "00000000-0000-4000-8000-000000000000",
      acceptedAt: "2027-01-01T00:00:00.000Z",
      result: "APPLIED",
      replayed: false,
      guests: [rsvpGuest("CONFIRMED", 1)],
    }),
  );
  expect(container.querySelector("h3")?.textContent).toBe("Seu convite");
  expect(container.textContent).toContain("Convite individual");
});

it("closes the RSVP dialog after saving successfully", async () => {
  const dialog = await renderAndSave(() =>
    json({
      requestId: "00000000-0000-4000-8000-000000000000",
      acceptedAt: "2027-01-01T00:00:00.000Z",
      result: "APPLIED",
      replayed: false,
      guests: [rsvpGuest("CONFIRMED", 1)],
    }),
  );
  expect(dialog.open).toBe(false);
});

it("keeps the RSVP dialog open when saving fails", async () => {
  const dialog = await renderAndSave(() =>
    json(
      {
        type: "about:blank",
        title: "Service unavailable",
        status: 503,
        code: "SERVICE_UNAVAILABLE",
      },
      503,
    ),
  );
  expect(dialog.open).toBe(true);
});
