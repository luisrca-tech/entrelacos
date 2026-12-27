import { describe, expect, it } from "vitest";
import { readingStep } from "./readingStep";

const HEIGHT = 1000;
const TEXTS = [0, 1000, 1500, 2000];
const at = (scroll: number, current: number) =>
  readingStep(
    TEXTS.map((top) => top - scroll),
    HEIGHT,
    current,
  );

describe("readingStep", () => {
  it("starts on the first text and ends on the last one", () => {
    expect(at(0, 0)).toBe(0);
    expect(at(9000, 0)).toBe(3);
    expect(at(-200, 0)).toBe(0);
  });

  it("changes once per text and never back while the page goes down", () => {
    const seen = [0];
    for (let scroll = 0; scroll <= 2500; scroll += 7) {
      const next = at(scroll, seen[seen.length - 1]);
      if (next !== seen[seen.length - 1]) seen.push(next);
    }
    expect(seen).toEqual([0, 1, 2, 3]);
  });

  it("goes straight to the text in place after a jump, both ways", () => {
    expect(at(2100, 0)).toBe(3);
    expect(at(0, 3)).toBe(0);
  });

  it("keeps the step when the hand trembles over the limit", () => {
    let step = 0;
    const seen = new Set<number>();
    for (const scroll of [585, 560, 590, 565, 585, 555]) {
      step = at(scroll, step);
      seen.add(step);
    }
    expect([...seen]).toEqual([1]);
  });
});
