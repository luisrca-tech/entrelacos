import { describe, expect, it } from "vitest";
import {
  frontArcSpan,
  PHONE,
  RING,
  revealAt,
  ringAt,
  tips,
} from "./one-take-rings";
import { revealShare } from "./ringReveal";

describe("one-take rings", () => {
  it("are bands wider than the phone, around its axis", () => {
    const innerDiameter = 2 * (RING.radius - RING.rim);
    expect(innerDiameter).toBeGreaterThan(PHONE.width * 1.2);
  });

  it("turn behind the phone only beyond its outer edges", () => {
    for (const tilt of [-RING.tilt, RING.tilt]) {
      const [left, right] = tips({ cy: 500, tilt });
      expect(left.x).toBeLessThan(-PHONE.width * 0.05);
      expect(right.x).toBeGreaterThan(PHONE.width * 1.05);
    }
  });

  it("cross the screen only inside the calm gap they are placed in", () => {
    for (const gap of [RING.gap, RING.narrowGap]) {
      const placement = ringAt(gap);
      for (const tilt of [-RING.tilt, RING.tilt]) {
        const [top, bottom] = frontArcSpan({ ...placement, tilt });
        expect(top).toBeGreaterThanOrEqual(gap[0] - 0.01);
        expect(bottom).toBeLessThanOrEqual(gap[1]);
      }
    }
  });

  it("uncovers the phone on the way to its base, and then all of it", () => {
    const edges = [0, 0.5, 1].map((share) => revealAt(share).edge);
    expect(edges[0]).toBeLessThan(60);
    expect(edges[1]).toBeGreaterThan(edges[0]);
    expect(edges[2]).toBeGreaterThanOrEqual(100);
    expect(revealAt(1).shift).toBeGreaterThan(revealAt(0).shift);
  });

  it("starts as the phone comes in and ends near the top of the screen", () => {
    expect(revealShare(800, 844)).toBe(0);
    expect(revealShare(320, 844)).toBeGreaterThan(0.2);
    expect(revealShare(60, 844)).toBe(1);
  });
});
