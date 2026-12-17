export type ChecklistStorage = Pick<Storage, "getItem" | "setItem">;

/** Checked items saved in this browser; unknown or broken data starts empty. */
export function readChecklist(
  storage: ChecklistStorage | null,
  key: string,
  ids: readonly string[],
): Set<string> {
  try {
    const value = JSON.parse(storage?.getItem(key) ?? "[]") as unknown;
    if (!Array.isArray(value)) return new Set();
    return new Set(ids.filter((id) => value.includes(id)));
  } catch {
    return new Set();
  }
}

/** Saves the checked items; false when the browser refuses storage. */
export function writeChecklist(
  storage: ChecklistStorage | null,
  key: string,
  checked: ReadonlySet<string>,
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, JSON.stringify([...checked].sort()));
    return true;
  } catch {
    return false;
  }
}

export function toggleItem(
  checked: ReadonlySet<string>,
  id: string,
): Set<string> {
  const next = new Set(checked);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
