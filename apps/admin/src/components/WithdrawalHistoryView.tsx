import type {
  SiteAccess,
  WithdrawalIntent,
  WithdrawalNotReceivedReport,
} from "@entrelacos/contracts";
import { showSandboxNotice } from "@entrelacos/ui";
import { RefreshCw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ApiError } from "../lib/apiClient";
import { supportWhatsAppUrl } from "../lib/supportContact";
import { canReadFinancialOverview } from "./financialOverview";
import { LoadMoreButton } from "./LoadMoreButton";
import {
  readyCard,
  readyCardTitle,
  readyQuietButton,
  receivingLink,
  ToneBadge,
  type ToneName,
} from "./receivingUi";
import { useSupportSite } from "./SupportLink";
import {
  WithdrawalResultDetail,
  withdrawalResultCopy,
} from "./WithdrawalResultNotice";
import { withdrawalAmountRows } from "./withdrawalAmountRows";
import {
  withdrawalDispatchCopy,
  withdrawalDispatchNotice,
} from "./withdrawalDispatchCopy";
import { withdrawalFlowCopy } from "./withdrawalFlowCopy";
import type { WithdrawalHistoryResult } from "./withdrawalHistory";
import { parseWithdrawalHistory } from "./withdrawalHistory";

const currency = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const dateFormatter = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});

const stateLabels: Record<WithdrawalIntent["state"], string> = {
  REQUESTED: "Solicitado",
  AWAITING_AUTHORIZATION: "Aguardando autorização",
  PROCESSING: "Em processamento",
  COMPLETED: "Concluído pelo provedor",
  FAILED: "Falha informada",
  CANCELLED: "Cancelado",
  UNKNOWN: "Resultado em verificação",
};
const badges: Record<WithdrawalIntent["state"], [string, ToneName]> = {
  REQUESTED: ["Solicitado", "pending"],
  AWAITING_AUTHORIZATION: ["Aguardando autorização", "pending"],
  PROCESSING: ["Em processamento", "pending"],
  COMPLETED: ["Concluído", "success"],
  FAILED: ["Não concluído", "danger"],
  CANCELLED: ["Cancelado", "neutral"],
  UNKNOWN: ["Em verificação", "pending"],
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Data indisponível"
    : dateFormatter.format(date);
}
function netAmount(withdrawal: WithdrawalIntent) {
  return currency.format(
    (withdrawal.settlement?.netCents ?? withdrawal.netCents) / 100,
  );
}

export function WithdrawalStateBadge({
  state,
}: {
  state: WithdrawalIntent["state"];
}) {
  const [label, tone] = badges[state];
  return <ToneBadge tone={tone}>{label}</ToneBadge>;
}

type ReportNotReceived = (
  withdrawalId: string,
) => Promise<WithdrawalNotReceivedReport>;

const noticeLink = `${receivingLink} cursor-pointer whitespace-nowrap border-0 bg-transparent p-0 text-[13px] disabled:cursor-wait disabled:opacity-60`;

/**
 * The one line under a late withdrawal, outside the record's summary so its
 * action never toggles the details: "Não recebi" until the couple tells the
 * team, then the day they did and a WhatsApp link with the same data.
 */
