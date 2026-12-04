import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { GIFT_PLATFORM_TARIFFS, PAGARME_WITHDRAWAL_FEE_CENTS } from "./index";

const root = join(import.meta.dirname, "../../..");
function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory())
      return name === "node_modules" || name === "dist" || name.startsWith(".")
        ? []
        : sources(path);
    return /\.(ts|tsx|astro)$/.test(name) && !/\.test\.tsx?$/.test(name)
      ? [path]
      : [];
  });
}

describe("withdrawal fee", () => {
  it("has one source: the Pagar.me TED fee", () => {
    expect(PAGARME_WITHDRAWAL_FEE_CENTS).toBe(367);
    expect(GIFT_PLATFORM_TARIFFS.withdrawalFeeCents).toBe(
      PAGARME_WITHDRAWAL_FEE_CENTS,
    );
  });

  it("is never typed as a literal in production code", () => {
    const offenders = [
      ...["apps/admin/src", "apps/api/src", "apps/landing/src"].flatMap(
        (path) => sources(join(root, path)),
      ),
      ...sources(join(root, "packages")),
    ]
      .filter((path) => !path.endsWith("giftTariffs.ts"))
      .filter((path) => /\b367\b|3,67/.test(readFileSync(path, "utf8")))
      .map((path) => relative(root, path));
    expect(offenders).toEqual([]);
  });
});
