// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageMural } from "./MessageMural";
import { publishOwnerRecognition } from "./ownerPreview";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  delete document.documentElement.dataset.ownerPreview;
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function mount(
  fetcher: typeof fetch,
  hiddenUntilEnabled = true,
  panelOrigin?: string,
) {
  const surface = document.createElement("section");
  surface.dataset.muralSection = "";
  surface.hidden = true;
  const host = document.createElement("div");
  surface.append(host);
  document.body.append(surface);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(
      createElement(MessageMural, {
        siteId: "wedding-a",
        apiOrigin: "https://api.example.test",
        fetcher,
        hiddenUntilEnabled,
        panelOrigin,
      }),
    );
  });
  await act(async () => {});
  return surface;
}

async function refresh() {
  await act(async () => {
    window.dispatchEvent(new CustomEvent("entrelacos:mural-refresh:wedding-a"));
  });
  await act(async () => {});
}

describe("mural hidden until the couple enables it", () => {
  it("stays hidden and silent while the mural is disabled", async () => {
    const notify = vi.fn();
    window.addEventListener("entrelacos:toast", notify);
    try {
      const surface = await mount(
        vi.fn<typeof fetch>(async () =>
          reply({ enabled: false, messages: [], nextCursor: null }),
        ),
      );
      expect(surface.hidden).toBe(true);
      expect(surface.textContent).not.toContain("pausado");
      expect(notify).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("entrelacos:toast", notify);
    }
  });

  it("stays hidden without a toast when the first load fails", async () => {
    const notify = vi.fn();
    window.addEventListener("entrelacos:toast", notify);
    try {
      const surface = await mount(
        vi.fn<typeof fetch>(async () => reply({ code: "UNAVAILABLE" }, 503)),
      );
      expect(surface.hidden).toBe(true);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("entrelacos:toast", notify);
    }
  });

  it("opens with the composer once the couple enables it", async () => {
    let enabled = false;
    const surface = await mount(
      vi.fn<typeof fetch>(async () =>
        reply({ enabled, messages: [], nextCursor: null }),
      ),
    );
    expect(surface.hidden).toBe(true);
    enabled = true;
    await refresh();
    expect(surface.hidden).toBe(false);
    expect(surface.textContent).not.toContain("pausado");
  });

  it("hides again without a toast when the couple turns it off", async () => {
    const notify = vi.fn();
    window.addEventListener("entrelacos:toast", notify);
    try {
      let state: "on" | "off" | "disabled" = "on";
      const surface = await mount(
        vi.fn<typeof fetch>(async () =>
          state === "disabled"
            ? reply({ code: "MURAL_DISABLED" }, 409)
            : reply({
                enabled: state === "on",
                messages: [],
                nextCursor: null,
              }),
        ),
      );
      expect(surface.hidden).toBe(false);
      state = "disabled";
      // The manual "Atualizar" button reloads with notifications on.
      const update = [...surface.querySelectorAll("button")].find(
        (button) => button.textContent === "Atualizar",
      );
      expect(update).toBeDefined();
      await act(async () => update?.click());
      await act(async () => {});
      expect(surface.hidden).toBe(true);
      state = "off";
      await refresh();
      expect(surface.hidden).toBe(true);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("entrelacos:toast", notify);
    }
  });

  it("stays silent when the public configuration is missing", async () => {
    const notify = vi.fn();
    window.addEventListener("entrelacos:toast", notify);
    try {
      const surface = document.createElement("section");
      surface.dataset.muralSection = "";
      surface.hidden = true;
      const host = document.createElement("div");
      surface.append(host);
      document.body.append(surface);
      const root = createRoot(host);
      mounted.push(root);
      await act(async () => {
        root.render(
          createElement(MessageMural, {
            siteId: "",
            apiOrigin: "",
            hiddenUntilEnabled: true,
          }),
        );
      });
      expect(surface.hidden).toBe(true);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("entrelacos:toast", notify);
    }
  });

  it("leaves the surface alone without the option", async () => {
    const surface = await mount(
      vi.fn<typeof fetch>(async () =>
        reply({ enabled: false, messages: [], nextCursor: null }),
      ),
      false,
    );
    expect(surface.hidden).toBe(true);
    expect(surface.textContent).toContain("pausado");
  });
});

