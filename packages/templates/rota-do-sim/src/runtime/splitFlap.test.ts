import { describe, expect, it } from "vitest";
import { flapFrames } from "./splitFlap";

function sequence(values: number[]) {
  let index = 0;
  return () => values[index++ % values.length];
}

describe("split-flap frames", () => {
  it("ends on the target and settles one character per stagger", () => {
    const frames = flapFrames("LIS", {
      minFlips: 3,
      stagger: 2,
      random: sequence([0]),
      alphabet: "AB",
    });
    expect(frames).toHaveLength(3 + 2 * 2 + 1);
    expect(frames.at(-1)).toBe("LIS");
    expect(frames[3][0]).toBe("L");
    expect(frames[2][0]).toBe("A");
    expect(frames[5].slice(0, 2)).toBe("LI");
    for (const frame of frames.slice(3)) expect(frame[0]).toBe("L");
  });

  it("keeps spaces and punctuation still, and every frame as long as the target", () => {
    const frames = flapFrames("18 SET, 2027", { random: sequence([0.5]) });
    for (const frame of frames) {
      expect(frame).toHaveLength("18 SET, 2027".length);
      expect(frame[2]).toBe(" ");
      expect(frame[6]).toBe(",");
    }
  });

  it("returns the target alone when there is nothing to flip", () => {
    expect(flapFrames("")).toEqual([""]);
    expect(flapFrames("· ·")).toEqual(["· ·"]);
  });

  it("never shows the final character before its turn", () => {
    const frames = flapFrames("AAAA", {
      alphabet: "AB",
      random: sequence([0]),
      minFlips: 2,
      stagger: 1,
    });
    expect(frames[1]).toBe("BBBB");
    expect(frames.at(-1)).toBe("AAAA");
  });
});
