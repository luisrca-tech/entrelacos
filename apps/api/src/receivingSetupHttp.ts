import {
  createReceivingSetupInputSchema,
  type ReceivingReadiness,
  receivingBankAccountChangeInputSchema,
  receivingBankAccountChangeRejectionSchema,
  receivingBankAccountChangeResultSchema,
  receivingBankAccountResponseSchema,
  receivingIncomingVerificationInputSchema,
  receivingProviderRejectionSchema,
  receivingReadinessSchema,
  receivingSetupHolderInputSchema,
  receivingSetupReconcileInputSchema,
  receivingSetupReconcileResultSchema,
  receivingSetupResponseSchema,
  receivingSetupResultSchema,
  siteIdSchema,
} from "@entrelacos/contracts";
import { Hono } from "hono";
import { trustedAdminOrigin } from "./adminOrigin";
import {
  AdminSessionRequiredError,
  type AuthHttpOptions,
  requireAdminSession,
} from "./authHttp";
import {
  type FinancialReauthentication,
  FinancialReauthenticationError,
} from "./financialReauthentication";
import {
  ReceivingBankAccountChangeError,
  type ReceivingBankAccountChangeService,
} from "./receivingBankAccountChange";
import { ReceivingNominationServiceError } from "./receivingNomination";
import {
  ReceivingProviderRejectedError,
  type ReceivingSetupService,
} from "./receivingSetup";
import { ReceivingSetupError } from "./receivingSetupRepository";
import { resolveSiteAccess } from "./siteAccess";

export type ReceivingSetupHttpOptions = AuthHttpOptions & {
  receivingSetup?: ReceivingSetupService;
  /** Proves a site administrator's recent password before designating. */
  financialReauthentication?: Pick<FinancialReauthentication, "readProof">;
  /** Reference date for the holder's minimum age; defaults to now. */
  clock?: () => Date;
  /** The holder's payout bank account change (settings page). */
  receivingBankAccount?: Pick<
    ReceivingBankAccountChangeService,
    "read" | "change"
  >;
  receivingVerification?: {
    verify(
      actor: import("./financialAuthorization").FinancialActor,
    ): Promise<ReceivingReadiness>;
  };
};
function problem(status: number, code: string, extra: object = {}) {
  return new Response(
    JSON.stringify({
      type: "about:blank",
      title: "Receiving setup unavailable",
      status,
      code,
      ...extra,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
      },
    },
  );
}
const bankRuleCodes = new Set([
  "BRANCH_FORMAT",
  "BRANCH_CHECK_DIGIT_REQUIRED",
  "BRANCH_CHECK_DIGIT",
  "ACCOUNT_FORMAT",
  "ACCOUNT_CHECK_DIGIT",
  "ACCOUNT_CHECK_DIGIT_UNCONFIRMED",
]);
/**
 * A 400 naming the bank inputs a bank rule refused (`fields`), so the form
 * points at them; other validation failures carry no detail.
 */
