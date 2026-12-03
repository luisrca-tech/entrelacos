import { z } from "zod";
import { checkBankAccount } from "./bankAccountRules";
import { financialReauthenticationResponseSchema } from "./internalGifts";
import { receivingHolderNameSchema } from "./receivingHolderName";

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
const text = (maximum: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maximum)
    .refine(
      (value) =>
        ![...value].some(
          (character) =>
            character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
        ),
    );
/**
 * v2 adds the holder's own identity declaration: on a Pagar.me pass-through
 * account ("Conta de Passagem") recipients go through no provider identity
 * check, so the marketplace checks CPF, age and bank ownership itself.
 */
export const receivingSetupConsentVersion = "pagarme-receiving-v2";
/**
 * The Pagar.me consent accepted before the identity declaration. A recipient
 * already created under it keeps operating (status, readiness, withdrawals);
 * any new registration requires the current version.
 */
export const receivingSetupPreviousPagarmeConsentVersion =
  "pagarme-receiving-v1";
export const receivingSetupDisclosure = {
  id: "entrelacos-pagarme-receiving",
  version: receivingSetupConsentVersion,
  text: "Declaro que sou o titular do CPF informado e da conta bancária cadastrada, que tenho 18 anos ou mais e que os dados deste formulário são verdadeiros. O recebedor será cadastrado na Pagar.me em meu nome, com a minha conta bancária, e autorizo o envio destes dados à Pagar.me para esse cadastro. Esta confirmação não libera pagamentos ou saques. Em teste, as operações não movimentam dinheiro real.",
} as const;
/** Whether a stored consent still covers a recipient that already exists. */
export function receivingConsentCoversCreatedRecipient(
  version: string | null | undefined,
): boolean {
  return (
    version === receivingSetupConsentVersion ||
    version === receivingSetupPreviousPagarmeConsentVersion
  );
}
const digits = (pattern: RegExp) => z.string().regex(pattern);

/** CPF check digits (punctuation ignored); repeated digits are invalid. */
export function isValidCpf(value: string): boolean {
  const cpf = value.replace(/[^0-9]/g, "");
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  for (const length of [9, 10]) {
    let sum = 0;
    for (let index = 0; index < length; index++)
      sum += Number(cpf[index]) * (length + 1 - index);
    if (((sum * 10) % 11) % 10 !== Number(cpf[length])) return false;
  }
  return true;
}

/** Whole years between a YYYY-MM-DD birth date and `today` (UTC). */
function ageInYears(birthDate: string, today: Date): number {
  const [year, month, day] = birthDate.split("-").map(Number);
  let age = today.getUTCFullYear() - year;
  const beforeBirthday =
    today.getUTCMonth() + 1 < month ||
    (today.getUTCMonth() + 1 === month && today.getUTCDate() < day);
  if (beforeBirthday) age--;
  return age;
}
/** Pagar.me only registers adult individual recipients. */
const minimumRecipientAge = 18;
/**
 * The payout account fields, before the per-bank rules (bankAccountRules):
 * shared by the registration and the bank account change.
 */
export const receivingBankAccountShape = {
  bank: digits(/^\d{3}$/),
  branchNumber: digits(/^\d{1,4}$/),
  branchCheckDigit: digits(/^\d$/).optional(),
  accountNumber: digits(/^\d{1,13}$/),
  accountCheckDigit: digits(/^[0-9Xx]{1,2}$/),
  type: z.enum(["checking", "savings"]),
};
/**
 * Adds the blocking per-bank issues (`message` is the rule code). A digit
 * that only needs the holder's confirmation is checked by the request schema,
 * which carries `confirmBankCheckDigit`.
 */
export function refineBankAccountRules(
  value: Parameters<typeof checkBankAccount>[0],
  context: z.RefinementCtx,
): void {
  for (const issue of checkBankAccount(value))
    if (issue.level === "error")
      context.addIssue({
        code: "custom",
        path: [issue.field],
        message: issue.code,
      });
}
/** Whether the account digit still needs the holder's confirmation. */
export function bankCheckDigitNeedsConfirmation(
  value: Parameters<typeof checkBankAccount>[0],
): boolean {
  return checkBankAccount(value).some((issue) => issue.level === "confirm");
}
/** Request flag: the holder checked a digit Nubank's rule could not confirm. */
export const confirmBankCheckDigitSchema = z.literal(true).optional();

