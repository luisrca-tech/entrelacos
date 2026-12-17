import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import timelines from "../../public/product/timelines.json";
import { sceneLength, shots, stepOf, steps } from "./one-take-timeline";
import { STAGE } from "./scrollScene";

describe("one-take steps", () => {
  it("plays each clip forward, without leaving it", () => {
    for (const { shot, from, land, until } of steps) {
      expect(from).toBeLessThanOrEqual(land);
      expect(land).toBeLessThanOrEqual(until);
      expect(until).toBeLessThanOrEqual(timelines[shot].duration);
    }
  });

  it("starts a passage where the step before stopped, inside a clip", () => {
    steps.slice(1).forEach((step, index) => {
      const before = steps[index];
      if (before.shot === step.shot) expect(step.from).toBe(before.until);
    });
  });

  it("never returns to a clip it has left", () => {
    const order = steps.map(({ shot }) => shots.indexOf(shot));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("ends on the real couple and stays short", () => {
    expect(stepOf("couple")).toBe(steps.length - 1);
    expect(sceneLength).toBeLessThan(11);
  });

  it("uses the same query in the styles and in the script", () => {
    const plain = (text: string) => text.replace(/\s+/g, "");
    const css = plain(
      readFileSync(new URL("./one-take.css", import.meta.url), "utf8"),
    );
    expect(css).toContain(plain(`@media ${STAGE} {`));
    expect(css).toContain(plain(`@media not all and ${STAGE} {`));
  });
});
