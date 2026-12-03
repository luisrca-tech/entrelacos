import type {
  FinancialOverview,
  GiftPurchaseHistoryPayment,
  GiftPurchaseHistoryPurchase,
} from "@entrelacos/contracts";
import {
  Badge,
  Dialog,
  DialogTitle,
  showSandboxNotice,
  toast,
} from "@entrelacos/ui";
import { Eye, Gift, Search } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { adminStyles } from "../lib/adminStyles";
import { supportWhatsAppUrl } from "../lib/supportContact";
import { AdminButton } from "./AdminButton";
import { AdminDialogContent } from "./AdminDialog";
import {
  anticipationPending,
  anticipationPendingInstallments,
  anticipationReleaseOn,
  formatCivilDate,
  isReleased,
  purchaseReleaseState,
  releaseBadge,
  releaseCopy,
  releasePill,
  saoPauloToday,
  toReleaseCents,
} from "./cardRelease";
import { financialFlow, formatCents, purchaseNetCents } from "./financialFlow";
import {
  createGiftPaymentHistoryController,
  createGiftPaymentHistorySession,
  type GiftPaymentHistoryState,
  type HistoryPorts,
  type HistoryViewerScope,
} from "./giftPaymentHistory";
import {
  filterLoadedGiftPurchases,
  type GiftPurchaseMethodFilter,
} from "./giftPurchaseFilters";
import { LoadMoreButton } from "./LoadMoreButton";
import {
  readyCard,
  readyLinkButton,
  readyQuietButton,
  receivingField,
} from "./receivingUi";
import { useSupportSite } from "./SupportLink";

const date = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const shortDate = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});
const sampleLabels: Record<
  GiftPurchaseHistoryPayment["recordedState"],
  string
> = {
  UNKNOWN: "Situação do pagamento não confirmada",
  PENDING: "Aguardando o pagamento",
  CONFIRMED: "Pagamento confirmado, aguardando liberação",
  RECEIVED: "Pagamento recebido",
  RESTRICTED: "Pagamento estornado ou cancelado",
};
// Status shown for a payment sample. V2 payments distinguish money still
// waiting for the split (card payments until the anticipation is credited,
// or each installment when it is not anticipated) from payments held for
// review.
export function historySampleStatus(
  sample: GiftPurchaseHistoryPayment,
): string {
  const v2 = sample.expectedRecipientSplitCents !== undefined;
  if (
    v2 &&
    (sample.recordedState === "RESTRICTED" || sample.splitDivergenceBlocked)
  )
    return "Em análise";
  if (
    v2 &&
    (sample.recordedState === "CONFIRMED" ||
      sample.recordedState === "RECEIVED") &&
    sample.recipientNetCents === null
  )
    return releaseCopy.toRelease;
  return sampleLabels[sample.recordedState];
}
const sampleDots: Record<GiftPurchaseHistoryPayment["recordedState"], string> =
  {
    UNKNOWN: "bg-admin-border-strong",
    PENDING: "bg-admin-border-strong",
    CONFIRMED: "bg-admin-pending/50",
    RECEIVED: "bg-admin-success",
    RESTRICTED: "bg-admin-danger",
  };
function amount(value: number | null) {
  return value === null ? "Não registrado" : formatCents(value);
}
function micros(value: string) {
  return new Date(Number(BigInt(value) / 1000n));
}
export function instant(value: string | null, format = date) {
  return value === null ? "Data não registrada" : format.format(micros(value));
}
export function methodLabel(
  method: "PIX" | "CREDIT_CARD",
  installmentCount = 1,
) {
  if (method === "PIX") return "Pix";
  return installmentCount > 1 ? `Cartão em ${installmentCount}x` : "Cartão";
}
const masked: GiftPaymentHistoryState = {
  status: "denied",
  busy: false,
  admissions: 0,
  purchases: [],
  nextIndexCursor: null,
  nextDetailCursor: null,
  indexReadCount: null,
  detail: null,
};

