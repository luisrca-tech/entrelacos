import {
  type ReceivingBankAccountChangeAccount,
  type ReceivingBankAccountView,
  receivingBankAccountChangeResultSchema,
  receivingBankAccountResponseSchema,
  type SiteAccess,
} from "@entrelacos/contracts";
import { Landmark } from "lucide-react";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError, apiRequest } from "../lib/apiClient";
import { AdminButton } from "./AdminButton";
import {
  FinancialReauthenticationForm,
  type FinancialReauthenticationHandle,
} from "./FinancialReauthenticationForm";
import type { FinancialReauthenticationGuard } from "./financialReauthenticationClient";
import { BankAccountFields } from "./ReceivingSteps";
import {
  type BankAccountChangeProblem,
  type BankAccountFieldErrors,
  bankAccountChangeProblem,
  describeBankAccountChange,
  readBankAccountChange,
} from "./receivingBankAccountForm";
import { readyCard, readyLabel, ToneBadge, type ToneName } from "./receivingUi";

type Request = (
  path: string,
  options?: { method?: string; body?: unknown },
) => Promise<unknown>;

type Step = "idle" | "form" | "review" | "sending";
type Notice =
  | { kind: "changed"; text: string }
  | { kind: "confirming"; text: string }
  | BankAccountChangeProblem;

const bankStateTone: Record<
  ReceivingBankAccountView["bankState"],
  [ToneName, string]
> = {
  VERIFIED: ["success", "Verificada"],
  PENDING: ["pending", "Em verificação"],
  UNVERIFIED: ["neutral", "Não verificada"],
  REJECTED: ["danger", "Recusada"],
};

const sameDocumentNote =
  "A nova conta precisa estar no mesmo CPF do titular do recebimento. A Pagar.me recusa contas de outra pessoa.";
const blockedReason =
  "Há um saque em andamento. Você poderá alterar a conta quando ele for concluído.";

/**
 * "Conta bancária" on the receiving settings page: the masked payout account
 * and, for the receiving holder, the change flow (form, review with password,
 * outcome). `id="bank-account"` is linked from failed withdrawal details.
 */
