import { describe, expect, it } from "vitest";
import { findReversals } from "./landingScrollGate";

const path = (...points: [y: number, step: number][]) =>
  points.map(([y, step]) => ({ y, step }));

describe("landing scroll gate", () => {
  it("accepts a page that follows the hand, both ways", () => {
    expect(findReversals(path([0, 0], [100, 0], [600, 2]), 1)).toEqual([]);
    expect(findReversals(path([600, 2], [599, 2], [0, 0]), -1)).toEqual([]);
  });
  it("reports a position or a text that goes back", () => {
    expect(findReversals(path([585, 1], [137, 1]), 1)).toHaveLength(1);
    expect(findReversals(path([585, 1], [590, 0]), 1)).toHaveLength(1);
    expect(findReversals(path([100, 1], [300, 2]), -1)).toHaveLength(2);
  });
});
