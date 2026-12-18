import {
  giftCatalogLimits,
  giftImageAlt,
  type PublicGiftItem,
} from "@entrelacos/contracts";
import { cn, giftPaymentsComingSoonMessage } from "@entrelacos/ui";
import { type CSSProperties, useId, useState } from "react";
import { GiftPagingBar } from "./GiftPagingBar";
import { GiftSearchField } from "./GiftSearchField";
import { useCompactViewport, useListReached } from "./giftCatalogViewport";
import { SiteDialog, siteDialogCloseClass } from "./SiteDialog";

type Mode = "disabled" | "sandbox" | "live" | "demonstration";

type Props = {
  gifts: PublicGiftItem[];
  mode: Mode;
  busy: boolean;
  /** Money gifts are switched off: keep the button visible but inert. */
  paymentsDisabled?: boolean;
  recoveryOnly?: boolean;
  /** Gift whose payment attempt is saved in this browser. */
  paymentGiftId?: string | null;
  onViewPayment?: () => void;
  onSelect: (gift: PublicGiftItem) => void;
  /** Forces the layout; by default it follows the viewport width. */
  compact?: boolean;
  paging?: {
    page: number;
    total: number;
    totalPages: number;
    loading: boolean;
    error: boolean;
    onPage: (page: number) => void;
    /** Active server-side search; empty when the full list is shown. */
    query?: string;
    /** Without it the catalog offers no search. */
    onSearch?: (query: string) => void;
  };
};

const giftActionButtonClass =
  "min-h-11 cursor-pointer rounded-full border border-template-ink bg-template-ink px-5 py-3 text-template-ivory font-[inherit] text-sm font-medium transition-[background-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-template-olive hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transform-none motion-reduce:transition-none w-full";
export const paymentBadgeClass =
  "inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-full border border-template-line bg-transparent px-4 py-2 text-template-ink font-[inherit] text-sm font-medium transition-[border-color,background-color] duration-200 ease-out hover:border-template-ink focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink motion-reduce:transition-none";
const toolbarButtonClass =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-template-line bg-transparent px-5 py-2 text-template-ink font-[inherit] text-sm font-medium transition-[background-color,color,border-color] duration-200 ease-out hover:border-template-ink hover:bg-template-ink hover:text-template-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink motion-reduce:transition-none";
/** Bottom sheet on phones, centered dialog everywhere else. */
const giftSheetClass =
  "w-[min(30rem,calc(100vw-2rem))] [@media(max-width:560px)]:mt-auto [@media(max-width:560px)]:mb-0 [@media(max-width:560px)]:h-fit [@media(max-width:560px)]:max-h-[90dvh] [@media(max-width:560px)]:w-full [@media(max-width:560px)]:max-w-none [@media(max-width:560px)]:rounded-t-3xl [@media(max-width:560px)]:rounded-b-none";
const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function priceState(gift: PublicGiftItem, mode: Mode) {
  const buyerPricing =
    mode !== "demonstration" && gift.pricing?.feeAllocation === "BUYER_GROSS_UP"
      ? gift.pricing
      : null;
  const startingAtCents =
    buyerPricing?.available && "startingAtCents" in buyerPricing
      ? buyerPricing.startingAtCents
      : null;
  return {
    startingAtCents,
    priceUnavailable: buyerPricing !== null && startingAtCents === null,
  };
}

function PriceBlock({ gift, mode }: { gift: PublicGiftItem; mode: Mode }) {
  const { startingAtCents, priceUnavailable } = priceState(gift, mode);
  if (priceUnavailable)
    return (
      <p role="status" className="m-0 text-template-muted">
        Preço indisponível no momento.
      </p>
    );
  return (
    <p className="m-0 text-template-ink">
      {startingAtCents === null
        ? `Valor: ${currencyFormatter.format(gift.nominalCents / 100)}`
        : currencyFormatter.format(startingAtCents / 100)}
      {mode !== "demonstration" && (
        <span className="block text-sm text-template-muted">
          {startingAtCents === null
            ? "Pix ou cartão à vista · mesmo preço final"
            : "No Pix, com taxas incluídas"}
        </span>
      )}
    </p>
  );
}