function LateNotice({
  withdrawal,
  reported,
  onReport,
  onStale,
}: {
  withdrawal: WithdrawalIntent;
  reported: { on: string; report: WithdrawalNotReceivedReport } | null;
  onReport?: () => Promise<void>;
  /** Reads the history again when the withdrawal changed under the click. */
  onStale?: () => void;
}) {
  const site = useSupportSite();
  const [state, setState] = useState<"idle" | "sending" | "failed">("idle");
  if (reported) {
    const { on, report } = reported;
    return (
      <p className="m-0 mt-1 text-[13px] text-admin-text-secondary">
        {withdrawalDispatchCopy.reported(on)}{" "}
        <a
          href={supportWhatsAppUrl(site, {
            topic: "withdrawal_not_received",
            withdrawal: {
              netCents: withdrawal.netCents,
              requestedAt: new Date(withdrawal.createdAt),
              transferReference: report.transferReference,
            },
          })}
          target="_blank"
          rel="noopener noreferrer"
          className={noticeLink}
        >
          {withdrawalDispatchCopy.whatsApp}
        </a>
      </p>
    );
  }
  return (
    <>
      <p className="m-0 mt-1 text-[13px] text-admin-text-secondary">
        {withdrawalDispatchCopy.late}
        {onReport && (
          <>
            {" "}
            <button
              type="button"
              className={noticeLink}
              disabled={state === "sending"}
              aria-busy={state === "sending" || undefined}
              onClick={async () => {
                setState("sending");
                try {
                  await onReport();
                  setState("idle");
                } catch (error) {
                  // Settled or gone meanwhile: retrying cannot help, the
                  // fresh history can. "Not late yet" by the server clock
                  // stays an error, or a fast browser clock would loop.
                  if (
                    onStale &&
                    error instanceof ApiError &&
                    (error.code === "WITHDRAWAL_NOT_FOUND" ||
                      error.code === "WITHDRAWAL_NOT_PROCESSING")
                  ) {
                    setState("idle");
                    onStale();
                  } else setState("failed");
                }
              }}
            >
              {withdrawalDispatchCopy.notReceived}
            </button>
          </>
        )}
      </p>
      {state === "failed" && (
        <p role="alert" className="m-0 mt-1 text-[13px] text-admin-danger-text">
          {withdrawalDispatchCopy.reportFailed}
        </p>
      )}
    </>
  );
}

