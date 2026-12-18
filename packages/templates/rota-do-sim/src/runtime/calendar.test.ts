import { describe, expect, it } from "vitest";
import { buildCalendar, escapeText, foldLine } from "./calendar";

const stamp = new Date("2026-12-17T10:00:00Z");

describe("weekend calendar file", () => {
  it("writes one VEVENT per event, in UTC, with CRLF line ends", () => {
    const file = buildCalendar({
      calendarName: "Marina & Caio",
      uidDomain: "demo.example",
      timeZone: "Europe/Lisbon",
      now: stamp,
      events: [
        {
          id: "ceremony",
          title: "Cerimônia",
          start: "2027-09-18T16:00",
          end: "2027-09-18T17:00",
          location: "Sintra, Portugal",
        },
        {
          id: "brunch",
          title: "Almoço de domingo",
          start: "2027-09-19T12:30",
          end: "2027-09-19T15:00",
        },
      ],
    });
    expect(file.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(file).toContain("DTSTART:20270918T150000Z");
    expect(file).toContain("DTEND:20270918T160000Z");
    expect(file).toContain("DTSTAMP:20261217T100000Z");
    expect(file).toContain("UID:ceremony@demo.example");
    expect(file).toContain("LOCATION:Sintra\\, Portugal");
    expect(file).not.toMatch(/[^\r]\n/);
  });

  it("escapes text values", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("folds lines longer than 75 octets without splitting characters", () => {
    const line = `SUMMARY:${"ção ".repeat(30)}`;
    const folded = foldLine(line);
    for (const part of folded.split("\r\n"))
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe(line);
  });

  it("rejects events that end before they start", () => {
    expect(() =>
      buildCalendar({
        calendarName: "x",
        uidDomain: "x",
        timeZone: "Europe/Lisbon",
        now: stamp,
        events: [
          {
            id: "a",
            title: "a",
            start: "2027-09-18T16:00",
            end: "2027-09-18T15:00",
          },
        ],
      }),
    ).toThrow();
  });
});