// Owns one purchase-history controller; every read keeps the existing guards.
export function useGiftPaymentHistory(
  props: HistoryViewerScope & { ports?: HistoryPorts },
) {
  const session = useRef<ReturnType<
    typeof createGiftPaymentHistorySession
  > | null>(null);
  if (!session.current) session.current = createGiftPaymentHistorySession();
  const stableSession = session.current;
  const defaults = useRef<HistoryPorts>({});
  const ports = props.ports ?? defaults.current;
  const controller = useRef<ReturnType<
    typeof createGiftPaymentHistoryController
  > | null>(null);
  const [, redraw] = useReducer((value) => value + 1, 0);
  const native = stableSession.inspect(props, ports);
  let owner: HistoryPorts["owner"],
    request: HistoryPorts["request"],
    clock: HistoryPorts["now"];
  try {
    owner = ports.owner;
    request = ports.request;
    clock = ports.now;
  } catch {}
  // biome-ignore lint/correctness/useExhaustiveDependencies: Mutable port identities and native snapshots fence same-object replacements.
  useLayoutEffect(() => {
    const detach = stableSession.attach();
    const next = createGiftPaymentHistoryController(
      {
        siteId: props.siteId,
        access: props.access,
        sessionEpoch: props.sessionEpoch,
      },
      () => redraw(),
      ports,
      stableSession,
    );
    controller.current = next;
    redraw();
    // A discarded StrictMode setup must not dispatch the initial read.
    void Promise.resolve().then(() => next.loadFirstIndex());
    return () => {
      next.dispose();
      if (controller.current === next) controller.current = null;
      detach();
    };
  }, [
    props.siteId,
    props.access,
    props.sessionEpoch,
    ports,
    owner,
    request,
    clock,
    native?.snapshot,
    stableSession,
  ]);
  const bound = !!controller.current?.isBoundTo(props, ports);
  const active = bound ? controller.current : null;
  const state = active?.getState() ?? {
    ...masked,
    status: native ? "unavailable" : "denied",
  };
  return {
    bound,
    active,
    state,
    allowed: state.status !== "denied",
    disabled: !active || state.busy,
  };
}

const paidStates = new Set<GiftPurchaseHistoryPayment["recordedState"]>([
  "CONFIRMED",
  "RECEIVED",
]);

// The release view applies once a guest payment is recorded as paid and the
// release state is known (V2 card or Pix); other purchases keep the samples.
function releaseView(
  purchase: GiftPurchaseHistoryPurchase,
  samples: readonly GiftPurchaseHistoryPayment[],
  today: string,
) {
  const state = purchaseReleaseState(purchase);
  const paid = samples
    .filter(
      (sample) =>
        paidStates.has(sample.recordedState) && sample.observedAtMicros,
    )
    .map((sample) => ({
      at: BigInt(sample.observedAtMicros as string),
      paymentId: sample.paymentId,
    }))
    .sort((left, right) =>
      left.at < right.at ? -1 : left.at > right.at ? 1 : 0,
    );
  const pill = releasePill(purchase, today);
  if (!state || !pill || paid.length === 0) return null;
  return {
    pill,
    done:
      state === "PIX" ||
      (purchase.settlement !== undefined && isReleased(purchase.settlement)),
    // The confirmed payment time: the header and "Pago pelo convidado".
    paidAtMicros: paid[0].at.toString(),
    paymentId: paid[0].paymentId,
  };
}

function AdjustmentLines({ sample }: { sample: GiftPurchaseHistoryPayment }) {
  return (
    <>
      {(sample.platformAdjustmentFundedCents ?? 0) > 0 && (
        <span className="text-[13px] text-admin-text-secondary">
          {releaseCopy.adjustmentFunded(
            formatCents(sample.platformAdjustmentFundedCents ?? 0),
          )}
        </span>
      )}
      {(sample.platformAdjustmentOwedCents ?? 0) > 0 && (
        <span className="text-[13px] text-admin-text-secondary">
          {releaseCopy.adjustmentOwed(
            formatCents(sample.platformAdjustmentOwedCents ?? 0),
          )}
        </span>
      )}
    </>
  );
}

function Step({
  done,
  title,
  children,
}: {
  done: boolean;
  title: string;
  children?: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className={`mt-1 size-3 shrink-0 rounded-full ${done ? "bg-admin-success" : "border-2 border-admin-border-strong bg-admin-surface"}`}
      />
      <div className="grid min-w-0 gap-0.5">
        <strong
          className={`text-sm ${done ? "text-admin-text" : "text-admin-text-secondary"}`}
        >
          {title}
        </strong>
        {children}
      </div>
    </li>
  );
}

