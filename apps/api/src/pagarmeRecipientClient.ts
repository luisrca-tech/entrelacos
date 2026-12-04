import {
  PAGARME_WITHDRAWAL_FEE_CENTS,
  type PagarmeKycStatus,
  type PagarmeKycStatusReason,
  pagarmeKycStatuses,
  pagarmeKycStatusReasons,
  RECEIVING_HOLDER_NAME_MAX_LENGTH,
} from "@entrelacos/contracts";
import { logObservabilityEvent } from "./observability";
import {
  createPagarmeHttpClient,
  type PagarmeHttpClient,
  type PagarmeHttpClientOptions,
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import {
  pagarmeLegacyWithdrawalIdPattern,
  pagarmeRecipientIdPattern,
  pagarmeTransferIdPattern,
} from "./pagarmeIds";

export const pagarmeRecipientStatuses = [
  "registration",
  "affiliation",
  "active",
  "refused",
  "suspended",
  "blocked",
  "inactive",
] as const;
export type PagarmeRecipientStatus = (typeof pagarmeRecipientStatuses)[number];

/**
 * Transfer statuses (https://docs.pagar.me/reference/objeto-transfer%C3%AAncia.md)
 * plus the deprecated withdrawal ones, kept so recorded observations stay
 * readable.
 */
export const pagarmeWithdrawalStatuses = [
  "pending_transfer",
  "created",
  "pending",
  "processing",
  "transferred",
  "failed",
  "canceled",
] as const;
export type PagarmeWithdrawalStatus =
  (typeof pagarmeWithdrawalStatuses)[number];

export interface PagarmeRecipientInput {
  readonly name: string;
  readonly email: string;
  /** 11 digits; also the bank account holder document. */
  readonly cpf: string;
  /** DDD + number, 10 or 11 digits. */
  readonly mobilePhone: string;
  /** YYYY-MM-DD */
  readonly birthDate: string;
  readonly monthlyIncomeCents: number;
  readonly professionalOccupation: string;
  readonly address: {
    readonly street: string;
    readonly streetNumber: string;
    readonly complement?: string;
    readonly neighborhood: string;
    readonly city: string;
    readonly state: string;
    readonly zipCode: string;
    readonly referencePoint?: string;
  };
  readonly bankAccount: {
    readonly bank: string;
    readonly branchNumber: string;
    readonly branchCheckDigit?: string;
    readonly accountNumber: string;
    readonly accountCheckDigit: string;
    /** `default_bank_account.holder_name`, at most 29 characters. */
    readonly holderName: string;
    readonly type: "checking" | "savings";
  };
}

export interface PagarmeRecipient {
  readonly id: string;
  readonly code: string | null;
  /** Raw provider status; unknown values are kept for the mapping to reject. */
  readonly status: string;
  /** Recipient CPF/CNPJ digits, compared with the bank account holder. */
  readonly document?: string | null;
  /** Identity check (`kyc_details`): enum values only, no personal data. */
  readonly kyc: PagarmeRecipientKyc;
  readonly bankAccount: {
    readonly id: string;
    readonly holderDocument: string;
    /** Matches the withdrawal preview mask: `Conta **** 1234`. */
    readonly maskedAccount: string;
  } | null;
  /**
   * `automatic_anticipation_settings`; null when Pagar.me sent none. A field
   * that cannot be read is null, so a check sees a divergence instead of the
   * recipient read failing.
   */
  readonly automaticAnticipation?: PagarmeAutomaticAnticipation | null;
}

export interface PagarmeAutomaticAnticipation {
  readonly enabled: boolean | null;
  readonly type: string | null;
  /** Days; Pagar.me may send it as a numeric string. */
  readonly delay: number | null;
  readonly volumePercentage: number | null;
}

/** A created recipient, and whether the anticipation PATCH that follows applied. */
export type PagarmeCreatedRecipient = PagarmeRecipient & {
  readonly anticipationApplied: boolean;
};

export interface PagarmeRecipientKyc {
  /** Null when Pagar.me sent no `kyc_details`. */
  readonly status: PagarmeKycStatus | null;
  readonly statusReason: PagarmeKycStatusReason | null;
}

export interface PagarmeRecipientBalance {
  readonly availableCents: number;
  readonly waitingFundsCents: number;
}

export interface PagarmeWithdrawal {
  readonly id: string;
  readonly amountCents: number;
  readonly status: string;
  readonly updatedAt: string;
  /**
   * The destination bank's answer (`bank_response`), as bounded plain text.
   * Absent when Pagar.me sent none. Only classified, never shown to couples.
   */
  readonly bankResponse?: string;
  /**
   * The transfer fee Pagar.me charged (`fee`). Absent when missing or not a
   * nonnegative integer. On a failed transfer Pagar.me keeps it.
   */
  readonly feeCents?: number;
}

/** Longest `bank_response` kept, in characters; the rest is cut off. */
export const PAGARME_BANK_RESPONSE_MAX_LENGTH = 240;

/**
 * Pagar.me free text (`bank_response`, a refusal message), reduced to one
 * line of plain text that jsonb accepts: lone surrogates and invisible format
 * characters are dropped, control and line separators become spaces,
 * whitespace collapses and the text is cut at the limit by code point.
 * Anything but a non-blank string is dropped, so an unexpected shape never
 * refuses the transfer itself.
 */
export function readPagarmeProviderText(
  value: unknown,
  limit = PAGARME_BANK_RESPONSE_MAX_LENGTH,
): string | undefined {
  if (typeof value !== "string") return undefined;
  // Characters are dropped before NFC so the result is stable: reading it
  // again gives the same text, which the custody capture requires.
  const plain = value
    .replace(/[\p{Cs}\p{Cf}]/gu, "")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return undefined;
  return [...plain].slice(0, limit).join("").trim();
}

export interface PagarmePayable {
  readonly id: string;
  readonly recipientId: string | null;
  /** `credit` for a sale payable; null when Pagar.me sent no type. */
  readonly type: string | null;
  readonly status: string;
  readonly amountCents: number;
  readonly feeCents: number;
  readonly anticipationFeeCents: number;
  readonly installment: number | null;
  readonly chargeId: string | null;
  readonly paymentDate: string | null;
}

export interface PagarmeRecipientClient {
  /**
   * `attempt` counts the dispatches of one account creation. The first keeps
   * the `recipient:<code>` idempotency key; a later one, made only after a
   * recorded definitive refusal or a confirmed absence, uses
   * `recipient:<code>:<attempt>` so a cached refusal is not replayed.
   *
   * Every successful create is followed by `applyAutomaticAnticipation`; its
   * failure never fails the create.
   */
  createRecipient(
    code: string,
    input: PagarmeRecipientInput,
    attempt?: number,
  ): Promise<PagarmeCreatedRecipient>;
  getRecipient(recipientId: string): Promise<PagarmeRecipient>;
  /**
   * Reads every recipient (GET only) and returns the one created with this
   * code, or null once every page proved it absent. Any doubt throws.
   */
  findRecipientByCode(code: string): Promise<PagarmeRecipient | null>;
  /**
   * PATCH /recipients/{id}/automatic-anticipation-settings with the D+1
   * setting. Never throws: a refusal, unknown outcome or invalid input emits
   * `pagarme_recipient_anticipation_not_applied` and answers false.
   */
  applyAutomaticAnticipation(
    recipientId: string,
    recipientCode: string,
  ): Promise<boolean>;
  getBalance(recipientId: string): Promise<PagarmeRecipientBalance>;
  createWithdrawal(
    recipientId: string,
    transferCents: number,
    idempotencyKey: string,
  ): Promise<PagarmeWithdrawal>;
  getWithdrawal(
    recipientId: string,
    withdrawalId: string,
  ): Promise<PagarmeWithdrawal>;
  /** GET /transfers?recipient_id=, created since an instant: recovers a lost POST response. */
  listWithdrawals(
    recipientId: string,
    createdSince: string,
  ): Promise<PagarmeWithdrawal[]>;
  /**
   * One page (`size=100`) of the recipient's payables, optionally of one
   * charge. A page with a forward cursor is refused: one charge never has
   * that many payables. Only this recipient's credit payables (or untyped
   * ones) are returned.
   */
  listPayables(
    recipientId: string,
    filter?: { chargeId?: string },
  ): Promise<PagarmePayable[]>;
}

export type ReceivingProviderAccountState =
  | "UNVERIFIED"
  | "ONBOARDING"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "BLOCKED"
  | "SUSPENDED";

const statusMapping: Record<
  PagarmeRecipientStatus,
  ReceivingProviderAccountState
> = {
  registration: "ONBOARDING",
  affiliation: "UNDER_REVIEW",
  active: "APPROVED",
  refused: "BLOCKED",
  suspended: "SUSPENDED",
  blocked: "BLOCKED",
  inactive: "SUSPENDED",
};

/** Only an `active` recipient may receive split payments or withdraw. */
export function mapPagarmeRecipientStatus(status: string): {
  providerAccountState: ReceivingProviderAccountState;
  receivingCapability: boolean;
  withdrawalCapability: boolean;
} {
  const providerAccountState = Object.hasOwn(statusMapping, status)
    ? statusMapping[status as PagarmeRecipientStatus]
    : "UNVERIFIED";
  const capable = providerAccountState === "APPROVED";
  return {
    providerAccountState,
    receivingCapability: capable,
    withdrawalCapability: capable,
  };
}

/**
 * Pagar.me charges the withdrawal fee on top of `amount`, so the transfer
 * leaving the balance for a gross debit G is G - fee. [To confirm in sandbox]
 */
export function pagarmeWithdrawalTransferCents(grossCents: number): number {
  if (
    !Number.isSafeInteger(grossCents) ||
    grossCents <= PAGARME_WITHDRAWAL_FEE_CENTS
  )
    throw new RangeError("Withdrawal amount must exceed the withdrawal fee");
  return grossCents - PAGARME_WITHDRAWAL_FEE_CENTS;
}

function invalid(): never {
  throw new TypeError("Pagar.me recipient data is invalid");
}

const providerId = (prefixes: readonly string[]) => (value: unknown) => {
  if (
    typeof value !== "string" ||
    !new RegExp(`^(?:${prefixes.join("|")})_[A-Za-z0-9]{1,128}$`).test(value)
  )
    return invalid();
  return value;
};
export function readPagarmeRecipientId(value: unknown): string {
  if (typeof value !== "string" || !pagarmeRecipientIdPattern.test(value))
    return invalid();
  return value;
}
/** Transfer ids are integers on the wire; they are kept as decimal strings. */
function withdrawalId(value: unknown): string {
  const id =
    typeof value === "number" && Number.isSafeInteger(value) && value > 0
      ? String(value)
      : value;
  if (typeof id !== "string" || !pagarmeTransferIdPattern.test(id))
    return invalid();
  return id;
}
const bankAccountId = providerId(["ba", "bank"]);

function code(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
  )
    return invalid();
  return value;
}

