/** Whole calendar days from today, at the destination, to `date` (YYYY-MM-DD). */
export function daysUntil(now: Date, date: string, timeZone: string): number {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
}

export function countdownLabel(days: number): string | null {
  if (days < 0) return null;
  if (days === 0) return "É hoje";
  return days === 1 ? "Falta 1 dia" : `Faltam ${days} dias`;
}
