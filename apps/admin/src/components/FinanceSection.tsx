import {
  type FinancialOverview,
  GIFT_PLATFORM_TARIFFS,
  type SiteAccess,
  type WithdrawalPage,
} from "@entrelacos/contracts";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  BalanceFigure,
  currentOverview,
  FinancialOverviewCard,
  OverviewNotice,
  ToReleaseLine,
} from "../features/finance/FinancialOverviewCard";
import { AdminButton } from "./AdminButton";
import { anticipationPending, releaseCopy, saoPauloToday } from "./cardRelease";
import { formatCents } from "./financialFlow";
import {
  canReadFinancialOverview,
  loadFinancialOverview,
} from "./financialOverview";
import {
  currentFinancialRead,
  observeFinancialRead,
  type ScopedFinancialRead,
} from "./financialRead";
import {
  GiftPaymentHistoryView,
  RecentGiftPurchases,
  useGiftPaymentHistory,
} from "./GiftPaymentHistoryView";
import type { HistoryPorts } from "./giftPaymentHistory";
import { isCurrentPanelSessionEpoch, panelActorOwner } from "./panelActor";
import { receivingTutorialClip } from "./panelTutorials";
import {
  ReadOnlyNote,
  readyCard,
  readyLabel,
  receivingPrimaryAction,
} from "./receivingUi";
import { TutorialVideoLink } from "./TutorialVideoLink";
import {
  RecentWithdrawals,
  WithdrawalHistoryView,
} from "./WithdrawalHistoryView";
import { WithdrawalSetup } from "./WithdrawalSetup";
import { reportWithdrawalNotReceived } from "./withdrawalClient";
import {
  loadWithdrawalHistory,
  type WithdrawalHistoryResult,
} from "./withdrawalHistory";

const withdrawalFee = formatCents(GIFT_PLATFORM_TARIFFS.withdrawalFeeCents);

type SessionFinancialRead<T> = ScopedFinancialRead<T> & {
  sessionEpoch: number | null;
};
export type FinanceLinkTarget = "payments" | "withdrawals";
// Router links come from the caller so this section stays router-agnostic.
export type FinanceLinks = (
  target: FinanceLinkTarget,
  label: string,
  variant?: "primary" | "link",
) => ReactNode;

