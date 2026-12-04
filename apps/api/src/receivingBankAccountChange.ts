import { randomUUID } from "node:crypto";
import {
  type ReceivingBankAccountChangeAccount,
  type ReceivingBankAccountChangeBlock,
  type ReceivingBankAccountChangeResult,
  type ReceivingBankAccountView,
  type ReceivingProviderRejection,
  receivingBankAccountChangeAccountSchema,
  receivingBankAccountViewSchema,
  type WithdrawalDestination,
  withdrawalDestinationSchema,
} from "@entrelacos/contracts";
import type { FinancialActor } from "./financialAuthorization";
import { logObservabilityEvent } from "./observability";
import {
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import {
  PagarmeBankAccountNotSentError,
  type PagarmeRecipientBankAccountClient,
  type PagarmeRecipientProfile,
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
  /** The holder's display name, to say who may change the account. */
  readonly holderName: string | null;
  readonly destination: {
    readonly id: string;
    readonly version: number;
    readonly bankReference: string;
    readonly maskedDescriptor: string | null;
    readonly bankState: ReceivingBankAccountView["bankState"];
    /** A withdrawal to this version has completed. */
    readonly paidOut: boolean;
  } | null;
  readonly changeBlock: ReceivingBankAccountChangeBlock | null;
}

/** The default bank account Pagar.me holds: its id and masks. */
export interface ProviderDefaultBankAccount {
  readonly id: string;
  /** `Conta **** 1234`, the destination descriptor. */
  readonly maskedAccount: string;
  /** For the audit: the bank code and the last 2 account digits only. */
  readonly bankCode: string | null;
  readonly accountLastDigits: string | null;
}

export type ReceivingBankAccountChangeOutcome =
  | "CONFIRMING"
  | "REJECTED"
  | "BLOCKED"
  | "DENIED"
  | "PLATFORM_ERROR"
  | "UNAVAILABLE";

/** One audited attempt that changed nothing (yet). */
export interface ReceivingBankAccountChangeAttempt {
  readonly siteId: string;
  readonly actorUserId: string;
  readonly outcome: ReceivingBankAccountChangeOutcome;
  readonly bankCode: string;
  readonly accountLastDigits: string;
  readonly providerStatus?: number;
  readonly errorCode?: string;
}

export interface ReceivingBankAccountChangeRepository {
  read(siteId: string): Promise<ReceivingBankAccountState | null>;
  /**
   * Locks the site (the withdrawal dispatch takes the same lock), checks the
   * holder and that no withdrawal is in flight, runs `dispatch` while holding
   * the lock and, in the same transaction, records the account it returns as
   * the next current destination version with a CHANGED audit row.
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
   * it differs from the current one. With an attribution the audit row is the
   * holder's CHANGED; without, a PROVIDER_RECONCILE RECONCILED.
   */
  converge(
    siteId: string,
    provider: ProviderDefaultBankAccount,
    attribution: { readonly actorUserId: string } | null,
  ): Promise<{ changed: boolean; state: ReceivingBankAccountState }>;
  /** Audits an attempt that changed nothing; never throws. */
  recordAttempt(attempt: ReceivingBankAccountChangeAttempt): Promise<void>;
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
    "updateDefaultBankAccount" | "readRecipientProfile"
  >;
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
/** The last 2 account digits, the only part of a number kept anywhere. */
function lastDigits(accountNumber: string): string {
  return accountNumber.padStart(2, "0").slice(-2);
}

/**
 * `Conta **** 678X` → `Conta **** 6780`: the destination mask withdrawals
 * accept is digits only, and a letter check digit is sent to Pagar.me as 0.
 */
function destinationMask(mask: string): string {
  return `${mask.slice(0, -4)}${mask.slice(-4).replace(/\D/g, "0")}`;
}

/** `•••• 45-6`: last 2 digits and the check digit. */
export function maskBankAccountNumber(
  accountNumber: string,
  checkDigit: string,
): string {
  return `•••• ${lastDigits(accountNumber)}-${checkDigit.toUpperCase()}`;
}
/** `***.456.789-**` for a CPF; null for anything else. */
export function maskDocument(document: string | null): string | null {
  return document && /^\d{11}$/.test(document)
    ? `***.${document.slice(3, 6)}.${document.slice(6, 9)}-**`
    : null;
}
/** `(21) *****-7568`; null for anything else. */
export function maskPhone(phone: string | null): string | null {
  return phone && /^\d{10,11}$/.test(phone)
    ? `(${phone.slice(0, 2)}) ${"*".repeat(phone.length - 6)}-${phone.slice(-4)}`
    : null;
}

function profileView(
  profile: PagarmeRecipientProfile | null,
  showAccount: boolean,
) {
  const bank = showAccount ? (profile?.bankAccount ?? null) : null;
  const person = profile?.person ?? null;
  return {
    account: bank
      ? {
          bankCode: bank.bank,
          branch: bank.branchCheckDigit
            ? `${bank.branchNumber}-${bank.branchCheckDigit.toUpperCase()}`
            : bank.branchNumber,
          maskedNumber: maskBankAccountNumber(
            bank.accountNumber,
            bank.accountCheckDigit,
          ),
          type: bank.type,
          holderName: bank.holderName,
        }
      : null,
    recipient: person
      ? {
          name: person.name,
          maskedDocument: maskDocument(person.document),
          email: person.email,
          maskedPhone: maskPhone(person.phone),
          city: person.city,
          state: person.state,
        }
      : null,
  };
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
  async function audit(attempt: ReceivingBankAccountChangeAttempt) {
    try {
      await repository.recordAttempt(attempt);
    } catch {
      /* The audit of a refusal never changes its answer. */
    }
  }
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
    profile: PagarmeRecipientProfile | null,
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
      holderName: state.holderName,
      changeBlock: state.changeBlock,
      // The account is shown only when it is the one the destination names;
      // the registration data does not depend on it.
      ...profileView(
        profile,
        !!profile &&
          profile.recipient.bankAccount?.id ===
            state.destination?.bankReference,
      ),
    });
  }
  /**
   * Records the default account a recipient read shows when it differs from
   * the current destination. An account under another holder is never
   * adopted.
   */
  async function reconcile(
    state: ReceivingBankAccountState,
    profile: PagarmeRecipientProfile,
    attribution: {
      actorUserId: string;
      maskedAccount: string;
      bankCode: string;
    } | null,
  ): Promise<ReceivingBankAccountState | null> {
    // Legacy or simulated destinations are not Pagar.me recipient accounts.
    if (
      state.destination &&
      !NATIVE_BANK_REFERENCE.test(state.destination.bankReference)
    )
      return null;
    const recipient = profile.recipient;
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
      {
        id: bank.id,
        maskedAccount: destinationMask(bank.maskedAccount),
        bankCode: profile.bankAccount?.bank ?? null,
        accountLastDigits: profile.bankAccount
          ? lastDigits(profile.bankAccount.accountNumber)
          : null,
      },
      attribution &&
        profile.bankAccount?.bank === attribution.bankCode &&
        destinationMask(attribution.maskedAccount) ===
          destinationMask(bank.maskedAccount)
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
  async function readProfile(state: ReceivingBankAccountState) {
    try {
      return await recipients.readRecipientProfile(state.recipientReference);
    } catch (error) {
      emit({
        level: "warn",
        event: "receiving.bank_account_change.failed",
        siteId: state.siteId,
        result: "reconcile_failed",
        errorCode: errorCode(error),
      });
      return null;
    }
  }
  async function confirm(
    actor: FinancialActor,
    account: ReceivingBankAccountChangeAccount,
  ): Promise<ReceivingBankAccountChangeResult> {
    try {
      const state = await repository.read(actor.siteId);
      const profile = state && (await readProfile(state));
      const converged =
        state &&
        profile &&
        (await reconcile(state, profile, {
          actorUserId: actor.userId,
          maskedAccount: pagarmeMaskedBankAccount(account),
          bankCode: account.bank,
        }));
      // CHANGED only for the account the holder sent; any other account the
      // read shows is recorded, but the holder's change stays unconfirmed.
      if (
        converged &&
        profile.bankAccount?.bank === account.bank &&
        profile.recipient.bankAccount &&
        destinationMask(profile.recipient.bankAccount.maskedAccount) ===
          destinationMask(pagarmeMaskedBankAccount(account))
      )
        return {
          outcome: "CHANGED",
          bankAccount: view(converged, actor, profile),
        };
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
    await audit({
      siteId: actor.siteId,
      actorUserId: actor.userId,
      outcome: "CONFIRMING",
      bankCode: account.bank,
      accountLastDigits: lastDigits(account.accountNumber),
    });
    return { outcome: "CONFIRMING" };
  }
  return Object.freeze({
    /**
     * The masked account and registration data, read from Pagar.me; also
     * converges a change Pagar.me already holds.
     */
    async read(actor: FinancialActor): Promise<ReceivingBankAccountView> {
      let state = await repository.read(actor.siteId);
      if (!state)
        throw new ReceivingBankAccountChangeError(
          409,
          "RECEIVING_ACCOUNT_REQUIRED",
        );
      const profile = await readProfile(state);
      if (profile)
        try {
          state = (await reconcile(state, profile, null)) ?? state;
        } catch (error) {
          emit({
            level: "warn",
            event: "receiving.bank_account_change.failed",
            siteId: actor.siteId,
            result: "reconcile_failed",
            errorCode: errorCode(error),
          });
        }
      return view(state, actor, profile);
    },
    /**
     * The current payout account in full, for the receiving holder only, to
     * confirm before the first withdrawal to this version. Read only: an
     * account Pagar.me holds under another id is not shown (nor adopted).
     */
    async readPayoutDestination(
      actor: FinancialActor,
    ): Promise<WithdrawalDestination> {
      const state = await repository.read(actor.siteId);
      const destination = state?.destination;
      if (!state || !destination)
        throw new ReceivingBankAccountChangeError(
          409,
          "RECEIVING_ACCOUNT_REQUIRED",
        );
      if (
        state.holderUserId !== actor.userId ||
        state.operatorUserId !== actor.userId
      )
        throw new ReceivingBankAccountChangeError(403, "RECIPIENT_REQUIRED");
      // Paid out before: nothing to confirm, so the full account stays unread.
      const profile = destination.paidOut ? null : await readProfile(state);
      const bank =
        profile?.recipient.bankAccount?.id === destination.bankReference
          ? profile.bankAccount
          : null;
      return withdrawalDestinationSchema.parse({
        siteId: state.siteId,
        mode,
        destinationVersion: destination.version,
        confirmationRequired: !destination.paidOut,
        account: bank
          ? {
              bankCode: bank.bank,
              branchNumber: bank.branchNumber,
              branchCheckDigit: bank.branchCheckDigit?.toUpperCase() ?? null,
              accountNumber: bank.accountNumber,
              accountCheckDigit: bank.accountCheckDigit.toUpperCase(),
              type: bank.type,
              holderName: bank.holderName,
            }
          : null,
      });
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
      const attempt = {
        siteId: actor.siteId,
        actorUserId: actor.userId,
        bankCode: account.bank,
        accountLastDigits: lastDigits(account.accountNumber),
      };
      const changeId = generateId();
      let dispatched = false;
      let state: ReceivingBankAccountState;
      let profile: PagarmeRecipientProfile | null = null;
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
              maskedAccount: destinationMask(updated.bankAccount.maskedAccount),
              bankCode: attempt.bankCode,
              accountLastDigits: attempt.accountLastDigits,
            };
          },
        );
      } catch (error) {
        // A domain refusal from the lock (holder, block) comes before the
        // PATCH; after it, any failure leaves the outcome to be confirmed.
        if (error instanceof ReceivingBankAccountChangeError && !dispatched) {
          if (
            error.code === "BANK_ACCOUNT_CHANGE_BLOCKED" ||
            error.code === "RECIPIENT_REQUIRED"
          )
            await audit({
              ...attempt,
              outcome:
                error.code === "BANK_ACCOUNT_CHANGE_BLOCKED"
                  ? "BLOCKED"
                  : "DENIED",
              errorCode: error.code,
            });
          throw error;
        }
        // Refused before the PATCH for a reason retrying cannot fix: the
        // platform's access to the recipient (401/403/404) or a recipient the
        // client cannot use (its current account under another document, an
        // unreadable answer). Only support solves it.
        const platformCause =
          error instanceof PagarmeBankAccountNotSentError &&
          ((error.cause instanceof PagarmeRejectedError &&
            PLATFORM_REJECTIONS.has(error.cause.status)) ||
            error.cause instanceof TypeError)
            ? error.cause
            : null;
        if (platformCause) {
          const status =
            platformCause instanceof PagarmeRejectedError
              ? platformCause.status
              : null;
          emit({
            level: "error",
            event: "receiving.bank_account_change.failed",
            siteId: actor.siteId,
            result: "platform_error",
            ...(status === null
              ? { errorCode: errorCode(platformCause) }
              : { status }),
          });
          await audit({
            ...attempt,
            outcome: "PLATFORM_ERROR",
            ...(status === null
              ? { errorCode: errorCode(platformCause) }
              : { providerStatus: status }),
          });
          throw new ReceivingBankAccountChangeError(
            502,
            "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
          );
        }
        if (!dispatched || error instanceof PagarmeBankAccountNotSentError) {
          emit({
            level: "warn",
            event: "receiving.bank_account_change.failed",
            siteId: actor.siteId,
            result: "unavailable",
            errorCode: errorCode(
              error instanceof PagarmeBankAccountNotSentError
                ? error.cause
                : error,
            ),
          });
          await audit({
            ...attempt,
            outcome: "UNAVAILABLE",
            errorCode: "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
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
            await audit({
              ...attempt,
              outcome: "REJECTED",
              providerStatus: error.status,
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
            await audit({
              ...attempt,
              outcome: "PLATFORM_ERROR",
              providerStatus: error.status,
            });
            throw new ReceivingBankAccountChangeError(
              502,
              "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
            );
          }
        }
        // 409, 429, 5xx, timeout, network, an unreadable answer or a failed
        // local write after Pagar.me answered: the change may have applied.
        // It is confirmed by reading the recipient, never by sending again.
        emit({
          level: "warn",
          event: "receiving.bank_account_change.failed",
          siteId: actor.siteId,
          result: "unknown",
          errorCode: errorCode(error),
          ...((error instanceof PagarmeUnknownOutcomeError ||
            error instanceof PagarmeRejectedError) &&
          error.status !== null
            ? { status: error.status }
            : {}),
        });
        return confirm(actor, account);
      }
      await refresh(actor.siteId);
      profile = await readProfile(state);
      return { outcome: "CHANGED", bankAccount: view(state, actor, profile) };
    },
  });
}
export type ReceivingBankAccountChangeService = ReturnType<
  typeof createReceivingBankAccountChangeService
>;
