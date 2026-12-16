import {
  decideGiftOrderTransition,
  type GiftCheckoutOrderBinding,
} from "./giftCheckoutLifecycle";
import type { GiftCheckoutIdentity } from "./giftCheckouts";
import {
  findGiftExtraCharges,
  type GiftExtraChargeFinding,
} from "./giftExtraChargeCheck";
import type { GiftPaymentInboxClaim } from "./giftPaymentInboxRepository";
import type { GiftPaymentPostingRepository } from "./giftPaymentPostingRepository";
import { GIFT_PAYMENT_RECONCILE_AFTER_MS } from "./giftPaymentReconciliation";
import { logObservabilityEvent } from "./observability";
import { PagarmeRejectedError } from "./pagarmeHttpClient";
import type {
  PagarmeChargeObservation,
  PagarmeOrderClient,
  PagarmeOrderObservation,
} from "./pagarmeOrderClient";

export interface GiftPaymentWorkerResult {
  kind:
    | "IDLE"
    | "DEAD_LETTER"
    | "POSTED"
    | "OBSERVED"
    | "DUPLICATE"
    | "NO_REGRESSION"
    | "RETRY"
    | "UNRESOLVED"
    /** The claim itself failed (e.g. database unavailable); nothing was deferred. */
    | "CLAIM_FAILED";
}

export interface GiftPaymentWorker {
  processNextReceivedPayment(): Promise<GiftPaymentWorkerResult>;
  /** Processes one specific inbox event now (e.g. the checkout's own re-read). */
  processDelivery?(deliveryId: string): Promise<GiftPaymentWorkerResult>;
}

export interface GiftPaymentWorkerOptions {
  inbox: {
    claimNext(): Promise<GiftPaymentInboxClaim | null>;
    claimDelivery?(deliveryId: string): Promise<GiftPaymentInboxClaim | null>;
    complete(
      claim: GiftPaymentInboxClaim,
      paymentId: string | null,
    ): Promise<void>;
    defer(
      claim: GiftPaymentInboxClaim,
      errorCode: string,
    ): Promise<"RETRY" | "DEAD_LETTER">;
  };
  checkouts: {
    loadBinding(identity: {
      siteId: string;
      attemptId: string;
    }): Promise<GiftCheckoutOrderBinding | null>;
    /** Binds an order recovered by code to an attempt whose outcome was unknown. */
    bindRecoveredOrder(
      binding: GiftCheckoutOrderBinding,
      order: PagarmeOrderObservation,
      observedAt: string,
    ): Promise<void>;
    /** Closes an attempt Pagar.me never created (no order with its code). */
    closeMissingOrder(
      binding: GiftCheckoutOrderBinding,
      observedAt: string,
    ): Promise<void>;
  };
  orders: Pick<PagarmeOrderClient, "getOrder" | "findOrderByCode">;
  posting: GiftPaymentPostingRepository;
  /**
   * On ORDER_RECONCILE re-reads, lists the charges under the checkout code so
   * a charge outside the known order (or a second paid one) reaches an
   * operator. Its failures are logged and never change the event outcome.
   */
  chargeAudit?: {
    findChargesByCode(
      code: string,
    ): Promise<readonly PagarmeChargeObservation[]>;
    /** Opens the checkout's alert; false when it was already written. */
    openAlert(
      binding: GiftCheckoutOrderBinding,
      finding: GiftExtraChargeFinding,
    ): Promise<boolean>;
  };
  /** Re-reads the recipient (GET /recipients/{id}) and stores its state. */
  refreshReceiving?(siteId: string): Promise<void>;
  /**
   * Makes the account's automatic anticipation check due now; called after
   * a `recipient.updated` is handled.
   */
  scheduleAnticipationCheck?(account: {
    siteId: string;
    accountId: string;
    environment: "sandbox" | "live";
  }): Promise<void>;
  /** Receives PII-free operational events; defaults to the structured log. */
  observe?(event: GiftPaymentWorkerEvent): void;
  now(): Date;
}

export type { GiftCheckoutIdentity };

