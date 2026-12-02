import type { DatabaseConnection } from "@entrelacos/database";
import { type SQL, sql } from "drizzle-orm";
import type { GiftPaymentWorkerResult } from "./giftPaymentWorker";

/** Check claims last at most this long; a crashed worker's row is retaken after. */
export const SETTLEMENT_CHECK_LEASE_MS = 120_000;

export const financialInboxDueAt = sql`CASE WHEN e.state='CLAIMED' THEN e.lease_expires_at ELSE e.next_attempt_at END`;

export async function readFinancialWorkDueAt(
  db: Pick<DatabaseConnection["db"], "execute">,
  deadline: SQL,
  eligible: SQL,
): Promise<number | null> {
  const result = await db.execute(sql`
    SELECT ceil(extract(epoch FROM min(${deadline})) * 1000)::float8 AS "dueAt"
    ${eligible}
  `);
  const dueAt = result.rows[0]?.dueAt;
  if (dueAt === null || dueAt === Infinity) return null;
  if (typeof dueAt !== "number" || !Number.isFinite(dueAt)) {
    throw new Error("Financial work deadline unavailable");
  }
  return dueAt;
}

/** PII-free outcome of one check: ids, states and error codes only. */
export interface CheckOutcomeEvent {
  level: "info" | "warn";
  event: "card_settlement_check" | "recipient_anticipation_check";
  operation: "processNext";
  siteId: string;
  result: string;
  errorCode?: string;
}

/** Reports a check outcome; logging never changes the check. */
export function reportCheckOutcome(
  observe: (event: CheckOutcomeEvent) => void,
  event: CheckOutcomeEvent["event"],
  siteId: string,
  result: string,
  errorCode: string | null,
) {
  try {
    observe({
      level: errorCode ? "warn" : "info",
      event,
      operation: "processNext",
      siteId,
      result,
      ...(errorCode ? { errorCode } : {}),
    });
  } catch {
    /* Logging never changes the check. */
  }
}

export interface ScheduledQueueProcessor {
  processNext(): Promise<GiftPaymentWorkerResult>;
  /** Reads the queue deadline and remembers it for `processNext`. */
  nextDueAt(): Promise<number | null>;
  /** Forgets the remembered deadline: the next cycle claims. */
  markDue(): void;
}

/**
 * Remembers the last deadline read by `nextDueAt`, so a loop cycle with
 * nothing due makes no claim query and no provider call.
 */
export function createDueGate(read: () => Promise<number | null>) {
  let known: number | null | undefined;
  // A signal that arrives while a deadline is being read wins over that read.
  let signals = 0;
  return {
    isIdle(now: Date) {
      return known !== undefined && (known === null || known > now.getTime());
    },
    async nextDueAt() {
      known = undefined;
      const seen = signals;
      const dueAt = await read();
      if (seen === signals) known = dueAt;
      return dueAt;
    },
    markDue() {
      signals += 1;
      known = undefined;
    },
  };
}
