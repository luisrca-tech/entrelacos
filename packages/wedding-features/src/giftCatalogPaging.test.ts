import { describe, expect, it } from "vitest";
import { pageRange, pageWindow } from "./giftCatalogPaging";

describe("catalog page window", () => {
  it("lists every page when they all fit", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pageWindow(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("keeps seven slots and collapses the far side near the start", () => {
    expect(pageWindow(1, 10)).toEqual([1, 2, 3, 4, 5, "gap", 10]);
    expect(pageWindow(4, 10)).toEqual([1, 2, 3, 4, 5, "gap", 10]);
  });
  it("collapses the far side near the end", () => {
    expect(pageWindow(10, 10)).toEqual([1, "gap", 6, 7, 8, 9, 10]);
    expect(pageWindow(7, 10)).toEqual([1, "gap", 6, 7, 8, 9, 10]);
  });
  it("collapses both sides in the middle", () => {
    expect(pageWindow(5, 10)).toEqual([1, "gap", 4, 5, 6, "gap", 10]);
    expect(pageWindow(6, 10)).toEqual([1, "gap", 5, 6, 7, "gap", 10]);
  });
  it("clamps a page outside the range", () => {
    expect(pageWindow(0, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(99, 10)).toEqual([1, "gap", 6, 7, 8, 9, 10]);
  });
});

describe("catalog page range", () => {
  it("returns the 1-based positions shown on a page", () => {
    expect(pageRange(1, 20, 100)).toEqual({ from: 1, to: 20 });
    expect(pageRange(2, 20, 25)).toEqual({ from: 21, to: 25 });
  });
  it("is empty without results", () => {
    expect(pageRange(1, 20, 0)).toEqual({ from: 0, to: 0 });
    expect(pageRange(3, 20, 25)).toEqual({ from: 0, to: 0 });
  });
});
