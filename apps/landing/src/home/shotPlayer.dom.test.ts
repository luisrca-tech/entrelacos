// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createShotPlayer } from "./shotPlayer";

afterEach(() => vi.restoreAllMocks());

function setup(at: number) {
  const video = document.createElement("video");
  Object.defineProperty(video, "readyState", { value: 4 });
  let time = at;
  const seeks: number[] = [];
  Object.defineProperty(video, "currentTime", {
    get: () => time,
    set: (next: number) => {
      time = next;
      seeks.push(next);
    },
  });
  const play = vi.spyOn(video, "play").mockResolvedValue();
  vi.spyOn(video, "pause").mockReturnValue();
  vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);
  const cover = vi.fn();
  return { player: createShotPlayer(video, window, cover), seeks, play, cover };
}

describe("shot player", () => {
  it("plays on to a screen that is just ahead", () => {
    const { player, seeks, play, cover } = setup(6.5);
    player.travel({ land: 7.5, until: 9 });
    expect(seeks).toEqual([]);
    expect(play).toHaveBeenCalled();
    expect(cover).not.toHaveBeenCalled();
  });

  it.each([
    ["back", 9, 7.5],
    ["far ahead", 1, 7.5],
  ])(
    "fades to a screen that is %s instead of winding the clip",
    (_name, from, land) => {
      const { player, seeks, cover } = setup(from);
      player.travel({ land, until: 9 });
      expect(cover).toHaveBeenCalledOnce();
      expect(seeks).toEqual([land]);
    },
  );
});
