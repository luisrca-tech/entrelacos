import {
  type ReceivingBankAccountChangeAccount,
  type ReceivingBankAccountView,
  receivingBankAccountChangeResultSchema,
  receivingBankAccountResponseSchema,
  type SiteAccess,
} from "@entrelacos/contracts";
import { Landmark, UserRound } from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { apiRequest } from "../lib/apiClient";
import { AdminButton } from "./AdminButton";
import { BankAccountReview, bankAccountReviewRows } from "./BankAccountReview";
import { bankAccountCopy } from "./bankAccountHints";
import {
  type BankAccountReviewStorage,
  browserReviewStorage,
  recordReviewedAccount,
} from "./bankAccountReviewRecord";
import { FinancialReauthenticationForm } from "./FinancialReauthenticationForm";
import type { FinancialReauthenticationGuard } from "./financialReauthenticationClient";
import { BankAccountFields } from "./ReceivingSteps";
import {
  type BankAccountChangeProblem,
  type BankAccountFieldErrors,
  bankAccountChangeBlockedText,
  bankAccountChangeProblem,
  changedTo,
  describeCurrentAccount,
  readBankAccountChange,
} from "./receivingBankAccountForm";
import {
  readyCard,
  readyLabel,
  receivingLink,
  ToneBadge,
  type ToneName,
} from "./receivingUi";
import { SupportLink } from "./SupportLink";

type Request = (
  path: string,
  options?: { method?: string; body?: unknown },
) => Promise<unknown>;

type Step = "idle" | "form" | "review" | "sending";
type Notice =
  | { kind: "changed"; text: string }
  | { kind: "confirming"; text: string }
  /** A manual check still shows the previous account: editing is free. */
  | { kind: "unconfirmed"; text: string }
  | BankAccountChangeProblem;
/** What was sent, and the account and version shown before sending. */
type Sent = {
  account: ReceivingBankAccountChangeAccount;
  before: ReceivingBankAccountView["account"];
  versionBefore: number | null;
};

function sameAccount(
  left: ReceivingBankAccountView["account"],
  right: ReceivingBankAccountView["account"],
) {
  return (
    !!left &&
    !!right &&
    left.bankCode === right.bankCode &&
    left.branch === right.branch &&
    left.maskedNumber === right.maskedNumber &&
    left.type === right.type
  );
}
type Pending = {
  account: ReceivingBankAccountChangeAccount;
  confirmBankCheckDigit: boolean;
};

const bankStateTone: Record<
  ReceivingBankAccountView["bankState"],
  [ToneName, string]
> = {
  VERIFIED: ["success", "Verificada"],
  PENDING: ["pending", "Em verificação"],
  UNVERIFIED: ["neutral", "Não verificada"],
  REJECTED: ["danger", "Recusada"],
};

const verifyingText =
  "A Pagar.me ainda não confirmou a troca. Estamos verificando se a troca foi feita: não envie de novo.";

