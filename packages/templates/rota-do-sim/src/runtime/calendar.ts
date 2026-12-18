import { localToUtc } from "./timeZones";

export type CalendarEvent = {
  id: string;
  title: string;
  /** Wall-clock time at the destination, YYYY-MM-DDTHH:mm. */
  start: string;
  end: string;
  location?: string;
  description?: string;
};

export type CalendarInput = {
  calendarName: string;
  /** Domain that makes event UIDs globally unique. */
  uidDomain: string;
  timeZone: string;
  events: readonly CalendarEvent[];
  now: Date;
};

/** RFC 5545 TEXT escaping. */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets, never inside a UTF-8 character. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + bytes > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += character;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function stamp(instant: Date): string {
  return instant
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** An .ics file with every event of the weekend, in UTC. */
export function buildCalendar(input: CalendarInput): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Entrelacos//Rota do Sim//PT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(input.calendarName)}`,
  ];
  for (const event of input.events) {
    const start = localToUtc(event.start, input.timeZone);
    const end = localToUtc(event.end, input.timeZone);
    if (end <= start) throw new Error(`${event.id} must end after it starts`);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.id}@${input.uidDomain}`,
      `DTSTAMP:${stamp(input.now)}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escapeText(event.title)}`,
    );
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
    if (event.description)
      lines.push(`DESCRIPTION:${escapeText(event.description)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