type ActionProps = {
  gift: PublicGiftItem;
  mode: Mode;
  busy: boolean;
  paymentsDisabled: boolean;
  recoveryOnly: boolean;
  paymentGiftId: string | null;
  onViewPayment?: () => void;
  onSelect: (gift: PublicGiftItem) => void;
  describedBy: string;
};

/** The purchase control of one gift: the same on a card and in the sheet. */
function GiftAction({
  gift,
  mode,
  busy,
  paymentsDisabled,
  recoveryOnly,
  paymentGiftId,
  onViewPayment,
  onSelect,
  describedBy,
}: ActionProps) {
  const { priceUnavailable } = priceState(gift, mode);
  if (mode !== "demonstration" && onViewPayment && paymentGiftId === gift.id)
    return (
      <button
        type="button"
        className={paymentBadgeClass}
        aria-haspopup="dialog"
        aria-label={`Ver pagamento de ${gift.title}`}
        onClick={onViewPayment}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-template-olive motion-safe:animate-pulse"
        />
        Ver pagamento
      </button>
    );
  if (mode !== "demonstration" && !recoveryOnly && paymentsDisabled)
    return (
      <div className="mt-auto grid w-full gap-2">
        <button
          type="button"
          className={giftActionButtonClass}
          disabled
          aria-disabled="true"
          aria-describedby={describedBy}
        >
          Escolher presente
        </button>
        <p
          id={describedBy}
          className="m-0 text-center text-xs text-template-muted"
        >
          {giftPaymentsComingSoonMessage}
        </p>
      </div>
    );
  if (mode === "demonstration" || recoveryOnly) return null;
  return (
    <button
      type="button"
      className={giftActionButtonClass}
      disabled={busy || priceUnavailable}
      onClick={() => onSelect(gift)}
    >
      {busy ? "Aguarde…" : "Escolher presente"}
    </button>
  );
}

function GiftIcon() {
  return (
    <svg
      className="size-7 text-template-muted"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="8" width="18" height="4" rx="1" />
      <path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7" />
      <path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
    </svg>
  );
}

function rowPrice(gift: PublicGiftItem, mode: Mode): string {
  const { startingAtCents, priceUnavailable } = priceState(gift, mode);
  if (priceUnavailable) return "Preço indisponível";
  return currencyFormatter.format((startingAtCents ?? gift.nominalCents) / 100);
}

const loadingMessage = "Carregando presentes…";

