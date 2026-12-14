import type { PublicMuralResponse } from "@entrelacos/contracts";
import { toast } from "@entrelacos/ui/toaster";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  getMessageErrorMessage,
  muralRefreshEventName,
  WeddingMessagesApi,
  WeddingMessagesApiError,
} from "./messages";
import {
  OwnerPreviewFrame,
  ownerPreviewSurface,
  PreviewPlaceholderCards,
  useOwnerRecognition,
} from "./OwnerPreviewFrame";
import { ownerPreviewAction } from "./ownerPreview";
import { PublicMessageDialog } from "./PublicMessageDialog";

export type MessageMuralProps = {
  siteId: string;
  apiOrigin: string;
  fetcher?: typeof fetch;
  refreshIntervalMs?: number;
  /**
   * Keeps the closest `[data-mural-section]` hidden, without error toasts,
   * until the API reports the mural as enabled. Client sites use it so a
   * mural the couple has not turned on never shows as paused.
   */
  hiddenUntilEnabled?: boolean;
  /**
   * With `hiddenUntilEnabled`, lets the couple (recognized by the API) see a
   * preview of the hidden section with a link to turn it on in the panel.
   */
  panelOrigin?: string;
};

type MuralMessage = PublicMuralResponse["messages"][number];

const muralSectionClass =
  "grid min-w-0 gap-8 bg-transparent px-[clamp(2rem,5vw,4rem)] py-[clamp(2rem,5vw,4rem)] text-template-ink [@media(max-width:560px)]:px-4 [@media(max-width:560px)]:py-8";
const muralHeadingClass =
  "m-0 font-template-serif text-[clamp(2.3rem,6vw,4.8rem)] font-normal leading-[0.96] tracking-[-0.05em]";
const muralHeaderClass =
  "flex items-end justify-between gap-6 [@media(max-width:560px)]:items-stretch [@media(max-width:560px)]:flex-col";
const muralActionsClass = "flex flex-wrap items-center gap-2";
const muralButtonClass =
  "min-h-11 cursor-pointer rounded-full border border-template-line bg-transparent px-5 py-3 text-template-ink font-[inherit] text-sm font-medium transition-[background-color,color,border-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-template-ink hover:bg-template-ink hover:text-template-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transform-none motion-reduce:transition-none";
const muralPrimaryButtonClass =
  "min-h-11 cursor-pointer rounded-full border border-template-ink bg-template-ink px-5 py-3 text-template-ivory font-[inherit] text-sm font-medium transition-[background-color,box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:bg-template-olive hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transform-none motion-reduce:transition-none";
const muralMoreButtonClass =
  "min-h-11 cursor-pointer rounded-full border border-template-line bg-transparent px-5 py-3 text-template-ink font-[inherit] text-sm font-medium transition-[background-color,color,border-color,transform] duration-200 ease-out hover:-translate-y-0.5 hover:border-template-ink hover:bg-template-ink hover:text-template-ivory focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transform-none motion-reduce:transition-none justify-self-center";
const muralStatusClass = "m-0 rounded-xl border border-template-line p-4";

export function mergeMuralMessages(
  current: MuralMessage[],
  incoming: MuralMessage[],
  append: boolean,
): MuralMessage[] {
  if (!append) return incoming;
  const ids = new Set(current.map(({ id }) => id));
  return [...current, ...incoming.filter(({ id }) => !ids.has(id))];
}

export function getMuralVisibility(
  enabled: boolean,
  messageCount: number,
  hasNextPage: boolean,
) {
  return {
    showComposer: enabled,
    showMessages: messageCount > 0,
    showEmptyState: enabled && messageCount === 0,
    showPausedStatus: !enabled,
    showMore: hasNextPage,
  };
}

function formatMessageDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

