import { describe, expect, it } from "vitest";
import { countdownLabel, daysUntil } from "./countdown";

describe("countdown", () => {
  it("counts calendar days at the destination", () => {
    expect(
      daysUntil(
        new Date("2027-09-17T22:30:00Z"),
        "2027-09-18",
        "Europe/Lisbon",
      ),
    ).toBe(1);
    expect(
      daysUntil(
        new Date("2027-09-17T23:30:00Z"),
        "2027-09-18",
        "Europe/Lisbon",
      ),
    ).toBe(0);
    expect(
      daysUntil(
        new Date("2026-12-17T12:00:00Z"),
        "2027-09-18",
        "Europe/Lisbon",
      ),
    ).toBe(275);
  });

  it("speaks in Portuguese and goes quiet after the day", () => {
    expect(countdownLabel(275)).toBe("Faltam 275 dias");
    expect(countdownLabel(1)).toBe("Falta 1 dia");
    expect(countdownLabel(0)).toBe("É hoje");
    expect(countdownLabel(-1)).toBeNull();
  });
});