// Paid by the guest → released by Pagar.me (cards) → available to withdraw.
function ReleaseSteps({
  purchase,
  paidAtMicros,
  samples,
  today,
}: {
  purchase: GiftPurchaseHistoryPurchase;
  paidAtMicros: string;
  samples: readonly GiftPurchaseHistoryPayment[];
  today: string;
}) {
  const settlement = purchase.settlement;
  const released = !settlement || isReleased(settlement);
  const detail = "text-[13px] text-admin-text-secondary";
  // Receivables that carry money (zero-amount payables are noise).
  const receivables = (settlement?.installments ?? []).filter(
    (item) => item.recipientNetCents > 0,
  );
  // What Pagar.me already released of a gift still partly to be released.
  const releasedSoFar = receivables
    .filter((item) => item.released)
    .reduce((sum, item) => sum + item.recipientNetCents, 0);
  const releasedOn =
    settlement?.state === "RELEASED"
      ? (settlement.releasedOn ?? settlement.expectedBy)
      : released
        ? receivables.map((item) => item.availableOn).sort()[
            receivables.length - 1
          ]
        : undefined;
  return (
    <ol className="m-0 grid list-none gap-3 p-0">
      <Step done title={releaseCopy.paidByGuest}>
        <span className={detail}>{instant(paidAtMicros)}</span>
      </Step>
      {settlement && (
        <Step done={released} title={releaseCopy.providerRelease}>
          {releasedOn ? (
            <span className={detail}>
              {releaseCopy.releasedOn(formatCivilDate(releasedOn, today))}
            </span>
          ) : (
            // One receivable: its date is in the pill, not repeated here.
            receivables.length > 1 &&
            receivables.map((item) => {
              const amount = formatCents(item.recipientNetCents);
              return (
                <span
                  key={item.installment}
                  data-receivable
                  className={`${detail} flex gap-1`}
                >
                  {/* Same slot on every row, so the amounts line up. */}
                  <span
                    data-mark
                    aria-hidden="true"
                    className="w-3 shrink-0 text-center"
                  >
                    {item.released ? releaseCopy.paidMark : ""}
                  </span>
                  <span>
                    {item.released
                      ? releaseCopy.installmentReleased(
                          amount,
                          formatCivilDate(item.availableOn, today),
                        )
                      : // A past date is no forecast: the amount alone.
                        item.availableOn >= today
                        ? releaseCopy.installment(
                            amount,
                            formatCivilDate(item.availableOn, today),
                          )
                        : amount}
                  </span>
                </span>
              );
            })
          )}
        </Step>
      )}
      <Step done={released} title={releaseCopy.availableToWithdraw}>
        {!released && (
          <span className={detail}>
            {releasedSoFar > 0
              ? releaseCopy.releasedSoFar(formatCents(releasedSoFar))
              : releaseCopy.pendingStep}
          </span>
        )}
        {samples.map((sample) => (
          <AdjustmentLines key={sample.paymentId} sample={sample} />
        ))}
      </Step>
    </ol>
  );
}

/**
 * Pagar.me did not anticipate this card in time: say so above the release
 * dates and open the Entrelaços WhatsApp with the gift's context.
 */
function AnticipationAlert({
  purchase,
  paidAtMicros,
  paymentId,
  today,
}: {
  purchase: GiftPurchaseHistoryPurchase;
  paidAtMicros: string;
  paymentId: string;
  today: string;
}) {
  const site = useSupportSite();
  if (!purchase.settlement) return null;
  const href = supportWhatsAppUrl(site, {
    topic: "anticipation_pending",
    gift: {
      name: purchase.titleSnapshot,
      netCents: purchaseNetCents(purchase.quoted),
      paidAt: new Date(Number(BigInt(paidAtMicros) / 1000n)),
      installments: anticipationPendingInstallments(purchase.settlement),
      releaseOn: anticipationReleaseOn(purchase.settlement, today),
      // Support finds the payment by the start of its id.
      reference: paymentId.slice(0, 8),
    },
  });
  return (
    <section
      data-anticipation-alert
      aria-labelledby="anticipation-alert-title"
      className="grid gap-2 rounded-xl border border-admin-pending-text/30 bg-admin-pending-subtle px-4 py-3.5"
    >
      <h4
        id="anticipation-alert-title"
        className="m-0 text-sm font-bold text-admin-pending-text"
      >
        {releaseCopy.anticipation.title}
      </h4>
      <p className="m-0 text-sm leading-[1.5] text-admin-text">
        {releaseCopy.anticipation.body}
      </p>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-flex min-h-11 w-fit items-center justify-center rounded-[10px] bg-admin-accent px-5 py-2.5 text-center text-sm leading-snug font-bold text-admin-on-accent no-underline transition-colors hover:bg-admin-accent-hover motion-reduce:transition-none [@media(max-width:760px)]:w-full"
      >
        {releaseCopy.anticipation.action}
      </a>
    </section>
  );
}