export function MessageMural({
  siteId,
  apiOrigin,
  fetcher,
  refreshIntervalMs = 30_000,
  hiddenUntilEnabled = false,
  panelOrigin,
}: MessageMuralProps) {
  const apiResult = useMemo(() => {
    try {
      return {
        api: new WeddingMessagesApi({ apiOrigin, siteId, fetcher }),
        error: "",
      };
    } catch {
      return {
        api: null,
        error: "A configuração pública do mural é inválida.",
      };
    }
  }, [apiOrigin, fetcher, siteId]);
  const [messages, setMessages] = useState<MuralMessage[]>([]);
  const [enabled, setEnabled] = useState(false);
  // True once the API said the couple turned the mural off.
  const [turnedOffByCouple, setTurnedOffByCouple] = useState(false);
  const ownerRecognized = useOwnerRecognition(siteId);
  const ownerPreview =
    hiddenUntilEnabled &&
    ownerRecognized &&
    Boolean(panelOrigin) &&
    turnedOffByCouple &&
    !enabled;
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const refreshVersion = useRef(0);
  const nextCursorRef = useRef<string | null>(null);
  const [messageOpen, setMessageOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  // Read inside load() so a hidden mural never reports failures to guests.
  const silentRef = useRef(hiddenUntilEnabled);

  const load = useCallback(
    async (append: boolean, notify = false) => {
      if (!apiResult.api) {
        setError(apiResult.error);
        if (notify && !silentRef.current) toast.error(apiResult.error);
        setLoading(false);
        return;
      }
      const cursor = append ? nextCursorRef.current : undefined;
      if (append && !cursor) return;
      const version = append
        ? refreshVersion.current
        : ++refreshVersion.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError("");
      try {
        const result = await apiResult.api.getMural({
          ...(cursor ? { cursor } : {}),
          limit: 20,
        });
        if (version !== refreshVersion.current) return;
        setEnabled(result.enabled);
        setTurnedOffByCouple(!result.enabled);
        if (!result.enabled) setMessageOpen(false);
        setMessages((current) =>
          mergeMuralMessages(current, result.messages, append),
        );
        nextCursorRef.current = result.nextCursor;
        setNextCursor(result.nextCursor);
      } catch (cause) {
        if (version === refreshVersion.current) {
          const turnedOff =
            cause instanceof WeddingMessagesApiError &&
            (cause.code === "MURAL_DISABLED" || cause.code === "SITE_INACTIVE");
          if (turnedOff) {
            setEnabled(false);
            // An inactive site is not something the mural toggle can fix.
            setTurnedOffByCouple(cause.code === "MURAL_DISABLED");
            setMessageOpen(false);
            if (cause.code === "SITE_INACTIVE") {
              setMessages([]);
              nextCursorRef.current = null;
              setNextCursor(null);
            }
          }
          const message = getMessageErrorMessage(cause);
          setError(message);
          // A mural that hides itself when turned off has nothing to report.
          const quiet = silentRef.current || (hiddenUntilEnabled && turnedOff);
          if (notify && !quiet) {
            toast.error(
              `${message} As mensagens exibidas podem estar desatualizadas.`,
            );
          }
        }
      } finally {
        if (version === refreshVersion.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [apiResult, hiddenUntilEnabled],
  );

  const visibility = getMuralVisibility(
    enabled,
    messages.length,
    Boolean(nextCursor),
  );

  useEffect(() => {
    void load(false, true);
  }, [load]);

  useEffect(() => {
    if (!hiddenUntilEnabled) return;
    silentRef.current = !enabled;
    const surface = rootRef.current?.closest<HTMLElement>(
      "[data-mural-section]",
    );
    if (surface) surface.hidden = !enabled;
  }, [enabled, hiddenUntilEnabled]);

  useEffect(
    () =>
      ownerPreviewSurface(
        rootRef.current?.closest<HTMLElement>("[data-mural-section]"),
        ownerPreview,
      ),
    [ownerPreview],
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      return;
    }
    const refresh = () => void load(false);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, refreshIntervalMs);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(muralRefreshEventName(siteId), refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(muralRefreshEventName(siteId), refresh);
    };
  }, [load, refreshIntervalMs, siteId]);

  if (ownerPreview && panelOrigin) {
    return (
      <section
        ref={rootRef}
        className={muralSectionClass}
        data-slot="message-mural"
        aria-labelledby="mural-title"
      >
        <div className="grid gap-8">
          <h2 className={muralHeadingClass} id="mural-title">
            Mural dos convidados
          </h2>
          <OwnerPreviewFrame
            action={ownerPreviewAction("mural", panelOrigin, siteId)}
          >
            <PreviewPlaceholderCards count={3} />
          </OwnerPreviewFrame>
        </div>
      </section>
    );
  }

  return (
    <section
      ref={rootRef}
      className={muralSectionClass}
      data-slot="message-mural"
      aria-labelledby="mural-title"
    >
      <header data-template-reveal>
        <div
          className={muralHeaderClass}
          data-template-reveal-item
          data-template-reveal-kind="group"
        >
          <div>
            <h2 className={muralHeadingClass} id="mural-title">
              Mural dos convidados
            </h2>
          </div>
          <div className={muralActionsClass}>
            {visibility.showComposer && (
              <button
                type="button"
                className={muralPrimaryButtonClass}
                onClick={() => setMessageOpen(true)}
              >
                Deixar uma mensagem
              </button>
            )}
            <button
              type="button"
              className={muralButtonClass}
              disabled={loading}
              onClick={() => void load(false, true)}
            >
              {loading ? "Atualizando…" : "Atualizar"}
            </button>
          </div>
        </div>
      </header>

      {error && !loading && (
        <p className={muralStatusClass} role="alert">
          {error}
        </p>
      )}
      {visibility.showPausedStatus &&
        !hiddenUntilEnabled &&
        !loading &&
        !error && (
          <p className={muralStatusClass} role="status">
            O mural está pausado para novas mensagens. As mensagens já
            publicadas continuam disponíveis.
          </p>
        )}
      {visibility.showEmptyState && !loading && !error && (
        <p className={muralStatusClass} role="status">
          Ainda não há mensagens publicadas.
        </p>
      )}
      {visibility.showMessages && (
        <ul className="m-0 grid min-w-0 list-none grid-cols-2 items-start gap-6 p-0 [@media(max-width:680px)]:grid-cols-1">
          {messages.map((message, index) => (
            <li className="min-w-0" key={message.id} data-template-reveal>
              <article
                data-template-reveal-item
                data-template-reveal-kind="card"
                style={
                  {
                    "--template-card-delay": `${(index % 2) * 180}ms`,
                  } as CSSProperties
                }
                className="flex min-w-0 flex-col gap-8 rounded-[1.35rem] border border-template-line bg-[var(--template-paper,#fffdf8)] p-[clamp(1.25rem,3vw,2rem)] [--template-reveal-delay:0ms] min-[681px]:[--template-reveal-delay:var(--template-card-delay)]"
              >
                <blockquote className="m-0 whitespace-pre-wrap break-words font-template-serif text-[1.2rem] leading-[1.5] [overflow-wrap:anywhere]">
                  {message.text}
                </blockquote>
                <p className="m-0 grid gap-1 text-template-muted text-[0.78rem]">
                  <strong className="text-template-ink">
                    {message.authorName}
                  </strong>
                  <time dateTime={message.createdAt}>
                    {formatMessageDate(message.createdAt)}
                  </time>
                </p>
              </article>
            </li>
          ))}
        </ul>
      )}

      {visibility.showMore && (
        <button
          type="button"
          className={muralMoreButtonClass}
          disabled={loadingMore}
          onClick={() => void load(true, true)}
        >
          {loadingMore ? "Carregando…" : "Ver mais mensagens"}
        </button>
      )}
      <PublicMessageDialog
        open={messageOpen && visibility.showComposer}
        siteId={siteId}
        api={apiResult.api}
        apiError={apiResult.error}
        onClose={() => setMessageOpen(false)}
      />
    </section>
  );
}
