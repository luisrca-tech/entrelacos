import { z } from "zod";
import {
  financialReauthenticationResponseSchema,
  withdrawalPreviewSchema,
} from "./internalGifts";
import {
  bankCheckDigitNeedsConfirmation,
  confirmBankCheckDigitSchema,
  receivingBankAccountShape,
  receivingProviderRejectionSchema,
  refineBankAccountRules,
} from "./receivingSetupContracts";

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);

/**
 * The payout bank account the holder may change after the recipient exists.
 * Same bounds as the registration (receivingSetupAccountSchema). The holder
 * name, holder type and holder document are never sent: Pagar.me requires
 * the new account under the recipient's own CPF/CNPJ, so the server copies
 * them from the recipient it reads.
 */
export const receivingBankAccountChangeAccountSchema = z
  .object(receivingBankAccountShape)
  .strict()
  .superRefine(refineBankAccountRules);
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
    confirmBankCheckDigit: confirmBankCheckDigitSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      !value.confirmBankCheckDigit &&
      bankCheckDigitNeedsConfirmation(value.bankAccount)
    )
      context.addIssue({
        code: "custom",
        path: ["bankAccount", "accountCheckDigit"],
        message: "ACCOUNT_CHECK_DIGIT_UNCONFIRMED",
      });
  });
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

const displayText = (maximum: number) =>
  z
    .string()
    .min(1)
    .max(maximum)
    .refine(
      (value) =>
        value === value.trim() &&
        ![...value].some(
          (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        ),
    );

/**
 * The current payout destination, masked by the API: never the full account
 * number, CPF or phone.
 */
export const receivingBankAccountViewSchema = z
  .object({
    siteId: identifier,
    mode: z.enum(["sandbox", "live"]),
    /** `Conta **** 1234`, the stored destination mask; null before one exists. */
    maskedAccount: withdrawalPreviewSchema.shape.maskedDestination.nullable(),
    destinationVersion: z.number().int().positive().nullable(),
    bankState: z.enum(["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]),
    /** Only the receiving holder may change the account. */
    isHolder: z.boolean(),
    /** Who may change it, for everyone else. */
    holderName: displayText(256).nullable(),
    changeBlock: z.enum(receivingBankAccountChangeBlocks).nullable(),
    /** The default account Pagar.me holds; null when it could not be read. */
    account: z
      .object({
        bankCode: z.string().regex(/^\d{3}$/),
        /** `1234` or `1234-5`. */
        branch: z.string().regex(/^\d{1,5}(?:-[0-9X])?$/),
        /** `•••• 45-6`: the last 2 digits and the check digit. */
        maskedNumber: z.string().regex(/^•••• \d{2}-[0-9X]{1,2}$/),
        type: z.enum(["checking", "savings"]).nullable(),
        holderName: displayText(128).nullable(),
      })
      .strict()
      .nullable(),
    /** Registration data, read only and masked; null when unreadable. */
    recipient: z
      .object({
        name: displayText(128).nullable(),
        /** `***.456.789-**` */
        maskedDocument: z
          .string()
          .regex(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/)
          .nullable(),
        email: z.string().max(257).nullable(),
        /** `(21) *****-7568` */
        maskedPhone: z
          .string()
          .regex(/^\(\d{2}\) \*{4,5}-\d{4}$/)
          .nullable(),
        city: displayText(128).nullable(),
        state: z
          .string()
          .regex(/^[A-Z]{2}$/)
          .nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type ReceivingBankAccountView = z.infer<
  typeof receivingBankAccountViewSchema
>;

/**
 * GET /v1/sites/:siteId/withdrawals/destination, for the receiving holder
 * only: the current payout account in full, so every digit is checked before
 * the first withdrawal to it. Pagar.me does not validate the account before a
 * TED; the receiving bank refuses a wrong one later and the TED fee is lost.
 */
export const withdrawalDestinationSchema = z
  .object({
    siteId: identifier,
    mode: z.enum(["sandbox", "live"]),
    destinationVersion: z.number().int().min(1).max(2147483647),
    /** No withdrawal to this account version has completed yet. */
    confirmationRequired: z.boolean(),
    /** The account Pagar.me holds for this version; null when unreadable. */
    account: z
      .object({
        bankCode: z.string().regex(/^\d{3}$/),
        branchNumber: z.string().regex(/^\d{1,5}$/),
        branchCheckDigit: z
          .string()
          .regex(/^[0-9X]$/)
          .nullable(),
        accountNumber: z.string().regex(/^\d{1,20}$/),
        accountCheckDigit: z.string().regex(/^[0-9X]{1,2}$/),
        type: z.enum(["checking", "savings"]).nullable(),
        holderName: displayText(128).nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type WithdrawalDestination = z.infer<typeof withdrawalDestinationSchema>;
export const withdrawalDestinationResponseSchema = z
  .object({ destination: withdrawalDestinationSchema })
  .strict();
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
