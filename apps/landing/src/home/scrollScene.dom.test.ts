// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Step } from "./one-take-timeline";
import { mountScrollScene } from "./scrollScene";

const STEPS = ["hero", "models", "couple"].map((topic) => ({
  topic,
  shot: "take-letters",
  land: 1,
  until: 2,
})) as Step[];
/** Distance between two texts; the view is 800 tall. */
const UNIT = 1000;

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
    <section data-scene>
      <p id="hero" data-step="0"></p>
      <div id="models" data-step="1" data-deck-nav="1">
        <p data-row></p><p id="second" data-row></p>
        <button data-turn="1"></button>
      </div>
      <p id="couple" data-step="2"></p>
      <div data-scene-view>
        <i id="rings" data-steps="1-2"></i>
        <div id="rig" data-rig></div>
        <div id="mate" data-deck="1"><video></video></div>
      </div>
    </section>`;
  const scene = document.querySelector("section") as HTMLElement;
  const view = document.querySelector("[data-scene-view]") as HTMLElement;
  let y = 0;
  const box = (top: number, height: number) => ({ top, height }) as DOMRect;
  vi.spyOn(view, "getBoundingClientRect").mockImplementation(() => box(0, 800));
  ["hero", "models", "couple"].forEach((id, index) => {
    const text = document.getElementById(id) as HTMLElement;
    vi.spyOn(text, "getBoundingClientRect").mockImplementation(() =>
      box(index * UNIT - y, UNIT),
    );
  });
  const moves = [
    vi.spyOn(window, "scrollBy").mockReturnValue(),
    vi.spyOn(window, "scrollTo").mockReturnValue(),
  ];
  const dispose = mountScrollScene(scene, STEPS, window);
  const byId = (id: string) => document.getElementById(id) as HTMLElement;
  return {
    dispose,
    byId,
    moves,
    on: () =>
      ["hero", "models", "couple"].filter((id) =>
        byId(id).hasAttribute("data-on"),
      ),
    scroll(to: number, wait = 1000) {
      y = to;
      window.dispatchEvent(new Event("scroll"));
      vi.advanceTimersByTime(wait);
    },
  };
}

describe("mountScrollScene", () => {
  it("follows the text in place and never moves the page itself", () => {
    const page = setup();
    expect(page.on()).toEqual(["hero"]);
    page.scroll(150);
    expect(page.on()).toEqual(["hero"]);
    page.scroll(UNIT);
    expect(page.on()).toEqual(["models"]);
    expect(page.byId("rings").hasAttribute("data-on")).toBe(true);
    page.scroll(2 * UNIT);
    expect(page.on()).toEqual(["couple"]);
    page.scroll(0);
    expect(page.on()).toEqual(["hero"]);
    vi.advanceTimersByTime(5000);
    for (const move of page.moves) expect(move).not.toHaveBeenCalled();
    page.dispose();
  });

  it("goes to where a fast scroll ended, without queueing what it passed", () => {
    const page = setup();
    page.scroll(UNIT, 30);
    page.scroll(2 * UNIT, 30);
    page.scroll(0, 30);
    expect(page.on()).toEqual(["models"]);
    vi.advanceTimersByTime(300);
    expect(page.on()).toEqual(["hero"]);
    page.dispose();
  });

  it("stops following once disposed", () => {
    const page = setup();
    page.scroll(UNIT, 30);
    page.dispose();
    page.scroll(2 * UNIT);
    expect(page.on()).toEqual(["models"]);
  });

  it("fans out still screens too, turned by the buttons alone", () => {
    const page = setup();
    const mate = page.byId("mate");
    mate.innerHTML = "<img alt=''>";
    for (const row of document.querySelectorAll("[data-row]")) row.remove();
    page.scroll(UNIT);
    expect(mate.dataset.slot).toBe("1");
    document.querySelector<HTMLElement>("[data-turn]")?.click();
    expect(mate.dataset.slot).toBe("0");
    page.dispose();
  });

  it("fans the phones out on their step and brings one to the front", () => {
    const page = setup();
    const slots = () => ["rig", "mate"].map((id) => page.byId(id).dataset.slot);
    expect(slots()).toEqual([undefined, undefined]);
    page.scroll(UNIT);
    expect(slots()).toEqual(["0", "1"]);
    page.byId("second").dispatchEvent(new Event("pointermove"));
    expect(slots()).toEqual(["1", "0"]);
    document.querySelector<HTMLElement>("[data-turn]")?.click();
    expect(slots()).toEqual(["0", "1"]);
    page.scroll(2 * UNIT);
    expect(slots()).toEqual([undefined, undefined]);
    page.dispose();
  });
});