function validationProblem(
  issues: readonly { path: PropertyKey[]; message: string }[],
) {
  const fields = issues
    .filter((issue) => bankRuleCodes.has(issue.message))
    .map((issue) => ({ field: issue.path.join("."), code: issue.message }));
  return problem(400, "VALIDATION_ERROR", fields.length ? { fields } : {});
}
async function body(request: Request): Promise<unknown> {
  if (
    !/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    return undefined;
  const reader = request.body?.getReader();
  if (!reader) return undefined;
  try {
    const buffer = new Uint8Array(16384);
    let length = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (length + chunk.value.byteLength > buffer.byteLength) {
        void reader.cancel().catch(() => {});
        return undefined;
      }
      buffer.set(chunk.value, length);
      length += chunk.value.byteLength;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        buffer.subarray(0, length),
      ),
    );
  } catch {
    return undefined;
  } finally {
    reader.releaseLock();
  }
}
export function createReceivingSetupHttpRouter(
  options: ReceivingSetupHttpOptions,
): Hono {
  const router = new Hono();
  const setupInputSchema = createReceivingSetupInputSchema(
    options.clock ?? (() => new Date()),
  );
  router.onError((error) => {
    if (error instanceof AdminSessionRequiredError)
      return problem(401, "UNAUTHORIZED");
    // The holder's own correctable reason, already free of submitted values.
    if (error instanceof ReceivingProviderRejectedError)
      return problem(error.status, error.code, {
        provider: receivingProviderRejectionSchema.parse(error.rejection),
      });
    if (error instanceof ReceivingBankAccountChangeError)
      return problem(
        error.status,
        error.code,
        error.rejection
          ? {
              provider: receivingBankAccountChangeRejectionSchema.parse(
                error.rejection,
              ),
            }
          : {},
      );
    if (
      error instanceof ReceivingSetupError ||
      error instanceof FinancialReauthenticationError ||
      error instanceof ReceivingNominationServiceError
    )
      return problem(error.status, error.code);
    return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
  });
  router.use("/v1/sites/:siteId/receiving/*", async (context, next) => {
    if (!trustedAdminOrigin(context.req.header("origin"), options.adminOrigin))
      return problem(403, "FORBIDDEN");
    if (
      !siteIdSchema.safeParse(context.req.param("siteId")).success ||
      new URL(context.req.url).search
    )
      return problem(400, "VALIDATION_ERROR");
    await next();
  });
  // The platform owner, or a site administrator with configureReceiving and a
  // fresh password proof, fills the empty holder slot; no one replaces it.
  router.post("/v1/sites/:siteId/receiving/holder", async (context) => {
    const current = await requireAdminSession(context.req.raw, options);
    const siteId = context.req.param("siteId");
    const actor = {
      userId: current.user.id,
      sessionId: current.session.id,
      siteId,
    };
    if (current.user.role === "OWNER") {
      const input = receivingSetupHolderInputSchema.safeParse(
        await body(context.req.raw),
      );
      if (!input.success || input.data.reauthenticationToken !== undefined)
        return problem(400, "VALIDATION_ERROR");
      if (!options.receivingSetup)
        return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
      await options.receivingSetup.designate(actor, input.data.holderUserId);
      return context.body(null, 204, { "Cache-Control": "no-store" });
    }
    const access = await resolveSiteAccess(options.db, {
      userId: current.user.id,
      platformRole: current.user.role,
      siteId,
    });
    if (
      current.user.role !== "SITE_ADMIN" ||
      !access ||
      access.siteId !== siteId ||
      access.userId !== current.user.id ||
      access.membershipRole !== "SITE_ADMIN" ||
      access.membershipId === null ||
      !access.capabilities.configureReceiving
    )
      return problem(403, "MEMBERSHIP_DENIED");
    const input = receivingSetupHolderInputSchema.safeParse(
      await body(context.req.raw),
    );
    if (!input.success) return problem(400, "VALIDATION_ERROR");
    if (!options.receivingSetup || !options.financialReauthentication)
      return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
    if (input.data.reauthenticationToken === undefined)
      throw new FinancialReauthenticationError(403, "RECENT_AUTH_REQUIRED");
    const recentAuth = options.financialReauthentication.readProof(
      actor,
      "CONFIGURE_RECEIVING",
      input.data.reauthenticationToken,
    );
    await options.receivingSetup.designate(actor, input.data.holderUserId, {
      recentAuth,
    });
    return context.body(null, 204, { "Cache-Control": "no-store" });
  });
  router.get("/v1/sites/:siteId/receiving/setup", async (context) => {
    const current = await requireAdminSession(context.req.raw, options);
    const siteId = context.req.param("siteId");
    const access = await resolveSiteAccess(options.db, {
      userId: current.user.id,
      platformRole: current.user.role,
      siteId,
    });
    if (
      !access ||
      (current.user.role !== "OWNER" &&
        (access.membershipRole !== "SITE_ADMIN" ||
          !access.capabilities.configureReceiving))
    )
      return problem(403, "MEMBERSHIP_DENIED");
    if (!options.receivingSetup)
      return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
    const output = receivingSetupResponseSchema.safeParse({
      setup: await options.receivingSetup.read(
        {
          userId: current.user.id,
          sessionId: current.session.id,
          siteId,
        },
        current.user.role,
      ),
    });
    if (!output.success || output.data.setup.siteId !== siteId)
      return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
    return context.json(output.data, 200, { "Cache-Control": "no-store" });
  });
  router.post(
    "/v1/sites/:siteId/receiving/incoming-verification",
    async (context) => {
      const current = await requireAdminSession(context.req.raw, options);
      const siteId = context.req.param("siteId");
      const access = await resolveSiteAccess(options.db, {
        userId: current.user.id,
        platformRole: current.user.role,
        siteId,
      });
      if (
        current.user.role !== "SITE_ADMIN" ||
        !access ||
        access.membershipRole !== "SITE_ADMIN" ||
        !access.capabilities.configureReceiving
      )
        return problem(403, "MEMBERSHIP_DENIED");
      const input = receivingIncomingVerificationInputSchema.safeParse(
        await body(context.req.raw),
      );
      if (!input.success) return problem(400, "VALIDATION_ERROR");
      if (!options.receivingVerification)
        return problem(503, "RECEIVING_VERIFICATION_UNAVAILABLE");
      const actor = {
        userId: current.user.id,
        siteId,
        sessionId: current.session.id,
      };
      const readiness = receivingReadinessSchema.parse(
        await options.receivingVerification.verify(actor),
      );
      if (readiness.siteId !== siteId)
        return problem(503, "RECEIVING_VERIFICATION_UNAVAILABLE");
      return context.json({ readiness }, 200, { "Cache-Control": "no-store" });
    },
  );
  router.post("/v1/sites/:siteId/receiving/setup", async (context) => {
    const current = await requireAdminSession(context.req.raw, options);
    const siteId = context.req.param("siteId");
    const access = await resolveSiteAccess(options.db, {
      userId: current.user.id,
      platformRole: current.user.role,
      siteId,
    });
    if (
      current.user.role !== "SITE_ADMIN" ||
      !access ||
      access.membershipRole !== "SITE_ADMIN" ||
      !access.capabilities.configureReceiving
    )
      return problem(403, "MEMBERSHIP_DENIED");
    const input = setupInputSchema.safeParse(await body(context.req.raw));
    if (!input.success) return validationProblem(input.error.issues);
    if (!options.receivingSetup)
      return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
    const actor = {
      userId: current.user.id,
      sessionId: current.session.id,
      siteId,
    };
    const result = receivingSetupResultSchema.parse(
      await options.receivingSetup.submit(input.data, {
        actor,
        access,
      }),
    );
    return context.json(result, result.state === "STORED" ? 200 : 202, {
      "Cache-Control": "no-store",
    });
  });
  // The current payout account, masked, for whoever configures receiving.
  router.get("/v1/sites/:siteId/receiving/bank-account", async (context) => {
    const current = await requireAdminSession(context.req.raw, options);
    const siteId = context.req.param("siteId");
    const access = await resolveSiteAccess(options.db, {
      userId: current.user.id,
      platformRole: current.user.role,
      siteId,
    });
    if (
      !access ||
      (current.user.role !== "OWNER" &&
        (access.membershipRole !== "SITE_ADMIN" ||
          !access.capabilities.configureReceiving))
    )
      return problem(403, "MEMBERSHIP_DENIED");
    if (!options.receivingBankAccount)
      return problem(503, "BANK_ACCOUNT_CHANGE_UNAVAILABLE");
    const output = receivingBankAccountResponseSchema.safeParse({
      bankAccount: await options.receivingBankAccount.read({
        userId: current.user.id,
        siteId,
        sessionId: current.session.id,
      }),
    });
    if (!output.success || output.data.bankAccount.siteId !== siteId)
      return problem(503, "BANK_ACCOUNT_CHANGE_UNAVAILABLE");
    return context.json(output.data, 200, { "Cache-Control": "no-store" });
  });
  // Only the receiving holder changes where withdrawals go, after a fresh
  // password proof; the service checks the holder under the site lock.
  router.post("/v1/sites/:siteId/receiving/bank-account", async (context) => {
    const current = await requireAdminSession(context.req.raw, options);
    const siteId = context.req.param("siteId");
    const access = await resolveSiteAccess(options.db, {
      userId: current.user.id,
      platformRole: current.user.role,
      siteId,
    });
    if (
      current.user.role !== "SITE_ADMIN" ||
      !access ||
      access.siteId !== siteId ||
      access.userId !== current.user.id ||
      access.membershipRole !== "SITE_ADMIN" ||
      !access.capabilities.configureReceiving
    )
      return problem(403, "MEMBERSHIP_DENIED");
    const input = receivingBankAccountChangeInputSchema.safeParse(
      await body(context.req.raw),
    );
    if (!input.success) return validationProblem(input.error.issues);
    if (!options.receivingBankAccount || !options.financialReauthentication)
      return problem(503, "BANK_ACCOUNT_CHANGE_UNAVAILABLE");
    const actor = {
      userId: current.user.id,
      siteId,
      sessionId: current.session.id,
    };
    options.financialReauthentication.readProof(
      actor,
      "CONFIGURE_RECEIVING",
      input.data.reauthenticationToken,
    );
    const result = receivingBankAccountChangeResultSchema.parse(
      await options.receivingBankAccount.change(actor, input.data.bankAccount),
    );
    // Not a "nothing changed" code: the change may already be stored.
    if (result.outcome === "CHANGED" && result.bankAccount.siteId !== siteId)
      return problem(500, "INTERNAL_ERROR");
    return context.json(result, result.outcome === "CHANGED" ? 200 : 202, {
      "Cache-Control": "no-store",
    });
  });
  // "Verificar situação": the holder consults Pagar.me for an uncertain
  // dispatch, under the same checks as the submit. It never creates one.
  router.post(
    "/v1/sites/:siteId/receiving/setup/reconcile",
    async (context) => {
      const current = await requireAdminSession(context.req.raw, options);
      const siteId = context.req.param("siteId");
      const access = await resolveSiteAccess(options.db, {
        userId: current.user.id,
        platformRole: current.user.role,
        siteId,
      });
      if (
        current.user.role !== "SITE_ADMIN" ||
        !access ||
        access.membershipRole !== "SITE_ADMIN" ||
        !access.capabilities.configureReceiving
      )
        return problem(403, "MEMBERSHIP_DENIED");
      const input = receivingSetupReconcileInputSchema.safeParse(
        await body(context.req.raw),
      );
      if (!input.success) return problem(400, "VALIDATION_ERROR");
      if (!options.receivingSetup)
        return problem(503, "RECEIVING_SETUP_UNAVAILABLE");
      const result = receivingSetupReconcileResultSchema.parse(
        await options.receivingSetup.reconcile({
          userId: current.user.id,
          sessionId: current.session.id,
          siteId,
        }),
      );
      return context.json(result, result.outcome === "UNKNOWN" ? 202 : 200, {
        "Cache-Control": "no-store",
      });
    },
  );
  return router;
}
