import { describe, expect, it } from "vitest";
import {
  describeDifference,
  formatClock,
  localToUtc,
  zoneDifferenceMinutes,
  zoneOffsetMinutes,
} from "./timeZones";

describe("time zones", () => {
  it("reads the offset of a zone at an instant, summer time included", () => {
    expect(
      zoneOffsetMinutes(new Date("2027-09-18T12:00:00Z"), "Europe/Lisbon"),
    ).toBe(60);
    expect(
      zoneOffsetMinutes(new Date("2027-01-15T12:00:00Z"), "Europe/Lisbon"),
    ).toBe(0);
    expect(
      zoneOffsetMinutes(new Date("2027-09-18T12:00:00Z"), "America/Sao_Paulo"),
    ).toBe(-180);
    expect(
      zoneOffsetMinutes(new Date("2027-09-18T12:00:00Z"), "Asia/Kolkata"),
    ).toBe(330);
  });

  it("measures how far ahead the destination is", () => {
    const wedding = new Date("2027-09-18T15:00:00Z");
    expect(
      zoneDifferenceMinutes(wedding, "America/Sao_Paulo", "Europe/Lisbon"),
    ).toBe(240);
    expect(
      zoneDifferenceMinutes(
        new Date("2027-01-15T12:00:00Z"),
        "America/Sao_Paulo",
        "Europe/Lisbon",
      ),
    ).toBe(180);
  });

  it("describes the difference in plain Portuguese", () => {
    expect(describeDifference(240)).toBe("4 horas a mais");
    expect(describeDifference(60)).toBe("1 hora a mais");
    expect(describeDifference(-90)).toBe("1h30 a menos");
    expect(describeDifference(0)).toBe("mesmo horário");
  });

  it("formats a 24-hour clock in the zone", () => {
    expect(formatClock(new Date("2027-09-18T15:05:00Z"), "Europe/Lisbon")).toBe(
      "16:05",
    );
    expect(
      formatClock(new Date("2027-09-18T15:05:00Z"), "America/Sao_Paulo"),
    ).toBe("12:05");
  });

  it("turns a wall-clock time at the destination into an instant", () => {
    expect(localToUtc("2027-09-18T16:00", "Europe/Lisbon").toISOString()).toBe(
      "2027-09-18T15:00:00.000Z",
    );
    expect(localToUtc("2027-01-10T09:30", "Europe/Lisbon").toISOString()).toBe(
      "2027-01-10T09:30:00.000Z",
    );
    expect(() => localToUtc("18/09/2027 16h", "Europe/Lisbon")).toThrow();
  });
});
