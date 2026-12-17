import { describe, expect, it } from "vitest";
import {
  frontArcSpan,
  narrowLift,
  PHONE,
  RING,
  ringAt,
  tips,
} from "./one-take-rings";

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

  it("lifts the bands on phones by the distance between the two gaps", () => {
    const lift = (narrowLift() / 100) * PHONE.height;
    expect(lift).toBeCloseTo(
      ringAt(RING.gap).cy - ringAt(RING.narrowGap).cy,
      1,
    );
  });
});