export type GiftPaymentWorkerEvent =
  | {
      level: "warn";
      event: "anticipation_check_schedule_failed";
      operation: "scheduleAnticipationCheck";
      siteId: string;
      errorCode: "ANTICIPATION_CHECK_UNAVAILABLE";
    }
  | {
      level: "warn";
      event: "gift_extra_charge_check_failed";
      operation: "findChargesByCode" | "openExtraChargeAlert";
      siteId: string;
      errorCode:
        | "CHARGE_LOOKUP_UNAVAILABLE"
        | "CHARGE_LOOKUP_REJECTED"
        | "EXTRA_CHARGE_ALERT_UNAVAILABLE";
    }
  | {
      level: "error";
      event: "gift_extra_charge_detected";
      operation: "findChargesByCode";
      siteId: string;
      errorCode: GiftExtraChargeFinding["cause"];
    };

/** Postgres `undefined_table` (SQLSTATE 42P01), possibly wrapped by Drizzle. */
function isUndefinedTable(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== "object" || current === null) return false;
    if ((current as { code?: unknown }).code === "42P01") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

class Deferred extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

/**
 * Claims one inbox event at a time. Webhook bodies are never trusted: order
 * and charge events re-read GET /orders/{id} (or GET /orders?code= when the
 * creation outcome is unknown) and recipient events re-read the recipient
 * before anything is posted.
 */