function text(value: unknown, limit: number): string {
  if (typeof value !== "string") return invalid();
  const normalized = value.normalize("NFC").trim();
  if (
    !normalized ||
    normalized.length > limit ||
    [...normalized].some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    )
  )
    return invalid();
  return normalized;
}

function digits(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) return invalid();
  return value;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return invalid();
  return value as Record<string, unknown>;
}

function cents(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) return invalid();
  return value as number;
}

function instant(value: unknown): string {
  if (typeof value !== "string") return invalid();
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return invalid();
  return new Date(parsed).toISOString();
}

function birthDate(value: unknown): string {
  const date = digits(value, /^\d{4}-\d{2}-\d{2}$/);
  if (new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)
    return invalid();
  return date;
}

function maskAccount(number: string, digit: string): string {
  return `Conta **** ${`${number}${digit}`.slice(-4).padStart(4, "0")}`;
}

function kycValue<T extends string>(
  values: readonly T[],
  value: unknown,
): T | "unknown" | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" &&
    (values as readonly string[]).includes(value)
    ? (value as T)
    : "unknown";
}

/**
 * Reads `kyc_details` without ever failing the recipient read: only the
 * documented enum values survive, anything else becomes `unknown`.
 */
function readKyc(value: unknown): PagarmeRecipientKyc {
  if (value === null || value === undefined)
    return Object.freeze({ status: null, statusReason: null });
  if (typeof value !== "object" || Array.isArray(value))
    return Object.freeze({ status: "unknown", statusReason: null });
  const raw = value as Record<string, unknown>;
  return Object.freeze({
    status: kycValue(pagarmeKycStatuses, raw.status),
    statusReason: kycValue(pagarmeKycStatusReasons, raw.status_reason),
  });
}

