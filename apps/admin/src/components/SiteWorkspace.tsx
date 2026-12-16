import type {
  adminSummarySchema,
  SiteAccess,
  SiteRecord,
  siteDomainRecordSchema,
} from "@entrelacos/contracts";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  DatePicker,
  Dialog,
  DialogClose,
  DialogDescription,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@entrelacos/ui";
import { Link } from "@tanstack/react-router";
import {
  type FormEvent,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { adminStyles, displayHeading } from "../lib/adminStyles";
import { ApiError, apiRequest } from "../lib/apiClient";
import {
  paymentsAreaOpen,
  paymentsAreaPending,
  usePaymentsAvailability,
} from "../lib/paymentsAvailability";
import type { SupportSite } from "../lib/supportContact";
import { AdminButton } from "./AdminButton";
import { AdminAlertDialogContent, AdminDialogContent } from "./AdminDialog";
import type { SiteArea } from "./adminNavigation";
import { GiftsSection } from "./GiftsSection";
import { HelpPage } from "./HelpPage";
import { InvitationsSection } from "./InvitationsSection";
import { MessagesSection } from "./MessagesSection";
import {
  PageHeaderActionsProvider,
  PageHeaderActionsSlot,
} from "./PageHeaderActions";
import { isCurrentPanelSessionEpoch, panelActorOwner } from "./panelActor";
import { helpTutorialClips, panelTutorialClips } from "./panelTutorials";
import { ReceivingSection } from "./ReceivingSection";
import { ReceivingPageContext } from "./receivingNavigation";
import { SiteHome } from "./SiteHome";
import {
  type GeneratedCoupleAccess,
  SiteSettingsView,
} from "./SiteSettingsView";
import { SiteTeamSection } from "./SiteTeamSection";
import { SupportSiteProvider } from "./SupportLink";
import { adminAccessLink } from "./siteAdminMenu";
import {
  type LifecycleAction,
  lifecycleConfirmation,
} from "./siteLifecyclePresentation";
import { publicSiteHandoffUrl, subscribeToPanelOrigin } from "./sitePublicUrl";
import { getWorkspaceHeading } from "./siteWorkspaceHeading";
import { TutorialVideoLink } from "./TutorialVideoLink";

export type { SiteArea } from "./adminNavigation";

const labels: Record<string, string> = {
  DRAFT: "Rascunho",
  IN_REVIEW: "Em revisão",
  ACTIVE: "Ativo",
  INACTIVE: "Inativo",
  UNPUBLISHED: "Não publicado",
  PUBLISHED: "Publicado",
  PLACEHOLDER: "Página neutra",
  NONE: "Não configurado",
  PENDING: "Pendente",
  DISABLED: "Desativado",
};

type InternalField =
  | "provisioningKey"
  | "trustedOrigins"
  | "reviewApprovedAt"
  | "createdAt"
  | "updatedAt";
type SiteView = Omit<SiteRecord, InternalField | "repositorySlug"> &
  Partial<Pick<SiteRecord, InternalField>> & { repositorySlug?: string };
type Admin = typeof adminSummarySchema._output;
type Domain = typeof siteDomainRecordSchema._output;

type WorkspaceSessionCallbacks = {
  isActive: () => boolean;
  pending: (value: boolean) => void;
  failed: (cause: unknown) => void;
};
export async function mutateWorkspaceSession(
  epoch: number | null,
  path: string,
  body: unknown,
  options: WorkspaceSessionCallbacks & {
    method?: string;
    load: () => Promise<void>;
    success: () => void;
  },
): Promise<boolean> {
  const current = () => options.isActive() && isCurrentPanelSessionEpoch(epoch);
  if (!current()) return false;
  options.pending(true);
  try {
    await apiRequest(path, { method: options.method ?? "POST", body });
    if (!current()) return false;
    await options.load();
    if (!current()) return false;
    options.success();
    return current();
  } catch (cause) {
    if (current()) {
      panelActorOwner.reportFailure(cause, epoch);
      if (current()) options.failed(cause);
    }
    return false;
  } finally {
    if (current()) options.pending(false);
  }
}

export async function issueWorkspaceAccess(
  epoch: number | null,
  options: WorkspaceSessionCallbacks & {
    userId: string;
    purpose: "ACTIVATION" | "RECOVERY";
    origin: string;
    generated: (url: string) => void;
  },
) {
  const current = () => options.isActive() && isCurrentPanelSessionEpoch(epoch);
  if (!current()) return;
  options.pending(true);
  try {
    const result = await apiRequest<{ token: string }>(
      `/v1/owner/admins/${options.userId}/access`,
      {
        method: "POST",
        body: { userId: options.userId, purpose: options.purpose },
      },
    );
    if (!current()) return;
    options.generated(
      adminAccessLink(options.origin, result.token, options.purpose),
    );
  } catch (cause) {
    if (current()) {
      panelActorOwner.reportFailure(cause, epoch);
      if (current()) options.failed(cause);
    }
  } finally {
    if (current()) options.pending(false);
  }
}

export function SiteWorkspace({
  siteId,
  owner,
  area = "home",
  onSiteName,
  onSupportSite,
  access = null,
  sessionEpoch = null,
}: {
  siteId: string;
  owner: boolean;
  area?: SiteArea;
  onSiteName?: (name: string) => void;
  onSupportSite?: (site: SupportSite) => void;
  access?: SiteAccess | null;
  sessionEpoch?: number | null;
}) {
  const payments = usePaymentsAvailability();
  const paymentsOpen = paymentsAreaOpen(payments);
  const receivingPage = useContext(ReceivingPageContext);
  const [site, setSite] = useState<SiteView | null>(null);
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [error, setError] = useState("");
  const [fatal, setFatal] = useState(false);
  const [pending, setPending] = useState(false);
  const mountScope = useRef<{ active: boolean } | null>(null);
  useEffect(() => {
    const scope = { active: true };
    mountScope.current = scope;
    return () => {
      scope.active = false;
      if (mountScope.current === scope) mountScope.current = null;
    };
  }, []);
  const [lifecycleAction, setLifecycleAction] =
    useState<LifecycleAction | null>(null);
  const [generatedAccess, setGeneratedAccess] =
    useState<GeneratedCoupleAccess | null>(null);
  const currentArea = useRef(area);
  currentArea.current = area;
  // Access links are single-use credentials: drop them as soon as the owner
  // leaves settings instead of keeping them in memory for a later visit.
  useEffect(() => {
    if (area !== "settings") setGeneratedAccess(null);
  }, [area]);
  const [adminToDisable, setAdminToDisable] = useState<Admin | null>(null);
  const [settingsDialog, setSettingsDialog] = useState<
    | "profile"
    | "dates"
    | "publication"
    | "admin"
    | "domain"
    | "domain-edit"
    | null
  >(null);
  const [domainToEdit, setDomainToEdit] = useState<Domain | null>(null);
  const [publicationState, setPublicationState] =
    useState<SiteView["publicationState"]>("UNPUBLISHED");
  const [domainState, setDomainState] = useState<Domain["state"]>("NONE");
  const [domainPrimary, setDomainPrimary] = useState(false);
  const [domainExpiry, setDomainExpiry] = useState("");
  const panelOrigin = useSyncExternalStore(
    subscribeToPanelOrigin,
    () => window.location.origin,
    () => "",
  );
  const base = `/v1/owner/sites/${encodeURIComponent(siteId)}`;

  const load = useCallback(
    async (isActive: () => boolean = () => true) => {
      if (!isActive() || !isCurrentPanelSessionEpoch(sessionEpoch)) return;
      const result = await apiRequest<{ site: SiteView }>(
        owner ? base : `/v1/sites/${encodeURIComponent(siteId)}`,
      );
      if (!isActive() || !isCurrentPanelSessionEpoch(sessionEpoch)) return;
      setSite(result.site);
      onSiteName?.(result.site.displayName);
      onSupportSite?.(result.site);
      // Settings data is owner-scoped and never requested for SITE_ADMIN.
      if (owner && area === "settings") {
        const [users, names] = await Promise.all([
          apiRequest<{ admins: Admin[] }>(`${base}/admins`),
          apiRequest<{ domains: Domain[] }>(`${base}/domains`),
        ]);
        if (!isActive() || !isCurrentPanelSessionEpoch(sessionEpoch)) return;
        setAdmins(users.admins);
        setDomains(names.domains);
      }
    },
    [area, base, onSiteName, onSupportSite, owner, siteId, sessionEpoch],
  );

  useEffect(() => {
    let active = true;
    setFatal(false);
    void load(() => active).catch((cause) => {
      if (!active || !isCurrentPanelSessionEpoch(sessionEpoch)) return;
      panelActorOwner.reportFailure(cause, sessionEpoch);
      setFatal(true);
      setError(
        cause instanceof ApiError && cause.status === 404
          ? "Acesso negado ou casamento não encontrado."
          : cause instanceof Error
            ? cause.message
            : "Não foi possível carregar o casamento.",
      );
    });
    return () => {
      active = false;
    };
  }, [load, sessionEpoch]);

  async function mutate(
    path: string,
    body: unknown,
    method = "POST",
  ): Promise<boolean> {
    const mount = mountScope.current;
    return mutateWorkspaceSession(sessionEpoch, path, body, {
      method,
      load: () => load(() => mount?.active === true),
      isActive: () => mount?.active === true,
      pending: setPending,
      success: () => toast.success("Alteração salva."),
      failed: (cause) =>
        toast.error(
          cause instanceof Error ? cause.message : "Não foi possível salvar.",
        ),
    });
  }

  async function submit(
    event: FormEvent<HTMLFormElement>,
    path: string,
    body: (form: FormData) => unknown,
    method = "POST",
  ): Promise<boolean> {
    event.preventDefault();
    return mutate(path, body(new FormData(event.currentTarget)), method);
  }

  async function issue(admin: Admin, purpose: "ACTIVATION" | "RECOVERY") {
    const mount = mountScope.current;
    setGeneratedAccess(null);
    await issueWorkspaceAccess(sessionEpoch, {
      userId: admin.userId,
      purpose,
      origin: window.location.origin,
      isActive: () => mount?.active === true,
      pending: setPending,
      generated: (url) => {
        if (currentArea.current === "settings")
          setGeneratedAccess({ userId: admin.userId, url });
        void load(() => mount?.active === true).catch(() => {});
      },
      failed: () => toast.error("Não foi possível gerar o link."),
    });
  }

  async function revokeAccess(admin: Admin) {
    const purpose = admin.pendingAccess?.purpose;
    if (!purpose) return;
    const saved = await mutate(
      `/v1/owner/admins/${admin.userId}/access/revoke`,
      {
        userId: admin.userId,
        purpose,
      },
    );
    if (saved)
      setGeneratedAccess((value) =>
        value?.userId === admin.userId ? null : value,
      );
  }

  function handleAdminMenuAction(action: string, admin: Admin) {
    if (action === "issue-access") {
      void issue(admin, admin.state === "PENDING" ? "ACTIVATION" : "RECOVERY");
      return;
    }
    if (action === "revoke-access") {
      void revokeAccess(admin);
      return;
    }
    setAdminToDisable(admin);
  }

  function openDomainEdit(domain: Domain) {
    setDomainToEdit(domain);
    setDomainState(domain.state);
    setDomainPrimary(domain.isPrimary);
    setDomainExpiry(domain.expiresOn ?? "");
    setSettingsDialog("domain-edit");
  }

  function closeSettingsDialog() {
    setSettingsDialog(null);
    setDomainToEdit(null);
  }

  async function submitDates(event: FormEvent<HTMLFormElement>) {
    const values = new FormData(event.currentTarget);
    const missingDate =
      !values.get("date") ||
      (site?.termStartsOn && (!values.get("start") || !values.get("end")));
    if (missingDate) {
      event.preventDefault();
      toast.error("Informe todas as datas obrigatórias.");
      return;
    }
    const saved = await submit(
      event,
      `${base}/dates`,
      (form) => ({
        eventDate: form.get("date"),
        ...(site?.termStartsOn
          ? {
              termStartsOn: form.get("start"),
              termEndsOn: form.get("end"),
            }
          : {}),
      }),
      "PATCH",
    );
    if (saved) closeSettingsDialog();
  }

  async function saveDomainEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!domainToEdit) return;
    const saved = await mutate(
      `${base}/domains/${domainToEdit.id}`,
      {
        state: domainState,
        isPrimary: domainPrimary,
        expiresOn: domainExpiry || null,
      },
      "PATCH",
    );
    if (saved) closeSettingsDialog();
  }

  if (fatal)
    return (
      <section className={adminStyles.card}>
        <h1
          className={`m-0 max-w-[780px] text-[clamp(2.6rem,6vw,5.2rem)] ${displayHeading}`}
        >
          Acesso indisponível
        </h1>
        <p className={adminStyles.alert} role="alert">
          {error}
        </p>
        <a href="/login">Entrar novamente</a>
      </section>
    );
  if (!site)
    return (
      <p className="leading-[1.6]" role="status">
        Carregando casamento…
      </p>
    );

  const inactive = site.lifecycle === "INACTIVE";
  const heading = getWorkspaceHeading({
    area,
    owner,
    lifecycle: site.lifecycle,
    coupleNames: site.coupleNames,
  });
  const confirmation = lifecycleAction
    ? lifecycleConfirmation[lifecycleAction]
    : null;
  const tutorialClips = panelTutorialClips(area, receivingPage, paymentsOpen);
  const tutorialButton = tutorialClips.length > 0 && (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {tutorialClips.map((clip) => (
        <TutorialVideoLink key={clip.id} clip={clip} />
      ))}
    </span>
  );

  return (
    <SupportSiteProvider site={site}>
      <PageHeaderActionsProvider>
        {heading.ownPageHeader ? (
          (heading.showBackLink ||
            heading.showLifecycleBadge ||
            tutorialButton) && (
            // The tutorial link always leads the row; anything else follows it.
            <div className="mb-5 flex flex-wrap items-center gap-3">
              {tutorialButton}
              {heading.showBackLink && (
                <Link
                  className="w-fit text-[0.88rem] text-admin-text-secondary no-underline hover:text-admin-text"
                  to="/"
                >
                  ← Todos os casamentos
                </Link>
              )}
              {heading.showLifecycleBadge && (
                <Badge
                  variant={
                    site.lifecycle === "ACTIVE" ? "default" : "secondary"
                  }
                >
                  {labels[site.lifecycle]}
                </Badge>
              )}
            </div>
          )
        ) : (
          <section className="mb-6 grid gap-2.5">
            {heading.showBackLink && (
              <Link
                className="w-fit text-[0.88rem] text-admin-text-secondary no-underline hover:text-admin-text"
                to="/"
              >
                ← Todos os casamentos
              </Link>
            )}
            <div className="flex items-end justify-between gap-8 [@media(max-width:760px)]:flex-col [@media(max-width:760px)]:items-start [@media(max-width:760px)]:gap-4">
              <div>
                <h1
                  className={`m-0 max-w-none text-[clamp(1.85rem,3vw,2.6rem)] ${displayHeading}`}
                >
                  {heading.title}
                </h1>
                <p className="mt-2 text-[15px] leading-relaxed text-admin-text-secondary">
                  {area === "home"
                    ? "Acompanhe a preparação do casamento e retome de onde parou."
                    : area === "invitations"
                      ? "Quem vocês convidaram e quem já respondeu, convite por convite."
                      : area === "messages"
                        ? "Leia os recados recebidos e cuide do mural do casal."
                        : area === "team"
                          ? "Gerencie quem ajuda a cuidar do casamento."
                          : area === "help"
                            ? "Vídeos curtos que mostram como usar cada parte do painel."
                            : (heading.subtitle ?? site.displayName)}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 [&:not(:has(>:not(:empty)))]:hidden [@media(min-width:761px)]:self-center [@media(max-width:760px)]:w-full [@media(max-width:760px)]:justify-start">
                {tutorialButton}
                {site.publicUrl &&
                  !["home", "invitations", "messages", "team", "help"].includes(
                    area,
                  ) && (
                    <a
                      className="inline-flex min-h-[42px] w-fit items-center justify-center rounded-lg border border-admin-accent bg-admin-accent px-[17px] py-2.5 text-[0.88rem] font-bold text-admin-on-accent no-underline hover:border-admin-accent-hover hover:bg-admin-accent-hover [@media(max-width:760px)]:w-full"
                      href={publicSiteHandoffUrl(site.publicUrl, panelOrigin)}
                    >
                      Ir para o site
                    </a>
                  )}
                {heading.showLifecycleBadge && (
                  <Badge
                    variant={
                      site.lifecycle === "ACTIVE" ? "default" : "secondary"
                    }
                  >
                    {labels[site.lifecycle]}
                  </Badge>
                )}
                <PageHeaderActionsSlot className="flex flex-wrap items-center gap-2.5" />
              </div>
            </div>
          </section>
        )}
        {inactive && (
          <p className={adminStyles.notice}>
            Casamento inativo. Os dados estão preservados e a consulta permanece
            disponível.
            {owner
              ? " A publicação da página neutra em todos os endereços é uma etapa manual separada."
              : " Alterações estão indisponíveis enquanto o site estiver inativo."}
          </p>
        )}

        {area === "home" && (
          <SiteHome
            site={site}
            access={access}
            owner={owner}
            sessionEpoch={sessionEpoch}
          />
        )}
        {area === "invitations" && (
          <InvitationsSection
            siteId={site.id}
            lifecycle={site.lifecycle}
            sessionEpoch={sessionEpoch}
          />
        )}
        {area === "messages" && (
          <MessagesSection
            siteId={site.id}
            lifecycle={site.lifecycle}
            publicUrl={site.publicUrl}
          />
        )}
        {area === "gifts" && (
          <GiftsSection
            key={site.id}
            siteId={site.id}
            canManage={
              owner ||
              (access?.siteId === site.id && access.capabilities.manageCatalog)
            }
            receivingAction={
              paymentsOpen &&
              access?.siteId === site.id &&
              access.capabilities.configureReceiving ? (
                <Link
                  className="text-admin-accent-hover underline underline-offset-4"
                  to="/sites/$siteId/receiving"
                  params={{ siteId: site.id }}
                >
                  Ver recebimentos
                </Link>
              ) : undefined
            }
          />
        )}
        {(area === "receiving" || area === "receiving-guide") &&
          (paymentsOpen ? (
            <ReceivingSection
              key={`${site.id}:${sessionEpoch}`}
              siteId={site.id}
              access={access}
              platformOwner={owner}
              guide={area === "receiving-guide"}
              sessionEpoch={sessionEpoch}
            />
          ) : (
            paymentsAreaPending(payments) && (
              <p role="status" className="m-0 text-admin-text-secondary">
                Verificando os recebimentos…
              </p>
            )
          ))}
        {area === "help" && (
          <HelpPage clips={helpTutorialClips(paymentsOpen)} />
        )}
        {area === "team" && (
          <SiteTeamSection
            key={site.id}
            siteId={site.id}
            canManage={
              owner ||
              (access?.siteId === site.id && access.capabilities.manageTeam)
            }
          />
        )}
        {area === "settings" &&
          (owner ? (
            <section className="grid gap-6" data-area="settings">
              <SiteSettingsView
                site={site}
                admins={admins}
                domains={domains}
                labels={labels}
                pending={pending}
                onEditRecord={(action) => {
                  if (action === "publication") {
                    setPublicationState(site.publicationState);
                  }
                  setSettingsDialog(action);
                }}
                onLifecycleAction={setLifecycleAction}
                onAddAdmin={() => setSettingsDialog("admin")}
                onAdminAction={handleAdminMenuAction}
                onAddDomain={() => setSettingsDialog("domain")}
                onEditDomain={openDomainEdit}
                onSaveAddress={(value) => mutate(base, value, "PATCH")}
                generated={generatedAccess}
                onDismissGenerated={() => setGeneratedAccess(null)}
              />

              <Dialog
                open={settingsDialog === "profile"}
                onOpenChange={(open) => !open && closeSettingsDialog()}
              >
                <AdminDialogContent className="max-w-2xl">
                  <DialogTitle>Editar cadastro</DialogTitle>
                  <DialogDescription>
                    Atualize o nome do casamento e os nomes do casal.
                  </DialogDescription>
                  <form
                    className={adminStyles.formGrid}
                    onSubmit={async (event) => {
                      const saved = await submit(
                        event,
                        base,
                        (form) => ({
                          displayName: form.get("name"),
                          coupleNames: [form.get("first"), form.get("second")],
                        }),
                        "PATCH",
                      );
                      if (saved) closeSettingsDialog();
                    }}
                  >
                    <label htmlFor="site-display-name">
                      Nome do casamento
                      <Input
                        id="site-display-name"
                        name="name"
                        required
                        maxLength={160}
                        defaultValue={site.displayName}
                      />
                    </label>
                    <label htmlFor="site-couple-first">
                      Nome da pessoa 1
                      <Input
                        id="site-couple-first"
                        name="first"
                        required
                        maxLength={120}
                        defaultValue={site.coupleNames[0]}
                      />
                    </label>
                    <label htmlFor="site-couple-second">
                      Nome da pessoa 2
                      <Input
                        id="site-couple-second"
                        name="second"
                        required
                        maxLength={120}
                        defaultValue={site.coupleNames[1]}
                      />
                    </label>
                    <div className={adminStyles.inline}>
                      <AdminButton
                        tone="primary"
                        disabled={pending}
                        type="submit"
                      >
                        Salvar cadastro
                      </AdminButton>
                      <DialogClose
                        render={
                          <AdminButton
                            type="button"
                            tone="secondary"
                            disabled={pending}
                          />
                        }
                      >
                        Cancelar
                      </DialogClose>
                    </div>
                  </form>
                </AdminDialogContent>
              </Dialog>

              <Dialog
                open={settingsDialog === "dates"}
                onOpenChange={(open) => !open && closeSettingsDialog()}
              >
                <AdminDialogContent>
                  <DialogTitle>Editar datas</DialogTitle>
                  <DialogDescription>
                    Altere a data do casamento e, quando disponível, a vigência.
                  </DialogDescription>
                  <form className={adminStyles.formGrid} onSubmit={submitDates}>
                    <label htmlFor="site-event-date">
                      Data do casamento
                      <DatePicker
                        id="site-event-date"
                        name="date"
                        defaultValue={site.eventDate}
                      />
                    </label>
                    {site.termStartsOn && (
                      <>
                        <label htmlFor="site-term-start">
                          Início da vigência
                          <DatePicker
                            id="site-term-start"
                            name="start"
                            defaultValue={site.termStartsOn}
                          />
                        </label>
                        <label htmlFor="site-term-end">
                          Fim da vigência
                          <DatePicker
                            id="site-term-end"
                            name="end"
                            defaultValue={site.termEndsOn ?? ""}
                          />
                        </label>
                      </>
                    )}
                    <div className={adminStyles.inline}>
                      <AdminButton
                        tone="primary"
                        disabled={pending}
                        type="submit"
                      >
                        Salvar datas
                      </AdminButton>
                      <DialogClose
                        render={
                          <AdminButton
                            type="button"
                            tone="secondary"
                            disabled={pending}
                          />
                        }
                      >
                        Cancelar
                      </DialogClose>
                    </div>
                  </form>
                </AdminDialogContent>
              </Dialog>

              <Dialog
                open={settingsDialog === "publication"}
                onOpenChange={(open) => !open && closeSettingsDialog()}
              >
                <AdminDialogContent>
                  <DialogTitle>Registrar publicação</DialogTitle>
                  <DialogDescription>
                    Registre após verificar a publicação. Esta ação não altera a
                    hospedagem.
                  </DialogDescription>
                  <form
                    className={adminStyles.form}
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const saved = await mutate(
                        `${base}/publication`,
                        { publicationState },
                        "PATCH",
                      );
                      if (saved) closeSettingsDialog();
                    }}
                  >
                    <label htmlFor="site-publication-state">
                      Publicação registrada
                      <Select
                        value={publicationState}
                        onValueChange={(value) =>
                          setPublicationState(
                            value as SiteView["publicationState"],
                          )
                        }
                      >
                        <SelectTrigger id="site-publication-state">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="UNPUBLISHED">
                            Não publicado
                          </SelectItem>
                          <SelectItem value="PUBLISHED">Publicado</SelectItem>
                          <SelectItem value="PLACEHOLDER">
                            Página neutra
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </label>
                    <div className={adminStyles.inline}>
                      <AdminButton
                        tone="primary"
                        disabled={pending}
                        type="submit"
                      >
                        Registrar publicação
                      </AdminButton>
                      <DialogClose
                        render={
                          <AdminButton
                            type="button"
                            tone="secondary"
                            disabled={pending}
                          />
                        }
                      >
                        Cancelar
                      </DialogClose>
                    </div>
                  </form>
                </AdminDialogContent>
              </Dialog>

              <Dialog
                open={settingsDialog === "admin"}
                onOpenChange={(open) => !open && closeSettingsDialog()}
              >
                <AdminDialogContent>
                  <DialogTitle>Adicionar pessoa do casal</DialogTitle>
                  <DialogDescription>
                    Após adicionar, gere e copie o link de ativação nas ações
                    dessa pessoa.
                  </DialogDescription>
                  <form
                    className={adminStyles.form}
                    onSubmit={async (event) => {
                      const saved = await submit(
                        event,
                        `${base}/admins`,
                        (form) => ({
                          name: form.get("name"),
                          email: form.get("email"),
                        }),
                      );
                      if (saved) closeSettingsDialog();
                    }}
                  >
                    <label htmlFor="new-admin-name">
                      Nome do administrador
                      <Input
                        id="new-admin-name"
                        name="name"
                        required
                        maxLength={160}
                      />
                    </label>
                    <label htmlFor="new-admin-email">
                      E-mail
                      <Input
                        id="new-admin-email"
                        name="email"
                        type="email"
                        required
                        maxLength={320}
                      />
                    </label>
                    <div className={adminStyles.inline}>
                      <AdminButton
                        tone="primary"
                        disabled={pending}
                        type="submit"
                      >
                        Adicionar administrador
                      </AdminButton>
                      <DialogClose
                        render={
                          <AdminButton
                            type="button"
                            tone="secondary"
                            disabled={pending}
                          />
                        }
                      >
                        Cancelar
                      </DialogClose>
                    </div>
                  </form>
                </AdminDialogContent>
              </Dialog>

              <Dialog
                open={
                  settingsDialog === "domain" ||
                  settingsDialog === "domain-edit"
                }
                onOpenChange={(open) => !open && closeSettingsDialog()}
              >
                <AdminDialogContent>
                  <DialogTitle>
                    {domainToEdit ? "Editar domínio" : "Registrar domínio"}
                  </DialogTitle>
                  <DialogDescription>
                    Registre os endereços do casamento para acompanhar sua
                    situação. A configuração e a renovação são feitas
                    separadamente.
                  </DialogDescription>
                  {domainToEdit ? (
                    <form
                      className={adminStyles.form}
                      onSubmit={saveDomainEdit}
                    >
                      <p className="leading-[1.6]">
                        <strong>{domainToEdit.hostname}</strong>
                      </p>
                      <label htmlFor="domain-state">
                        Situação
                        <Select
                          value={domainState}
                          onValueChange={(value) =>
                            setDomainState(value as Domain["state"])
                          }
                        >
                          <SelectTrigger id="domain-state">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {["NONE", "PENDING", "ACTIVE", "INACTIVE"].map(
                              (value) => (
                                <SelectItem key={value} value={value}>
                                  {labels[value]}
                                </SelectItem>
                              ),
                            )}
                          </SelectContent>
                        </Select>
                      </label>
                      <label htmlFor="domain-expiry">
                        Renovação
                        <div className={adminStyles.inline}>
                          <DatePicker
                            id="domain-expiry"
                            value={domainExpiry || undefined}
                            onValueChange={(value) =>
                              setDomainExpiry(value ?? "")
                            }
                          />
                          <AdminButton
                            type="button"
                            tone="secondary"
                            disabled={pending || !domainExpiry}
                            onClick={() => setDomainExpiry("")}
                          >
                            Limpar data
                          </AdminButton>
                        </div>
                      </label>
                      <label
                        className={adminStyles.checkbox}
                        htmlFor="domain-primary-edit"
                      >
                        <Checkbox
                          id="domain-primary-edit"
                          checked={domainPrimary}
                          onCheckedChange={(checked) =>
                            setDomainPrimary(checked === true)
                          }
                        />
                        Domínio principal
                      </label>
                      <div className={adminStyles.inline}>
                        <AdminButton
                          tone="primary"
                          disabled={pending}
                          type="submit"
                        >
                          Salvar domínio
                        </AdminButton>
                        <DialogClose
                          render={
                            <AdminButton
                              type="button"
                              tone="secondary"
                              disabled={pending}
                            />
                          }
                        >
                          Cancelar
                        </DialogClose>
                      </div>
                    </form>
                  ) : (
                    <form
                      className={adminStyles.form}
                      onSubmit={async (event) => {
                        const saved = await submit(
                          event,
                          `${base}/domains`,
                          (form) => ({
                            hostname: String(form.get("hostname"))
                              .trim()
                              .toLowerCase(),
                            isPrimary: form.get("primary") === "on",
                            expiresOn: form.get("expiry") || null,
                          }),
                        );
                        if (saved) closeSettingsDialog();
                      }}
                    >
                      <label htmlFor="new-domain-hostname">
                        Domínio
                        <Input
                          id="new-domain-hostname"
                          name="hostname"
                          placeholder="casamento.exemplo.com"
                          required
                          maxLength={253}
                        />
                      </label>
                      <label htmlFor="new-domain-expiry">
                        Renovação
                        <DatePicker id="new-domain-expiry" name="expiry" />
                      </label>
                      <label
                        className={adminStyles.checkbox}
                        htmlFor="new-domain-primary"
                      >
                        <Checkbox id="new-domain-primary" name="primary" />
                        Domínio principal
                      </label>
                      <div className={adminStyles.inline}>
                        <AdminButton
                          tone="primary"
                          disabled={pending}
                          type="submit"
                        >
                          Registrar domínio
                        </AdminButton>
                        <DialogClose
                          render={
                            <AdminButton
                              type="button"
                              tone="secondary"
                              disabled={pending}
                            />
                          }
                        >
                          Cancelar
                        </DialogClose>
                      </div>
                    </form>
                  )}
                </AdminDialogContent>
              </Dialog>

              <AlertDialog
                open={lifecycleAction !== null}
                onOpenChange={(open) => !open && setLifecycleAction(null)}
              >
                <AdminAlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{confirmation?.title}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {confirmation?.description}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogClose
                      render={
                        <AdminButton tone="secondary" className="sm:min-w-24" />
                      }
                      disabled={pending}
                    >
                      Cancelar
                    </AlertDialogClose>
                    <AdminButton
                      tone={
                        lifecycleAction === "deactivate" ? "danger" : "primary"
                      }
                      disabled={pending}
                      onClick={() => {
                        if (lifecycleAction)
                          void mutate(`${base}/${lifecycleAction}`, {});
                        setLifecycleAction(null);
                      }}
                    >
                      {confirmation?.confirmLabel}
                    </AdminButton>
                  </AlertDialogFooter>
                </AdminAlertDialogContent>
              </AlertDialog>

              <AlertDialog
                open={adminToDisable !== null}
                onOpenChange={(open) => !open && setAdminToDisable(null)}
              >
                <AdminAlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Desativar acesso?</AlertDialogTitle>
                    <AlertDialogDescription>
                      {adminToDisable
                        ? `Desativar o acesso de ${adminToDisable.name} e encerrar todas as sessões?`
                        : ""}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogClose
                      render={
                        <AdminButton tone="secondary" className="sm:min-w-24" />
                      }
                      disabled={pending}
                    >
                      Cancelar
                    </AlertDialogClose>
                    <AdminButton
                      tone="danger"
                      disabled={pending}
                      onClick={() => {
                        if (adminToDisable) {
                          void mutate(
                            `/v1/owner/admins/${adminToDisable.userId}/disable`,
                            { userId: adminToDisable.userId },
                          );
                        }
                        setAdminToDisable(null);
                      }}
                    >
                      Desativar acesso
                    </AdminButton>
                  </AlertDialogFooter>
                </AdminAlertDialogContent>
              </AlertDialog>
            </section>
          ) : (
            <Card className={adminStyles.surface} data-area="settings">
              <CardHeader>
                <CardTitle>Configurações indisponíveis</CardTitle>
                <CardDescription>
                  Somente o proprietário pode acessar as configurações deste
                  casamento.
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
      </PageHeaderActionsProvider>
    </SupportSiteProvider>
  );
}

export function lifecycleLabel(value: string) {
  return labels[value] ?? value;
}
