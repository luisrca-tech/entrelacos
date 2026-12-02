import type {
  GiftCardDecline,
  GiftCheckoutBillingAddress,
  GiftCheckoutBuyer,
  GiftCheckoutCreateInput,
  GiftQuote,
} from "@entrelacos/contracts";
import {
  type GiftCheckoutEvent,
  pricesUpdatedMessage,
} from "./giftCheckoutState";
import {
  clearPendingGiftCheckout,
  type PendingGiftCheckout,
} from "./giftCheckoutStorage";
import {
  getGiftErrorMessage,
  type WeddingGiftsApi,
  WeddingGiftsApiError,
  WeddingGiftsPaymentRejectedError,
} from "./gifts";

const antifraudDeclineTitle =
  "Pagamento não aprovado pela análise de segurança.";
const antifraudDeclineGuidance = "Tente outro cartão ou pague com Pix.";

/** End-user copy of the card decline alert, per reason. */
export const giftCardDeclineMessages = {
  ANTIFRAUD: {
    title: antifraudDeclineTitle,
    guidance: antifraudDeclineGuidance,
  },
  ANTIFRAUD_NO_CAPTURE: {
    title: antifraudDeclineTitle,
    guidance: `Nenhum valor foi cobrado. Se aparecer uma reserva no app do banco, ela é desfeita automaticamente. ${antifraudDeclineGuidance}`,
  },
  CARD_DATA: {
    title: "Confira os dados do cartão.",
    guidance: "O número, a validade ou o código de segurança não conferem.",
  },
  ISSUER: {
    title: "O banco recusou o pagamento.",
    guidance: "Fale com o banco ou use outro cartão.",
  },
  UNKNOWN: {
    title: "O pagamento não foi aprovado.",
    guidance: "Tente novamente, use outro cartão ou pague com Pix.",
  },
} as const;

/** An API without the decline reason reads as UNKNOWN. */
const unknownDecline: GiftCardDecline = {
  reason: "UNKNOWN",
  noCaptureConfirmed: false,
};

export function giftCardDeclineCopy(decline: GiftCardDecline): {
  title: string;
  guidance: string;
} {
  const copy =
    decline.reason === "ANTIFRAUD" && decline.noCaptureConfirmed
      ? giftCardDeclineMessages.ANTIFRAUD_NO_CAPTURE
      : giftCardDeclineMessages[decline.reason];
  return { title: copy.title, guidance: copy.guidance };
}

const knownCheckoutRefusals = new Set([
  "QUOTE_INVALID",
  "QUOTE_EXPIRED",
  "QUOTE_MISMATCH",
  "INSTALLMENTS_UNAVAILABLE",
  "PROVIDER_UNAVAILABLE",
  "RECEIVING_NOT_READY",
  "PROVIDER_MODE_UNAVAILABLE",
  "POLICY_UNAVAILABLE",
  "VALIDATION_ERROR",
  "SITE_INACTIVE",
  "SITE_EXPIRED",
]);

/** What the guest typed besides the card; the card itself is only a token. */
export type GiftCheckoutPayment = {
  buyer: GiftCheckoutBuyer;
  cardToken?: string;
  billingAddress?: GiftCheckoutBillingAddress;
};

export function giftCheckoutRequest(
  quote: Pick<GiftQuote, "method" | "installmentCount">,
  pending: Pick<PendingGiftCheckout, "quoteId" | "requestId" | "recoveryToken">,
  payment: GiftCheckoutPayment,
): GiftCheckoutCreateInput {
  return {
    quoteId: pending.quoteId,
    requestId: pending.requestId,
    recoveryToken: pending.recoveryToken,
    method: quote.method,
    installments: quote.installmentCount ?? 1,
    ...(payment.cardToken ? { cardToken: payment.cardToken } : {}),
    ...(payment.billingAddress
      ? { billingAddress: payment.billingAddress }
      : {}),
    buyer: payment.buyer,
  };
}

export async function submitGiftCheckout(
  api: Pick<WeddingGiftsApi, "createCheckout">,
  quote: GiftQuote,
  pending: PendingGiftCheckout,
  getStorage: () => Pick<Storage, "getItem" | "removeItem">,
  isCurrent: () => boolean,
  payment: GiftCheckoutPayment,
): Promise<GiftCheckoutEvent | null> {
  if (!isCurrent()) return null;
  try {
    const checkout = await api.createCheckout(
      giftCheckoutRequest(quote, pending, payment),
      quote,
    );
    if (!isCurrent()) return null;
    // A declined card closes the attempt and consumes the quote: start over
    // with a fresh quote and a new request.
    if (checkout.status === "CLOSED_UNPAID") {
      try {
        clearPendingGiftCheckout(getStorage, quote.siteId, pending);
      } catch {
        return { type: "CHECKOUT_RESOLVED", checkout };
      }
      const decline = checkout.decline ?? unknownDecline;
      return {
        type: "CHECKOUT_FAILED",
        unknown: false,
        invalidateQuote: true,
        requote: true,
        message: giftCardDeclineCopy(decline).title,
        decline,
      };
    }
    return { type: "CHECKOUT_RESOLVED", checkout };
  } catch (error) {
    if (!isCurrent()) return null;
    const rejected = error instanceof WeddingGiftsPaymentRejectedError;
    let known =
      rejected ||
      (error instanceof WeddingGiftsApiError &&
        knownCheckoutRefusals.has(error.code));
    if (known) {
      try {
        clearPendingGiftCheckout(getStorage, quote.siteId, pending);
      } catch {
        known = false;
      }
    }
    // A reservation issued before the V2 cut-over is refused on revalidation:
    // quote again instead of showing an error screen.
    const requote =
      known &&
      !quote.settlementVersion &&
      error instanceof WeddingGiftsApiError &&
      (error.code === "QUOTE_INVALID" || error.code === "QUOTE_EXPIRED");
    if (known && rejected)
      return {
        type: "CHECKOUT_FAILED",
        unknown: false,
        rejected: true,
        invalidateQuote: true,
        message: getGiftErrorMessage(error),
      };
    return {
      type: "CHECKOUT_FAILED",
      unknown: !known,
      invalidateQuote: known,
      ...(requote ? { requote: true } : {}),
      message: requote
        ? pricesUpdatedMessage
        : known
          ? getGiftErrorMessage(error)
          : "Não foi possível confirmar o resultado. Aguarde antes de iniciar outro pagamento.",
    };
  }
}