function optionalNumber(value: unknown): number | null {
  const parsed =
    typeof value === "string" && /^\d{1,6}$/.test(value)
      ? Number(value)
      : value;
  return Number.isSafeInteger(parsed) && (parsed as number) >= 0
    ? (parsed as number)
    : null;
}

/** Reads `automatic_anticipation_settings` without ever failing the read. */
function readAutomaticAnticipation(
  value: unknown,
): PagarmeAutomaticAnticipation | null {
  if (value === null || value === undefined) return null;
  const raw =
    typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return Object.freeze({
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : null,
    type:
      typeof raw.type === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(raw.type)
        ? raw.type
        : null,
    delay: optionalNumber(raw.delay),
    volumePercentage: optionalNumber(raw.volume_percentage),
  });
}

function readRecipient(value: unknown): PagarmeRecipient {
  const raw = record(value);
  const status = text(raw.status, 64);
  const bank =
    raw.default_bank_account === null || raw.default_bank_account === undefined
      ? null
      : record(raw.default_bank_account);
  return Object.freeze({
    // Recipients created after the 2026-07-14 API change may only carry a
    // `pp_` payment profile id.
    id: readPagarmeRecipientId(raw.id ?? raw.payment_profile_id),
    code: raw.code === null || raw.code === undefined ? null : code(raw.code),
    status,
    kyc: readKyc(raw.kyc_details),
    document:
      raw.document === null || raw.document === undefined
        ? null
        : digits(raw.document, /^\d{11,14}$/),
    bankAccount: bank
      ? Object.freeze({
          id: bankAccountId(bank.id),
          holderDocument: digits(bank.holder_document, /^\d{11,14}$/),
          maskedAccount: maskAccount(
            digits(bank.account_number, /^\d{1,20}$/),
            digits(bank.account_check_digit ?? "", /^[0-9Xx]{0,2}$/),
          ),
        })
      : null,
    automaticAnticipation: readAutomaticAnticipation(
      raw.automatic_anticipation_settings,
    ),
  });
}

/**
 * Every id one recipient answers to: the core `rp_`/`re_` id, the `pp_`
 * payment profile id and the gateway `re_` id (`gateway_recipients[].pgid`).
 * Pagar.me may echo any of them as a transfer's `source_id`.
 */
function recipientIdentities(value: unknown): ReadonlySet<string> {
  const raw = record(value);
  const gateways = Array.isArray(raw.gateway_recipients)
    ? raw.gateway_recipients
    : [];
  const candidates = [
    raw.id,
    raw.payment_profile_id,
    ...gateways.map((gateway) =>
      gateway && typeof gateway === "object" && !Array.isArray(gateway)
        ? (gateway as Record<string, unknown>).pgid
        : undefined,
    ),
  ];
  return new Set(
    candidates.filter(
      (id): id is string =>
        typeof id === "string" && pagarmeRecipientIdPattern.test(id),
    ),
  );
}

interface ReadTransfer {
  readonly withdrawal: PagarmeWithdrawal;
  /** Recipient ids the provider names as the transfer's source. */
  readonly sources: readonly string[];
}

/**
 * Reads a transfer (or a legacy withdrawal) and the recipient ids it names.
 * A source that is not a recipient is refused here; whether the named ids
 * belong to our recipient is settled by `ownedBy`.
 */
