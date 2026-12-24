// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Step } from "./one-take-timeline";
import { mountScrollScene } from "./scrollScene";

const STEPS = ["hero", "models", "couple"].map((topic) => ({
  topic,
  shot: "take-letters",
  from: 0,
  land: 1,
  until: 2,
})) as Step[];
const UNIT = 1000;
const TAIL = 0.5;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
});
afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup() {
  document.body.innerHTML = `
    <section data-scene><div data-scene-view>
      <p id="hero" data-step="0"></p>
      <div data-step="1" data-deck-nav="1">
        <p data-row></p><p id="second" data-row></p>
        <button data-turn="1"></button>
      </div>
      <p id="couple" data-step="2"></p>
      <i id="paper" data-steps="1-2"></i>
      <div id="rig" data-rig></div>
      <div id="mate" data-deck="1"><video></video></div>
    </div></section>`;
  const scene = document.querySelector("section") as HTMLElement;
  const view = document.querySelector("[data-scene-view]") as HTMLElement;
  let y = 0;
  const distance = UNIT * (STEPS.length - 1 + TAIL);
  const box = (top: number, height: number) => ({ top, height }) as DOMRect;
  vi.spyOn(scene, "getBoundingClientRect").mockImplementation(() =>
    box(-y, distance + 800),
  );
  vi.spyOn(view, "getBoundingClientRect").mockImplementation(() =>
    box(y > distance ? distance - y : 0, 800),
  );
  vi.spyOn(window, "scrollBy").mockImplementation(((options: {
    top: number;
  }) => {
    y += options.top;
    window.dispatchEvent(new Event("scroll"));
  }) as typeof window.scrollBy);
  const dispose = mountScrollScene(scene, STEPS, TAIL, window);
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  return {
    dispose,
    byId,
    y: () => y,
    scroll(by: number, wait = 100) {
      y += by;
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(wait);
    },
  };
}

describe("mountScrollScene", () => {
  it("commits to the next step with a small scroll and keeps it", () => {
    const page = setup();
    expect(page.byId("hero").dataset.state).toBe("on");
    page.scroll(150);
    expect(page.byId("hero").dataset.state).toBe("past");
    expect(page.byId("paper").hasAttribute("data-on")).toBe(true);
    page.scroll(-30);
    expect(page.byId("hero").dataset.state).toBe("past");
    page.dispose();
  });

  it("aligns the scroll with the step once the hand rests", () => {
    const page = setup();
    page.scroll(150, 1000);
    expect(page.y()).toBe(UNIT);
    expect(page.byId("hero").dataset.state).toBe("past");
    page.scroll(150, 1000);
    expect(page.y()).toBe(2 * UNIT);
    expect(page.byId("couple").dataset.state).toBe("on");
    page.dispose();
  });

  it("leaves the scroll alone when the step did not change or is over", () => {
    const page = setup();
    page.scroll(40, 1000);
    expect(page.y()).toBe(40);
    page.scroll(5000, 1000);
    expect(page.y()).toBe(5040);
    expect(page.byId("couple").dataset.state).toBe("on");
    page.dispose();
  });

  it("shows one passage before the next one starts", () => {
    const page = setup();
    page.scroll(150, 50);
    page.scroll(1500, 50);
    expect(page.byId("couple").dataset.state).toBe("next");
    vi.advanceTimersByTime(500);
    expect(page.byId("couple").dataset.state).toBe("on");
    page.dispose();
  });

  it("fans out still screens too, turned by the buttons alone", () => {
    const page = setup();
    const mate = page.byId("mate");
    mate.innerHTML = "<img alt=''>";
    for (const row of document.querySelectorAll("[data-row]")) row.remove();
    page.scroll(150, 1000);
    expect(mate.dataset.slot).toBe("1");
    document.querySelector<HTMLElement>("[data-turn]")?.click();
    expect(mate.dataset.slot).toBe("0");
    page.dispose();
  });

  it("fans the phones out on their step and brings one to the front", () => {
    const page = setup();
    const slots = () => ["rig", "mate"].map((id) => page.byId(id).dataset.slot);
    expect(slots()).toEqual([undefined, undefined]);
    page.scroll(150, 1000);
    expect(slots()).toEqual(["0", "1"]);
    page.byId("second").dispatchEvent(new Event("pointermove"));
    expect(slots()).toEqual(["1", "0"]);
    document.querySelector<HTMLElement>("[data-turn]")?.click();
    expect(slots()).toEqual(["0", "1"]);
    page.scroll(150, 1000);
    expect(slots()).toEqual([undefined, undefined]);
    page.dispose();
  });
});
