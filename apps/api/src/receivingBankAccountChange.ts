import { randomUUID } from "node:crypto";
import {
  type ReceivingBankAccountChangeAccount,
  type ReceivingBankAccountChangeBlock,
  type ReceivingBankAccountChangeResult,
  type ReceivingBankAccountView,
  type ReceivingProviderRejection,
  receivingBankAccountChangeAccountSchema,
  receivingBankAccountViewSchema,
} from "@entrelacos/contracts";
import type { FinancialActor } from "./financialAuthorization";
import { logObservabilityEvent } from "./observability";
import {
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import {
  type PagarmeRecipientBankAccountClient,
  type PagarmeRecipientClient,
  pagarmeMaskedBankAccount,
} from "./pagarmeRecipientClient";
import { describeRejection } from "./receivingAccountProvisioning";

export type ReceivingBankAccountChangeErrorCode =
  | "BANK_ACCOUNT_CHANGE_BLOCKED"
  | "BANK_ACCOUNT_CHANGE_REJECTED"
  | "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR"
  | "BANK_ACCOUNT_CHANGE_UNAVAILABLE"
  | "RECIPIENT_REQUIRED"
  | "RECEIVING_ACCOUNT_REQUIRED";

export class ReceivingBankAccountChangeError extends Error {
  constructor(
    readonly status: 403 | 409 | 422 | 502 | 503,
    readonly code: ReceivingBankAccountChangeErrorCode,
    /** Only with BANK_ACCOUNT_CHANGE_REJECTED; free of submitted values. */
    readonly rejection?: ReceivingProviderRejection,
  ) {
    super(`Bank account change refused (${code})`);
    this.name = "ReceivingBankAccountChangeError";
  }
}

/** The site's current Pagar.me binding and payout destination. */
export interface ReceivingBankAccountState {
  readonly siteId: string;
  readonly accountId: string;
  readonly environment: "sandbox" | "live";
  readonly recipientReference: string;
  readonly operatorUserId: string;
  /** The designated receiving holder; null when the slot is empty. */
  readonly holderUserId: string | null;
  readonly destination: {
    readonly id: string;
    readonly version: number;
    readonly bankReference: string;
    readonly maskedDescriptor: string | null;
    readonly bankState: ReceivingBankAccountView["bankState"];
  } | null;
  readonly changeBlock: ReceivingBankAccountChangeBlock | null;
}

/** The default bank account Pagar.me holds: its id and masked number. */
export interface ProviderDefaultBankAccount {
  readonly id: string;
  readonly maskedAccount: string;
}

export interface ReceivingBankAccountChangeRepository {
  read(siteId: string): Promise<ReceivingBankAccountState | null>;
  /**
   * Locks the site (the withdrawal dispatch takes the same lock), checks the
   * holder and that no withdrawal is in flight, runs `dispatch` while holding
   * the lock and, in the same transaction, records the account it returns as
   * the next current destination version with a HOLDER_REQUEST audit row.
   * Refusals throw ReceivingBankAccountChangeError before `dispatch` runs.
   */
  changeInLock(
    siteId: string,
    actorUserId: string,
    dispatch: (
      state: ReceivingBankAccountState,
    ) => Promise<ProviderDefaultBankAccount>,
  ): Promise<ReceivingBankAccountState>;
  /**
   * Records the account Pagar.me holds as the next destination version when
   * it differs from the current one. With an attribution, the audit row names
   * the holder (HOLDER_REQUEST); without, it is a PROVIDER_RECONCILE.
   */
  converge(
    siteId: string,
    provider: ProviderDefaultBankAccount,
    attribution: { readonly actorUserId: string } | null,
  ): Promise<{ changed: boolean; state: ReceivingBankAccountState }>;
}

/** PII-free events: codes and statuses only, never an account number. */
export type ReceivingBankAccountChangeEvent = {
  readonly level: "info" | "warn" | "error";
  readonly event:
    | "receiving.bank_account_change.failed"
    | "receiving.bank_account_change.converged"
    | "receiving.bank_account_change.holder_mismatch";
  readonly siteId: string;
  readonly result?:
    | "rejected"
    | "platform_error"
    | "unknown"
    | "unavailable"
    | "confirming"
    | "reconcile_failed";
  readonly status?: number;
  readonly providerCode?: string;
  readonly errorCode?: string;
};

export interface ReceivingBankAccountChangeOptions {
  mode: "sandbox" | "live";
  repository: ReceivingBankAccountChangeRepository;
  recipients: Pick<
    PagarmeRecipientBankAccountClient,
    "updateDefaultBankAccount"
  > &
    Pick<PagarmeRecipientClient, "getRecipient">;
  /** Re-observes the recipient so the new destination gets its evidence. */
  refreshVerification?(siteId: string): Promise<void>;
  generateId?(): string;
  observe?(event: ReceivingBankAccountChangeEvent): void;
}

/** A refusal of the payload itself: nothing changed and the holder can fix it. */
const DEFINITIVE_REJECTIONS = new Set([400, 412, 422]);
/** Pagar.me refused the platform (key, IP allow list, recipient): support only. */
const PLATFORM_REJECTIONS = new Set([401, 403, 404]);
const NATIVE_BANK_REFERENCE = /^(ba|bank)_[A-Za-z0-9]{1,128}$/;

function errorCode(error: unknown): string {
  return error instanceof Error
    ? error.name !== "Error"
      ? error.name
      : error.constructor.name
    : "unknown";
}

export function createReceivingBankAccountChangeService(
  options: ReceivingBankAccountChangeOptions,
) {
  const { repository, recipients, mode } = options;
  const generateId = options.generateId ?? randomUUID;
  const emit = (event: ReceivingBankAccountChangeEvent) => {
    try {
      (options.observe ?? logObservabilityEvent)(event);
    } catch {
      /* Logging never changes the outcome. */
    }
  };
  async function refresh(siteId: string) {
    try {
      await options.refreshVerification?.(siteId);
    } catch (error) {
      // Readiness stays pending until the next observation; nothing is lost.
      emit({
        level: "warn",
        event: "receiving.bank_account_change.failed",
        siteId,
        result: "reconcile_failed",
        errorCode: errorCode(error),
      });
    }
  }
  function view(
    state: ReceivingBankAccountState,
    actor: FinancialActor,
  ): ReceivingBankAccountView {
    return receivingBankAccountViewSchema.parse({
      siteId: state.siteId,
      mode,
      maskedAccount: state.destination?.maskedDescriptor ?? null,
      destinationVersion: state.destination?.version ?? null,
      bankState: state.destination?.bankState ?? "UNVERIFIED",
      isHolder:
        state.holderUserId === actor.userId &&
        state.operatorUserId === actor.userId,
      changeBlock: state.changeBlock,
    });
  }
  /**
   * Reads the recipient (GET only) and records the default account Pagar.me
   * holds when it differs from the current destination. An account under
   * another holder is never adopted.
   */
  async function reconcile(
    state: ReceivingBankAccountState,
    attribution: { actorUserId: string; maskedAccount: string } | null,
  ): Promise<ReceivingBankAccountState | null> {
    // Legacy or simulated destinations are not Pagar.me recipient accounts.
    if (
      state.destination &&
      !NATIVE_BANK_REFERENCE.test(state.destination.bankReference)
    )
      return null;
    const recipient = await recipients.getRecipient(state.recipientReference);
    const bank = recipient.bankAccount;
    if (
      recipient.id !== state.recipientReference ||
      !bank ||
      bank.id === state.destination?.bankReference
    )
      return null;
    if (
      typeof recipient.document !== "string" ||
      bank.holderDocument !== recipient.document
    ) {
      emit({
        level: "error",
        event: "receiving.bank_account_change.holder_mismatch",
        siteId: state.siteId,
      });
      return null;
    }
    const result = await repository.converge(
      state.siteId,
      { id: bank.id, maskedAccount: bank.maskedAccount },
      attribution && attribution.maskedAccount === bank.maskedAccount
        ? { actorUserId: attribution.actorUserId }
        : null,
    );
    if (!result.changed) return null;
    emit({
      level: "info",
      event: "receiving.bank_account_change.converged",
      siteId: state.siteId,
    });
    await refresh(state.siteId);
    return result.state;
  }
  return Object.freeze({
    /** The current masked account; converges a change Pagar.me already holds. */
    async read(actor: FinancialActor): Promise<ReceivingBankAccountView> {
      let state = await repository.read(actor.siteId);
      if (!state)
        throw new ReceivingBankAccountChangeError(
          409,
          "RECEIVING_ACCOUNT_REQUIRED",
        );
      try {
        state = (await reconcile(state, null)) ?? state;
      } catch (error) {
        emit({
          level: "warn",
          event: "receiving.bank_account_change.failed",
          siteId: actor.siteId,
          result: "reconcile_failed",
          errorCode: errorCode(error),
        });
      }
      return view(state, actor);
    },
    async change(
      actor: FinancialActor,
      rawAccount: ReceivingBankAccountChangeAccount,
    ): Promise<ReceivingBankAccountChangeResult> {
      const parsed =
        receivingBankAccountChangeAccountSchema.safeParse(rawAccount);
      if (!parsed.success)
        throw new ReceivingBankAccountChangeError(
          422,
          "BANK_ACCOUNT_CHANGE_REJECTED",
          { message: null, fields: [] },
        );
      const account = parsed.data;
      const changeId = generateId();
      let dispatched = false;
      let state: ReceivingBankAccountState;
      try {
        state = await repository.changeInLock(
          actor.siteId,
          actor.userId,
          async (locked) => {
            dispatched = true;
            const updated = await recipients.updateDefaultBankAccount(
              locked.recipientReference,
              account,
              `recipient-bank-account:${locked.accountId}:${changeId}`,
            );
            return {
              id: updated.bankAccount.id,
              maskedAccount: updated.bankAccount.maskedAccount,
            };
          },
        );
      } catch (error) {
        if (error instanceof ReceivingBankAccountChangeError) throw error;
        if (!dispatched) {
          emit({
            level: "warn",
            event: "receiving.bank_account_change.failed",
            siteId: actor.siteId,
            result: "unavailable",
            errorCode: errorCode(error),
          });
          throw new ReceivingBankAccountChangeError(
            503,
            "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
          );
        }
        if (error instanceof PagarmeRejectedError) {
          const details = {
            siteId: actor.siteId,
            status: error.status,
            ...(error.providerCode ? { providerCode: error.providerCode } : {}),
          };
          if (DEFINITIVE_REJECTIONS.has(error.status)) {
            emit({
              level: "warn",
              event: "receiving.bank_account_change.failed",
              result: "rejected",
              ...details,
            });
            const rejection = describeRejection(error, undefined);
            throw new ReceivingBankAccountChangeError(
              422,
              "BANK_ACCOUNT_CHANGE_REJECTED",
              {
                message: rejection.message,
                fields: rejection.fields.map((field) => ({
                  field: field.field,
                  messages: [...field.messages],
                })),
              },
            );
          }
          if (PLATFORM_REJECTIONS.has(error.status)) {
            emit({
              level: "error",
              event: "receiving.bank_account_change.failed",
              result: "platform_error",
              ...details,
            });
            throw new ReceivingBankAccountChangeError(
              502,
              "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
            );
          }
        }
        // 429, 5xx, timeout, network, an unreadable answer or a failed local
        // write after Pagar.me answered: the change may have applied. It is
        // confirmed by reading the recipient, never by sending it again.
        emit({
          level: "warn",
          event: "receiving.bank_account_change.failed",
          siteId: actor.siteId,
          result: "unknown",
          errorCode: errorCode(error),
          ...(error instanceof PagarmeUnknownOutcomeError &&
          error.status !== null
            ? { status: error.status }
            : error instanceof PagarmeRejectedError
              ? { status: error.status }
              : {}),
        });
        return confirm(actor, account);
      }
      await refresh(actor.siteId);
      return { outcome: "CHANGED", bankAccount: view(state, actor) };
    },
  });
  async function confirm(
    actor: FinancialActor,
    account: ReceivingBankAccountChangeAccount,
  ): Promise<ReceivingBankAccountChangeResult> {
    try {
      const state = await repository.read(actor.siteId);
      const converged =
        state &&
        (await reconcile(state, {
          actorUserId: actor.userId,
          maskedAccount: pagarmeMaskedBankAccount(account),
        }));
      if (converged)
        return { outcome: "CHANGED", bankAccount: view(converged, actor) };
    } catch (error) {
      emit({
        level: "warn",
        event: "receiving.bank_account_change.failed",
        siteId: actor.siteId,
        result: "reconcile_failed",
        errorCode: errorCode(error),
      });
    }
    emit({
      level: "warn",
      event: "receiving.bank_account_change.failed",
      siteId: actor.siteId,
      result: "confirming",
    });
    return { outcome: "CONFIRMING" };
  }
}
export type ReceivingBankAccountChangeService = ReturnType<
  typeof createReceivingBankAccountChangeService
>;