function readTransfer(value: unknown): ReadTransfer {
  const raw = record(value);
  if (raw.source_type !== undefined && raw.source_type !== "recipient")
    return invalid();
  const sources = [raw.source_id, raw.recipient_id]
    .filter((id) => id !== undefined)
    .map(readPagarmeRecipientId);
  const bank = readPagarmeProviderText(raw.bank_response);
  // An unreadable fee never refuses the transfer: it is only omitted.
  const fee =
    Number.isSafeInteger(raw.fee) && (raw.fee as number) >= 0
      ? (raw.fee as number)
      : undefined;
  return {
    withdrawal: Object.freeze({
      id: withdrawalId(raw.id),
      amountCents: cents(raw.amount),
      status: text(raw.status, 64),
      updatedAt: instant(
        raw.date_updated ??
          raw.updated_at ??
          raw.date_created ??
          raw.created_at,
      ),
      ...(bank === undefined ? {} : { bankResponse: bank }),
      ...(fee === undefined ? {} : { feeCents: fee }),
    }),
    sources,
  };
}

function createdAt(value: unknown): number {
  const raw = record(value);
  return Date.parse(instant(raw.date_created ?? raw.created_at));
}

/** One charge has a handful of payables; a cursor beyond this page is refused. */
const PAYABLE_PAGE_SIZE = 100;

/** GET /transfers answers at most this many items per page. */
const TRANSFER_PAGE_SIZE = 1_000;

/**
 * GET /recipients only documents `page` and `size`, no `code` filter, and its
 * list items may omit `code` (https://docs.pagar.me/reference/listar-recebedores-1),
 * so the search pages the list and reads by id an item without one.
 */
const RECIPIENT_PAGE_SIZE = 100;
const RECIPIENT_MAX_PAGES = 20;
const RECIPIENT_MAX_CODE_READS = 25;
export const MAX_RECIPIENT_DISPATCH_ATTEMPTS = 1_000;

function attemptNumber(value: unknown): number {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) < 1 ||
    (value as number) > MAX_RECIPIENT_DISPATCH_ATTEMPTS
  )
    return invalid();
  return value as number;
}

/** Pagar.me example dates are `DD/MM/YYYY` (criar-recebedor-1). */
function pagarmeBirthdate(isoDate: string): string {
  const [year, month, day] = birthDate(isoDate).split("-");
  return `${day}/${month}/${year}`;
}

/**
 * POST /recipients answers 422 without `register_information.address.complementary`
 * (sandbox, 2026-11-19), so an address without a complement sends this instead.
 */
const RECIPIENT_COMPLEMENT_FALLBACK = "Sem complemento";

/**
 * `register_information.address.reference_point` is required by POST /recipients
 * (https://docs.pagar.me/reference/criar-recebedor-1), so an address without a
 * reference point sends this instead of an empty string.
 */
const RECIPIENT_REFERENCE_POINT_FALLBACK = "Sem referência";

/**
 * Automatic anticipation type "1025" with a delay of 1, the setting Pagar.me
 * accepted in production on 2026-11-25. Its dashboard shows this delay as
 * "D+1 (2 dias)", so `delay: 1` is the two-day term, not one day.
 *
 * It is applied by a PATCH after the create, never in POST /recipients: the
 * sandbox refuses the whole create with 412 `action_forbidden` (minimum delay
 * 29) and accepts it without the block (2026-11-28).
 */
const RECIPIENT_ANTICIPATION_TYPE = "1025";
const RECIPIENT_ANTICIPATION_DELAY_DAYS = 1;

function recipientBody(recipientCode: string, input: PagarmeRecipientInput) {
  const name = text(input.name, 128);
  const cpf = digits(input.cpf, /^\d{11}$/);
  const phone = digits(input.mobilePhone, /^\d{10,11}$/);
  if (
    !Number.isSafeInteger(input.monthlyIncomeCents) ||
    input.monthlyIncomeCents < 0
  )
    return invalid();
  const address = input.address;
  const bank = input.bankAccount;
  if (bank.type !== "checking" && bank.type !== "savings") return invalid();
  return {
    code: recipientCode,
    register_information: {
      type: "individual",
      name,
      email: text(input.email, 254),
      document: cpf,
      birthdate: pagarmeBirthdate(input.birthDate),
      monthly_income: input.monthlyIncomeCents,
      professional_occupation: text(input.professionalOccupation, 128),
      phone_numbers: [
        { ddd: phone.slice(0, 2), number: phone.slice(2), type: "mobile" },
      ],
      address: {
        street: text(address.street, 256),
        street_number: text(address.streetNumber, 32),
        complementary: address.complement?.trim()
          ? text(address.complement, 128)
          : RECIPIENT_COMPLEMENT_FALLBACK,
        neighborhood: text(address.neighborhood, 128),
        city: text(address.city, 128),
        state: digits(address.state, /^[A-Z]{2}$/),
        zip_code: digits(address.zipCode, /^\d{8}$/),
        reference_point: address.referencePoint?.trim()
          ? text(address.referencePoint, 256)
          : RECIPIENT_REFERENCE_POINT_FALLBACK,
      },
    },
    default_bank_account: {
      // Pagar.me refuses a holder name of 30 or more characters (422), so it
      // is the name typed for the bank, never the 128-character full name.
      holder_name: text(bank.holderName, RECEIVING_HOLDER_NAME_MAX_LENGTH),
      holder_type: "individual",
      holder_document: cpf,
      bank: digits(bank.bank, /^\d{3}$/),
      branch_number: digits(bank.branchNumber, /^\d{1,4}$/),
      ...(bank.branchCheckDigit
        ? { branch_check_digit: digits(bank.branchCheckDigit, /^\d$/) }
        : {}),
      account_number: digits(bank.accountNumber, /^\d{1,13}$/),
      account_check_digit: digits(bank.accountCheckDigit, /^[0-9Xx]{1,2}$/),
      type: bank.type,
    },
    transfer_settings: {
      transfer_enabled: false,
      transfer_interval: "Daily",
      transfer_day: 0,
    },
  };
}

