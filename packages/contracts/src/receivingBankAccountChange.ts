import { z } from "zod";
import {
  financialReauthenticationResponseSchema,
  withdrawalPreviewSchema,
} from "./internalGifts";
import {
  receivingProviderRejectionSchema,
  receivingSetupAccountSchema,
} from "./receivingSetupContracts";

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);

/**
 * The payout bank account the holder may change after the recipient exists.
 * Same bounds as the registration (receivingSetupAccountSchema). The holder
 * name, holder type and holder document are never sent: Pagar.me requires
 * the new account under the recipient's own CPF/CNPJ, so the server copies
 * them from the recipient it reads.
 */
export const receivingBankAccountChangeAccountSchema =
  receivingSetupAccountSchema.shape.bankAccount.omit({ holderName: true });
export type ReceivingBankAccountChangeAccount = z.infer<
  typeof receivingBankAccountChangeAccountSchema
>;

/** POST /v1/sites/:siteId/receiving/bank-account */
export const receivingBankAccountChangeInputSchema = z
  .object({
    bankAccount: receivingBankAccountChangeAccountSchema,
    /** A fresh `CONFIGURE_RECEIVING` password proof of the holder. */
    reauthenticationToken:
      financialReauthenticationResponseSchema.shape.reauthenticationToken,
    /** The holder confirmed the account is under the recipient's CPF/CNPJ. */
    confirmSameHolderDocument: z.literal(true),
  })
  .strict();
export type ReceivingBankAccountChangeInput = z.infer<
  typeof receivingBankAccountChangeInputSchema
>;

/**
 * Why a change cannot start now. `WITHDRAWAL_IN_FLIGHT`: a withdrawal is
 * open, processing, unresolved or still holds balance; Pagar.me does not
 * document what a bank change does to it, so the change waits.
 */
export const receivingBankAccountChangeBlocks = [
  "WITHDRAWAL_IN_FLIGHT",
] as const;
export type ReceivingBankAccountChangeBlock =
  (typeof receivingBankAccountChangeBlocks)[number];

/** The current payout destination, masked; never the full account number. */
export const receivingBankAccountViewSchema = z
  .object({
    siteId: identifier,
    mode: z.enum(["sandbox", "live"]),
    /** `Conta **** 1234`; null before a destination exists. */
    maskedAccount: withdrawalPreviewSchema.shape.maskedDestination.nullable(),
    destinationVersion: z.number().int().positive().nullable(),
    bankState: z.enum(["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]),
    /** Only the receiving holder may change the account. */
    isHolder: z.boolean(),
    changeBlock: z.enum(receivingBankAccountChangeBlocks).nullable(),
  })
  .strict();
export type ReceivingBankAccountView = z.infer<
  typeof receivingBankAccountViewSchema
>;
export const receivingBankAccountResponseSchema = z
  .object({ bankAccount: receivingBankAccountViewSchema })
  .strict();

/**
 * - `CHANGED`: Pagar.me accepted it and the new destination version is current;
 * - `CONFIRMING`: the outcome is not known yet (timeout, provider error or a
 *   failed local write); it is confirmed by reading the recipient again, never
 *   by sending the change twice.
 */
export const receivingBankAccountChangeResultSchema = z.discriminatedUnion(
  "outcome",
  [
    z
      .object({
        outcome: z.literal("CHANGED"),
        bankAccount: receivingBankAccountViewSchema,
      })
      .strict(),
    z.object({ outcome: z.literal("CONFIRMING") }).strict(),
  ],
);
export type ReceivingBankAccountChangeResult = z.infer<
  typeof receivingBankAccountChangeResultSchema
>;

/** Problem codes of the bank account change, with their HTTP status. */
export const receivingBankAccountChangeProblemStatuses = {
  /** 409: a withdrawal is in flight. */
  BANK_ACCOUNT_CHANGE_BLOCKED: 409,
  /** 422: Pagar.me refused the account (400/412/422); carries `provider`. */
  BANK_ACCOUNT_CHANGE_REJECTED: 422,
  /** 502: Pagar.me refused the platform itself (401/403/404); only support fixes it. */
  BANK_ACCOUNT_CHANGE_PLATFORM_ERROR: 502,
  /** 403: only the receiving holder changes the account. */
  RECIPIENT_REQUIRED: 403,
  /** 409: no Pagar.me recipient exists for this site yet. */
  RECEIVING_ACCOUNT_REQUIRED: 409,
} as const;
export type ReceivingBankAccountChangeProblemCode =
  keyof typeof receivingBankAccountChangeProblemStatuses;

/** `provider` of a BANK_ACCOUNT_CHANGE_REJECTED problem: no submitted values. */
export const receivingBankAccountChangeRejectionSchema =
  receivingProviderRejectionSchema;
