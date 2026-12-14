// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminRecognition } from "./AdminRecognition";
import { ownerRecognitionEventName } from "./ownerPreview";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mounted: Root[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  sessionStorage.clear();
  delete document.documentElement.dataset.ownerPreview;
  vi.unstubAllGlobals();
});

function answer(recognized: boolean) {
  return new Response(JSON.stringify({ recognized }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

async function mount() {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push(root);
  await act(async () => {
    root.render(
      createElement(AdminRecognition, {
        siteId: "wedding-a",
        apiOrigin: "https://api.example.test",
        panelOrigin: "https://panel.example.test",
      }),
    );
  });
  await act(async () => {});
}

describe("owner recognition signal", () => {
  it("is not published without a stored token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => answer(true)),
    );
    await mount();
    expect(document.documentElement.dataset.ownerPreview).toBeUndefined();
  });

  it("is published only after the API confirms and cleared when it is lost", async () => {
    sessionStorage.setItem("entrelacos:recognition:wedding-a", "token");
    let recognized = true;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate;
        return answer(recognized);
      }),
    );
    const events: boolean[] = [];
    const onEvent = (event: Event) =>
      events.push((event as CustomEvent).detail.recognized);
    window.addEventListener(ownerRecognitionEventName, onEvent);
    try {
      await mount();
      // The token alone never counts: the request is still pending.
      expect(document.documentElement.dataset.ownerPreview).toBeUndefined();
      expect(events).not.toContain(true);
      await act(async () => release());
      await act(async () => {});
      expect(document.documentElement.dataset.ownerPreview).toBe("true");
      expect(events.at(-1)).toBe(true);

      recognized = false;
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await act(async () => {});
      expect(document.documentElement.dataset.ownerPreview).toBeUndefined();
      expect(events.at(-1)).toBe(false);
    } finally {
      window.removeEventListener(ownerRecognitionEventName, onEvent);
    }
  });
});