/** PII-free operational events of the recipient client. */
export type PagarmeRecipientClientEvent =
  | {
      level: "warn";
      event: "pagarme_transfer_list_item_skipped";
      operation: "listWithdrawals";
      count: number;
    }
  | {
      /** "error" when Pagar.me refused it: only an operator can fix it. */
      level: "warn" | "error";
      event: "pagarme_recipient_anticipation_not_applied";
      operation: "applyAutomaticAnticipation";
      outcome: "rejected" | "unknown" | "invalid";
      status?: number;
      providerCode?: string;
      reason?: PagarmeUnknownOutcomeError["reason"];
    };

export type PagarmeRecipientClientOptions = (
  | PagarmeHttpClientOptions
  | { http: PagarmeHttpClient }
) & {
  /** Receives PII-free operational events; defaults to the structured log. */
  observe?(event: PagarmeRecipientClientEvent): void;
};

export function createPagarmeRecipientClient(
  options: PagarmeRecipientClientOptions,
): PagarmeRecipientClient {
  const http =
    "http" in options ? options.http : createPagarmeHttpClient(options);
  const observe = options.observe ?? logObservabilityEvent;
  /**
   * Refuses any source that is not the recipient `id`. When the provider
   * names it in another format, the recipient is read once: it must answer
   * to `id` and list every named source among its own ids. Any failure of
   * that read is a TypeError, never a PagarmeRejectedError, so a created
   * transfer is never mistaken for a definitive rejection.
   */
  async function ownedBy(id: string, sources: readonly string[]) {
    if (sources.every((source) => source === id)) return;
    let identities: ReadonlySet<string>;
    try {
      identities = recipientIdentities(
        await http.request("GET", `/recipients/${id}`),
      );
    } catch {
      return invalid();
    }
    if (
      !identities.has(id) ||
      !sources.every((source) => identities.has(source))
    )
      return invalid();
  }
  const client: PagarmeRecipientClient = {
    async createRecipient(recipientCode, input, attempt = 1) {
      const body = recipientBody(code(recipientCode), input);
      const dispatch = attemptNumber(attempt);
      const recipient = readRecipient(
        await http.request("POST", "/recipients", {
          body,
          idempotencyKey:
            dispatch === 1
              ? `recipient:${recipientCode}`
              : `recipient:${recipientCode}:${dispatch}`,
        }),
      );
      if (
        recipient.code !== recipientCode ||
        (recipient.bankAccount &&
          recipient.bankAccount.holderDocument !==
            body.register_information.document)
      )
        return invalid();
      const anticipationApplied = await client.applyAutomaticAnticipation(
        recipient.id,
        recipientCode,
      );
      return Object.freeze({ ...recipient, anticipationApplied });
    },
    async applyAutomaticAnticipation(recipientId, recipientCode) {
      const notApplied = (
        details: Omit<
          Extract<
            PagarmeRecipientClientEvent,
            { event: "pagarme_recipient_anticipation_not_applied" }
          >,
          "event" | "operation" | "level"
        >,
      ) => {
        try {
          observe({
            level: details.outcome === "rejected" ? "error" : "warn",
            event: "pagarme_recipient_anticipation_not_applied",
            operation: "applyAutomaticAnticipation",
            ...details,
          });
        } catch {
          /* Logging never changes the recipient outcome. */
        }
        return false;
      };
      let id: string;
      let key: string;
      try {
        id = readPagarmeRecipientId(recipientId);
        key = `recipient-anticipation:${code(recipientCode)}`;
      } catch {
        return notApplied({ outcome: "invalid" });
      }
      try {
        // A settings update: repeating it with the same body is harmless.
        await http.request(
          "PATCH",
          `/recipients/${id}/automatic-anticipation-settings`,
          {
            body: {
              enabled: true,
              type: RECIPIENT_ANTICIPATION_TYPE,
              delay: RECIPIENT_ANTICIPATION_DELAY_DAYS,
            },
            idempotencyKey: key,
          },
        );
        return true;
      } catch (error) {
        if (error instanceof PagarmeRejectedError)
          return notApplied({
            outcome: "rejected",
            status: error.status,
            ...(error.providerCode ? { providerCode: error.providerCode } : {}),
          });
        if (error instanceof PagarmeUnknownOutcomeError) {
          // The answer body is not needed: a 2xx means the update applied.
          if (
            error.reason === "invalid_response" &&
            error.status !== null &&
            error.status >= 200 &&
            error.status < 300
          )
            return true;
          return notApplied({
            outcome: "unknown",
            reason: error.reason,
            ...(error.status === null ? {} : { status: error.status }),
          });
        }
        return notApplied({ outcome: "unknown" });
      }
    },
    async getRecipient(recipientId) {
      const id = readPagarmeRecipientId(recipientId);
      const raw = await http.request("GET", `/recipients/${id}`);
      const recipient = readRecipient(raw);
      // The stored id may be any of the recipient's formats; it is kept.
      if (!recipientIdentities(raw).has(id)) return invalid();
      return Object.freeze({ ...recipient, id });
    },
    async findRecipientByCode(recipientCode) {
      const wanted = code(recipientCode);
      let reads = 0;
      let seen = 0;
      for (let page = 1; page <= RECIPIENT_MAX_PAGES; page++) {
        const query = new URLSearchParams({
          page: String(page),
          size: String(RECIPIENT_PAGE_SIZE),
        });
        const raw = record(await http.request("GET", `/recipients?${query}`));
        const total = record(raw.paging).total;
        if (!Array.isArray(raw.data) || !Number.isSafeInteger(total))
          return invalid();
        for (const item of raw.data) {
          const listed = record(item);
          const id = readPagarmeRecipientId(
            listed.id ?? listed.payment_profile_id,
          );
          let listedCode = listed.code;
          if (listedCode === undefined) {
            if (++reads > RECIPIENT_MAX_CODE_READS) return invalid();
            listedCode = readRecipient(
              await http.request("GET", `/recipients/${id}`),
            ).code;
          }
          if (listedCode !== wanted) continue;
          const found = readRecipient(
            await http.request("GET", `/recipients/${id}`),
          );
          if (found.code !== wanted) return invalid();
          return found;
        }
        seen += raw.data.length;
        if (raw.data.length < RECIPIENT_PAGE_SIZE) {
          // Absence is proven only when every counted recipient was read.
          if (seen !== total) return invalid();
          return null;
        }
      }
      return invalid();
    },
    async getBalance(recipientId) {
      const id = readPagarmeRecipientId(recipientId);
      const raw = record(
        await http.request("GET", `/recipients/${id}/balance`),
      );
      if (raw.currency !== undefined && raw.currency !== "BRL")
        return invalid();
      return Object.freeze({
        availableCents: cents(raw.available_amount),
        waitingFundsCents: cents(raw.waiting_funds_amount),
      });
    },
    async createWithdrawal(recipientId, transferCents, idempotencyKey) {
      const id = readPagarmeRecipientId(recipientId);
      if (!Number.isSafeInteger(transferCents) || transferCents < 1)
        return invalid();
      // POST /recipients/{id}/withdrawals is deprecated in favour of
      // Transfers, the only route that documents Idempotency-Key
      // (https://docs.pagar.me/reference/criando-uma-transfer%C3%AAncia.md).
      const { withdrawal, sources } = readTransfer(
        await http.request("POST", "/transfers", {
          body: { amount: transferCents, recipient_id: id },
          idempotencyKey,
        }),
      );
      await ownedBy(id, sources);
      if (withdrawal.amountCents !== transferCents) return invalid();
      return withdrawal;
    },
    async getWithdrawal(recipientId, providerWithdrawalId) {
      const id = readPagarmeRecipientId(recipientId);
      const wid = withdrawalId(providerWithdrawalId);
      // Only withdrawals recorded before the move to Transfers use the
      // deprecated route.
      const path = pagarmeLegacyWithdrawalIdPattern.test(wid)
        ? `/recipients/${id}/withdrawals/${wid}`
        : `/transfers/${wid}`;
      const { withdrawal, sources } = readTransfer(
        await http.request("GET", path),
      );
      await ownedBy(id, sources);
      if (withdrawal.id !== wid) return invalid();
      return withdrawal;
    },
    async listWithdrawals(recipientId, createdSince) {
      const id = readPagarmeRecipientId(recipientId);
      const since = Date.parse(instant(createdSince));
      // GET /transfers answers a bare array filtered by recipient; it has no
      // "created since" filter, so the window is applied here
      // (https://docs.pagar.me/reference/retornando-transfer%C3%AAncias.md).
      // Only the first page is read: later pages are signalled by the
      // `x-cursor-nextpage` header and the sort order is undocumented, so a
      // full page cannot prove the window is complete and is refused. Lookup
      // then stays unresolved and the hold is kept.
      const query = new URLSearchParams({
        recipient_id: id,
        count: String(TRANSFER_PAGE_SIZE),
      });
      const raw = await http.request("GET", `/transfers?${query}`);
      const list = Array.isArray(raw) ? raw : record(raw).data;
      if (!Array.isArray(list) || list.length >= TRANSFER_PAGE_SIZE)
        return invalid();
      // An unreadable item (bad shape or no creation date) is skipped so the
      // others still reconcile; it can never be matched, and only a count is
      // logged. A readable item naming another recipient still refuses the
      // whole list: the provider filter cannot be trusted then.
      const readable: ReadTransfer[] = [];
      const inWindow: PagarmeWithdrawal[] = [];
      let skipped = 0;
      for (const item of list) {
        let transfer: ReadTransfer;
        let created: number;
        try {
          transfer = readTransfer(item);
          created = createdAt(item);
        } catch {
          skipped += 1;
          continue;
        }
        readable.push(transfer);
        if (created >= since) inWindow.push(transfer.withdrawal);
      }
      if (skipped > 0)
        observe({
          level: "warn",
          event: "pagarme_transfer_list_item_skipped",
          operation: "listWithdrawals",
          count: skipped,
        });
      await ownedBy(
        id,
        readable.flatMap((transfer) => transfer.sources),
      );
      return inWindow;
    },
    async listPayables(recipientId, filter = {}) {
      const id = readPagarmeRecipientId(recipientId);
      const query = new URLSearchParams({ recipient_id: id });
      if (filter.chargeId !== undefined)
        query.set("charge_id", providerId(["ch"])(filter.chargeId));
      // `page` is deprecated: `size` plus `paging.forward_cursor` paginate
      // (https://docs.pagar.me/reference/retornando-receb%C3%ADveis.md).
      query.set("size", String(PAYABLE_PAGE_SIZE));
      const raw = record(await http.request("GET", `/payables?${query}`));
      if (!Array.isArray(raw.data)) return invalid();
      const paging = raw.paging;
      if (
        paging !== undefined &&
        paging !== null &&
        record(paging).forward_cursor !== undefined &&
        record(paging).forward_cursor !== null
      )
        return invalid();
      const payables: PagarmePayable[] = [];
      for (const item of raw.data) {
        const payable = record(item);
        const owner =
          payable.recipient_id === undefined || payable.recipient_id === null
            ? null
            : readPagarmeRecipientId(payable.recipient_id);
        const type =
          payable.type === undefined || payable.type === null
            ? null
            : text(payable.type, 64);
        if (
          (owner !== null && owner !== id) ||
          (type !== null && type !== "credit")
        )
          continue;
        payables.push(
          Object.freeze({
            id: String(code(String(payable.id))),
            recipientId: owner ?? id,
            type,
            status: text(payable.status, 64),
            amountCents: Number.isSafeInteger(payable.amount)
              ? (payable.amount as number)
              : invalid(),
            feeCents: cents(payable.fee ?? 0),
            anticipationFeeCents: cents(payable.anticipation_fee ?? 0),
            installment: Number.isSafeInteger(payable.installment)
              ? (payable.installment as number)
              : null,
            chargeId:
              typeof payable.charge_id === "string" ? payable.charge_id : null,
            paymentDate:
              payable.payment_date == null
                ? null
                : instant(payable.payment_date),
          }),
        );
      }
      return payables;
    },
  };
  return Object.freeze(client);
}