function WithdrawalRecord({
  withdrawal,
  now,
  onReportNotReceived,
  onRefresh,
}: {
  withdrawal: WithdrawalIntent;
  now: number;
  onReportNotReceived?: ReportNotReceived;
  onRefresh?: () => void;
}) {
  const result = withdrawalResultCopy(withdrawal);
  // The answer of a click, until the next history read carries it.
  const [reported, setReported] = useState<WithdrawalNotReceivedReport>();
  const report = withdrawal.notReceivedReport ?? reported;
  const notice = withdrawalDispatchNotice(
    { ...withdrawal, notReceivedReport: report },
    now,
  );
  const dispatch =
    withdrawal.state === "UNKNOWN"
      ? withdrawalFlowCopy.waitVerification
      : notice?.kind === "text"
        ? notice.text
        : null;
  return (
    <li className="border-t border-admin-subtle px-6 py-4 [@media(max-width:760px)]:px-5">
      <details className="group">
        <summary className="flex min-w-0 cursor-pointer list-none flex-wrap items-center gap-x-[18px] gap-y-2 [&::-webkit-details-marker]:hidden">
          <span className="grid min-w-0 flex-[1_1_12rem] gap-0.5">
            <strong className="text-[15px] text-admin-text">
              {netAmount(withdrawal)}
            </strong>
            <span className="text-[13px] text-admin-text-secondary">
              <time dateTime={withdrawal.createdAt}>
                {formatDate(withdrawal.createdAt)}
              </time>
            </span>
            {dispatch && (
              <span className="text-[13px] text-admin-text-secondary">
                {dispatch}
              </span>
            )}
          </span>
          <WithdrawalStateBadge state={withdrawal.state} />
          <span className="text-sm font-semibold text-admin-accent-hover underline underline-offset-4">
            <span className="group-open:hidden">Detalhes</span>
            <span className="hidden group-open:inline">Ocultar detalhes</span>
          </span>
        </summary>
        <div className="mt-3 grid gap-3 rounded-xl bg-admin-canvas px-4 py-3.5 text-sm">
          {showSandboxNotice(withdrawal.mode) && (
            <p className="m-0 text-admin-text-secondary">
              Sandbox — valores de teste, sem movimentação de dinheiro real.
            </p>
          )}
          <dl className="m-0 grid gap-2">
            {[
              ...withdrawalAmountRows(withdrawal).map(([label, cents]) => [
                label,
                currency.format(cents / 100),
              ]),
              // The badge names an ended or unconfirmed withdrawal and the
              // text below explains it.
              ...(result ? [] : [["Status", stateLabels[withdrawal.state]]]),
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-admin-text">{label}</dt>
                <dd className="m-0 text-right font-semibold text-admin-text">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {withdrawal.settlement && withdrawal.settlement.releasedCents > 0 && (
            <p className="m-0 text-admin-text-secondary">
              Reserva liberada:{" "}
              {currency.format(withdrawal.settlement.releasedCents / 100)}. O
              limite aprovado foi{" "}
              {currency.format(withdrawal.amountCents / 100)}.
            </p>
          )}
          {result?.summary && (
            <p className="m-0 font-semibold text-admin-text">
              {result.summary}
            </p>
          )}
          {result && (
            <WithdrawalResultDetail
              copy={result}
              siteId={withdrawal.siteId}
              className="m-0 text-admin-text-secondary"
            />
          )}
          <p className="m-0 text-admin-text-secondary">
            Solicitado em{" "}
            <time dateTime={withdrawal.createdAt}>
              {formatDate(withdrawal.createdAt)}
            </time>
            . Atualizado em{" "}
            <time dateTime={withdrawal.updatedAt}>
              {formatDate(withdrawal.updatedAt)}
            </time>
            .
          </p>
          {withdrawal.state === "COMPLETED" && (
            <p className="m-0 text-admin-text-secondary">
              A conclusão informada pelo provedor não confirma o crédito na
              conta bancária.
            </p>
          )}
        </div>
      </details>
      {(notice?.kind === "late" || notice?.kind === "reported") && (
        <LateNotice
          withdrawal={withdrawal}
          reported={
            notice.kind === "reported" && report
              ? { on: notice.reportedOn, report }
              : null
          }
          onReport={
            onReportNotReceived &&
            (async () => setReported(await onReportNotReceived(withdrawal.id)))
          }
          onStale={onRefresh}
        />
      )}
    </li>
  );
}

function readWithdrawals(
  siteId: string,
  access: SiteAccess | null,
  result: WithdrawalHistoryResult,
) {
  const authorized = canReadFinancialOverview(siteId, access);
  if (!authorized || result.status !== "ready")
    return { authorized, withdrawals: null, invalid: false };
  try {
    return {
      authorized,
      withdrawals: parseWithdrawalHistory(siteId, {
        withdrawals: result.withdrawals,
      }),
      invalid: false,
    };
  } catch {
    return { authorized, withdrawals: null, invalid: true };
  }
}

function HistoryMessage({
  result,
  invalid,
}: {
  result: WithdrawalHistoryResult;
  invalid: boolean;
}) {
  const className =
    "m-0 border-t border-admin-subtle px-6 py-4 text-sm text-admin-text-secondary";
  if (invalid || result.status === "error")
    return (
      <p role="alert" className={className}>
        Não foi possível consultar o histórico de saques.
      </p>
    );
  if (result.status === "loading")
    return (
      <p role="status" className={className}>
        Consultando o histórico de saques…
      </p>
    );
  if (result.status === "unavailable")
    return (
      <p role="status" className={className}>
        Histórico de saques indisponível. A consulta não confirmou se existem
        saques.
      </p>
    );
  return <p className={className}>Ainda não há saques registrados.</p>;
}

export function WithdrawalHistoryView({
  siteId,
  access,
  result,
  onRefresh,
  onLoadMore,
  loadingMore,
  pageError,
  now = Date.now,
  onReportNotReceived,
}: {
  siteId: string;
  access: SiteAccess | null;
  result: WithdrawalHistoryResult;
  onRefresh?: () => void;
  onLoadMore?: (cursor: string) => Promise<void>;
  loadingMore?: boolean;
  pageError?: boolean;
  /** Clock for the dispatch forecast; read once per render. */
  now?: () => number;
  /** "Não recebi" on a late withdrawal; absent for read-only viewers. */
  onReportNotReceived?: ReportNotReceived;
}) {
  const { authorized, withdrawals, invalid } = readWithdrawals(
    siteId,
    access,
    result,
  );
  const renderedAt = now();
  return (
    <section
      aria-labelledby="withdrawal-history-title"
      className={`${readyCard} grid py-2`}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-6 pt-3.5 pb-2.5 [@media(max-width:760px)]:px-5">
        <h2 id="withdrawal-history-title" className={readyCardTitle}>
          {authorized ? "Histórico de saques" : "Acesso financeiro restrito"}
        </h2>
        {authorized && onRefresh && (
          <button
            type="button"
            className={readyQuietButton}
            disabled={result.status === "loading"}
            onClick={onRefresh}
          >
            <RefreshCw aria-hidden="true" className="size-3.5" />
            Atualizar
          </button>
        )}
      </div>
      {!authorized ? (
        <p
          role="status"
          className="m-0 border-t border-admin-subtle px-6 py-4 text-sm text-admin-text-secondary"
        >
          Apenas os administradores autorizados deste casamento podem consultar
          valores e movimentações.
        </p>
      ) : withdrawals && withdrawals.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {withdrawals.map((withdrawal) => (
            <WithdrawalRecord
              key={withdrawal.id}
              withdrawal={withdrawal}
              now={renderedAt}
              onReportNotReceived={onReportNotReceived}
              onRefresh={onRefresh}
            />
          ))}
        </ul>
      ) : (
        <HistoryMessage result={result} invalid={invalid} />
      )}
      {authorized &&
        !invalid &&
        result.status === "ready" &&
        result.nextCursor &&
        onLoadMore && (
          <div className="grid justify-items-start gap-2 px-6 pb-3">
            {pageError && (
              <p role="alert" className="m-0 text-sm text-admin-danger-text">
                Não foi possível carregar mais saques.
              </p>
            )}
            <LoadMoreButton
              cursor={result.nextCursor}
              onLoad={onLoadMore}
              loading={loadingMore}
              manualOnly={pageError}
              label="Carregar mais saques"
            />
          </div>
        )}
    </section>
  );
}

// Overview list: the three latest withdrawals from the same history read.
export function RecentWithdrawals({
  siteId,
  access,
  result,
  viewAll,
}: {
  siteId: string;
  access: SiteAccess | null;
  result: WithdrawalHistoryResult;
  viewAll: ReactNode;
}) {
  const { authorized, withdrawals, invalid } = readWithdrawals(
    siteId,
    access,
    result,
  );
  const recent = withdrawals?.slice(0, 3) ?? [];
  return (
    <section
      aria-labelledby="recent-withdrawals-title"
      className={`${readyCard} grid content-start py-2`}
    >
      <div className="flex items-center justify-between gap-3 px-6 pt-3.5 pb-2.5">
        <h2 id="recent-withdrawals-title" className={readyCardTitle}>
          Últimos saques
        </h2>
        {authorized && recent.length > 0 && viewAll}
      </div>
      {authorized && recent.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {recent.map((withdrawal) => (
            <li
              key={withdrawal.id}
              className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-1 border-t border-admin-subtle px-6 py-3.5"
            >
              <span className="grid min-w-0 flex-1 gap-0.5">
                <strong className="text-[15px] text-admin-text">
                  {netAmount(withdrawal)}
                </strong>
                <time
                  dateTime={withdrawal.createdAt}
                  className="text-[13px] text-admin-text-secondary"
                >
                  {formatDate(withdrawal.createdAt)}
                </time>
              </span>
              <WithdrawalStateBadge state={withdrawal.state} />
            </li>
          ))}
        </ul>
      ) : authorized ? (
        <HistoryMessage result={result} invalid={invalid} />
      ) : (
        <p
          role="status"
          className="m-0 border-t border-admin-subtle px-6 py-4 text-sm text-admin-text-secondary"
        >
          Acesso financeiro restrito.
        </p>
      )}
    </section>
  );
}
