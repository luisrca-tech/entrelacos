// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountScrollScenes } from "./scrollScene";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(reduced = false) {
  document.body.innerHTML = `
    <section data-scene data-passages="0.4 0.6">
      <p id="first" data-topic="-1 0 0.4 0.6"></p>
      <p id="second" data-topic="0.4 0.6 2 3"></p>
      <i id="paper" data-span="0.4 0.6"></i>
    </section>`;
  vi.stubGlobal("innerHeight", 1000);
  const scene = document.querySelector("section") as HTMLElement;
  let top = 0;
  vi.spyOn(scene, "getBoundingClientRect").mockImplementation(
    () => ({ top, bottom: top + 11000, height: 11000 }) as DOMRect,
  );
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) =>
    frames.push(callback),
  );
  let now = 0;
  const preference = Object.assign(new EventTarget(), { matches: reduced });
  const dispose = mountScrollScenes(
    document,
    window,
    preference as unknown as MediaQueryList,
  );
  return {
    dispose,
    /** Scrolls to a share of the scene and runs the frames of `ms`. */
    scroll(share: number, ms: number, event = "scroll") {
      top = -share * 10000;
      window.dispatchEvent(new Event(event));
      for (const end = now + ms; now < end; ) {
        now += 16;
        for (const frame of frames.splice(0)) frame(now);
      }
    },
    show: (id: string) =>
      Number(document.getElementById(id)?.style.getPropertyValue("--show")),
    state: (id: string) => document.getElementById(id)?.dataset.state,
    paper: () =>
      Number(document.getElementById("paper")?.style.getPropertyValue("--t")),
    pending: () => frames.length,
  };
}

describe("mountScrollScenes", () => {
  it("swaps the text and the paper in the same passage", () => {
    const page = setup();
    expect([page.show("first"), page.show("second"), page.paper()]).toEqual([
      1, 0, 0,
    ]);
    page.scroll(0.8, 3000);
    expect([page.show("first"), page.show("second"), page.paper()]).toEqual([
      0, 1, 1,
    ]);
    expect([page.state("first"), page.state("second")]).toEqual(["off", "on"]);
    page.dispose();
  });

  it("finishes the passage when the reader stops inside it, then rests", () => {
    const page = setup();
    page.scroll(0.55, 4000);
    expect([page.show("first"), page.show("second")]).toEqual([0, 1]);
    expect(page.pending()).toBe(0);
    page.dispose();
  });

  it("does not jump when the address bar resizes the page mid-scroll", () => {
    const page = setup();
    page.scroll(0.3, 1500);
    page.scroll(0.48, 32);
    const before = page.paper();
    page.scroll(0.48, 16, "resize");
    expect(page.paper() - before).toBeLessThan(0.2);
    page.dispose();
  });

  it("shows every text at once under reduced motion", () => {
    const page = setup(true);
    expect([page.show("first"), page.show("second")]).toEqual([1, 1]);
    page.dispose();
  });
});