/** The payout account typed by the holder; holder fields come from Pagar.me. */
export interface PagarmeDefaultBankAccountChange {
  readonly bank: string;
  readonly branchNumber: string;
  readonly branchCheckDigit?: string;
  readonly accountNumber: string;
  readonly accountCheckDigit: string;
  readonly type: "checking" | "savings";
}

/** The recipient's new default bank account, as Pagar.me answered it. */
export interface PagarmeDefaultBankAccountUpdate {
  readonly recipientId: string;
  readonly bankAccount: NonNullable<PagarmeRecipient["bankAccount"]>;
  /** Raw `default_bank_account.status`; null when Pagar.me sent none. */
  readonly bankAccountStatus: string | null;
}

export interface PagarmeRecipientBankAccountClient {
  /**
   * Reads the recipient, then PATCH /recipients/{id}/default-bank-account
   * (https://docs.pagar.me/reference/atualizar-conta-bancária-do-recebedor-1).
   * Pagar.me requires the new account under the recipient's own CPF/CNPJ, so
   * holder name, type and document are copied from the recipient it reads;
   * a recipient whose current account holder differs is refused before
   * anything is sent. A provider refusal (PagarmeRejectedError) or unknown
   * outcome (PagarmeUnknownOutcomeError) propagates unchanged; an answer
   * that cannot be read is a TypeError, so the caller re-reads the recipient.
   */
  updateDefaultBankAccount(
    recipientId: string,
    bankAccount: PagarmeDefaultBankAccountChange,
    idempotencyKey: string,
  ): Promise<PagarmeDefaultBankAccountUpdate>;
  /**
   * GET /recipients/{id} for the settings page: the parsed recipient plus its
   * default bank account and registration data, unmasked. Callers mask them
   * before anything leaves the API. An unreadable optional field is null.
   */
  readRecipientProfile(recipientId: string): Promise<PagarmeRecipientProfile>;
}

