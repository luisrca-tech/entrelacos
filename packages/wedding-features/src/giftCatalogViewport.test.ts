// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useListReached } from "./giftCatalogViewport";

type Callback = (entries: Array<Partial<IntersectionObserverEntry>>) => void;

describe("gift list reached", () => {
  let root: Root;
  let host: HTMLElement;
  let callback: Callback | null;
  let options: IntersectionObserverInit | undefined;
  const disconnect = vi.fn();

  function Probe({ target }: { target: Element | null }) {
    return createElement("span", {
      "data-past": String(useListReached(target)),
    });
  }
  const past = () => host.querySelector("span")?.getAttribute("data-past");
  const emit = (isIntersecting: boolean) =>
    act(async () => {
      callback?.([{ isIntersecting }]);
    });

  beforeEach(() => {
    callback = null;
    disconnect.mockClear();
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: Callback, init?: IntersectionObserverInit) {
          callback = cb;
          options = init;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = false;
  });

  it("follows whether the start of the list is above the bottom edge", async () => {
    const marker = document.createElement("i");
    await act(async () =>
      root.render(createElement(Probe, { target: marker })),
    );
    expect(past()).toBe("false");
    await emit(true);
    expect(past()).toBe("true");
    await emit(false);
    expect(past()).toBe("false");
  });
  it("counts a list start far above the viewport as reached, and waits for a bit of list below", async () => {
    const marker = document.createElement("i");
    await act(async () =>
      root.render(createElement(Probe, { target: marker })),
    );
    const [top, , bottom] = (options?.rootMargin ?? "").split(" ");
    expect(Number.parseInt(top, 10)).toBeGreaterThanOrEqual(100_000);
    // A 360px tall phone in landscape still has 90px of list after a page turn.
    expect(Number.parseInt(bottom, 10)).toBeLessThan(0);
    expect(Number.parseInt(bottom, 10)).toBeGreaterThan(-90);
  });
  it("stops observing when the marker goes away", async () => {
    const marker = document.createElement("i");
    await act(async () =>
      root.render(createElement(Probe, { target: marker })),
    );
    await act(async () => root.render(createElement(Probe, { target: null })));
    expect(disconnect).toHaveBeenCalled();
  });
  it("counts as reached where IntersectionObserver is missing", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    await act(async () => root.render(createElement(Probe, { target: null })));
    expect(past()).toBe("true");
  });
});
