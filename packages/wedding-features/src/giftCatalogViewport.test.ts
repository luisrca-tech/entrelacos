// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useScrolledPast } from "./giftCatalogViewport";

type Callback = (entries: Array<Partial<IntersectionObserverEntry>>) => void;

describe("scrolled past marker", () => {
  let root: Root;
  let host: HTMLElement;
  let callback: Callback | null;
  let options: IntersectionObserverInit | undefined;
  const disconnect = vi.fn();

  function Probe({ target }: { target: Element | null }) {
    return createElement("span", {
      "data-past": String(useScrolledPast(target)),
    });
  }
  const past = () => host.querySelector("span")?.getAttribute("data-past");
  const emit = (top: number, rootTop = 0) =>
    act(async () => {
      callback?.([
        {
          boundingClientRect: { top } as DOMRectReadOnly,
          rootBounds: { top: rootTop } as DOMRectReadOnly,
        },
      ]);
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

  it("is false until the marker scrolls above the top of the viewport", async () => {
    const marker = document.createElement("i");
    await act(async () =>
      root.render(createElement(Probe, { target: marker })),
    );
    expect(past()).toBe("false");
    await emit(400);
    expect(past()).toBe("false");
    await emit(-1);
    expect(past()).toBe("true");
    await emit(120);
    expect(past()).toBe("false");
  });
  it("also watches below the viewport, so a jump over the whole list is noticed", async () => {
    const marker = document.createElement("i");
    await act(async () =>
      root.render(createElement(Probe, { target: marker })),
    );
    const [top, , bottom] = (options?.rootMargin ?? "").split(" ");
    expect(top).toBe("0px");
    expect(Number.parseInt(bottom, 10)).toBeGreaterThanOrEqual(100_000);
  });
  it("stops observing when the marker goes away", async () => {
    const marker = document.createElement("i");
    await act(async () =>
      root.render(createElement(Probe, { target: marker })),
    );
    await act(async () => root.render(createElement(Probe, { target: null })));
    expect(disconnect).toHaveBeenCalled();
  });
  it("counts as scrolled past where IntersectionObserver is missing", async () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    await act(async () => root.render(createElement(Probe, { target: null })));
    expect(past()).toBe("true");
  });
});