export interface PagarmeRecipientProfile {
  readonly recipient: PagarmeRecipient;
  readonly bankAccount: {
    readonly bank: string;
    readonly branchNumber: string;
    readonly branchCheckDigit: string | null;
    readonly accountNumber: string;
    readonly accountCheckDigit: string;
    readonly type: "checking" | "savings" | null;
    readonly holderName: string | null;
  } | null;
  readonly person: {
    readonly name: string | null;
    readonly document: string | null;
    readonly email: string | null;
    readonly phone: string | null;
    readonly city: string | null;
    readonly state: string | null;
  };
}

/** A string matching `pattern`, or null: optional profile fields never fail the read. */
function optionalText(value: unknown, pattern: RegExp): string | null {
  return typeof value === "string" && pattern.test(value.trim())
    ? value.trim()
    : null;
}
// Up to 128 characters, none of them a control character.
const PROFILE_TEXT = /^\P{Cc}{1,128}$/u;
function readProfile(raw: unknown, id: string): PagarmeRecipientProfile {
  const value = record(raw);
  const recipient = readRecipient(value);
  const bank =
    value.default_bank_account && typeof value.default_bank_account === "object"
      ? (value.default_bank_account as Record<string, unknown>)
      : null;
  const register =
    value.register_information && typeof value.register_information === "object"
      ? (value.register_information as Record<string, unknown>)
      : {};
  const phones = Array.isArray(register.phone_numbers)
    ? register.phone_numbers
    : [];
  const phone =
    phones[0] && typeof phones[0] === "object"
      ? (phones[0] as Record<string, unknown>)
      : {};
  const address =
    register.address && typeof register.address === "object"
      ? (register.address as Record<string, unknown>)
      : {};
  const ddd = optionalText(phone.ddd, /^\d{2}$/);
  const number = optionalText(phone.number, /^\d{8,9}$/);
  return Object.freeze({
    recipient: Object.freeze({ ...recipient, id }),
    bankAccount: bank
      ? Object.freeze({
          bank: digits(bank.bank, /^\d{3}$/),
          branchNumber: digits(bank.branch_number, /^\d{1,5}$/),
          branchCheckDigit: optionalText(bank.branch_check_digit, /^[0-9Xx]$/),
          accountNumber: digits(bank.account_number, /^\d{1,20}$/),
          accountCheckDigit: digits(bank.account_check_digit, /^[0-9Xx]{1,2}$/),
          type:
            bank.type === "checking" || bank.type === "savings"
              ? bank.type
              : null,
          holderName: optionalText(bank.holder_name, PROFILE_TEXT),
        })
      : null,
    person: Object.freeze({
      name: optionalText(value.name ?? register.name, PROFILE_TEXT),
      document: optionalText(
        value.document ?? register.document,
        /^\d{11,14}$/,
      ),
      email: optionalText(
        value.email ?? register.email,
        /^[^\s@]{1,128}@[^\s@]{1,128}$/,
      ),
      phone: ddd && number ? `${ddd}${number}` : null,
      city: optionalText(address.city, PROFILE_TEXT),
      state: optionalText(address.state, /^[A-Z]{2}$/),
    }),
  });
}

