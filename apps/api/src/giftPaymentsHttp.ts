import {
  type GiftCheckoutCreateResult,
  type GiftCheckoutStatus,
  type GiftQuote,
  giftCheckoutCreateInputSchema,
  giftCheckoutCreateResultSchema,
  giftCheckoutDeclineMediaType,
  giftCheckoutStatusInputSchema,
  giftCheckoutStatusResponseSchema,
  giftQuoteInputSchema,
  giftQuoteResponseSchema,
  siteIdSchema,
} from "@entrelacos/contracts";
import { siteOrigin } from "@entrelacos/database/schema";
import { and, eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { AuthHttpOptions } from "./authHttp";
import { GiftCheckoutServiceError } from "./giftCheckouts";
import { GiftMoneyServiceError } from "./giftMoney";
import { GiftQuoteServiceError } from "./giftQuotes";
import { allowsLocalPublicOrigin } from "./localPublicOrigin";
import { ReceivingReadinessServiceError } from "./receivingReadiness";

export interface PublicGiftPaymentsServices {
  createQuote(siteId: unknown, input: unknown): Promise<GiftQuote>;
  createCheckout(
    siteId: unknown,
    input: unknown,
  ): Promise<GiftCheckoutCreateResult>;
  getStatus(siteId: unknown, input: unknown): Promise<GiftCheckoutStatus>;
}
export type GiftPaymentsHttpOptions = AuthHttpOptions & {
  giftPayments?: PublicGiftPaymentsServices;
};

function problem(
  context: Context,
  status: 400 | 403 | 409 | 422 | 503,
  code: string,
): Response {
  return context.newResponse(
    JSON.stringify({
      type: "about:blank",
      status,
      code,
      title:
        status === 503
          ? "Gift payment service unavailable"
          : "Gift payment request rejected",
    }),
    status as ContentfulStatusCode,
    { "Content-Type": "application/problem+json", "Cache-Control": "no-store" },
  );
}

async function readBody(request: Request): Promise<unknown> {
  const mediaType = request.headers
    .get("Content-Type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (mediaType !== "application/json") return undefined;
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16_384) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    return undefined;
  } finally {
    reader.releaseLock();
  }
}

function validOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      url.origin === value &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export function createGiftPaymentsHttpRouter(
  options: GiftPaymentsHttpOptions,
): Hono {
  const router = new Hono();
  router.onError((error, context) => {
    if (
      error instanceof GiftCheckoutServiceError ||
      error instanceof GiftMoneyServiceError ||
      error instanceof GiftQuoteServiceError ||
      error instanceof ReceivingReadinessServiceError
    )
      return problem(context, error.status, error.code);
    return problem(context, 503, "SERVICE_UNAVAILABLE");
  });
  router.use("/v1/public/sites/:siteId/*", async (context, next) => {
    const siteId = siteIdSchema.safeParse(context.req.param("siteId"));
    if (!siteId.success || new URL(context.req.url).search)
      return problem(context, 400, "VALIDATION_ERROR");
    const origin = context.req.header("Origin");
    if (!origin || !validOrigin(origin))
      return problem(context, 403, "FORBIDDEN");
    if (!allowsLocalPublicOrigin(context.req.url, origin)) {
      const rows = await options.db
        .select({ id: siteOrigin.id })
        .from(siteOrigin)
        .where(
          and(
            eq(siteOrigin.siteId, siteId.data),
            eq(siteOrigin.origin, origin),
          ),
        )
        .limit(1);
      if (rows.length !== 1) return problem(context, 403, "FORBIDDEN");
    }
    context.header("Access-Control-Allow-Origin", origin);
    context.header("Vary", "Origin");
    context.header("Cache-Control", "no-store");
    await next();
  });
  for (const path of [
    "gift-quotes",
    "gift-checkouts",
    "gift-checkouts/status",
  ]) {
    router.options(`/v1/public/sites/:siteId/${path}`, (context) => {
      context.header("Access-Control-Allow-Methods", "POST");
      context.header("Access-Control-Allow-Headers", "Content-Type");
      return context.newResponse(null, 204);
    });
  }
  router.post("/v1/public/sites/:siteId/gift-quotes", async (context) => {
    const input = giftQuoteInputSchema.safeParse(
      await readBody(context.req.raw),
    );
    if (!input.success) return problem(context, 400, "VALIDATION_ERROR");
    if (!options.giftPayments)
      return problem(context, 409, "PROVIDER_MODE_UNAVAILABLE");
    const siteId = context.req.param("siteId");
    const quote = await options.giftPayments.createQuote(siteId, input.data);
    const result = giftQuoteResponseSchema.safeParse({ quote });
    if (
      !result.success ||
      result.data.quote.siteId !== siteId ||
      result.data.quote.giftId !== input.data.giftId ||
      result.data.quote.method !== input.data.method ||
      (input.data.installmentCount !== undefined &&
        result.data.quote.installmentCount !== input.data.installmentCount) ||
      result.data.quote.mode === "disabled"
    )
      return problem(context, 503, "SERVICE_UNAVAILABLE");
    return context.json(result.data);
  });
  router.post("/v1/public/sites/:siteId/gift-checkouts", async (context) => {
    // Strict schema: raw card fields (number, cvv, ...) are a validation error.
    const input = giftCheckoutCreateInputSchema.safeParse(
      await readBody(context.req.raw),
    );
    if (!input.success) return problem(context, 400, "VALIDATION_ERROR");
    if (!options.giftPayments)
      return problem(context, 409, "PROVIDER_MODE_UNAVAILABLE");
    const checkout = await options.giftPayments.createCheckout(
      context.req.param("siteId"),
      input.data,
    );
    const result = giftCheckoutCreateResultSchema.safeParse(checkout);
    if (
      !result.success ||
      (result.data.pix !== undefined && input.data.method !== "PIX")
    )
      return problem(context, 503, "SERVICE_UNAVAILABLE");
    return context.json(withDecline(context, result.data));
  });
  router.post(
    "/v1/public/sites/:siteId/gift-checkouts/status",
    async (context) => {
      const input = giftCheckoutStatusInputSchema.safeParse(
        await readBody(context.req.raw),
      );
      if (!input.success) return problem(context, 400, "VALIDATION_ERROR");
      if (!options.giftPayments)
        return problem(context, 409, "PROVIDER_MODE_UNAVAILABLE");
      const siteId = context.req.param("siteId");
      const status = await options.giftPayments.getStatus(siteId, input.data);
      const result = giftCheckoutStatusResponseSchema.safeParse({ status });
      if (
        !result.success ||
        result.data.status.siteId !== siteId ||
        result.data.status.quoteId !== input.data.quoteId ||
        result.data.status.requestId !== input.data.requestId
      )
        return problem(context, 503, "SERVICE_UNAVAILABLE");
      return context.json({ status: withDecline(context, result.data.status) });
    },
  );
  return router;
}

/**
 * Sites published before the card decline parse checkout responses strictly:
 * only clients that accept it receive `decline`.
 */
function withDecline<T extends { decline?: unknown }>(
  context: Context,
  value: T,
): T {
  if (
    value.decline === undefined ||
    context.req.header("Accept")?.includes(giftCheckoutDeclineMediaType)
  )
    return value;
  const { decline: _omitted, ...legacy } = value;
  return legacy as T;
}