export function GiftCatalogView({
  gifts,
  mode,
  busy,
  paymentsDisabled = false,
  recoveryOnly = false,
  paymentGiftId = null,
  onViewPayment,
  onSelect,
  compact,
  paging,
}: Props) {
  const comingSoonId = useId();
  const detailHeadingId = useId();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const viewportCompact = useCompactViewport();
  const isCompact = compact ?? viewportCompact;
  const [listStart, setListStart] = useState<HTMLElement | null>(null);
  const listReached = useListReached(listStart);
  const [detailId, setDetailId] = useState<string | null>(null);
  if (mode === "disabled" || (gifts.length === 0 && !paging)) return null;
  const firstPosition = paging
    ? (paging.page - 1) * giftCatalogLimits.pageSize + 1
    : 1;
  // Page 2 of 1 happens when gifts leave the list: keep the way back.
  const hasPages =
    paging !== undefined && (paging.totalPages > 1 || paging.page > 1);
  const query = paging?.query?.trim() ?? "";
  const onSearch = paging?.onSearch;
  const detailGift = gifts.find((gift) => gift.id === detailId) ?? null;
  const detailPosition = detailGift ? gifts.indexOf(detailGift) : 0;

  const goToPage = (page: number) => {
    paging?.onPage(page);
    if (list && root && root.getBoundingClientRect().top < 0)
      // Not smooth: the new page is often shorter, and the way up would cross
      // the sections after the list, flashing their controls.
      list.scrollIntoView?.({ block: "start", behavior: "instant" });
  };
  const actionProps = {
    mode,
    busy,
    paymentsDisabled,
    recoveryOnly,
    paymentGiftId,
    onViewPayment,
    onSelect,
  };

  const searchField = onSearch ? (
    <GiftSearchField
      query={query}
      onSearch={onSearch}
      className={isCompact ? "w-full" : "w-full sm:w-80"}
    />
  ) : null;

  return (
    <div ref={setRoot} className="grid min-w-0 gap-5 text-template-ink">
      {mode === "demonstration" && (
        <p role="status" className="m-0 text-template-muted">
          Demonstração da lista de presentes. Contribuições indisponíveis;
          nenhum pagamento será iniciado.
        </p>
      )}

      {paging &&
        (isCompact ? (
          <div data-gift-summary className="grid min-w-0 gap-3">
            {searchField}
            <p className="m-0 text-template-muted" aria-live="polite">
              {paging.loading
                ? loadingMessage
                : !paging.error && <>{paging.total} presentes</>}
            </p>
          </div>
        ) : (
          <div
            data-gift-toolbar
            className="flex min-w-0 flex-wrap items-center justify-between gap-3"
          >
            <p className="m-0 text-template-muted" aria-live="polite">
              {paging.loading
                ? loadingMessage
                : !paging.error && (
                    <>
                      {hasPages &&
                        `Página ${paging.page} de ${paging.totalPages} · `}
                      {paging.total} presentes
                    </>
                  )}
            </p>
            {searchField}
          </div>
        ))}
      {paging && !paging.loading && !paging.error && gifts.length === 0 && (
        <div className="grid justify-items-start gap-3">
          <p role="status" className="m-0">
            {query
              ? `Nenhum presente encontrado para “${query}”.`
              : "Nenhum presente nesta página."}
          </p>
          {query && (
            <button
              type="button"
              className={toolbarButtonClass}
              onClick={() => onSearch?.("")}
            >
              Limpar busca
            </button>
          )}
        </div>
      )}

      {/* Pages scroll here; every template pads the document for its header. */}
      <div
        ref={setList}
        data-gift-list
        className="relative min-w-0 scroll-mt-3"
      >
        <span
          ref={setListStart}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 size-px"
        />
        {isCompact ? (
          <ul className="m-0 grid min-w-0 list-none gap-2 p-0">
            {gifts.map((gift) => (
              <li key={gift.id} className="min-w-0">
                <button
                  type="button"
                  data-gift-row
                  aria-haspopup="dialog"
                  onClick={() => setDetailId(gift.id)}
                  className="grid w-full min-w-0 cursor-pointer grid-cols-[4.75rem_minmax(0,1fr)_auto] items-center gap-3 rounded-[1.1rem] border border-template-line bg-[var(--template-paper,#fffdf8)] p-2 pr-3 text-left font-[inherit] text-template-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-template-ink"
                >
                  <span className="grid size-[4.75rem] place-items-center overflow-hidden rounded-xl bg-[rgba(37,53,43,0.06)]">
                    {gift.image ? (
                      <img
                        src={gift.image.url}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <GiftIcon />
                    )}
                  </span>
                  <span className="grid min-w-0 gap-1">
                    <span className="line-clamp-2 break-words font-template-serif text-lg leading-tight">
                      {gift.title}
                    </span>
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {rowPrice(gift, mode)}
                      {mode !== "demonstration" &&
                        paymentGiftId === gift.id && (
                          <>
                            <span
                              aria-hidden="true"
                              className="size-2 rounded-full bg-template-olive motion-safe:animate-pulse"
                            />
                            <span className="sr-only">
                              Pagamento em andamento
                            </span>
                          </>
                        )}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="grid size-8 place-items-center rounded-full border border-template-line text-base"
                  >
                    ›
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <ul className="m-0 grid min-w-0 list-none grid-cols-1 items-stretch gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {gifts.map((gift, index) => (
              <li key={gift.id} className="min-w-0" data-template-reveal>
                <article
                  data-template-reveal-item
                  data-template-reveal-kind="card"
                  style={
                    {
                      "--template-card-delay-medium": `${(index % 2) * 180}ms`,
                      "--template-card-delay-wide": `${(index % 3) * 180}ms`,
                    } as CSSProperties
                  }
                  className="group/gift flex h-full min-w-0 flex-col overflow-hidden rounded-[1.5rem] border border-template-line bg-[var(--template-paper,#fffdf8)] [--template-reveal-delay:0ms] sm:[--template-reveal-delay:var(--template-card-delay-medium)] lg:[--template-reveal-delay:var(--template-card-delay-wide)] transition-[border-color,box-shadow] duration-300 hover:border-template-muted hover:shadow-[0_12px_35px_rgba(37,53,43,0.06)] focus-within:border-template-muted motion-reduce:transition-none"
                >
                  {gift.image && (
                    <img
                      src={gift.image.url}
                      alt={giftImageAlt(gift.image.alt, firstPosition + index)}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover transition-transform duration-700 ease-out group-hover/gift:scale-[1.025] motion-reduce:transform-none motion-reduce:transition-none"
                    />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col items-start gap-4 p-[clamp(1.25rem,2vw,1.75rem)] [&>button]:mt-auto">
                    <h3 className="m-0 break-words font-template-serif text-2xl font-normal">
                      {gift.title}
                    </h3>
                    <p className="m-0 break-words leading-relaxed text-template-muted">
                      {gift.description}
                    </p>
                    <PriceBlock gift={gift} mode={mode} />
                    <GiftAction
                      gift={gift}
                      {...actionProps}
                      describedBy={`${comingSoonId}-${index}`}
                    />
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>

      {paging && hasPages && (
        <GiftPagingBar
          compact={isCompact}
          visible={listReached}
          page={paging.page}
          pageSize={giftCatalogLimits.pageSize}
          total={paging.total}
          totalPages={paging.totalPages}
          disabled={paging.loading}
          onPage={goToPage}
        />
      )}

      {isCompact && detailGift && (
        <SiteDialog
          open
          labelledBy={detailHeadingId}
          className={cn(giftSheetClass, "overflow-y-auto p-0")}
          onClose={() => setDetailId(null)}
        >
          {(requestClose) =>
            detailGift ? (
              <div className="grid min-w-0">
                {detailGift.image && (
                  <img
                    src={detailGift.image.url}
                    alt={giftImageAlt(
                      detailGift.image.alt,
                      firstPosition + detailPosition,
                    )}
                    className="aspect-[16/10] w-full object-cover"
                  />
                )}
                <div className="grid min-w-0 gap-4 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <h2
                      id={detailHeadingId}
                      className="m-0 break-words font-template-serif text-2xl font-normal leading-tight"
                    >
                      {detailGift.title}
                    </h2>
                    <button
                      type="button"
                      data-dialog-initial
                      className={siteDialogCloseClass}
                      onClick={requestClose}
                    >
                      Fechar
                    </button>
                  </div>
                  <p className="m-0 break-words leading-relaxed text-template-muted">
                    {detailGift.description}
                  </p>
                  <PriceBlock gift={detailGift} mode={mode} />
                  <GiftAction
                    gift={detailGift}
                    {...actionProps}
                    describedBy={`${comingSoonId}-detail`}
                    onSelect={(gift) => {
                      requestClose();
                      onSelect(gift);
                    }}
                    onViewPayment={
                      onViewPayment
                        ? () => {
                            requestClose();
                            onViewPayment();
                          }
                        : undefined
                    }
                  />
                </div>
              </div>
            ) : null
          }
        </SiteDialog>
      )}
    </div>
  );
}
