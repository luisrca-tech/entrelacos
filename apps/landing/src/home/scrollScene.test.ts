import { describe, expect, it } from "vitest";
import {
  clipTimeAt,
  isSpanNear,
  parseRange,
  parseRanges,
  progressAtClipTime,
  sceneProgress,
  spanProgress,
} from "./scrollScene";

describe("sceneProgress", () => {
  it("goes from 0 at the pin to 1 at the release, clamped", () => {
    expect(sceneProgress(0, 3000, 1000)).toBe(0);
    expect(sceneProgress(-1000, 3000, 1000)).toBe(0.5);
    expect(sceneProgress(-2000, 3000, 1000)).toBe(1);
    expect(sceneProgress(400, 3000, 1000)).toBe(0);
    expect(sceneProgress(-9000, 3000, 1000)).toBe(1);
  });
  it("counts a scene no taller than the screen as finished once reached", () => {
    expect(sceneProgress(10, 900, 1000)).toBe(0);
    expect(sceneProgress(-10, 900, 1000)).toBe(1);
  });
});

describe("clip time", () => {
  it("moves in a straight line with the scroll, with no hold in the middle", () => {
    const steps = [0, 0.25, 0.5, 0.75, 1].map((share) =>
      clipTimeAt(share, [2, 10]),
    );
    expect(steps).toEqual([2, 4, 6, 8, 10]);
  });
  it("finds the scroll position where a moment of the clip is on screen", () => {
    const span: [number, number] = [0.2, 0.6];
    const clip: [number, number] = [1, 9];
    const progress = progressAtClipTime(5, span, clip);
    expect(progress).toBeCloseTo(0.4);
    expect(clipTimeAt(spanProgress(progress, span), clip)).toBeCloseTo(5);
  });
});

describe("parseRange", () => {
  it("reads two numbers and falls back on anything else", () => {
    expect(parseRange("0.1 0.5", [0, 1])).toEqual([0.1, 0.5]);
    expect(parseRange(undefined, [0, 1])).toEqual([0, 1]);
    expect(parseRange("soon", [0, 1])).toEqual([0, 1]);
  });
});

describe("parseRanges", () => {
  it("reads a list of pairs and leaves out what is not a pair", () => {
    expect(parseRanges("0.1 0.2,0.5 0.6")).toEqual([
      [0.1, 0.2],
      [0.5, 0.6],
    ]);
    expect(parseRanges("0.1,soon")).toEqual([]);
    expect(parseRanges(undefined)).toEqual([]);
  });
});

describe("isSpanNear", () => {
  it("is true within the given margin around the span", () => {
    expect(isSpanNear(0, [0, 0.2], 0.1)).toBe(true);
    expect(isSpanNear(0.45, [0.5, 0.7], 0.1)).toBe(true);
    expect(isSpanNear(0.75, [0.5, 0.7], 0.1)).toBe(true);
    expect(isSpanNear(0.2, [0.5, 0.7], 0.1)).toBe(false);
    expect(isSpanNear(0.9, [0.5, 0.7], 0.1)).toBe(false);
  });
});
