import { cn } from "@entrelacos/ui";
import { pageRange, pageWindow } from "./giftCatalogPaging";

type Props = {
  compact: boolean;
  /** The bar only floats while the catalog is on screen. */
  visible: boolean;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  disabled: boolean;
  searchActive: boolean;
  onPage: (page: number) => void;
  /** Compact layout only: jumps to the search field above the list. */
  onFocusSearch?: () => void;
};

const iconClass = "size-5 shrink-0";
const roundButtonClass =
  "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-[rgba(244,240,232,0.14)] font-[inherit] text-template-ivory transition-[background-color,opacity] duration-200 hover:bg-[rgba(244,240,232,0.24)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-template-ivory disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-[rgba(244,240,232,0.14)] motion-reduce:transition-none";

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg
      className={iconClass}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"} />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg
      className={iconClass}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function GiftPagingBar({
  compact,
  visible,
  page,
  pageSize,
  total,
  totalPages,
  disabled,
  searchActive,
  onPage,
  onFocusSearch,
}: Props) {
  const range = pageRange(page, pageSize, total);
  return (
    <nav
      aria-label="Paginação dos presentes"
      data-gift-paging-bar
      data-visible={visible}
      inert={!visible}
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex justify-center px-3 transition-[opacity,translate] duration-300 ease-out motion-reduce:transition-none",
        visible ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
      )}
    >
      <div
        className={cn(
          "pointer-events-auto flex items-center rounded-full bg-template-ink text-template-ivory shadow-[0_12px_32px_rgba(18,28,23,0.32)]",
          compact ? "w-full max-w-[26rem] gap-1 p-1.5" : "gap-2 p-2",
        )}
      >
        <button
          type="button"
          className={cn(
            roundButtonClass,
            compact ? "size-12" : "h-14 gap-2 pr-6 pl-4 text-base",
          )}
          disabled={disabled || page <= 1}
          onClick={() => onPage(page - 1)}
        >
          <Chevron direction="left" />
          <span className={compact ? "sr-only" : undefined}>
            Página anterior
          </span>
        </button>
        {compact ? (
          <p
            className="m-0 min-w-0 flex-1 text-center leading-tight"
            aria-live="polite"
          >
            <span className="block text-sm font-semibold">
              Página {page} de {totalPages}
            </span>
            {range.from > 0 && (
              <span className="block text-xs opacity-75">
                {range.from}–{range.to} de {total}
              </span>
            )}
          </p>
        ) : (
          <ol className="m-0 flex list-none items-center gap-1 p-0">
            {pageWindow(page, totalPages).map((slot, index) =>
              slot === "gap" ? (
                <li
                  // biome-ignore lint/suspicious/noArrayIndexKey: gaps have no identity
                  key={`gap-${index}`}
                  aria-hidden="true"
                  className="w-6 text-center opacity-60"
                >
                  …
                </li>
              ) : (
                <li key={slot}>
                  <button
                    type="button"
                    aria-label={`Página ${slot}`}
                    aria-current={slot === page ? "page" : undefined}
                    disabled={disabled}
                    onClick={() => onPage(slot)}
                    className={cn(
                      "size-14 cursor-pointer rounded-full border-0 bg-transparent font-[inherit] text-base text-template-ivory transition-[background-color,color] duration-200 hover:bg-[rgba(244,240,232,0.18)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-template-ivory disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                      slot === page &&
                        "bg-template-ivory font-semibold text-template-ink hover:bg-template-ivory",
                    )}
                  >
                    {slot}
                  </button>
                </li>
              ),
            )}
          </ol>
        )}
        <button
          type="button"
          className={cn(
            roundButtonClass,
            compact ? "size-12" : "h-14 gap-2 pr-4 pl-6 text-base",
          )}
          disabled={disabled || page >= totalPages}
          onClick={() => onPage(page + 1)}
        >
          <span className={compact ? "sr-only" : undefined}>
            Próxima página
          </span>
          <Chevron direction="right" />
        </button>
        {compact && onFocusSearch && (
          <>
            <span
              aria-hidden="true"
              className="mx-1 h-7 w-px shrink-0 bg-[rgba(244,240,232,0.24)]"
            />
            <button
              type="button"
              aria-label="Ir para a busca"
              data-search-active={searchActive ? "" : undefined}
              className={cn(roundButtonClass, "relative size-12")}
              onClick={onFocusSearch}
            >
              <SearchIcon />
              {searchActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-2 right-2 size-2.5 rounded-full border-2 border-template-ink bg-[#e9c27a]"
                />
              )}
            </button>
          </>
        )}
      </div>
    </nav>
  );
}