function bankAccountChangeFields(change: PagarmeDefaultBankAccountChange) {
  if (change.type !== "checking" && change.type !== "savings") return invalid();
  return {
    bank: digits(change.bank, /^\d{3}$/),
    branch_number: digits(change.branchNumber, /^\d{1,4}$/),
    ...(change.branchCheckDigit
      ? { branch_check_digit: digits(change.branchCheckDigit, /^\d$/) }
      : {}),
    account_number: digits(change.accountNumber, /^\d{1,13}$/),
    // A letter digit (X) is sent as 0, as the bank rules ask it to be typed:
    // the masks the verification and the withdrawals read stay digits only.
    account_check_digit: digits(
      change.accountCheckDigit,
      /^[0-9Xx]{1,2}$/,
    ).replace(/[Xx]/g, "0"),
    type: change.type,
  };
}

/** Holder name, type and document of the recipient's current account. */
function recipientBankHolder(recipient: Record<string, unknown>) {
  const document = digits(recipient.document, /^\d{11,14}$/);
  const current = record(recipient.default_bank_account);
  if (digits(current.holder_document, /^\d{11,14}$/) !== document)
    return invalid();
  const holderType = current.holder_type ?? recipient.type;
  if (holderType !== "individual" && holderType !== "company") return invalid();
  return {
    holder_name: text(current.holder_name, 128),
    holder_type: holderType,
    holder_document: document,
  };
}

/**
 * The default bank account change failed before the PATCH was sent (invalid
 * input, the recipient read or its holder check): Pagar.me holds no change.
 * `cause` is the original error.
 */
export class PagarmeBankAccountNotSentError extends Error {
  constructor(cause: unknown) {
    super("Pagar.me default bank account change was not sent", { cause });
    this.name = "PagarmeBankAccountNotSentError";
  }
}

export function createPagarmeRecipientBankAccountClient(
  options: PagarmeRecipientClientOptions,
): PagarmeRecipientBankAccountClient {
  const http =
    "http" in options ? options.http : createPagarmeHttpClient(options);
  return Object.freeze<PagarmeRecipientBankAccountClient>({
    async updateDefaultBankAccount(recipientId, change, idempotencyKey) {
      // Everything before the PATCH: a failure here proves nothing was sent.
      let id: string;
      let body: {
        bank_account: Record<string, unknown> & { holder_document: string };
        payment_mode: "bank_transfer";
      };
      try {
        id = readPagarmeRecipientId(recipientId);
        // The typed account is checked before any request.
        const fields = bankAccountChangeFields(change);
        const current = record(await http.request("GET", `/recipients/${id}`));
        if (!recipientIdentities(current).has(id)) return invalid();
        // `payment_mode` as in the official SDK
        // (updateRecipientBankAccountRequest of pagarme-nodejs-sdk).
        body = {
          bank_account: { ...recipientBankHolder(current), ...fields },
          payment_mode: "bank_transfer",
        };
      } catch (error) {
        throw new PagarmeBankAccountNotSentError(error);
      }
      const raw = await http.request(
        "PATCH",
        `/recipients/${id}/default-bank-account`,
        { body, idempotencyKey },
      );
      const updated = readRecipient(raw);
      const status = record(record(raw).default_bank_account).status;
      if (
        !recipientIdentities(raw).has(id) ||
        !updated.bankAccount ||
        updated.bankAccount.holderDocument !== body.bank_account.holder_document
      )
        return invalid();
      return Object.freeze({
        recipientId: id,
        bankAccount: updated.bankAccount,
        bankAccountStatus:
          typeof status === "string" && /^[a-z_]{1,32}$/.test(status)
            ? status
            : null,
      });
    },
    async readRecipientProfile(recipientId) {
      const id = readPagarmeRecipientId(recipientId);
      const raw = await http.request("GET", `/recipients/${id}`);
      // The stored id may be any of the recipient's formats; it is kept.
      if (!recipientIdentities(raw).has(id)) return invalid();
      return readProfile(raw, id);
    },
  });
}

/** The `Conta **** 1234` mask Pagar.me's answer for this account will carry. */
export function pagarmeMaskedBankAccount(
  change: Pick<
    PagarmeDefaultBankAccountChange,
    "accountNumber" | "accountCheckDigit"
  >,
): string {
  return maskAccount(
    digits(change.accountNumber, /^\d{1,20}$/),
    digits(change.accountCheckDigit, /^[0-9Xx]{0,2}$/),
  );
}