export function createGiftPaymentWorker(
  options: GiftPaymentWorkerOptions,
): GiftPaymentWorker {
  function observe(event: GiftPaymentWorkerEvent) {
    try {
      (options.observe ?? logObservabilityEvent)(event);
    } catch {
      /* Logging never changes the event outcome. */
    }
  }

  /**
   * Reads the charges by checkout code and opens the checkout's alert when
   * one is extra. Never throws: a failed lookup or alert write is logged and
   * the next reconcile cycle reads again. `order` is undefined when the order
   * read failed and null when no order exists with the code.
   */
  async function auditCharges(
    claim: GiftPaymentInboxClaim,
    binding: GiftCheckoutOrderBinding,
    order: PagarmeOrderObservation | null | undefined,
  ) {
    const audit = options.chargeAudit;
    if (!audit || claim.eventType !== "ORDER_RECONCILE") return;
    let charges: readonly PagarmeChargeObservation[];
    try {
      charges = await audit.findChargesByCode(binding.attemptId);
    } catch (error) {
      observe({
        level: "warn",
        event: "gift_extra_charge_check_failed",
        operation: "findChargesByCode",
        siteId: binding.siteId,
        errorCode:
          error instanceof PagarmeRejectedError
            ? "CHARGE_LOOKUP_REJECTED"
            : "CHARGE_LOOKUP_UNAVAILABLE",
      });
      return;
    }
    const finding = findGiftExtraCharges(order, charges);
    if (!finding) return;
    try {
      if (await audit.openAlert(binding, finding))
        observe({
          level: "error",
          event: "gift_extra_charge_detected",
          operation: "findChargesByCode",
          siteId: binding.siteId,
          errorCode: finding.cause,
        });
    } catch {
      observe({
        level: "warn",
        event: "gift_extra_charge_check_failed",
        operation: "openExtraChargeAlert",
        siteId: binding.siteId,
        errorCode: "EXTRA_CHARGE_ALERT_UNAVAILABLE",
      });
    }
  }

  async function processOrder(claim: GiftPaymentInboxClaim) {
    const attemptId = claim.payload.externalReference;
    if (!attemptId) throw new Deferred("PAYMENT_CORRELATION_INVALID");
    const binding = await options.checkouts.loadBinding({
      siteId: claim.siteId,
      attemptId,
    });
    if (!binding || binding.accountId !== claim.accountId)
      throw new Deferred("CHECKOUT_BINDING_UNAVAILABLE");
    const orderId = claim.payload.checkoutId ?? binding.providerOrderId;
    let order: PagarmeOrderObservation | null;
    try {
      order = orderId
        ? await options.orders.getOrder(orderId)
        : await options.orders.findOrderByCode(binding.attemptId);
    } catch (error) {
      // A duplicate order can make the order read itself fail: the charges
      // still show a second paid charge.
      await auditCharges(claim, binding, undefined);
      throw new Deferred(
        error instanceof PagarmeRejectedError
          ? "PROVIDER_READ_REJECTED"
          : "PROVIDER_READ_UNAVAILABLE",
      );
    }
    const now = options.now();
    if (order === null) {
      // Never created: close once the creating call is safely in the past.
      const created = Date.parse(binding.quoteExpiresAt);
      if (now.getTime() < created + GIFT_PAYMENT_RECONCILE_AFTER_MS)
        throw new Deferred("ORDER_NOT_FOUND_YET");
      await auditCharges(claim, binding, null);
      await options.checkouts.closeMissingOrder(binding, now.toISOString());
      return null;
    }
    await auditCharges(claim, binding, order);
    if (binding.providerOrderId === null) {
      if (order.code !== binding.attemptId)
        throw new Deferred("PAYMENT_CORRELATION_INVALID");
      await options.checkouts.bindRecoveredOrder(
        binding,
        order,
        now.toISOString(),
      );
    }
    const transition = decideGiftOrderTransition(binding, order, now);
    const result = await options.posting.applyOrderTransition({
      binding,
      providerOrderId: order.id,
      transition,
      eventId: claim.eventId,
      observedAt: now,
    });
    return result;
  }

  async function run(
    take: () => Promise<GiftPaymentInboxClaim | null>,
  ): Promise<GiftPaymentWorkerResult> {
    let claim: GiftPaymentInboxClaim | null;
    try {
      claim = await take();
    } catch {
      return { kind: "CLAIM_FAILED" };
    }
    if (claim === null) return { kind: "IDLE" };
    try {
      if (claim.eventType === "RECIPIENT_UPDATED") {
        if (!options.refreshReceiving)
          throw new Deferred("RECEIVING_REFRESH_UNAVAILABLE");
        try {
          await options.refreshReceiving(claim.siteId);
        } catch {
          throw new Deferred("PROVIDER_READ_UNAVAILABLE");
        }
        if (options.scheduleAnticipationCheck) {
          // Only a missing table (API deployed before migration 0034) is
          // skipped, so the event never retries or dead-letters for it; any
          // other failure retries the event as before.
          try {
            await options.scheduleAnticipationCheck({
              siteId: claim.siteId,
              accountId: claim.accountId,
              environment: claim.environment,
            });
          } catch (error) {
            if (!isUndefinedTable(error))
              throw new Deferred("ANTICIPATION_CHECK_UNAVAILABLE");
            observe({
              level: "warn",
              event: "anticipation_check_schedule_failed",
              operation: "scheduleAnticipationCheck",
              siteId: claim.siteId,
              errorCode: "ANTICIPATION_CHECK_UNAVAILABLE",
            });
          }
        }
        await options.inbox.complete(claim, null);
        return { kind: "OBSERVED" };
      }
      const result = await processOrder(claim);
      await options.inbox.complete(claim, result?.paymentId ?? null);
      if (result?.outcome === "POSTED") return { kind: "POSTED" };
      if (result?.outcome === "UNCHANGED") return { kind: "DUPLICATE" };
      return { kind: "OBSERVED" };
    } catch (error) {
      const code =
        error instanceof Deferred ? error.code : "PAYMENT_POSTING_UNAVAILABLE";
      try {
        return {
          kind:
            (await options.inbox.defer(claim, code)) === "DEAD_LETTER"
              ? "DEAD_LETTER"
              : "RETRY",
        };
      } catch {
        return { kind: "UNRESOLVED" };
      }
    }
  }

  return {
    processNextReceivedPayment: () => run(() => options.inbox.claimNext()),
    async processDelivery(deliveryId) {
      const claimDelivery = options.inbox.claimDelivery;
      if (!claimDelivery) return { kind: "IDLE" };
      return run(() => claimDelivery(deliveryId));
    },
  };
}
