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
});