export type PaymentTotals = {
  overview: FinancialOverview | null;
  loading: boolean;
};

function Totals({
  count,
  more,
  totals,
}: {
  count: number;
  more: boolean;
  totals?: PaymentTotals;
}) {
  const overview = totals?.overview ?? null;
  const flow = overview ? financialFlow(overview) : null;
  const pending = totals?.loading ? "Consultando…" : "Indisponível";
  const available =
    overview?.availability === "CURRENT" ? overview.availableCents : null;
  return (
    <dl className="m-0 grid min-w-0 grid-cols-[repeat(auto-fit,minmax(12rem,1fr))] gap-3">
      {[
        {
          label: "Presentes com pagamento",
          value: `${count}${more ? "+" : ""}`,
          hint: null,
          tone: "text-admin-text",
        },
        {
          label: "Pago pelos convidados",
          value: flow ? formatCents(flow.releasedGrossCents) : pending,
          hint: flow ? "em presentes já pagos" : null,
          tone: flow ? "text-admin-text" : "text-xl text-admin-text-secondary",
        },
        {
          label: releaseCopy.availableToWithdraw,
          value: available === null ? pending : formatCents(available),
          hint: null,
          tone:
            available === null
              ? "text-xl text-admin-text-secondary"
              : "text-admin-success-text",
        },
        // The overview's own figure, so it always matches the balance line.
        // No date: it can add up payments released on different days, and
        // each gift in the list carries its own.
        {
          label: releaseCopy.toRelease,
          value: overview ? formatCents(toReleaseCents(overview)) : pending,
          hint: null,
          tone: overview
            ? "text-admin-text"
            : "text-xl text-admin-text-secondary",
        },
      ].map((item) => (
        <div
          key={item.label}
          className="grid min-w-0 content-start gap-0.5 rounded-[14px] border border-admin-border bg-admin-surface px-[18px] py-4"
        >
          <dt className="text-[13px] text-admin-text-secondary">
            {item.label}
          </dt>
          <dd
            className={`m-0 font-admin-display text-[28px] leading-[1.2] ${item.tone}`}
          >
            {item.value}
          </dd>
          {item.hint && (
            <dd className="m-0 text-xs text-admin-text-secondary">
              {item.hint}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

const methods: [GiftPurchaseMethodFilter, string][] = [
  ["ALL", "Todos"],
  ["PIX", "Pix"],
  ["CREDIT_CARD", "Cartão"],
];

export function GiftPaymentHistoryView(
  props: HistoryViewerScope & { ports?: HistoryPorts; totals?: PaymentTotals },
) {
  const { bound, active, state, allowed, disabled } =
    useGiftPaymentHistory(props);
  const detail = state.detail;
  const filterId = useId();
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState<GiftPurchaseMethodFilter>("ALL");
  const purchases = filterLoadedGiftPurchases(state.purchases, search, method);
  const detailHeading = useRef<HTMLHeadingElement | null>(null);
  // Civil "today" from the injected clock, so tests never read the real one.
  const today = saoPauloToday(new Date(props.ports?.now?.() ?? Date.now()));
  const release = detail
    ? releaseView(detail.purchase, detail.samples, today)
    : null;
  useEffect(() => {
    if (!bound) return;
    if (state.status === "unavailable")
      toast.error("Não foi possível consultar os pagamentos. Tente novamente.");
    else if (state.status === "conflict")
      toast.warning(
        "A consulta retornou informações conflitantes. O histórico anterior foi preservado.",
      );
  }, [bound, state.status]);
  if (!allowed)
    return (
      <section
        aria-labelledby="gift-payment-history-title"
        className={`${readyCard} grid gap-3 p-6`}
      >
        <h2
          id="gift-payment-history-title"
          className="m-0 text-[17px] font-bold text-admin-text"
        >
          Acesso financeiro restrito
        </h2>
        <p role="status" className="m-0 text-admin-text">
          Apenas administradores com sessão e acesso financeiro verificados
          podem consultar este histórico.
        </p>
      </section>
    );
  return (
    <section
      aria-labelledby="gift-payment-history-title"
      className="grid min-w-0 gap-[22px]"
    >
      <h2 id="gift-payment-history-title" className="sr-only">
        Histórico de presentes
      </h2>
      <Totals
        count={state.purchases.length}
        more={!!state.nextIndexCursor}
        totals={props.totals}
      />
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <label
          htmlFor={`${filterId}-search`}
          className="relative block min-w-0 flex-[1_1_16rem] sm:max-w-[400px]"
        >
          <span className="sr-only">Buscar presente</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-admin-text-secondary"
          />
          <input
            id={`${filterId}-search`}
            type="search"
            placeholder="Buscar presente"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${receivingField} min-h-11 pl-10`}
          />
        </label>
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-1 rounded-xl border border-admin-border bg-admin-surface p-1 [@media(max-width:760px)]:w-full">
          <legend className="sr-only">Forma de pagamento</legend>
          {methods.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={method === value}
              onClick={() => setMethod(value)}
              className={`min-h-11 flex-1 rounded-[9px] px-3.5 text-sm font-semibold transition-colors motion-reduce:transition-none ${method === value ? adminStyles.selected : "text-admin-text-secondary hover:bg-admin-canvas hover:text-admin-text"}`}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <button
          type="button"
          className={`${readyQuietButton} ml-auto`}
          disabled={disabled}
          onClick={() => void active?.restartIndex()}
        >
          Atualizar lista
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {purchases.length} de {state.purchases.length} presentes carregados
      </p>
      {state.status === "loading" && (
        <p role="status" className="m-0 text-sm text-admin-text-secondary">
          Consultando o histórico de presentes…
        </p>
      )}
      {state.status === "local_limit" && (
        <p role="status" className="m-0 text-sm text-admin-text-secondary">
          Muitas consultas em pouco tempo. Aguarde um minuto e tente de novo. O
          histórico já carregado continua disponível.
        </p>
      )}
      {(state.status === "unavailable" || state.status === "conflict") && (
        <p role="status" className="m-0 text-sm text-admin-text-secondary">
          {state.status === "unavailable"
            ? "Histórico de presentes indisponível nesta consulta. O histórico anterior foi preservado."
            : "A consulta apresentou informações conflitantes. O histórico anterior foi preservado."}
        </p>
      )}
      {state.status === "local_code" && (
        <p role="status" className="m-0 text-sm text-admin-text-secondary">
          Esta identidade exige compatibilidade de consulta ainda indisponível.
        </p>
      )}
      <div className="grid min-w-0 items-start gap-5">
        <div className={`${readyCard} grid min-w-0 overflow-hidden`}>
          {state.status === "ready" && state.indexReadCount === 0 && (
            <p className="m-0 px-5 py-6 text-sm text-admin-text">
              Nenhum presente com pagamento nesta consulta.
            </p>
          )}
          {purchases.length > 0 ? (
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="text-[13px] text-admin-text-secondary">
                  <th scope="col" className="px-5 py-3.5 font-semibold">
                    Presente
                  </th>
                  <th
                    scope="col"
                    className="hidden w-[136px] px-2 py-3.5 font-semibold md:table-cell"
                  >
                    Data do pedido
                  </th>
                  <th
                    scope="col"
                    className="hidden w-[128px] px-2 py-3.5 text-right font-semibold whitespace-nowrap sm:table-cell"
                  >
                    Total da compra
                  </th>
                  <th
                    scope="col"
                    className="w-[104px] py-3.5 px-2 text-right font-semibold whitespace-nowrap sm:px-5"
                  >
                    Para vocês
                  </th>
                  <th scope="col" className="w-10 py-3.5 pr-4 pl-0 sm:pr-5">
                    <span className="sr-only">Detalhes</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {purchases.map((purchase) => {
                  const selected =
                    detail?.purchase.orderId === purchase.orderId;
                  const badge = releaseBadge(purchase, today);
                  return (
                    <tr
                      key={purchase.orderId}
                      data-selected={selected}
                      className={`group relative border-t border-admin-subtle ${selected ? "bg-admin-accent-subtle" : "hover:bg-admin-canvas"}`}
                    >
                      <td className="py-3.5 pr-2 pl-5 align-middle sm:px-5">
                        <button
                          type="button"
                          disabled={disabled}
                          aria-label={`Ver detalhes de ${purchase.titleSnapshot}`}
                          aria-expanded={selected}
                          onClick={() => {
                            void active?.openPurchase(purchase.orderId);
                          }}
                          className="grid w-full min-w-0 cursor-pointer gap-1 bg-transparent p-0 text-left text-admin-text after:absolute after:inset-0 disabled:cursor-not-allowed"
                        >
                          <span className="text-[15px] font-bold [overflow-wrap:anywhere]">
                            {purchase.titleSnapshot}
                          </span>
                          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-admin-text-secondary">
                            <span className="rounded-full bg-admin-subtle px-2.5 py-1 font-bold text-admin-text">
                              {methodLabel(
                                purchase.method,
                                purchase.installmentCount,
                              )}
                            </span>
                            {/* Inside the row button: it opens this gift. */}
                            {anticipationPending(purchase) && (
                              <span className="rounded-full border border-admin-pending-text/40 px-2.5 py-[3px] font-bold whitespace-nowrap text-admin-pending-text">
                                {releaseCopy.anticipation.pill}
                              </span>
                            )}
                            {/* Own line on small screens, whatever its length, so every row keeps one order. */}
                            {badge && (
                              <span className="flex basis-full sm:basis-auto">
                                <span className="rounded-full bg-admin-pending-subtle px-2.5 py-1 font-bold whitespace-nowrap text-admin-pending-text">
                                  {badge}
                                </span>
                              </span>
                            )}
                            {showSandboxNotice(purchase.mode) && (
                              <Badge variant="outline">Sandbox</Badge>
                            )}
                          </span>
                          {/* Own line on small screens: same order in every row. */}
                          <span className="text-xs text-admin-text-secondary md:hidden">
                            {instant(purchase.purchasedAtMicros)}
                          </span>
                        </button>
                      </td>
                      <td className="hidden px-2 py-3.5 whitespace-nowrap text-admin-text md:table-cell">
                        {instant(purchase.purchasedAtMicros)}
                      </td>
                      <td className="hidden px-2 py-3.5 text-right whitespace-nowrap text-admin-text sm:table-cell">
                        {formatCents(purchase.quoted.totalCents)}
                      </td>
                      <td className="py-3.5 px-2 text-right font-bold whitespace-nowrap text-admin-text sm:px-5">
                        {formatCents(purchaseNetCents(purchase.quoted))}
                      </td>
                      {/* Decorative: the row button above is the one target. */}
                      <td className="py-3.5 pr-4 pl-0 align-middle sm:pr-5">
                        <Eye
                          size={16}
                          aria-hidden
                          className="text-admin-text-secondary group-focus-within:text-admin-accent-hover group-hover:text-admin-accent-hover"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            state.purchases.length > 0 && (
              <p className="m-0 px-5 py-6 text-center text-sm text-admin-text-secondary">
                Nenhum presente carregado corresponde aos filtros.
              </p>
            )
          )}
          {state.purchases.length > 0 && (
            <p className="m-0 border-t border-admin-subtle px-5 py-3 text-[12.5px] leading-[1.5] text-admin-text-secondary">
              Clique em um presente para ver as taxas e o histórico.
            </p>
          )}
          {(state.nextIndexCursor ||
            state.status === "unavailable" ||
            state.status === "conflict") && (
            <div className="flex flex-wrap gap-3 border-t border-admin-subtle px-5 py-3">
              <LoadMoreButton
                cursor={state.nextIndexCursor}
                onLoad={(cursor) => active?.loadMoreIndex(cursor)}
                loading={state.busy}
                disabled={disabled}
                manualOnly={
                  state.status === "unavailable" || state.status === "conflict"
                }
                label="Carregar mais presentes"
              />
              {!detail &&
                (state.status === "unavailable" ||
                  state.status === "conflict") && (
                  <AdminButton
                    type="button"
                    tone="secondary"
                    disabled={disabled}
                    onClick={() => {
                      void active?.retryFailedRead();
                    }}
                  >
                    Tentar consulta novamente
                  </AdminButton>
                )}
            </div>
          )}
        </div>
        {detail && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) active?.closeDetail();
            }}
          >
            <AdminDialogContent
              aria-labelledby="gift-payment-detail-title"
              initialFocus={detailHeading}
            >
              <div className="grid min-w-0 gap-1">
                <p className="m-0 text-xs font-bold tracking-[0.06em] text-admin-text-secondary uppercase">
                  Detalhes do presente
                </p>
                <DialogTitle
                  id="gift-payment-detail-title"
                  ref={detailHeading}
                  tabIndex={-1}
                  className="m-0 font-admin-display text-[22px] leading-[1.25] font-normal text-admin-text outline-none [overflow-wrap:anywhere]"
                >
                  {detail.purchase.titleSnapshot}
                </DialogTitle>
                <p className="m-0 text-[13px] text-admin-text-secondary">
                  {methodLabel(
                    detail.purchase.method,
                    detail.purchase.installmentCount,
                  )}{" "}
                  · {/* The same instant as "Pago pelo convidado" below. */}
                  <span data-paid-at>
                    {instant(
                      release?.paidAtMicros ??
                        detail.purchase.purchasedAtMicros,
                    )}
                  </span>
                </p>
                {release && (
                  <p
                    data-release-status
                    className={`m-0 mt-1 w-fit rounded-full px-2.5 py-1 text-xs font-bold ${release.done ? "bg-admin-success-subtle text-admin-success-text" : "bg-admin-pending-subtle text-admin-pending-text"}`}
                  >
                    {release.pill}
                  </p>
                )}
              </div>
              <dl className="m-0 grid gap-2 rounded-xl bg-admin-canvas px-4 py-3.5 text-sm">
                {[
                  [
                    "Total da compra",
                    formatCents(detail.purchase.quoted.totalCents),
                  ],
                  detail.samples.some(
                    (sample) =>
                      sample.expectedRecipientSplitCents !== undefined,
                  )
                    ? [
                        "Taxas pagas pelo convidado",
                        formatCents(
                          detail.purchase.quoted.commissionCents +
                            detail.purchase.quoted.processingCents,
                        ),
                      ]
                    : [
                        "Taxas",
                        `− ${formatCents(detail.purchase.quoted.commissionCents + detail.purchase.quoted.processingCents)}`,
                      ],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <dt className="text-admin-text">{label}</dt>
                    <dd className="m-0 whitespace-nowrap text-admin-text">
                      {value}
                    </dd>
                  </div>
                ))}
                <div className="flex justify-between gap-3 border-t border-admin-border pt-2 font-bold">
                  <dt className="text-admin-text">Para vocês</dt>
                  <dd className="m-0 whitespace-nowrap text-admin-success-text">
                    {formatCents(purchaseNetCents(detail.purchase.quoted))}
                  </dd>
                </div>
              </dl>
              {release && anticipationPending(detail.purchase) && (
                <AnticipationAlert
                  purchase={detail.purchase}
                  paidAtMicros={release.paidAtMicros}
                  paymentId={release.paymentId}
                  today={today}
                />
              )}
              <div className="grid gap-3">
                <h4 className="m-0 text-sm font-bold text-admin-text">
                  Histórico
                </h4>
                {release ? (
                  <ReleaseSteps
                    purchase={detail.purchase}
                    paidAtMicros={release.paidAtMicros}
                    samples={detail.samples}
                    today={today}
                  />
                ) : (
                  <ol className="m-0 grid list-none gap-3 p-0">
                    {detail.samples.map((sample) => (
                      <li
                        key={JSON.stringify(sample)}
                        className="flex items-start gap-3"
                      >
                        <span
                          aria-hidden="true"
                          className={`mt-1 size-3 shrink-0 rounded-full ${sampleDots[sample.recordedState]}`}
                        />
                        <div className="grid min-w-0 gap-0.5">
                          <strong className="text-sm text-admin-text">
                            {sample.installmentNumber &&
                              `Parcela ${sample.installmentNumber} · `}
                            {historySampleStatus(sample)}
                          </strong>
                          <span className="text-[13px] text-admin-text-secondary">
                            {instant(sample.observedAtMicros)}
                            {sample.recipientNetCents !== null
                              ? ` · ${amount(sample.recipientNetCents)} para vocês`
                              : sample.expectedRecipientSplitCents !== undefined
                                ? ` · ${formatCents(sample.expectedRecipientSplitCents)} previsto para vocês`
                                : ""}
                          </span>
                          <AdjustmentLines sample={sample} />
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
                {detail.samples.length === 0 &&
                  detail.receipts.length === 0 && (
                    <p className="m-0 text-[13px] text-admin-text-secondary">
                      Nenhum pagamento ou crédito registrado nesta consulta.
                    </p>
                  )}
                {detail.purchase.binding === "UNBOUND" && (
                  <p className="m-0 text-[13px] text-admin-text-secondary">
                    Vínculo original indisponível; os fatos financeiros desta
                    compra não puderam ser consultados.
                  </p>
                )}
              </div>
              {(state.status === "unavailable" ||
                state.status === "conflict") && (
                <div className="grid gap-3 rounded-xl border border-admin-border bg-admin-canvas p-4">
                  <p
                    role="status"
                    className="m-0 text-sm text-admin-text-secondary"
                  >
                    Não foi possível atualizar esta consulta. O histórico
                    anterior foi preservado.
                  </p>
                  <AdminButton
                    type="button"
                    tone="secondary"
                    disabled={disabled}
                    onClick={() => {
                      void active?.retryFailedRead();
                    }}
                  >
                    Tentar consulta novamente
                  </AdminButton>
                </div>
              )}
              {state.nextDetailCursor && (
                <button
                  type="button"
                  className={`${readyLinkButton} justify-self-start`}
                  disabled={disabled}
                  onClick={() => {
                    void active?.loadMoreDetail(
                      detail.purchase.orderId,
                      state.nextDetailCursor as string,
                    );
                  }}
                >
                  Carregar mais fatos desta compra
                </button>
              )}
            </AdminDialogContent>
          </Dialog>
        )}
      </div>
      <details className="text-[13px] text-admin-text-secondary">
        <summary className="w-fit cursor-pointer font-semibold">
          Sobre os dados deste histórico
        </summary>
        <p className="mt-2 mb-0 max-w-3xl leading-[1.55]">
          Aqui aparecem os presentes comprados e o andamento de cada pagamento.
          O saldo disponível e os saques ficam na visão geral de Recebimentos. A
          busca e os filtros valem para os presentes já carregados na lista.
        </p>
      </details>
    </section>
  );
}

// Compact list for the overview: the latest loaded purchases, no extra reads.
export function RecentGiftPurchases({
  history,
  viewAll,
}: {
  history: ReturnType<typeof useGiftPaymentHistory>;
  viewAll: ReactNode;
}) {
  const { state, allowed } = history;
  const recent = state.purchases.slice(0, 3);
  return (
    <section
      aria-labelledby="recent-gifts-title"
      className={`${readyCard} grid content-start py-2`}
    >
      <div className="flex items-center justify-between gap-3 px-6 pt-3.5 pb-2.5">
        <h2
          id="recent-gifts-title"
          className="m-0 text-[17px] font-bold text-admin-text"
        >
          Últimos presentes
        </h2>
        {allowed && recent.length > 0 && viewAll}
      </div>
      {!allowed ? (
        <p
          role="status"
          className="m-0 border-t border-admin-subtle px-6 py-4 text-sm text-admin-text-secondary"
        >
          Acesso financeiro restrito.
        </p>
      ) : recent.length === 0 ? (
        <p
          role="status"
          className="m-0 border-t border-admin-subtle px-6 py-4 text-sm text-admin-text-secondary"
        >
          {state.status === "loading" || state.status === "idle"
            ? "Consultando os presentes…"
            : state.status === "ready"
              ? "Nenhum presente com pagamento nesta consulta."
              : "Não foi possível consultar os presentes agora."}
        </p>
      ) : (
        <ul className="m-0 list-none p-0">
          {recent.map((purchase) => (
            <li
              key={purchase.orderId}
              className="flex min-w-0 items-center gap-3.5 border-t border-admin-subtle px-6 py-3.5 [@media(max-width:760px)]:px-5"
            >
              <span
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-admin-accent-subtle text-admin-accent-hover [@media(max-width:420px)]:hidden"
              >
                <Gift className="size-5" />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <strong className="text-[15px] text-admin-text [overflow-wrap:anywhere]">
                  {purchase.titleSnapshot}
                </strong>
                <span className="text-[13px] text-admin-text-secondary">
                  {methodLabel(purchase.method, purchase.installmentCount)} ·{" "}
                  {instant(purchase.purchasedAtMicros, shortDate)}
                </span>
              </div>
              <div className="grid shrink-0 justify-items-end gap-0.5">
                <strong className="text-[15px] text-admin-text">
                  {formatCents(purchase.quoted.totalCents)}
                </strong>
                <span className="text-xs text-admin-text-secondary">
                  {formatCents(purchaseNetCents(purchase.quoted))} para vocês
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