export function FinanceSection({
  siteId,
  access,
  sessionEpoch = null,
  historyPorts,
  page = "overview",
  links,
  today = saoPauloToday(new Date()),
}: {
  siteId: string;
  access: SiteAccess | null;
  sessionEpoch?: number | null;
  historyPorts?: HistoryPorts;
  page?: "overview" | "payments" | "withdrawals";
  links?: FinanceLinks;
  /** São Paulo civil date; injected so tests never read the real clock. */
  today?: string;
}) {
  const [overviewRead, setOverviewRead] =
    useState<SessionFinancialRead<FinancialOverview> | null>(null);
  const [historyRead, setHistoryRead] =
    useState<SessionFinancialRead<WithdrawalPage> | null>(null);
  const [overviewRevision, setOverviewRevision] = useState(0);
  const [historyRevision, setHistoryRevision] = useState(0);
  // Gifts Pagar.me did not anticipate, among those the overview already loads.
  const [anticipationCount, setAnticipationCount] = useState(0);
  const [nextHistoryState, setNextHistoryState] = useState<
    "loading" | "error" | null
  >(null);
  const historyRequest = useRef(0);
  const eligible = canReadFinancialOverview(siteId, access);
  const liveScope = useRef({ siteId, access, sessionEpoch, eligible });
  liveScope.current = { siteId, access, sessionEpoch, eligible };
  const onFinancialChange = useCallback(() => {
    const live = liveScope.current;
    if (
      !live.eligible ||
      live.siteId !== siteId ||
      live.access !== access ||
      live.sessionEpoch !== sessionEpoch
    )
      return;
    setOverviewRevision((value) => value + 1);
    setHistoryRevision((value) => value + 1);
  }, [siteId, access, sessionEpoch]);
  useEffect(() => {
    if (!eligible) {
      setOverviewRead(null);
      return;
    }
    return observeFinancialRead(
      () => loadFinancialOverview(siteId, access),
      (result) =>
        setOverviewRead({
          siteId,
          access,
          sessionEpoch,
          revision: overviewRevision,
          result,
        }),
    );
  }, [siteId, access, eligible, sessionEpoch, overviewRevision]);
  useEffect(() => {
    setNextHistoryState(null);
    if (!eligible || page === "payments") {
      setHistoryRead(null);
      return;
    }
    const stop = observeFinancialRead(
      () => loadWithdrawalHistory(siteId, access),
      (result) =>
        setHistoryRead({
          siteId,
          access,
          sessionEpoch,
          revision: historyRevision,
          result,
        }),
    );
    return () => {
      historyRequest.current++;
      stop();
    };
  }, [siteId, access, eligible, sessionEpoch, historyRevision, page]);
  const overview = currentFinancialRead(
    overviewRead?.sessionEpoch === sessionEpoch ? overviewRead : null,
    siteId,
    access,
    overviewRevision,
  );
  const history = currentFinancialRead(
    historyRead?.sessionEpoch === sessionEpoch ? historyRead : null,
    siteId,
    access,
    historyRevision,
  );
  const historyResult: WithdrawalHistoryResult =
    history?.status === "ready"
      ? { status: "ready", ...history.value }
      : (history ?? { status: "loading" });
  async function loadMoreHistory(cursor: string) {
    if (
      !eligible ||
      history?.status !== "ready" ||
      history.value.nextCursor !== cursor ||
      !isCurrentPanelSessionEpoch(sessionEpoch)
    )
      return;
    const version = ++historyRequest.current;
    const current = () =>
      historyRequest.current === version &&
      isCurrentPanelSessionEpoch(sessionEpoch);
    setNextHistoryState("loading");
    try {
      const next = await loadWithdrawalHistory(
        siteId,
        access,
        undefined,
        cursor,
      );
      if (!current()) return;
      const combined = [
        ...new Map(
          [...history.value.withdrawals, ...next.withdrawals].map((item) => [
            item.id,
            item,
          ]),
        ).values(),
      ];
      setHistoryRead((previous) =>
        previous === historyRead && previous
          ? {
              ...previous,
              result: {
                status: "ready",
                value: { withdrawals: combined, nextCursor: next.nextCursor },
              },
            }
          : previous,
      );
      setNextHistoryState(null);
    } catch (cause) {
      if (!current()) return;
      panelActorOwner.reportFailure(cause, sessionEpoch);
      if (current()) setNextHistoryState("error");
    }
  }
  const overviewValue =
    overview?.status === "ready"
      ? currentOverview(siteId, access, overview.value)
      : null;
  const overviewLoading =
    eligible && (!overview || overview.status === "loading");
  const overviewFailed =
    overview?.status === "error" || overview?.status === "unavailable";
  const retryOverview = () => setOverviewRevision((value) => value + 1);
  const owner = eligible && access?.membershipRole === "OWNER";
  const canWithdraw =
    eligible &&
    access?.membershipRole === "SITE_ADMIN" &&
    access.capabilities.requestWithdrawal;
  const nothingToWithdraw =
    overviewValue?.availability === "CURRENT" &&
    overviewValue.availableCents === 0;
  if (page === "payments")
    return (
      <GiftPaymentHistoryView
        siteId={siteId}
        access={access}
        sessionEpoch={sessionEpoch}
        ports={historyPorts}
        totals={{ overview: overviewValue, loading: overviewLoading }}
      />
    );
  if (page === "overview")
    return (
      <div className="grid min-w-0 gap-5">
        {owner && (
          <ReadOnlyNote>
            Você está vendo como proprietário, só para consulta. Saques e dados
            cadastrais ficam com a pessoa titular dos recebimentos.
          </ReadOnlyNote>
        )}
        <FinancialOverviewCard
          siteId={siteId}
          access={access}
          overview={overview?.status === "ready" ? overview.value : null}
          loading={overviewLoading}
          error={overviewFailed}
          onRetry={retryOverview}
          withdrawAction={
            !canWithdraw ? undefined : nothingToWithdraw ? (
              // Nothing to withdraw yet: the action is shown, but disabled.
              <button type="button" className={receivingPrimaryAction} disabled>
                Sacar para minha conta
              </button>
            ) : (
              links?.("withdrawals", "Sacar para minha conta", "primary")
            )
          }
          paymentsLink={links?.("payments", "Ver pagamentos")}
          datesLink={links?.("payments", releaseCopy.seeDates)}
          anticipationPending={{
            count: anticipationCount,
            link: links?.("payments", releaseCopy.anticipation.seeGifts),
          }}
          today={today}
        />
        {eligible && (
          <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="grid min-w-0 content-start gap-1">
              <TutorialVideoLink
                className="justify-self-end"
                clip={receivingTutorialClip("payments")}
              />
              <RecentGifts
                siteId={siteId}
                access={access}
                sessionEpoch={sessionEpoch}
                ports={historyPorts}
                viewAll={links?.("payments", "Ver todos")}
                onAnticipationPending={setAnticipationCount}
              />
            </div>
            <div className="grid min-w-0 content-start gap-1">
              <TutorialVideoLink
                className="justify-self-end"
                clip={receivingTutorialClip("withdrawals")}
              />
              <RecentWithdrawals
                siteId={siteId}
                access={access}
                result={historyResult}
                viewAll={links?.("withdrawals", "Ver todos")}
              />
            </div>
          </div>
        )}
      </div>
    );
  return (
    <div className="grid min-w-0 gap-5">
      {eligible ? (
        <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section
            aria-labelledby="withdrawal-balance-title"
            className={`${readyCard} grid min-w-0 gap-[18px] px-7 py-[26px] [@media(max-width:760px)]:px-5`}
          >
            <h2 id="withdrawal-balance-title" className={readyLabel}>
              Disponível para saque
            </h2>
            <WithdrawalBalance
              loading={overviewLoading}
              failed={overviewFailed}
              overview={overviewValue}
              onRetry={retryOverview}
              datesLink={links?.("payments", releaseCopy.seeDates)}
              today={today}
            />
            {access?.membershipRole === "SITE_ADMIN" &&
            sessionEpoch !== null ? (
              <WithdrawalSetup
                siteId={siteId}
                access={access}
                sessionEpoch={sessionEpoch}
                onFinancialChange={onFinancialChange}
                collapsible
                availableCents={
                  overviewValue?.availability === "CURRENT"
                    ? overviewValue.availableCents
                    : null
                }
              />
            ) : (
              owner && (
                <p className="m-0 border-t border-admin-subtle pt-[18px] text-sm text-admin-text-secondary">
                  Você está vendo como proprietário, só para consulta. Os saques
                  ficam com a pessoa titular dos recebimentos.
                </p>
              )
            )}
          </section>
          <aside
            aria-labelledby="withdrawal-help-title"
            className={`${readyCard} grid min-w-0 gap-2.5 p-[22px]`}
          >
            <h2
              id="withdrawal-help-title"
              className="m-0 text-base font-bold text-admin-text"
            >
              Como funciona o saque
            </h2>
            <ol className="m-0 grid list-decimal gap-2 pl-[18px] text-sm leading-[1.5] text-admin-text marker:text-admin-text-secondary">
              <li>
                Escolha o valor e confira na prévia a tarifa de {withdrawalFee}{" "}
                e o valor líquido.
              </li>
              <li>Confirme com sua senha do Entrelaços.</li>
              <li>
                O valor é transferido para a conta bancária cadastrada no seu
                CPF.
              </li>
            </ol>
            {/* The holder needs no reminder; the owner has a read-only note. */}
            {!canWithdraw && !owner && (
              <p className="m-0 text-[13px] text-admin-text-secondary">
                Só a pessoa titular dos recebimentos pode sacar.
              </p>
            )}
          </aside>
        </div>
      ) : (
        <OverviewNotice title="Acesso financeiro restrito">
          <p className="m-0">
            Apenas os administradores autorizados deste casamento podem
            consultar valores e movimentações.
          </p>
        </OverviewNotice>
      )}
      <WithdrawalHistoryView
        siteId={siteId}
        access={access}
        result={historyResult}
        onRefresh={() => setHistoryRevision((value) => value + 1)}
        onLoadMore={loadMoreHistory}
        loadingMore={nextHistoryState === "loading"}
        pageError={nextHistoryState === "error"}
        onReportNotReceived={
          access?.membershipRole === "SITE_ADMIN"
            ? (withdrawalId) =>
                reportWithdrawalNotReceived(siteId, withdrawalId)
            : undefined
        }
      />
    </div>
  );
}

