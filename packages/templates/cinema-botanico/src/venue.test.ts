// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { type ClipboardWriter, copyAddress, setupMapEmbeds } from "./venue";

describe("venue copy enhancement", () => {
  it("copies the complete selectable address and reports success", async () => {
    const writeText = vi.fn<ClipboardWriter["writeText"]>().mockResolvedValue();
    await expect(copyAddress("Av. Central, 10", { writeText })).resolves.toBe(
      true,
    );
    expect(writeText).toHaveBeenCalledWith("Av. Central, 10");
  });

  it("reports failure without hiding the no-script address fallback", async () => {
    const writeText = vi
      .fn<ClipboardWriter["writeText"]>()
      .mockRejectedValue(new Error("blocked"));
    await expect(copyAddress("Av. Central, 10", { writeText })).resolves.toBe(
      false,
    );
    await expect(copyAddress("Av. Central, 10", undefined)).resolves.toBe(
      false,
    );
  });
});

describe("map embed loading", () => {
  function setup(options: { observer?: boolean } = {}) {
    document.body.innerHTML =
      '<iframe data-map-src="https://maps.example/embed?q=1"></iframe>';
    const frame = document.querySelector("iframe") as HTMLIFrameElement;
    let observerOptions: IntersectionObserverInit | undefined;
    let notify: IntersectionObserverCallback = () => undefined;
    const disconnect = vi.fn();
    class FakeObserver {
      constructor(
        callback: IntersectionObserverCallback,
        init?: IntersectionObserverInit,
      ) {
        notify = callback;
        observerOptions = init;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = disconnect;
    }
    const listeners = new Map<string, () => void>();
    const win = {
      innerHeight: 800,
      document: { readyState: "loading" },
      IntersectionObserver:
        options.observer === false ? undefined : FakeObserver,
      addEventListener: (type: string, listener: () => void) =>
        listeners.set(type, listener),
      removeEventListener: vi.fn(),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window;
    const cleanup = setupMapEmbeds(document, win);
    return {
      frame,
      cleanup,
      disconnect,
      listeners,
      getOptions: () => observerOptions,
      enter: () =>
        notify(
          [
            { target: frame, isIntersecting: true },
          ] as unknown as IntersectionObserverEntry[],
          {} as IntersectionObserver,
        ),
    };
  }

  it("keeps the frame empty and hidden until it is near the viewport", () => {
    const state = setup();
    expect(state.frame.getAttribute("src")).toBeNull();
    expect(state.frame.dataset.mapState).toBe("loading");
    expect(state.getOptions()?.rootMargin).toBe("0px 0px 2400px 0px");
  });

  it("starts loading three screens ahead and reveals the map when it is ready", () => {
    const state = setup();
    state.enter();
    expect(state.frame.getAttribute("src")).toBe(
      "https://maps.example/embed?q=1",
    );
    expect(state.disconnect).toHaveBeenCalled();
    state.frame.dispatchEvent(new Event("load"));
    expect(state.frame.dataset.mapState).toBe("ready");
  });

  it("loads right away when intersection observation is unavailable", () => {
    const state = setup({ observer: false });
    expect(state.frame.getAttribute("src")).toBe(
      "https://maps.example/embed?q=1",
    );
  });

  it("warms the map up after the page has loaded even if the visitor has not scrolled", () => {
    vi.useFakeTimers();
    try {
      const state = setup();
      state.listeners.get("load")?.();
      expect(state.frame.getAttribute("src")).toBeNull();
      vi.advanceTimersByTime(3000);
      expect(state.frame.getAttribute("src")).toBe(
        "https://maps.example/embed?q=1",
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
