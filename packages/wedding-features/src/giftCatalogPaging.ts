export type PageSlot = number | "gap";

const windowSlots = 7;

/**
 * Page numbers for the fixed navigation. Always `windowSlots` entries when the
 * catalog is longer than that, so the bar keeps a stable width while paging.
 */
export function pageWindow(page: number, totalPages: number): PageSlot[] {
  const total = Math.max(1, totalPages);
  const current = Math.min(Math.max(1, page), total);
  if (total <= windowSlots)
    return Array.from({ length: total }, (_, index) => index + 1);
  if (current <= 4) return [1, 2, 3, 4, 5, "gap", total];
  if (current >= total - 3)
    return [1, "gap", total - 4, total - 3, total - 2, total - 1, total];
  return [1, "gap", current - 1, current, current + 1, "gap", total];
}

/** 1-based positions of the first and last gift on a page; zeros when empty. */
export function pageRange(
  page: number,
  pageSize: number,
  total: number,
): { from: number; to: number } {
  const from = (page - 1) * pageSize + 1;
  if (total <= 0 || from > total) return { from: 0, to: 0 };
  return { from, to: Math.min(total, page * pageSize) };
}
