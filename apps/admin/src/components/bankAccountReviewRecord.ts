/**
 * The holder's review of a payout account ("Conferi esses dados no app do meu
 * banco") at registration or change, so the first withdrawal to that same
 * account does not ask for the same review again.
 *
 * Kept in this browser only (localStorage, per site and holder): a salted
 * SHA-256 of the account instead of its digits in plain text (with the salt
 * beside it, this hides nothing from someone who already has the browser
 * storage; it only keeps the digits out of it). It is reused once, only when
 * the account Pagar.me holds is exactly the one reviewed, within
 * BANK_ACCOUNT_REVIEW_MAX_AGE_MS; any account change, another browser or an
 * unreadable record means the review is asked again. The API still requires
 * the confirmed destination version on the first withdrawal: this record only
 * lets the browser send it without showing the review twice.
 */

export type BankAccountReviewStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};
export type BankAccountReviewScope = { siteId: string; userId: string };
export type ReviewedBankAccount = {
  bank: string;
  branchNumber: string;
  branchCheckDigit?: string | null;
  accountNumber: string;
  accountCheckDigit: string;
  type?: string | null;
};

/** A review is "just made" for this long. */
export const BANK_ACCOUNT_REVIEW_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const key = (scope: BankAccountReviewScope) =>
  `entrelacos.bankAccountReview.v1:${scope.siteId}:${scope.userId}`;

async function digest(
  salt: string,
  scope: BankAccountReviewScope,
  account: ReviewedBankAccount,
): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto unavailable");
  const text = JSON.stringify([
    salt,
    scope.siteId,
    scope.userId,
    account.bank,
    account.branchNumber,
    (account.branchCheckDigit ?? "").toUpperCase(),
    account.accountNumber,
    // Every X is sent as 0 (pagarmeRecipientClient), as the hints ask.
    account.accountCheckDigit.toUpperCase().replace(/X/g, "0"),
    account.type ?? "",
  ]);
  const hash = await subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Records a review; never throws (an unrecorded review is asked again). */
export async function recordReviewedAccount(
  storage: BankAccountReviewStorage,
  scope: BankAccountReviewScope,
  account: ReviewedBankAccount,
  now: number,
): Promise<void> {
  try {
    const salt = randomSalt();
    const hash = await digest(salt, scope, account);
    storage.setItem(
      key(scope),
      JSON.stringify({ salt, hash, reviewedAt: now }),
    );
  } catch {
    /* The withdrawal asks for the review instead. */
  }
}

/** Whether this exact account was reviewed recently by this holder here. */
export async function reviewedAccountMatches(
  storage: BankAccountReviewStorage,
  scope: BankAccountReviewScope,
  account: ReviewedBankAccount,
  now: number,
): Promise<boolean> {
  try {
    const raw = storage.getItem(key(scope));
    if (!raw) return false;
    const record = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof record.salt !== "string" ||
      typeof record.hash !== "string" ||
      typeof record.reviewedAt !== "number" ||
      record.reviewedAt > now ||
      now - record.reviewedAt > BANK_ACCOUNT_REVIEW_MAX_AGE_MS
    )
      return false;
    return (await digest(record.salt, scope, account)) === record.hash;
  } catch {
    return false;
  }
}

/** Drops the record; never throws. */
export function forgetReviewedAccount(
  storage: BankAccountReviewStorage,
  scope: BankAccountReviewScope,
): void {
  try {
    storage.removeItem(key(scope));
  } catch {
    /* Nothing to forget. */
  }
}

/** The browser's localStorage, or null where it cannot be used. */
export function browserReviewStorage(): BankAccountReviewStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
