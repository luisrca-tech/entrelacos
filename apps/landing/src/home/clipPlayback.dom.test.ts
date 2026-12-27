// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountClipPlayback } from "./clipPlayback";

let see: (id: string, share: number) => void;
let playing: Set<string>;
let dispose: () => void;

beforeEach(() => {
  playing = new Set();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        see = (id, share) =>
          callback(
            [
              {
                target: document.getElementById(id) as Element,
                isIntersecting: share > 0,
                intersectionRatio: share,
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
    },
  );
  const clipId = (video: HTMLMediaElement) => video.parentElement?.id ?? "";
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
    async function (this: HTMLMediaElement) {
      playing.add(clipId(this));
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    playing.delete(clipId(this));
  });
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(
    function (this: HTMLMediaElement) {
      return !playing.has(clipId(this));
    },
  );
  document.body.innerHTML = `
    <div id="clip" data-loop><video></video><button data-loop-toggle></button></div>
    <div id="sheet" data-steps="7"><div id="panel" data-loop><video></video></div></div>`;
});
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("mountClipPlayback", () => {
  it("plays a clip on screen and pauses it once it is gone", () => {
    dispose = mountClipPlayback(document, false);
    see("clip", 0.6);
    expect(playing).toContain("clip");
    see("clip", 0.1);
    expect(playing).toContain("clip");
    see("clip", 0);
    expect(playing).not.toContain("clip");
  });

  it("does not start a clip that only peeks in", () => {
    dispose = mountClipPlayback(document, false);
    see("clip", 0.2);
    expect(playing.size).toBe(0);
  });

  it("starts nothing by itself under reduced motion", () => {
    dispose = mountClipPlayback(document, true);
    see("clip", 1);
    expect(playing.size).toBe(0);
    document.querySelector("button")?.click();
    expect(playing).toContain("clip");
  });

  it("plays a sheet of the scene only on its step", async () => {
    dispose = mountClipPlayback(document, false);
    const sheet = document.getElementById("sheet") as HTMLElement;
    see("panel", 1);
    expect(playing.size).toBe(0);
    sheet.dataset.on = "";
    await vi.waitFor(() => expect(playing).toContain("panel"));
    delete sheet.dataset.on;
    await vi.waitFor(() => expect(playing).not.toContain("panel"));
  });
});
