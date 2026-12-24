import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatAudioLength, realCouples, weddingLine } from "./realCouples";

describe("weddingLine", () => {
  const couple = { date: "2027-01-23", place: "Chácara Espaço Beija Flor" };
  it("speaks of a wedding still to come", () => {
    expect(weddingLine(couple, new Date("2026-12-17T12:00:00Z"))).toBe(
      "Casam em 23 de janeiro de 2027, na Chácara Espaço Beija Flor.",
    );
  });
  it("switches to the past from the day after", () => {
    expect(weddingLine(couple, new Date("2027-01-23T20:00:00Z"))).toMatch(
      /^Casam em/,
    );
    expect(weddingLine(couple, new Date("2027-01-24T12:00:00Z"))).toMatch(
      /^Casaram em/,
    );
  });
});

describe("formatAudioLength", () => {
  it("reads like a voice message", () => {
    expect(formatAudioLength(7)).toBe("0:07");
    expect(formatAudioLength(83)).toBe("1:23");
  });
});

describe("realCouples", () => {
  it("only points to published client sites", () => {
    expect(realCouples.length).toBeGreaterThan(0);
    for (const couple of realCouples)
      expect(new URL(couple.url).hostname).toMatch(/\.entrelacosbr\.site$/);
  });
  it("describes three distinct screens of each site", () => {
    for (const { screens } of realCouples) {
      expect(screens).toHaveLength(3);
      expect(new Set(screens.map(({ src }) => src)).size).toBe(3);
      for (const { src, alt } of screens) {
        expect(existsSync(new URL(`../../public${src}`, import.meta.url))).toBe(
          true,
        );
        expect(alt.length).toBeGreaterThan(20);
      }
    }
  });
  it("transcribes every voice message", () => {
    for (const { feedback = [] } of realCouples)
      for (const note of feedback) expect(note.text.trim()).not.toBe("");
  });
});
