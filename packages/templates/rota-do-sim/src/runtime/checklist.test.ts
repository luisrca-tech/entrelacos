import { describe, expect, it } from "vitest";
import { readChecklist, toggleItem, writeChecklist } from "./checklist";

function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    values,
  };
}

describe("travel checklist", () => {
  const ids = ["passport", "insurance", "ticket"];

  it("restores only known items", () => {
    const storage = memory({ list: '["passport","ghost"]' });
    expect([...readChecklist(storage, "list", ids)]).toEqual(["passport"]);
  });

  it("starts empty on missing, corrupt or unavailable storage", () => {
    expect(readChecklist(memory(), "list", ids).size).toBe(0);
    expect(readChecklist(memory({ list: "{" }), "list", ids).size).toBe(0);
    expect(readChecklist(memory({ list: '{"a":1}' }), "list", ids).size).toBe(
      0,
    );
    expect(readChecklist(null, "list", ids).size).toBe(0);
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readChecklist(broken, "list", ids).size).toBe(0);
    expect(writeChecklist(broken, "list", new Set(["passport"]))).toBe(false);
  });

  it("toggles without mutating and saves in a stable order", () => {
    const first = new Set<string>();
    const second = toggleItem(first, "ticket");
    const third = toggleItem(second, "passport");
    expect(first.size).toBe(0);
    const storage = memory();
    expect(writeChecklist(storage, "list", third)).toBe(true);
    expect(storage.values.get("list")).toBe('["passport","ticket"]');
    expect([...toggleItem(third, "ticket")]).toEqual(["passport"]);
  });
});
