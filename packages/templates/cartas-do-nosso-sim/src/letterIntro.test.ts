import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const composition = readFileSync(
  resolve(import.meta.dirname, "sections/LetterComposition.astro"),
  "utf8",
);
const cover = composition.slice(0, composition.indexOf("<figure"));

describe("letter cover intro", () => {
  it("staggers every cover copy element with the hero copy intro", () => {
    const delays = [
      ...cover.matchAll(/motion-safe:\[animation-delay:(\d+)ms\]/g),
    ].map((match) => Number(match[1]));
    expect(
      cover.match(/motion-safe:animate-template-hero-copy-intro/g),
    ).toHaveLength(6);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(new Set(delays).size).toBe(6);
  });

  it("drops the nearly invisible name nudge", () => {
    expect(composition).not.toContain("template-letter-name");
  });
});