export function ReceivingBankAccount({
  siteId,
  access,
  sessionEpoch,
  request = apiRequest as Request,
  now,
}: {
  siteId: string;
  access: SiteAccess | null;
  sessionEpoch: number | null;
  request?: Request;
  now?: () => number;
}) {
  const id = useId();
  const [view, setView] = useState<ReceivingBankAccountView | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [pending, setPending] =
    useState<ReceivingBankAccountChangeAccount | null>(null);
  const [fieldErrors, setFieldErrors] = useState<BankAccountFieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [formKey, setFormKey] = useState(0);
  const authentication = useRef<FinancialReauthenticationHandle | null>(null);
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

  const canChange = !!view?.isHolder && view.changeBlock === null;
  const notify = useCallback(() => {
    for (const listener of listeners.current) listener();
  }, []);
  // The password proof is only valid for this review: same holder, no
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
      return;
    }
    setFieldErrors({});
    setPending(result.account);
    setNotice(null);
    setStep("review");
  }
  async function confirm() {
    if (!pending) return;
    const reauthenticationToken =
      authentication.current?.consumeProof() ?? null;
    if (!reauthenticationToken) {
      setNotice({
        kind: "auth",
        text: "Confirme sua senha antes de alterar a conta.",
      });
      return;
    }
    setStep("sending");
    setNotice(null);
    try {
      const result = receivingBankAccountChangeResultSchema.parse(
        await request(path, {
          method: "POST",
          body: {
            bankAccount: pending,
            reauthenticationToken,
            confirmSameHolderDocument: true,
          },
        }),
      );
      setPending(null);
      setFormKey((value) => value + 1);
      setStep("idle");
      if (result.outcome === "CHANGED") {
        setView(result.bankAccount);
        setNotice({
          kind: "changed",
          text: `Conta bancária alterada. Os próximos saques vão para ${result.bankAccount.maskedAccount ?? "a nova conta"}.`,
        });
      } else {
        setNotice({
          kind: "confirming",
          text: "A Pagar.me ainda não confirmou a alteração. Estamos conferindo: não envie de novo. Atualize esta página em alguns minutos para ver a conta em uso.",
        });
      }
    } catch (cause) {
      const problem = bankAccountChangeProblem(cause);
      setNotice(problem);
      if (problem.kind === "rejected") {
        setFieldErrors(problem.fieldErrors ?? {});
        setStep("form");
      } else if (problem.kind === "auth") {
        setStep("review");
      } else {
        setStep("idle");
        setPending(null);
        if (problem.kind === "blocked" || problem.kind === "holder")
          load().then(setView, () => {});
      }
      if (cause instanceof ApiError && cause.status === 401)
        setNotice({
          kind: "auth",
          text: "Sua sessão expirou. Entre novamente para alterar a conta.",
        });
    }
  }

  const summary = pending ? describeBankAccountChange(pending) : null;
  const [tone, toneLabel] = bankStateTone[view?.bankState ?? "UNVERIFIED"];
  const busy = step === "sending";
  return (
    <section
      id="bank-account"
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
            className="m-0 text-base font-bold text-admin-text"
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
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-admin-border px-4 py-3">
          <div className="grid gap-0.5">
            <p className={readyLabel}>Conta em uso</p>
            <p className="m-0 font-mono text-base text-admin-text">
              {view.maskedAccount ?? "Nenhuma conta cadastrada"}
            </p>
          </div>
          <ToneBadge tone={tone}>{toneLabel}</ToneBadge>
        </div>
      )}

      {notice && (
        <p
          role={
            notice.kind === "changed" || notice.kind === "confirming"
              ? "status"
              : "alert"
          }
          className={`m-0 rounded-xl px-4 py-3 text-sm leading-[1.5] ${
            notice.kind === "changed"
              ? "bg-admin-success-subtle text-admin-success-text"
              : notice.kind === "confirming"
                ? "bg-admin-pending-subtle text-admin-pending-text"
                : "bg-admin-danger-subtle text-admin-danger-text"
          }`}
        >
          {notice.text}
        </p>
      )}

      {view && step === "idle" && (
        <div className="grid gap-2">
          {view.isHolder ? (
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
                Alterar conta bancária
              </AdminButton>
              {view.changeBlock && (
                <p
                  id={`${id}-blocked`}
                  className="m-0 text-sm text-admin-text-secondary"
                >
                  {blockedReason}
                </p>
              )}
            </>
          ) : (
            <p className="m-0 text-sm text-admin-text-secondary">
              Só o titular do recebimento pode alterar a conta bancária.
            </p>
          )}
        </div>
      )}

      {/* Kept mounted during the review so "Voltar e corrigir" keeps the typed data. */}
      {view && (step === "form" || step === "review" || step === "sending") && (
        <form
          key={formKey}
          hidden={step !== "form"}
          onSubmit={review}
          noValidate
          aria-label="Nova conta bancária"
          className="grid gap-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <BankAccountFields
              id={`${id}-change`}
              busy={busy}
              errors={fieldErrors}
              bankHint={sameDocumentNote}
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <AdminButton type="submit" tone="primary">
              Revisar alteração
            </AdminButton>
            <AdminButton type="button" tone="secondary" onClick={cancel}>
              Cancelar
            </AdminButton>
          </div>
        </form>
      )}

      {summary && (step === "review" || step === "sending") && (
        <div className="grid gap-4">
          <div className="grid gap-2">
            <p className="m-0 text-sm font-bold text-admin-text">
              Confira a nova conta
            </p>
            <dl className="m-0 grid gap-x-6 gap-y-2 rounded-xl border border-admin-border px-4 py-3 text-sm sm:grid-cols-[auto_1fr]">
              <dt className="font-bold text-admin-text-secondary">Banco</dt>
              <dd className="m-0 text-admin-text">{summary.bank}</dd>
              <dt className="font-bold text-admin-text-secondary">Agência</dt>
              <dd className="m-0 text-admin-text">{summary.branch}</dd>
              <dt className="font-bold text-admin-text-secondary">Conta</dt>
              <dd className="m-0 text-admin-text">{summary.account}</dd>
              <dt className="font-bold text-admin-text-secondary">Tipo</dt>
              <dd className="m-0 text-admin-text">{summary.type}</dd>
            </dl>
            <p className="m-0 text-sm leading-[1.5] text-admin-text-secondary">
              {sameDocumentNote}
            </p>
          </div>
          <FinancialReauthenticationForm
            siteId={siteId}
            access={access}
            sessionEpoch={sessionEpoch}
            action="CONFIGURE_RECEIVING"
            guard={guard}
            request={request as never}
            now={now}
            hint="Confirme sua senha para alterar a conta que recebe os saques."
            ref={authentication}
          />
          <div className="flex flex-wrap gap-3">
            <AdminButton
              type="button"
              tone="primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? "Alterando…" : "Confirmar alteração"}
            </AdminButton>
            <AdminButton
              type="button"
              tone="secondary"
              disabled={busy}
              onClick={() => {
                setNotice(null);
                setStep("form");
                notify();
              }}
            >
              Voltar e corrigir
            </AdminButton>
          </div>
        </div>
      )}
    </section>
  );
}