/**
 * Pagar.me v5 POST /recipients limits for an individual recipient
 * (https://docs.pagar.me/reference/criar-recebedor-1, checked 2026-11-21):
 * - zip_code: "deve conter uma numeração de 8 dígitos";
 * - account_number: "Máximo 13 caracteres numéricos";
 * - monthly_income: integer, int32 (so at most 2_147_483_647);
 * - type: checking | savings; holder_document equals the recipient CPF;
 * - holder_name: 30, from Pagar.me's 422 (see receivingHolderName.ts).
 * The docs give no number for name, email, phone ddd/number, street,
 * street_number, complementary, neighborhood, city, state, reference_point,
 * professional_occupation, birthdate/minimum age, bank, branch_number or
 * the check digits: those keep the bounds below, chosen here ("sem fonte").
 */
export function createReceivingSetupAccountSchema(
  today: () => Date = () => new Date(),
) {
  return z
    .object({
      name: text(128),
      email: z.email().max(254),
      cpf: digits(/^\d{11}$/).refine(isValidCpf),
      mobilePhone: digits(/^\d{10,11}$/),
      birthDate: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .refine(
          (value) =>
            Number.isFinite(Date.parse(value)) &&
            new Date(value).toISOString().slice(0, 10) === value &&
            ageInYears(value, today()) >= minimumRecipientAge &&
            ageInYears(value, today()) <= 120,
        ),
      monthlyIncomeCents: z.number().int().nonnegative().max(2_147_483_647),
      professionalOccupation: text(128),
      address: z
        .object({
          street: text(256),
          streetNumber: text(32),
          complement: text(128).optional(),
          neighborhood: text(128),
          city: text(128),
          state: digits(/^[A-Z]{2}$/),
          zipCode: digits(/^\d{8}$/),
          referencePoint: text(256).optional(),
        })
        .strict(),
      bankAccount: z
        .object({
          ...receivingBankAccountShape,
          /** As printed by the bank; register_information.name keeps 128. */
          holderName: receivingHolderNameSchema,
          // No holder document: it is always the recipient CPF (strict).
        })
        .strict()
        .superRefine(refineBankAccountRules),
    })
    .strict();
}
export const receivingSetupAccountSchema = createReceivingSetupAccountSchema();
/**
 * `today` is the reference date for the minimum age, injectable so the 18th
 * birthday is tested deterministically.
 */
export function createReceivingSetupInputSchema(
  today: () => Date = () => new Date(),
) {
  return z
    .object({
      policyVersion: identifier,
      consentVersion: z.literal(receivingSetupConsentVersion),
      confirmHolder: z.literal(true),
      consentToProvider: z.literal(true),
      /** The holder declares owning the CPF and bank account, being 18+ and truthful data. */
      declareHolderIdentity: z.literal(true),
      account: createReceivingSetupAccountSchema(today),
      confirmBankCheckDigit: confirmBankCheckDigitSchema,
    })
    .strict()
    .superRefine((value, context) => {
      if (
        !value.confirmBankCheckDigit &&
        bankCheckDigitNeedsConfirmation(value.account.bankAccount)
      )
        context.addIssue({
          code: "custom",
          path: ["account", "bankAccount", "accountCheckDigit"],
          message: "ACCOUNT_CHECK_DIGIT_UNCONFIRMED",
        });
    });
}
export const receivingSetupInputSchema = createReceivingSetupInputSchema();
/**
 * The platform owner sends only the choice; a site administrator also sends a
 * CONFIGURE_RECEIVING password proof, which the API requires for that role.
 */
export const receivingSetupHolderInputSchema = z
  .object({
    holderUserId: identifier,
    reauthenticationToken:
      financialReauthenticationResponseSchema.shape.reauthenticationToken.optional(),
  })
  .strict();
export const pagarmeRecipientStatuses = [
  "registration",
  "affiliation",
  "active",
  "refused",
  "suspended",
  "blocked",
  "inactive",
] as const;
/**
 * Pagar.me `kyc_details.status` of a recipient. On a pass-through account
 * the provider runs no identity check of its own, so any request for
 * documents (`partially_denied`) is unexpected and handled with support.
 * Undocumented values are reported as `unknown`.
 */
