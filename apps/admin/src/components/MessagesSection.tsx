import {
  type SiteMessageRecord,
  siteHomeSummarySchema,
} from "@entrelacos/contracts";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Checkbox,
  Input,
  toast,
} from "@entrelacos/ui";
import { MessageCircle, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { adminStyles } from "../lib/adminStyles";
import { apiRequest } from "../lib/apiClient";
import { AdminButton } from "./AdminButton";
import { AdminAlertDialogContent } from "./AdminDialog";
import { getInitials } from "./adminNavigation";
import { LoadMoreButton } from "./LoadMoreButton";
import { mergeSiteMessages, messageAdminError } from "./messageAdmin";
import { messagesQuery } from "./messageSearch";
import { OverflowMenu } from "./OverflowMenu";

type Props = {
  siteId: string;
  lifecycle: "DRAFT" | "IN_REVIEW" | "ACTIVE" | "INACTIVE";
  /** Public wedding site, linked from the empty state when known. */
  publicUrl?: string | null;
};

type MessagesResponse = {
  messages: SiteMessageRecord[];
  nextCursor: string | null;
};

export function MessagesSection({ siteId, lifecycle, publicUrl }: Props) {
  const base = `/v1/sites/${encodeURIComponent(siteId)}`;
  const [messages, setMessages] = useState<SiteMessageRecord[]>([]);
  const [muralEnabled, setMuralEnabled] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [muralLoaded, setMuralLoaded] = useState(false);
  const [retryCursor, setRetryCursor] = useState<string | undefined>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [removeTarget, setRemoveTarget] = useState<SiteMessageRecord | null>(
    null,
  );
  const requestVersion = useRef(0);
  const searchInputRef = useRef("");
  const mutable = lifecycle !== "INACTIVE";

  const load = useCallback(
    async (cursor: string | undefined, search: string) => {
      const requestVersionForLoad = ++requestVersion.current;
      if (!cursor) setLoading(true);
      setLoadingMore(Boolean(cursor));
      setError("");
      try {
        const [response, mural, summary] = await Promise.all([
          apiRequest<MessagesResponse>(
            `${base}/messages?${messagesQuery(search, cursor)}`,
          ),
          cursor
            ? Promise.resolve(null)
            : apiRequest<{ siteId: string; enabled: boolean }>(`${base}/mural`),
          // The wedding-wide total is a nicety: the list works without it.
          cursor
            ? Promise.resolve(null)
            : Promise.resolve()
                .then(() => apiRequest(`${base}/home-summary`))
                .then((value) => siteHomeSummarySchema.safeParse(value))
                .catch(() => null),
        ]);
        if (requestVersionForLoad !== requestVersion.current) return;
        if (!cursor) setTotal(summary?.data?.messages ?? null);
        setMessages((current) =>
          mergeSiteMessages(current, response.messages, Boolean(cursor)),
        );
        setNextCursor(response.nextCursor);
        if (mural) {
          setMuralEnabled(mural.enabled);
          setMuralLoaded(true);
        }
      } catch {
        if (requestVersionForLoad !== requestVersion.current) return;
        setRetryCursor(cursor);
        setError("Não foi possível carregar as mensagens. Tente novamente.");
      } finally {
        if (requestVersionForLoad === requestVersion.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [base],
  );

  useEffect(() => {
    const timeout = setTimeout(
      () => void load(undefined, searchInput),
      searchInput ? 250 : 0,
    );
    return () => {
      clearTimeout(timeout);
      requestVersion.current += 1;
    };
  }, [load, searchInput]);

  async function mutate(
    key: string,
    path: string,
    method: "PATCH" | "DELETE",
    body: unknown,
    success: string,
  ) {
    if (!mutable || pending) return;
    setPending(key);
    try {
      await apiRequest(path, { method, body });
      toast.success(success);
      await load(undefined, searchInputRef.current);
    } catch (cause) {
      const message = messageAdminError(cause);
      await load(undefined, searchInputRef.current);
      toast.error(message);
    } finally {
      setPending("");
    }
  }

  return (
    <section className="grid min-w-0 grid-cols-1 gap-4" aria-label="Mensagens">
      {!mutable && (
        <p className={adminStyles.notice} role="status">
          As mensagens podem ser consultadas, mas não moderadas enquanto o site
          estiver inativo.
        </p>
      )}
      <div
        className={`${adminStyles.surface} min-w-0 flex flex-wrap items-center justify-between gap-4 p-5`}
      >
        <div className="flex min-w-0 flex-[1_1_16rem] items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-admin-success-subtle text-admin-success-text">
            <MessageCircle aria-hidden="true" className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 font-admin-display text-xl text-admin-text">
                Mural no site
              </h2>
              {muralLoaded && (
                <Badge
                  variant="secondary"
                  className={
                    muralEnabled
                      ? "max-w-full whitespace-normal bg-admin-success-subtle text-admin-success-text"
                      : "max-w-full whitespace-normal bg-admin-subtle text-admin-text-secondary"
                  }
                >
                  {muralEnabled ? "Visível no site" : "Oculto no site"}
                </Badge>
              )}
            </div>
            <p className="mb-0 mt-1 text-sm text-admin-text-secondary">
              {loading
                ? "Carregando mural…"
                : !muralLoaded
                  ? "Configuração indisponível"
                  : muralEnabled
                    ? "Os convidados veem a seção no site e podem deixar mensagens."
                    : "O mural não aparece no site enquanto estiver desativado. Ao ativar, os convidados passam a ver a seção e a deixar recados."}
            </p>
          </div>
        </div>
        <label
          className="flex min-w-0 items-center gap-2.5 rounded-lg border border-admin-border bg-admin-canvas px-3 py-2 text-sm"
          htmlFor="mural-enabled"
        >
          <Checkbox
            id="mural-enabled"
            checked={muralEnabled}
            disabled={
              !mutable ||
              !muralLoaded ||
              loading ||
              Boolean(error) ||
              Boolean(pending)
            }
            onCheckedChange={(checked) => {
              const enabled = checked === true;
              void mutate(
                "mural",
                `${base}/mural`,
                "PATCH",
                { enabled },
                enabled
                  ? "Mural ativado. Os convidados já veem a seção no site."
                  : "Mural oculto. A seção deixou de aparecer no site.",
              );
            }}
          />
          Mostrar no site
        </label>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4">
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:flex sm:items-center sm:justify-between">
          <div className="flex shrink-0 flex-wrap items-center gap-2.5">
            <h2 className="m-0 font-admin-display text-xl text-admin-text">
              Mensagens recebidas
            </h2>
            {total !== null && total > 0 && (
              <Badge
                variant="secondary"
                className="bg-admin-subtle font-bold text-admin-text"
              >
                {total} {total === 1 ? "mensagem" : "mensagens"}
              </Badge>
            )}
          </div>
          <label
            className="relative block w-full sm:max-w-sm"
            htmlFor="message-author-search"
          >
            <Search
              aria-hidden="true"
              className="absolute left-3 top-3.5 size-4 text-admin-text-secondary"
            />
            <span className="sr-only">Buscar pelo nome de quem publicou</span>
            <Input
              id="message-author-search"
              type="search"
              value={searchInput}
              onChange={(event) => {
                requestVersion.current += 1;
                const value = event.target.value;
                searchInputRef.current = value;
                setSearchInput(value);
                setMessages([]);
                setNextCursor(null);
                setLoading(true);
                setError("");
              }}
              placeholder="Buscar pelo nome de quem publicou"
              className="min-h-11 border-admin-border bg-admin-surface pl-10"
            />
          </label>
        </div>

        {error && (
          <div className="grid gap-3 border-b border-admin-border p-5">
            <p className="m-0 text-sm text-admin-text-secondary" role="alert">
              {error}
            </p>
            <AdminButton
              className="w-fit"
              type="button"
              tone="secondary"
              disabled={loading || loadingMore}
              onClick={() => void load(retryCursor, searchInput)}
            >
              Tentar novamente
            </AdminButton>
          </div>
        )}
        {loading ? (
          <p
            className="m-0 p-5 leading-[1.6] text-admin-text-secondary"
            role="status"
          >
            Carregando mensagens…
          </p>
        ) : messages.length === 0 && !error ? (
          searchInput.trim() ? (
            <p
              className={`${adminStyles.surface} m-0 px-5 py-12 text-center text-admin-text-secondary`}
            >
              Nenhuma mensagem encontrada para esse nome.
            </p>
          ) : (
            <div
              className={`${adminStyles.surface} grid max-w-full items-center gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]`}
            >
              <div className="grid gap-2">
                <span className="mb-2 grid size-11 place-items-center rounded-xl bg-admin-accent-subtle text-admin-accent-hover">
                  <MessageCircle aria-hidden="true" className="size-5" />
                </span>
                <h3 className="text-admin-text">Nenhuma mensagem ainda</h3>
                <p className="m-0 text-sm font-semibold text-admin-text">
                  As mensagens dos visitantes aparecerão aqui.
                </p>
                <p className="m-0 max-w-xl text-sm leading-relaxed text-admin-text-secondary">
                  Quando alguém deixar um recado no mural do site, ele aparece
                  nesta página. Vocês podem ler tudo e remover o que não
                  quiserem manter publicado.
                </p>
                {publicUrl && (
                  <a
                    className="mt-1 w-fit text-sm font-semibold text-admin-accent-hover no-underline hover:underline"
                    href={publicUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Abrir o mural no site <span aria-hidden="true">→</span>
                  </a>
                )}
              </div>
              <MuralPreview hidden={muralLoaded && !muralEnabled} />
            </div>
          )
        ) : (
          // CSS columns keep the DOM (and keyboard) order newest-first while
          // cards of different heights pack without gaps.
          <div
            className="-mb-4 gap-4 md:columns-2"
            data-layout="message-columns"
          >
            {messages.map((message) => (
              <article
                key={message.id}
                className={`${adminStyles.surface} mb-4 min-w-0 break-inside-avoid p-5 [@media(max-width:600px)]:p-4`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    aria-hidden="true"
                    className="grid size-9 shrink-0 place-items-center rounded-full bg-admin-accent-subtle text-xs font-bold text-admin-accent-hover"
                  >
                    {getInitials(message.authorName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="m-0 break-words font-admin-display text-xl! text-admin-text">
                      {message.authorName}
                    </h3>
                    <p className="m-0 mt-1 text-xs text-admin-text-secondary">
                      Publicada em{" "}
                      <time dateTime={message.createdAt}>
                        {new Intl.DateTimeFormat("pt-BR", {
                          dateStyle: "medium",
                          timeStyle: "short",
                          timeZone: "America/Sao_Paulo",
                        }).format(new Date(message.createdAt))}
                      </time>
                    </p>
                  </div>
                  <OverflowMenu
                    label={`Ações da mensagem de ${message.authorName}`}
                    items={[
                      {
                        id: "remove",
                        label: "Remover mensagem",
                        variant: "destructive",
                      },
                    ]}
                    disabled={!mutable || loading || Boolean(pending)}
                    onSelect={() => setRemoveTarget(message)}
                  />
                </div>
                <blockquote className="m-0 mt-3 break-words whitespace-pre-wrap text-sm leading-relaxed text-admin-text">
                  {message.text}
                </blockquote>
              </article>
            ))}
          </div>
        )}
      </div>

      <AlertDialog
        open={removeTarget !== null}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
      >
        <AdminAlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover mensagem?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget
                ? `Remover a mensagem de ${removeTarget.authorName}? O texto não poderá ser recuperado.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeTarget && (
            <blockquote className="m-0 line-clamp-3 break-words rounded-lg bg-admin-subtle p-3 text-sm text-admin-text">
              {removeTarget.text}
            </blockquote>
          )}
          <AlertDialogFooter>
            <AlertDialogClose
              render={<AdminButton tone="secondary" className="sm:min-w-24" />}
              disabled={Boolean(pending)}
            >
              Cancelar
            </AlertDialogClose>
            <AdminButton
              tone="danger"
              className={adminStyles.dangerButton}
              disabled={Boolean(pending)}
              onClick={() => {
                if (removeTarget)
                  void mutate(
                    `delete:${removeTarget.id}`,
                    `${base}/messages/${encodeURIComponent(removeTarget.id)}`,
                    "DELETE",
                    undefined,
                    "Mensagem removida do mural.",
                  );
                setRemoveTarget(null);
              }}
            >
              Remover mensagem
            </AdminButton>
          </AlertDialogFooter>
        </AdminAlertDialogContent>
      </AlertDialog>

      <LoadMoreButton
        cursor={nextCursor}
        onLoad={(cursor) => load(cursor, searchInput)}
        loading={loadingMore}
        disabled={loading || Boolean(pending)}
        manualOnly={Boolean(error)}
        label="Ver mais mensagens"
        className="justify-self-center"
      />
    </section>
  );
}

/**
 * Static illustration of the public mural while it is still empty. It reuses
 * the public MessageMural copy and has nothing interactive in it.
 */
function MuralPreview({ hidden }: { hidden: boolean }) {
  return (
    <figure
      className="m-0 grid min-w-0 gap-2"
      aria-label="Como aparece no site"
      data-mural-hidden={hidden ? "true" : undefined}
    >
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-[0.13em] text-admin-text-secondary">
        Como aparece no site
        {hidden && (
          <span className="rounded-full bg-admin-subtle px-2.5 py-1 text-admin-text">
            Oculto para os convidados
          </span>
        )}
      </figcaption>
      <div
        className={`grid gap-3 rounded-xl border border-dashed border-admin-border-strong bg-admin-canvas p-4 ${hidden ? "opacity-50" : ""}`}
      >
        <div>
          <p className="m-0 text-[11px] font-bold uppercase tracking-[0.13em] text-admin-accent-hover">
            Recados
          </p>
          <p className="m-0 font-admin-display text-xl text-admin-text">
            Mural dos convidados
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <span className="rounded-full bg-admin-accent px-3 py-1.5 text-admin-on-accent">
            Deixar uma mensagem
          </span>
          <span className="rounded-full border border-admin-border-strong px-3 py-1.5 text-admin-text">
            Atualizar
          </span>
        </div>
        <p className="m-0 rounded-lg bg-admin-surface px-3 py-2.5 text-xs text-admin-text-secondary">
          Ainda não há mensagens publicadas.
        </p>
        <div className="grid grid-cols-2 gap-2" aria-hidden="true">
          {[0, 1].map((card) => (
            <span
              key={card}
              className="grid gap-1.5 rounded-lg border border-dashed border-admin-border p-3"
            >
              <span className="h-1.5 w-4/5 rounded-full bg-admin-subtle" />
              <span className="h-1.5 w-3/5 rounded-full bg-admin-subtle" />
              <span className="h-1.5 w-2/5 rounded-full bg-admin-subtle" />
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}