function WithdrawalBalance({
  loading,
  failed,
  overview,
  onRetry,
  datesLink,
  today,
}: {
  datesLink?: ReactNode;
  today: string;
  loading: boolean;
  failed: boolean;
  overview: FinancialOverview | null;
  onRetry: () => void;
}) {
  if (loading)
    return (
      <p role="status" className="m-0 text-[15px] text-admin-text-secondary">
        Consultando o saldo…
      </p>
    );
  if (!overview)
    return (
      <div className="grid gap-2">
        <p
          role={failed ? "alert" : "status"}
          className="m-0 text-[15px] text-admin-text"
        >
          Não foi possível confirmar o saldo agora.
        </p>
        <div>
          <AdminButton type="button" tone="secondary" onClick={onRetry}>
            Tentar novamente
          </AdminButton>
        </div>
      </div>
    );
  return (
    <div className="grid gap-2">
      <BalanceFigure overview={overview} size="md" />
      <ToReleaseLine overview={overview} datesLink={datesLink} today={today} />
    </div>
  );
}

// Exported for tests.
export function RecentGifts({
  siteId,
  access,
  sessionEpoch,
  ports,
  viewAll,
  onAnticipationPending,
}: {
  siteId: string;
  access: SiteAccess | null;
  sessionEpoch: number | null;
  ports?: HistoryPorts;
  viewAll: ReactNode;
  /** How many loaded gifts Pagar.me did not anticipate (no extra read). */
  onAnticipationPending?: (count: number) => void;
}) {
  const history = useGiftPaymentHistory({
    siteId,
    access,
    sessionEpoch,
    ports,
  });
  const pending = history.allowed
    ? history.state.purchases.filter(anticipationPending).length
    : 0;
  useEffect(() => {
    onAnticipationPending?.(pending);
    // Gone with this list: the balance card must not keep an old count.
    return () => onAnticipationPending?.(0);
  }, [pending, onAnticipationPending]);
  return <RecentGiftPurchases history={history} viewAll={viewAll} />;
}