function changedText(view: ReceivingBankAccountView) {
  const target = view.account
    ? `${describeCurrentAccount(view.account).bank} ${view.account.maskedNumber}`
    : (view.maskedAccount ?? "a nova conta");
  return `Conta trocada. Os próximos saques vão para ${target}.${
    view.bankState === "PENDING"
      ? " A Pagar.me ainda está verificando a nova conta."
      : ""
  }`;
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * "Conta bancária" and "Dados do recebedor" on the receiving settings page:
 * the masked payout account with, for the receiving holder, the change flow
 * (form, confirmation with password, outcome), and the registration data,
 * read only. `id="bank-account"` is linked from failed withdrawal details.
 */
export function ReceivingBankAccount({
  siteId,
  access,
  sessionEpoch,
  request = apiRequest as Request,
  now,
  reviewStorage = browserReviewStorage(),
}: {
  siteId: string;
  access: SiteAccess | null;
  sessionEpoch: number | null;
  request?: Request;
  now?: () => number;
  /** Where the holder's review is kept for the first withdrawal. */
  reviewStorage?: BankAccountReviewStorage | null;
}) {
  const id = useId();
  const [view, setView] = useState<ReceivingBankAccountView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [pending, setPending] = useState<Pending | null>(null);
  const [fieldErrors, setFieldErrors] = useState<BankAccountFieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [formKey, setFormKey] = useState(0);
  // What the last send carried, and the destination version before it, to
  // check an unknown outcome again.
  const [lastSent, setLastSent] = useState<Sent | null>(null);
  // The holder's check of the new account in full; "Confirmar troca" with it
  // unticked points to it instead of asking for the password.
  const [reviewChecked, setReviewChecked] = useState(false);
  const [reviewMissing, setReviewMissing] = useState(false);
  const reviewBox = useRef<HTMLInputElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const section = useRef<HTMLElement | null>(null);
  const listeners = useRef(new Set<() => void>());
  const live = useRef({ view, step });
  live.current = { view, step };
  const path = `/v1/sites/${encodeURIComponent(siteId)}/receiving/bank-account`;

  const load = useCallback(async () => {
    const response = receivingBankAccountResponseSchema.parse(
      await request(path),
    ).bankAccount;
    if (response.siteId !== siteId)
      throw new Error("Bank account context mismatch");
    return response;
  }, [request, path, siteId]);

  useEffect(() => {
    let active = true;
    setView(null);
    setLoadFailed(false);
    load().then(
      (value) => active && setView(value),
      () => active && setLoadFailed(true),
    );
    return () => {
      active = false;
    };
  }, [load]);

  // Arrival through #bank-account (a failed withdrawal links here): the
  // section loads after the page, so the browser's own jump misses it.
  const loaded = view !== null || loadFailed;
  useEffect(() => {
    if (!loaded || window.location.hash !== "#bank-account") return;
    section.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
    heading.current?.focus({ preventScroll: true });
  }, [loaded]);

  const mayEdit =
    !!view?.isHolder && access?.capabilities.configureReceiving === true;
  // While an outcome is unknown, a new change could repeat it.
  const settling = notice?.kind === "confirming" || notice?.kind === "unknown";
  const canChange = mayEdit && view?.changeBlock === null && !settling;
  const notify = useCallback(() => {
    for (const listener of listeners.current) listener();
  }, []);
  // The password proof is only valid for this confirmation: same holder, no
  // withdrawal started meanwhile.
  const guard = useMemo<FinancialReauthenticationGuard>(
    () => ({
      isCurrent: () =>
        live.current.step === "review" &&
        !!live.current.view?.isHolder &&
        live.current.view.changeBlock === null,
      async validate() {
        try {
          const fresh = await load();
          setView(fresh);
          live.current = { ...live.current, view: fresh };
          if (!fresh.isHolder || fresh.changeBlock !== null) {
            setStep("idle");
            notify();
            return false;
          }
          return live.current.step === "review";
        } catch {
          return false;
        }
      },
      subscribeInvalidation(listener) {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
    }),
    [load, notify],
  );

  function openForm() {
    setNotice(null);
    setFieldErrors({});
    setStep("form");
  }
  function cancel() {
    setStep("idle");
    setPending(null);
    setFieldErrors({});
    setFormKey((value) => value + 1);
    notify();
  }
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = readBankAccountChange(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if ("errors" in result) {
      setFieldErrors(result.errors);
      const first = Object.keys(result.errors)[0];
      event.currentTarget
        .querySelector<HTMLElement>(`[name="${first}"]`)
        ?.focus();
      return;
    }
    setFieldErrors({});
    setPending(result);
    setReviewChecked(false);
    setReviewMissing(false);
    setNotice(null);
    setStep("review");
  }
  // An unknown outcome is settled by reading the account again: the read
  // reconciles with Pagar.me. The change is never sent twice.
  // `manual`: the holder asked to check again. If the account read back is
  // still the previous one, the change is not repeated for them, but they may
  // send it again.
  async function verify(sent: Sent, manual = false) {
    setNotice({ kind: "confirming", text: verifyingText });
    try {
      const fresh = await load();
      setView(fresh);
      // When the previous account already looked like the sent one, only a
      // new destination version proves the change.
      const ambiguous = changedTo(sent.before, sent.account);
      const newer = (fresh.destinationVersion ?? 0) > (sent.versionBefore ?? 0);
      if (changedTo(fresh.account, sent.account) && (!ambiguous || newer))
        setNotice({ kind: "changed", text: changedText(fresh) });
      // "Still the previous account" only when the read shows exactly that.
      else if (manual && !newer && sameAccount(fresh.account, sent.before))
        setNotice({
          kind: "unconfirmed",
          text: "A Pagar.me ainda mostra a conta anterior. Se a nova conta não aparecer em alguns minutos, você pode enviar a troca de novo.",
        });
    } catch {
      // Still unknown: the notice keeps saying so.
    }
  }
  async function confirm(consumeProof: () => string | null) {
    if (!pending || !reviewChecked) return;
    const reauthenticationToken = consumeProof();
    if (!reauthenticationToken) {
      setNotice({
        kind: "auth",
        text: "Confirme sua senha antes de trocar a conta.",
      });
      return;
    }
    setStep("sending");
    setNotice(null);
    setReviewChecked(false);
    setReviewMissing(false);
    // Checked in full here: the first withdrawal to it does not ask again.
    // Only an account the API took (or may have taken) is remembered.
    const remember = () => {
      if (reviewStorage && access?.userId)
        void recordReviewedAccount(
          reviewStorage,
          { siteId, userId: access.userId },
          sent.account,
          Date.now(),
        );
    };
    const sent: Sent = {
      account: pending.account,
      before: view?.account ?? null,
      versionBefore: view?.destinationVersion ?? null,
    };
    try {
      const result = receivingBankAccountChangeResultSchema.parse(
        await request(path, {
          method: "POST",
          body: {
            bankAccount: sent.account,
            reauthenticationToken,
            confirmSameHolderDocument: true,
            ...(pending.confirmBankCheckDigit
              ? { confirmBankCheckDigit: true }
              : {}),
          },
        }),
      );
      remember();
      setPending(null);
      setFormKey((value) => value + 1);
      setStep("idle");
      setLastSent(sent);
      if (result.outcome === "CHANGED") {
        setView(result.bankAccount);
        setNotice({ kind: "changed", text: changedText(result.bankAccount) });
      } else await verify(sent);
    } catch (cause) {
      const problem = bankAccountChangeProblem(cause, sent.account.bank);
      if (problem.kind === "rejected") {
        setNotice(problem);
        setFieldErrors(problem.fieldErrors ?? {});
        setStep("form");
      } else if (problem.kind === "auth") {
        setNotice(problem);
        setStep("review");
      } else {
        setStep("idle");
        setPending(null);
        setFormKey((value) => value + 1);
        if (problem.kind === "unknown") {
          remember();
          setLastSent(sent);
          await verify(sent);
          setNotice((value) => (value?.kind === "changed" ? value : problem));
          return;
        }
        setNotice(problem);
        if (problem.kind === "blocked" || problem.kind === "holder")
          load().then(setView, () => {});
      }
    }
  }
  const [tone, toneLabel] = bankStateTone[view?.bankState ?? "UNVERIFIED"];
  const busy = step === "sending";
  const current = view?.account ? describeCurrentAccount(view.account) : null;
  const holderName =
    view?.account?.holderName ?? view?.recipient?.name ?? view?.holderName;
  return (
    <>
      <section
        id="bank-account"
        ref={section}
        aria-labelledby={`${id}-title`}
        className={`${readyCard} grid scroll-mt-6 gap-5 p-6 [@media(max-width:760px)]:p-5`}
      >
        <header className="flex items-start gap-4">
          <span
            aria-hidden="true"
            className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-admin-accent-subtle text-admin-accent-hover"
          >
            <Landmark className="size-[18px]" />
          </span>
          <div className="grid min-w-0 gap-0.5">
            <h2
              id={`${id}-title`}
              ref={heading}
              tabIndex={-1}
              className="m-0 text-base font-bold text-admin-text focus:outline-none"
            >
              Conta bancária
            </h2>
            <p className="m-0 text-sm leading-[1.45] text-admin-text-secondary">
              Os saques vão para esta conta.
            </p>
          </div>
        </header>

        {loadFailed ? (
          <p role="alert" className="m-0 text-sm text-admin-danger-text">
            Não foi possível carregar a conta bancária. Atualize a página.
          </p>
        ) : !view ? (
          <p role="status" className="m-0 text-sm text-admin-text-secondary">
            Carregando a conta bancária…
          </p>
        ) : (
          <div className="grid gap-3 rounded-xl border border-admin-border px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={readyLabel}>Conta em uso</p>
              <ToneBadge tone={tone}>{toneLabel}</ToneBadge>
            </div>
            {current ? (
              <dl className="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <Detail label="Banco">{current.bank}</Detail>
                <Detail label="Agência">{current.branch}</Detail>
                <Detail label="Conta">
                  <span className="font-mono">{current.number}</span>
                </Detail>
                {current.type && <Detail label="Tipo">{current.type}</Detail>}
                {current.holderName && (
                  <Detail label="Titular" wide>
                    {current.holderName}
                  </Detail>
                )}
              </dl>
            ) : (
              <p className="m-0 font-mono text-base text-admin-text">
                {view.maskedAccount ?? "Nenhuma conta cadastrada"}
              </p>
            )}
          </div>
        )}

        {notice && (
          <div
            role={
              notice.kind === "changed" || notice.kind === "confirming"
                ? "status"
                : "alert"
            }
            className={`grid gap-2 rounded-xl px-4 py-3 text-sm leading-[1.5] ${
              notice.kind === "changed"
                ? "bg-admin-success-subtle text-admin-success-text"
                : notice.kind === "confirming" ||
                    notice.kind === "unknown" ||
                    notice.kind === "unconfirmed"
                  ? "bg-admin-pending-subtle text-admin-pending-text"
                  : "bg-admin-danger-subtle text-admin-danger-text"
            }`}
          >
            <p className="m-0">{notice.text}</p>
            {(notice.kind === "confirming" ||
              notice.kind === "unknown" ||
              notice.kind === "unconfirmed") &&
              lastSent && (
                <AdminButton
                  type="button"
                  tone="secondary"
                  className="w-fit"
                  onClick={() => void verify(lastSent, true)}
                >
                  Verificar de novo
                </AdminButton>
              )}
            {notice.kind === "platform" && (
              <SupportLink className={`${receivingLink} w-fit`} />
            )}
          </div>
        )}

        {view && step === "idle" && (
          <div className="grid gap-2">
            {mayEdit ? (
              <>
                <AdminButton
                  type="button"
                  tone="secondary"
                  className="w-fit"
                  disabled={!canChange}
                  aria-describedby={
                    view.changeBlock ? `${id}-blocked` : undefined
                  }
                  onClick={openForm}
                >
                  Editar conta bancária
                </AdminButton>
                {view.changeBlock && (
                  <p
                    id={`${id}-blocked`}
                    className="m-0 text-sm text-admin-text-secondary"
                  >
                    {bankAccountChangeBlockedText}
                  </p>
                )}
              </>
            ) : (
              <p className="m-0 text-sm text-admin-text-secondary">
                {view.holderName
                  ? `Só ${view.holderName}, titular do recebimento, pode trocar esta conta.`
                  : "Só o titular do recebimento pode trocar esta conta."}
              </p>
            )}
          </div>
        )}

        {/* Kept mounted during the confirmation so "Voltar" keeps the typed data. */}
        {view &&
          (step === "form" || step === "review" || step === "sending") && (
            <form
              key={formKey}
              hidden={step !== "form"}
              onSubmit={review}
              onInput={(event) => {
                const name = (event.target as HTMLInputElement).name;
                if (name in fieldErrors)
                  setFieldErrors(({ [name as never]: _, ...rest }) => rest);
              }}
              noValidate
              aria-label="Nova conta bancária"
              className="grid gap-4"
            >
              <div className="grid gap-2">
                <p className="m-0 text-sm font-bold text-admin-text">
                  Nova conta
                </p>
                <div className="grid gap-1 rounded-xl bg-admin-subtle px-4 py-3 text-sm">
                  <p className="m-0 font-bold text-admin-text">
                    A conta precisa estar no seu CPF
                  </p>
                  <p className="m-0 text-admin-text-secondary">
                    {holderName}
                    {holderName && view.recipient?.maskedDocument && " · "}
                    {view.recipient?.maskedDocument && (
                      <span className="font-mono">
                        {view.recipient.maskedDocument}
                      </span>
                    )}
                  </p>
                  <p className="m-0 text-admin-text-secondary">
                    A Pagar.me recusa contas de outra pessoa.
                  </p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BankAccountFields
                  id={`${id}-change`}
                  busy={busy}
                  errors={fieldErrors}
                  bankHint={null}
                />
              </div>
              <div className="flex flex-wrap gap-3">
                <AdminButton type="submit" tone="primary">
                  Revisar troca
                </AdminButton>
                <AdminButton type="button" tone="secondary" onClick={cancel}>
                  Cancelar
                </AdminButton>
              </div>
            </form>
          )}

        {pending && (step === "review" || step === "sending") && (
          <div className="grid gap-4">
            <BankAccountReview
              account={{ ...pending.account, holderName }}
              title="Confira a nova conta"
              letterAsZero
              confirmed={reviewChecked}
              onConfirmedChange={(value) => {
                setReviewChecked(value);
                if (value) setReviewMissing(false);
              }}
              disabled={busy}
              error={
                reviewMissing
                  ? bankAccountCopy.reviewNeeded("trocar a conta")
                  : null
              }
              checkboxRef={reviewBox}
            />
            {busy && (
              <p role="status" className="sr-only">
                Trocando a conta…
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              {/* The proof is spent once sent: the dialog only opens to review. */}
              {step === "review" ? (
                <FinancialReauthenticationForm
                  siteId={siteId}
                  access={access}
                  sessionEpoch={sessionEpoch}
                  action="CONFIGURE_RECEIVING"
                  guard={guard}
                  request={request as never}
                  now={now}
                  label="Confirmar troca"
                  summary={
                    <p className="m-0">
                      {/* The same digits the review above shows. */}
                      {`A conta de recebimento passa a ser ${bankAccountReviewRows(
                        pending.account,
                        true,
                      )
                        .filter(([label]) =>
                          ["Banco", "Agência", "Conta", "Dígito"].includes(
                            label,
                          ),
                        )
                        .map(([label, value]) =>
                          label === "Banco"
                            ? value
                            : `${label.toLowerCase()} ${value}`,
                        )
                        .join(", ")}.`}
                    </p>
                  }
                  beforeOpen={() => {
                    if (reviewChecked) return true;
                    setReviewMissing(true);
                    reviewBox.current?.focus();
                    return false;
                  }}
                  onVerified={confirm}
                />
              ) : (
                <AdminButton type="button" tone="primary" disabled>
                  Trocando a conta…
                </AdminButton>
              )}
              <AdminButton
                type="button"
                tone="secondary"
                disabled={busy}
                onClick={() => {
                  setNotice(null);
                  setReviewChecked(false);
                  setReviewMissing(false);
                  setStep("form");
                  notify();
                }}
              >
                Voltar
              </AdminButton>
            </div>
          </div>
        )}
      </section>
      {view && <RecipientDetails id={id} recipient={view.recipient} />}
    </>
  );
}

function Detail({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`grid min-w-0 gap-0.5 ${wide ? "sm:col-span-2" : ""}`}>
      <dt className="text-[0.8rem] font-bold text-admin-text-secondary">
        {label}
      </dt>
      <dd className="m-0 break-words text-admin-text">{children}</dd>
    </div>
  );
}

/**
 * The registration Pagar.me holds, masked by the API. Pagar.me does not let
 * these fields be edited once filled, so only support can correct them.
 */
function RecipientDetails({
  id,
  recipient,
}: {
  id: string;
  recipient: ReceivingBankAccountView["recipient"];
}) {
  const place = [recipient?.city, recipient?.state].filter(Boolean).join("/");
  return (
    <section
      aria-labelledby={`${id}-recipient`}
      className={`${readyCard} grid gap-4 p-6 [@media(max-width:760px)]:p-5`}
    >
      <header className="flex items-start gap-4">
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-admin-accent-subtle text-admin-accent-hover"
        >
          <UserRound className="size-[18px]" />
        </span>
        <h2
          id={`${id}-recipient`}
          className="m-0 self-center text-base font-bold text-admin-text"
        >
          Dados do recebedor
        </h2>
      </header>
      {recipient ? (
        <dl className="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {recipient.name && (
            <Detail label="Nome" wide>
              {recipient.name}
            </Detail>
          )}
          {recipient.maskedDocument && (
            <Detail label="CPF">
              <span className="font-mono">{recipient.maskedDocument}</span>
            </Detail>
          )}
          {recipient.email && <Detail label="E-mail">{recipient.email}</Detail>}
          {recipient.maskedPhone && (
            <Detail label="Celular">
              <span className="font-mono">{recipient.maskedPhone}</span>
            </Detail>
          )}
          {place && <Detail label="Cidade">{place}</Detail>}
        </dl>
      ) : (
        <p className="m-0 text-sm text-admin-text-secondary">
          Não conseguimos ler os dados na Pagar.me agora. Atualize a página mais
          tarde.
        </p>
      )}
      <p className="m-0 text-sm leading-[1.5] text-admin-text-secondary">
        Esses dados ficam registrados na Pagar.me e não podem ser alterados por
        aqui. Para corrigir, fale com o suporte do EntreLaços.{" "}
        <SupportLink className={receivingLink}>Falar no WhatsApp</SupportLink>
      </p>
    </section>
  );
}