describe("owner preview of a disabled mural", () => {
  const off = () =>
    vi.fn<typeof fetch>(async () =>
      reply({
        enabled: false,
        messages: [
          {
            id: "m1",
            text: "Real guest message",
            authorName: "Guest",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        nextCursor: null,
      }),
    );
  const panel = "https://panel.example.test";

  it("stays hidden for guests, with or without a panel origin", async () => {
    const guest = await mount(off(), true, panel);
    expect(guest.hidden).toBe(true);
    expect(guest.dataset.ownerPreview).toBeUndefined();
    publishOwnerRecognition("wedding-a", false);
    const noPanel = await mount(off(), true, undefined);
    act(() => publishOwnerRecognition("wedding-a", true));
    expect(noPanel.hidden).toBe(true);
    expect(noPanel.textContent).not.toContain("Prévia");
  });

  it("shows a preview with the action while recognized, and drops it when recognition is lost", async () => {
    const notify = vi.fn();
    window.addEventListener("entrelacos:toast", notify);
    try {
      const surface = await mount(off(), true, panel);
      await act(async () => publishOwnerRecognition("wedding-a", true));
      expect(surface.hidden).toBe(false);
      expect(surface.dataset.ownerPreview).toBe("");
      expect(surface.textContent).toContain(
        "Prévia visível só para vocês, porque entraram pelo painel. Os convidados ainda não veem esta seção.",
      );
      const link = surface.querySelector<HTMLAnchorElement>("a");
      expect(link?.textContent).toBe("Ativar o mural");
      expect(link?.getAttribute("href")).toBe(
        `${panel}/sites/wedding-a/messages`,
      );
      expect(link?.target).toBe("");
      const faded = surface.querySelector("[aria-hidden='true']");
      expect(faded?.hasAttribute("inert")).toBe(true);
      expect(faded?.contains(link ?? null)).toBe(false);
      // No real message is exposed, and no composer is offered.
      expect(surface.textContent).not.toContain("Real guest message");
      expect(surface.textContent).not.toContain("Deixar uma mensagem");
      await act(async () => publishOwnerRecognition("wedding-a", false));
      expect(surface.hidden).toBe(true);
      expect(surface.dataset.ownerPreview).toBeUndefined();
      expect(surface.textContent).not.toContain("Prévia");
      expect(notify).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("entrelacos:toast", notify);
    }
  });

  it("previews when the API answers MURAL_DISABLED", async () => {
    const surface = await mount(
      vi.fn<typeof fetch>(async () => reply({ code: "MURAL_DISABLED" }, 409)),
      true,
      panel,
    );
    await act(async () => publishOwnerRecognition("wedding-a", true));
    expect(surface.hidden).toBe(false);
    expect(surface.querySelector("a")?.textContent).toBe("Ativar o mural");
  });

  it("does not preview an inactive site, which the mural toggle cannot fix", async () => {
    const surface = await mount(
      vi.fn<typeof fetch>(async () => reply({ code: "SITE_INACTIVE" }, 409)),
      true,
      panel,
    );
    await act(async () => publishOwnerRecognition("wedding-a", true));
    expect(surface.hidden).toBe(true);
    expect(surface.textContent).not.toContain("Prévia");
  });

  it("keeps the section heading readable outside the faded preview", async () => {
    const surface = await mount(off(), true, panel);
    await act(async () => publishOwnerRecognition("wedding-a", true));
    const heading = surface.querySelector("h2");
    expect(heading?.textContent).toBe("Mural dos convidados");
    expect(heading?.closest("[aria-hidden='true']")).toBeNull();
  });

  it("does not preview a mural that is already enabled or a failed load", async () => {
    const on = await mount(
      vi.fn<typeof fetch>(async () =>
        reply({ enabled: true, messages: [], nextCursor: null }),
      ),
      true,
      panel,
    );
    await act(async () => publishOwnerRecognition("wedding-a", true));
    expect(on.hidden).toBe(false);
    expect(on.dataset.ownerPreview).toBeUndefined();
    expect(on.textContent).not.toContain("Prévia");
  });

  it("leaves a demo mural without hiddenUntilEnabled untouched", async () => {
    const surface = await mount(off(), false, panel);
    await act(async () => publishOwnerRecognition("wedding-a", true));
    expect(surface.textContent).not.toContain("Prévia");
    expect(surface.dataset.ownerPreview).toBeUndefined();
  });
});