export const pagarmeKycStatuses = [
  "pending",
  "partially_denied",
  "approved",
  "denied",
  "unknown",
] as const;
export type PagarmeKycStatus = (typeof pagarmeKycStatuses)[number];
/** Pagar.me `kyc_details.status_reason`; undocumented values are `unknown`. */
export const pagarmeKycStatusReasons = [
  "in_analysis",
  "answered_waiting_analysis",
  "waiting_manual_risk_analysis",
  "additional_documents_required",
  "fully_denied",
  "unknown",
] as const;
export type PagarmeKycStatusReason = (typeof pagarmeKycStatusReasons)[number];
export const receivingProviderAccountStates = [
  "UNVERIFIED",
  "ONBOARDING",
  "UNDER_REVIEW",
  "APPROVED",
  "BLOCKED",
  "SUSPENDED",
] as const;
export const receivingSetupContextSchema = z
  .object({
    siteId: identifier,
    mode: z.enum(["sandbox", "live"]),
    policyVersion: identifier,
    holder: z
      .object({ userId: identifier, name: z.string().min(1).max(256) })
      .strict()
      .nullable(),
    holderCandidates: z
      .array(
        z
          .object({
            userId: identifier,
            name: z.string().min(1).max(256),
            email: z.email(),
          })
          .strict(),
      )
      .optional(),
    isHolder: z.boolean(),
    consentRecorded: z.boolean(),
    disclosure: z
      .object({
        id: z.literal(receivingSetupDisclosure.id),
        version: z.literal(receivingSetupConsentVersion),
        text: z.literal(receivingSetupDisclosure.text),
      })
      .strict(),
    accountState: z.enum(["NOT_CREATED", "PENDING", "UNKNOWN", "CREATED"]),
    providerStatus: z
      .object({
        // Unknown provider statuses are reported as null and stay UNVERIFIED.
        recipientStatus: z.enum(pagarmeRecipientStatuses).nullable(),
        // Null while Pagar.me reports no KYC details; optional so responses
        // from an API without them still parse.
        kycStatus: z.enum(pagarmeKycStatuses).nullable().optional(),
        kycStatusReason: z.enum(pagarmeKycStatusReasons).nullable().optional(),
        accountState: z.enum(receivingProviderAccountStates),
        receivingEnabled: z.boolean(),
        observedAt: z.iso.datetime(),
      })
      .strict()
      .nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      (!value.holder && (value.isHolder || value.consentRecorded)) ||
      (value.providerStatus !== null && value.accountState !== "CREATED")
    )
      context.addIssue({
        code: "custom",
        message: "Inconsistent receiving setup context",
      });
  });
export const receivingSetupResponseSchema = z
  .object({ setup: receivingSetupContextSchema })
  .strict();
export const receivingSetupResultSchema = z
  .object({ state: z.enum(["STORED", "UNKNOWN", "UNAVAILABLE"]) })
  .strict();
/** The holder confirms "Verificar situação"; it carries no recipient data. */
export const receivingSetupReconcileInputSchema = z
  .object({ confirmReconcile: z.literal(true) })
  .strict();
/**
 * Why an uncertain dispatch stays UNKNOWN after a verification:
 * - `WINDOW_NOT_ELAPSED`: too soon after the dispatch to prove absence;
 * - `PROVIDER_UNREACHABLE`: Pagar.me could not be read completely;
 * - `STATE_CHANGED`: another verification or submit changed the dispatch;
 * - `DISPATCH_IN_PROGRESS`: a submit is still dispatching;
 * - `UNAVAILABLE`: anything else; nothing was created or released.
 */
export const receivingSetupReconcileReasons = [
  "WINDOW_NOT_ELAPSED",
  "PROVIDER_UNREACHABLE",
  "STATE_CHANGED",
  "DISPATCH_IN_PROGRESS",
  "UNAVAILABLE",
] as const;
export type ReceivingSetupReconcileReason =
  (typeof receivingSetupReconcileReasons)[number];
/**
 * What a verification of an uncertain dispatch found. It only reads
 * Pagar.me and never creates a recipient:
 * - `RELEASED`: Pagar.me never received it; the holder may submit again;
 * - `STORED`: the recipient Pagar.me holds is bound to the account;
 * - `UNKNOWN`: still uncertain, for the given reason.
 */
export const receivingSetupReconcileResultSchema = z.discriminatedUnion(
  "outcome",
  [
    z.object({ outcome: z.literal("RELEASED") }).strict(),
    z.object({ outcome: z.literal("STORED") }).strict(),
    z
      .object({
        outcome: z.literal("UNKNOWN"),
        reason: z.enum(receivingSetupReconcileReasons),
      })
      .strict(),
  ],
);
export type ReceivingSetupReconcileResult = z.infer<
  typeof receivingSetupReconcileResultSchema
>;
/**
 * Why Pagar.me definitively refused the recipient (problem
 * `RECEIVING_PROVIDER_REJECTED`): field paths and messages without the
 * submitted values, so the holder can correct the form and resend.
 */
export const receivingProviderRejectionSchema = z
  .object({
    message: z.string().max(300).nullable(),
    fields: z
      .array(
        z
          .object({
            field: z.string().min(1).max(96),
            messages: z.array(z.string().max(240)).max(3),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();
export type ReceivingProviderRejection = z.infer<
  typeof receivingProviderRejectionSchema
>;
export type ReceivingSetupContext = z.infer<typeof receivingSetupContextSchema>;
export type ReceivingSetupInput = z.infer<typeof receivingSetupInputSchema>;

export const receivingIncomingVerificationInputSchema = z
  .object({ confirmIncomingAccount: z.literal(true) })
  .strict();
