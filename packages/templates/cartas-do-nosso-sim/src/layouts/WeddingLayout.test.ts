import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(import.meta.dirname, "WeddingLayout.astro"),
  "utf8",
);

describe("WeddingLayout root background", () => {
  it("paints the root with the footer color so mobile browser bars below the footer match it", () => {
    expect(source).toMatch(
      /const letterDocumentClass = "[^"]*\bbg-template-ink\b/,
    );
  });

  it("paints the body with the footer color and keeps the page surface on main", () => {
    expect(source).toMatch(/<body[^>]*class="[^"]*\bbg-template-ink\b/);
    expect(source).toContain(
      'const letterRevealClass = "min-h-[70vh] bg-template-ivory',
    );
  });
});
