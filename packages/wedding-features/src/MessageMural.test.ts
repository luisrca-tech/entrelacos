// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MessageMural } from "./MessageMural";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function mount(fetcher: typeof fetch, hiddenUntilEnabled = true) {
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
