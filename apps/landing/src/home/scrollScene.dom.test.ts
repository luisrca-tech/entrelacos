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

describe("the clips of the scene", () => {
  const SHOTS = ["take-a", "page-b", "page-c", "take-a", "take-d"];
  let away: (gone: boolean) => void;

  /** One step per shot; the second step has a phone beside the pinned one. */
  function setupClips(at = 0) {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback) {
          away = (gone) =>
            callback(
              [{ isIntersecting: !gone } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
        }
        observe() {}
        disconnect() {}
      },
    );
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (clip: string) => {
        asked.push(clip);
        return { ok: true, blob: async () => new Blob() };
      }),
    );
    URL.createObjectURL = vi.fn(() => "blob:clip");
    vi.spyOn(HTMLMediaElement.prototype, "load").mockReturnValue();
    vi.spyOn(document, "readyState", "get").mockReturnValue("complete");
    const steps = SHOTS.map((shot, index) => ({
      topic: String(index),
      shot,
      from: 0,
      land: 1,
      until: 2,
    })) as unknown as Step[];
    document.body.innerHTML = `
      <section><div data-scene-view>
        ${[...new Set(SHOTS)].map((shot) => `<div data-screen><video data-shot="${shot}" data-src="${shot}"></video></div>`).join("")}
        <div data-deck-nav="1"></div>
        <div data-deck="1"><video data-src="beside"></video></div>
        <div data-rig></div>
      </div></section>`;
    const scene = document.querySelector("section") as HTMLElement;
    const view = scene.firstElementChild as HTMLElement;
    let y = at * UNIT;
    vi.spyOn(scene, "getBoundingClientRect").mockImplementation(
      () => ({ top: -y, height: UNIT * SHOTS.length + 800 }) as DOMRect,
    );
    vi.spyOn(view, "getBoundingClientRect").mockReturnValue({
      top: 0,
      height: 800,
    } as DOMRect);
    vi.spyOn(window, "scrollBy").mockReturnValue();
    const dispose = mountScrollScene(scene, steps, 1, window);
    return {
      asked,
      dispose,
      async go(step: number) {
        y = step * UNIT;
        window.dispatchEvent(new Event("scroll"));
        await vi.advanceTimersByTimeAsync(1000);
      },
    };
  }
  afterEach(() => vi.unstubAllGlobals());

  it("fetches the clip on show and the next one, not the whole scene", async () => {
    const page = setupClips();
    await vi.advanceTimersByTimeAsync(1000);
    expect(page.asked).toEqual(["take-a", "page-b"]);
    await page.go(1);
    const beside =
      document.querySelector<HTMLVideoElement>("[data-deck] video");
    expect(beside?.getAttribute("src")).toBe("beside");
    beside?.dispatchEvent(new Event("suspend"));
    await vi.advanceTimersByTimeAsync(0);
    expect(page.asked).toEqual(["take-a", "page-b", "page-c"]);
    page.dispose();
  });

  it("fetches the one above first for a reader who goes back up", async () => {
    const page = setupClips(4);
    await vi.advanceTimersByTimeAsync(1000);
    expect(page.asked).toEqual(["take-d"]);
    await page.go(3);
    expect(page.asked).toEqual(["take-d", "take-a", "page-c"]);
    page.dispose();
  });

  it("goes on to the next one again for a reader back at the top", async () => {
    const page = setupClips(4);
    await page.go(0);
    expect(page.asked).toEqual(["take-d", "take-a", "page-b"]);
    page.dispose();
  });

  it("neither plays nor fetches for a step that changes out of sight", async () => {
    // Every clip is ready, so only the scene decides what plays.
    vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(
      4,
    );
    const page = setupClips();
    await vi.advanceTimersByTimeAsync(1000);
    away(true);
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    play.mockClear();
    await page.go(4);
    expect(page.asked).toEqual(["take-a", "page-b"]);
    expect(play).not.toHaveBeenCalled();
    away(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(page.asked).toEqual(["take-a", "page-b", "take-d"]);
    page.dispose();
  });

  it("asks for nothing while the scene is out of sight", async () => {
    const page = setupClips();
    away(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(page.asked).toEqual(["take-a"]);
    away(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(page.asked).toEqual(["take-a", "take-a", "page-b"]);
    page.dispose();
  });
});
