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

describe("hero copy intro keyframes", () => {
  const theme = readFileSync(resolve(import.meta.dirname, "theme.css"), "utf8");
  const start = theme.indexOf("@keyframes template-hero-copy-intro");
  const keyframes = theme.slice(start, theme.indexOf("\n}\n", start));

  it("ends without clipping descenders that overflow the line box", () => {
    const end = keyframes.slice(keyframes.indexOf("to {"));
    expect(end).not.toMatch(/clip-path:\s*inset\(0\)/);
    expect(end).toMatch(/clip-path:\s*inset\(-/);
  });
});

describe("story photo", () => {
  const story = composition.slice(composition.indexOf("id={content.story.id}"));

  it("stretches to the letter card height when there is no insert photo", () => {
    expect(story).toContain("data-story-photo-fill");
    // The image is taken out of flow so the letter alone sets the row height.
    expect(story).toMatch(/absolute inset-0 h-full w-full object-cover/);
  });
});

describe("photo comparisons", () => {
  it("swaps the cover and story photos for a slider only when a comparison is given", () => {
    expect(composition).toContain("BeforeAfterSlider");
    expect(composition).toContain("coverComparison");
    expect(composition).toContain("storyComparison");
    // The static photos stay as the default.
    expect(composition).toContain("src={coverPhoto.src}");
    expect(composition).toContain("src={storyPhoto.src}");
  });

  it("loads the cover slider with priority and hydrates it when idle", () => {
    expect(composition).toMatch(/BeforeAfterSlider[\s\S]{0,400}priority/);
    expect(composition).toMatch(/client:idle/);
  });

  it("keeps the story slider at the letter card height", () => {
    expect(composition).toMatch(
      /BeforeAfterSlider[^>]*className="absolute inset-0/,
    );
  });
});
