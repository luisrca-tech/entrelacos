import { describe, expect, it } from "vitest";
import {
  BANK_ACCOUNT_REVIEW_MAX_AGE_MS,
  forgetReviewedAccount,
  recordReviewedAccount,
  reviewedAccountMatches,
} from "./bankAccountReviewRecord";

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}
/** Fictitious account. */
const account = {
  bank: "260",
  branchNumber: "0001",
  accountNumber: "12345678",
  accountCheckDigit: "9",
  type: "checking",
};
const scope = { siteId: "site-one", userId: "holder-one" };
const now = Date.parse("2026-12-04T12:00:00.000Z");

describe("bank account review record", () => {
  it("lets the first withdrawal reuse the review of the same account", async () => {
    const storage = memory();
    await recordReviewedAccount(storage, scope, account, now);
    await expect(
      reviewedAccountMatches(storage, scope, account, now + 60_000),
    ).resolves.toBe(true);
    // Only a salted hash is kept: no digit of the account.
    expect([...storage.data.values()].join("")).not.toContain("12345678");
  });

  it.each([
    ["another account number", { ...account, accountNumber: "123456789" }],
    ["another check digit", { ...account, accountCheckDigit: "8" }],
    ["another agency", { ...account, branchNumber: "0002" }],
    ["another bank", { ...account, bank: "341" }],
    ["an agency digit", { ...account, branchCheckDigit: "1" }],
    ["another account type", { ...account, type: "savings" }],
  ])("is invalidated by %s (any account change)", async (_case, changed) => {
    const storage = memory();
    await recordReviewedAccount(storage, scope, account, now);
    await expect(
      reviewedAccountMatches(storage, scope, changed, now),
    ).resolves.toBe(false);
  });

  it("treats a letter digit as the 0 sent for it", async () => {
    const storage = memory();
    await recordReviewedAccount(
      storage,
      scope,
      { ...account, accountCheckDigit: "x" },
      now,
    );
    await expect(
      reviewedAccountMatches(
        storage,
        scope,
        { ...account, accountCheckDigit: "0" },
        now,
      ),
    ).resolves.toBe(true);
  });

  it("treats every X of a two-character digit as the 0 sent for it", async () => {
    const storage = memory();
    await recordReviewedAccount(
      storage,
      scope,
      { ...account, accountCheckDigit: "1x" },
      now,
    );
    await expect(
      reviewedAccountMatches(
        storage,
        scope,
        { ...account, accountCheckDigit: "10" },
        now,
      ),
    ).resolves.toBe(true);
  });

  it("belongs to one holder of one site", async () => {
    const storage = memory();
    await recordReviewedAccount(storage, scope, account, now);
    for (const other of [
      { ...scope, userId: "someone-else" },
      { ...scope, siteId: "site-two" },
    ])
      await expect(
        reviewedAccountMatches(storage, other, account, now),
      ).resolves.toBe(false);
  });

  it("expires", async () => {
    const storage = memory();
    await recordReviewedAccount(storage, scope, account, now);
    await expect(
      reviewedAccountMatches(
        storage,
        scope,
        account,
        now + BANK_ACCOUNT_REVIEW_MAX_AGE_MS + 1,
      ),
    ).resolves.toBe(false);
  });

  it("is replaced by the next review and can be forgotten", async () => {
    const storage = memory();
    await recordReviewedAccount(storage, scope, account, now);
    const next = { ...account, accountNumber: "87654321" };
    await recordReviewedAccount(storage, scope, next, now);
    await expect(
      reviewedAccountMatches(storage, scope, account, now),
    ).resolves.toBe(false);
    forgetReviewedAccount(storage, scope);
    await expect(
      reviewedAccountMatches(storage, scope, next, now),
    ).resolves.toBe(false);
  });

  it("never fails when storage is unavailable or corrupt", async () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    await expect(
      recordReviewedAccount(broken, scope, account, now),
    ).resolves.toBeUndefined();
    await expect(
      reviewedAccountMatches(broken, scope, account, now),
    ).resolves.toBe(false);
    const corrupt = memory();
    corrupt.data.set(
      "entrelacos.bankAccountReview.v1:site-one:holder-one",
      "{not json",
    );
    await expect(
      reviewedAccountMatches(corrupt, scope, account, now),
    ).resolves.toBe(false);
  });
});
