import { describe, expect, it } from "vitest";
import {
  addSaoPauloBusinessDays,
  saoPauloCivilDate,
  saoPauloInstant,
} from "./businessCalendar";

describe("São Paulo business calendar", () => {
  it("counts from the São Paulo date of a late-evening capture, not the UTC date", () => {
    // Tuesday 2026-12-01 22:19 in Brasília is already Wednesday in UTC.
    const capturedAt = new Date("2026-12-02T01:19:00.000Z");
    expect(saoPauloCivilDate(capturedAt)).toBe("2026-12-01");
    expect(addSaoPauloBusinessDays(capturedAt, 2)).toBe("2026-12-03");
  });

  it("skips the weekend for a Friday capture", () => {
    expect(addSaoPauloBusinessDays(new Date("2026-12-04T15:00:00Z"), 2)).toBe(
      "2026-12-08",
    );
  });

  it("starts on Monday for a Saturday capture", () => {
    expect(addSaoPauloBusinessDays(new Date("2026-12-05T15:00:00Z"), 2)).toBe(
      "2026-12-08",
    );
    expect(addSaoPauloBusinessDays(new Date("2026-12-05T15:00:00Z"), 1)).toBe(
      "2026-12-07",
    );
  });

  it("accepts a civil date and zero days", () => {
    expect(addSaoPauloBusinessDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addSaoPauloBusinessDays("2026-12-06", 0)).toBe("2026-12-06");
  });

  it("rejects invalid input", () => {
    expect(() => addSaoPauloBusinessDays("2026-02-30", 1)).toThrow(RangeError);
    expect(() => addSaoPauloBusinessDays(new Date(Number.NaN), 1)).toThrow(
      RangeError,
    );
    expect(() => addSaoPauloBusinessDays("2026-12-01", -1)).toThrow(RangeError);
  });

  it("converts a São Paulo wall-clock time to an instant", () => {
    expect(saoPauloInstant("2026-12-03", 10).toISOString()).toBe(
      "2026-12-03T13:00:00.000Z",
    );
    expect(saoPauloInstant("2027-01-04", 18).toISOString()).toBe(
      "2027-01-04T21:00:00.000Z",
    );
  });
});
