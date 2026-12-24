import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import timelines from "../../public/product/timelines.json";
import { sceneLength, stepOf, steps } from "./one-take-timeline";
import { STAGE } from "./scrollScene";

describe("one-take steps", () => {
  it("plays each clip forward, without leaving it", () => {
    for (const { shot, from, land, until } of steps) {
      expect(from).toBeLessThanOrEqual(land);
      expect(land).toBeLessThanOrEqual(until);
      if (shot in timelines)
        expect(until).toBeLessThanOrEqual(
          timelines[shot as keyof typeof timelines].duration,
        );
    }
  });

  it("starts a passage where the step before stopped, inside a clip", () => {
    steps.slice(1).forEach((step, index) => {
      const before = steps[index];
      if (before.shot === step.shot) expect(step.from).toBe(before.until);
    });
  });

  it("shows a whole site on the steps that list sites", () => {
    const tours = steps.filter(({ shot }) => shot.startsWith("page-"));
    expect(tours.map(({ topic }) => topic)).toEqual(["models", "couple"]);
    expect(tours[0].until).toBe(Number.POSITIVE_INFINITY);
  });

  it("rests on the opening of the real site, beside its other screens", () => {
    expect(steps[stepOf("couple")]).toMatchObject({
      from: 0,
      land: 0,
      until: 0,
    });
  });

  it("shows the real couple right after the models and stays short", () => {
    expect(stepOf("couple")).toBe(stepOf("models") + 1);
    expect(stepOf("payout")).toBe(steps.length - 1);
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
