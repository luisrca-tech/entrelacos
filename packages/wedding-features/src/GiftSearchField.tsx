import { useEffect, useRef, useState } from "react";

/** Wait for the guest to stop typing before asking the server. */
export const searchDebounceMs = 300;

type Props = {
  /** Search currently applied to the list. */
  query: string;
  onSearch: (query: string) => void;
  className?: string;
};

function SearchIcon() {
  return (
    <svg
      className="size-5 shrink-0"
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

export function GiftSearchField({ query, onSearch, className }: Props) {
  const [value, setValue] = useState(query);
  const field = useRef<HTMLInputElement | null>(null);
  // What the server was last asked for, so typing never fights its own echo.
  const sent = useRef(query);
  const latestOnSearch = useRef(onSearch);
  latestOnSearch.current = onSearch;

  useEffect(() => {
    // The list was changed from outside (for example "Limpar busca").
    if (query !== sent.current) {
      sent.current = query;
      setValue(query);
    }
  }, [query]);

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = trimmed;
      latestOnSearch.current(trimmed);
    }, searchDebounceMs);
    return () => clearTimeout(timer);
  }, [value]);

  const erase = () => {
    setValue("");
    sent.current = "";
    latestOnSearch.current("");
    field.current?.focus();
  };

  return (
    <div className={`relative min-w-0 ${className ?? ""}`}>
      <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-template-muted">
        <SearchIcon />
      </span>
      <input
        ref={field}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        maxLength={100}
        aria-label="Buscar presentes"
        placeholder="Buscar presentes"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="min-h-11 w-full min-w-0 rounded-full border border-[var(--template-input-line,rgba(37,53,43,0.25))] bg-[var(--template-paper,#fffdf8)] py-2 pr-11 pl-12 text-base text-template-ink font-[inherit] transition-[border-color,box-shadow] duration-200 placeholder:text-template-muted focus:border-template-olive focus:outline-2 focus:outline-offset-2 focus:outline-template-olive motion-reduce:transition-none [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value !== "" && (
        <button
          type="button"
          aria-label="Apagar busca"
          onClick={erase}
          className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-0 bg-[rgba(37,53,43,0.08)] p-0 text-sm text-template-ink font-[inherit] transition-[background-color] duration-200 hover:bg-[rgba(37,53,43,0.16)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-template-ink motion-reduce:transition-none"
        >
          <span aria-hidden="true">✕</span>
        </button>
      )}
    </div>
  );
}
