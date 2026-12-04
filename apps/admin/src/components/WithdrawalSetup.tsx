import {
  meResponseSchema,
  PAGARME_WITHDRAWAL_FEE_CENTS,
  type SiteAccess,
  type WithdrawalIntent,
  type WithdrawalPreviewInput,
  type WithdrawalRequestContext,
  type WithdrawalRequestStatus,
} from "@entrelacos/contracts";
import { showSandboxNotice, toast } from "@entrelacos/ui";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ApiError, apiRequest } from "../lib/apiClient";
import { browserReviewStorage } from "./bankAccountReviewRecord";
import { FinancialReauthenticationForm } from "./FinancialReauthenticationForm";
import {
  type FinancialReauthenticationGuard,
  financialReauthenticationScopeKey,
} from "./financialReauthenticationClient";
import { parseGiftPriceToCents } from "./GiftEditorView";
import { type createPanelActorOwner, panelActorOwner } from "./panelActor";
import {
  readyLinkButton,
  readyQuietButton,
  receivingPrimaryAction,
  receivingSecondaryAction,
} from "./receivingUi";
import {
  WithdrawalDestinationCheck,
  type WithdrawalDestinationGate,
  withdrawalDestinationCopy,
} from "./WithdrawalDestinationCheck";
import {
  WithdrawalResultDetail,
  withdrawalResultCopy,
} from "./WithdrawalResultNotice";
import { withdrawalAmountRows } from "./withdrawalAmountRows";
import {
  compareWithdrawalContexts,
  compareWithdrawalObservations,
  loadWithdrawalContext,
  loadWithdrawalRequest,
  postWithdrawalAction,
  previewWithdrawal,
  readWithdrawalMarker,
  removeWithdrawalMarker,
  sealWithdrawalRequest,
  type WithdrawalMarker,
  type WithdrawalStorage,
  type WithdrawalTransport,
  writeWithdrawalMarker,
} from "./withdrawalClient";
import {
  withdrawalDispatchCopy,
  withdrawalDispatchLine,
} from "./withdrawalDispatchCopy";
import { withdrawalFlowCopy } from "./withdrawalFlowCopy";
import { useObservedNow } from "./withdrawalPreviewClock";

export type WithdrawalSetupScope = {
  siteId: string;
  access: SiteAccess | null;
  sessionEpoch: number | null;
};
export type WithdrawalSetupPorts = {
  owner?: ReturnType<typeof createPanelActorOwner>;
  request?: WithdrawalTransport;
  storage?: WithdrawalStorage;
  now?: () => number;
  newRequestId?: () => string;
};
export type WithdrawalSetupState = {
  status:
    | "idle"
    | "loading"
    | "ready"
    | "denied"
    | "unavailable"
    | "storage_unavailable";
  context: WithdrawalRequestContext | null;
  request: WithdrawalRequestStatus | null;
  acknowledgment: WithdrawalIntent | null;
  uncertain: boolean;
  refusal: WithdrawalRefusal | null;
  busy: boolean;
  proofRevision: number;
  discovery: Discovery;
};
type Action = "CONFIRM_NEW" | "RECOVER_EXISTING" | "SEAL";
// POST /withdrawals raises these 409 codes only on the creation path, inside
// the reservation transaction or before it, so no intent or hold exists after
// them. Other codes (for example DESTINATION_UNVERIFIED, REQUEST_CONFLICT or
// RECENT_AUTH_REQUIRED) can also follow an existing or committed reservation.
const withdrawalRefusals = [
  "INSUFFICIENT_FUNDS",
  "FEE_QUOTE_UNAVAILABLE",
  "PROVIDER_BALANCE_UNAVAILABLE",
  "FINANCIAL_EVENTS_UNRESOLVED",
  "PREVIEW_EXPIRED",
  "DESTINATION_CONFIRMATION_REQUIRED",
] as const;
type WithdrawalRefusal = (typeof withdrawalRefusals)[number];
function withdrawalRefusal(cause: unknown): WithdrawalRefusal | null {
  return cause instanceof ApiError &&
    cause.status === 409 &&
    (withdrawalRefusals as readonly string[]).includes(cause.code)
    ? (cause.code as WithdrawalRefusal)
    : null;
}
const withdrawalErrors: Record<string, string> = {
  RECENT_AUTH_REQUIRED: "Confirme sua senha antes de continuar.",
  FEE_QUOTE_UNAVAILABLE:
    "Não foi possível consultar a taxa. Consulte a situação antes de tentar novamente.",
  PROVIDER_BALANCE_UNAVAILABLE:
    "Não foi possível verificar o saldo. Consulte a situação novamente.",
  INSUFFICIENT_FUNDS: "Saldo insuficiente para o valor solicitado e a taxa.",
  DESTINATION_UNVERIFIED:
    "Confira o destino em Recebimento antes de solicitar o saque.",
  FINANCIAL_EVENTS_UNRESOLVED:
    "Existem movimentações em verificação. Aguarde e consulte a situação.",
  REQUEST_CONFLICT: "Os termos mudaram. Verifique o saque antes de continuar.",
  DESTINATION_CONFIRMATION_REQUIRED:
    "Confira a conta de destino e confirme os dados antes de solicitar o saque. Se ela não aparecer, use “Mudar o valor” e consulte uma nova prévia.",
  PREVIEW_EXPIRED: "A prévia expirou. Faça uma nova prévia.",
};
// Shown when the page's own consistency checks still fail after a silent
// retry; a device clock far off the server clock is the usual cause.
const refreshConsistencyFailure =
  "Não foi possível verificar a situação do saque. Recarregue a página. Se o problema continuar, confira se a data e a hora do seu dispositivo estão corretas ou fale com o suporte.";
// A client-side check rejected the server answer. API errors keep their own
// mapping, and network or abort failures are not consistency failures, so
// neither is retried nor blamed on the clock.
function isConsistencyFailure(cause: unknown) {
  return (
    !(cause instanceof ApiError) &&
    !(
      cause instanceof Error &&
      (cause.name === "TypeError" || cause.name === "AbortError")
    )
  );
}
function refusalText(refusal: WithdrawalRefusal) {
  return refusal === "PREVIEW_EXPIRED" ||
    refusal === "DESTINATION_CONFIRMATION_REQUIRED"
    ? `${withdrawalErrors[refusal]} Nada foi reservado.`
    : `${withdrawalErrors[refusal]} Nada foi reservado. Use “Mudar o valor” para consultar uma nova prévia com outro valor.`;
}
type Discovery = {
  status: "idle" | "loading" | "ready" | "unavailable";
  requests: WithdrawalRequestStatus[];
  nextCursor: string | null;
  error: string;
};
type PageReadSlot = { pending: object | null };
// Server observations are stamped with the server clock, which may run ahead
// of the browser clock. OS time sync usually keeps the two within a second or
// two, but unsynced machines drift by several seconds. 30 s absorbs that drift
// while staying far below the preview lifetime (at most 5 min) and the session
// lifetime, so an observation further ahead still signals a broken clock or a
// forged response and is rejected. It only relaxes comparisons against the
// browser wall clock; ordering, revision, amount, expiry and session checks
// between server observations are unchanged. A lagging browser may show a
// preview as live for up to its lag after it expires; the server still
// refuses it with PREVIEW_EXPIRED and nothing is reserved.
export const MAX_SERVER_CLOCK_LEAD_MS = 30_000;
function aheadOfBrowserClock(instant: string, time: number) {
  return Date.parse(instant) > time + MAX_SERVER_CLOCK_LEAD_MS;
}
/** Not sent to the bank yet, or not known: the request stays to be checked. */
const pendingWithdrawalStates: ReadonlySet<WithdrawalIntent["state"]> = new Set(
  ["UNKNOWN", "REQUESTED", "AWAITING_AUTHORIZATION"],
);
function emptyDiscovery(): Discovery {
  return { status: "idle", requests: [], nextCursor: null, error: "" };
}

export function createWithdrawalSetupController(
  scope: WithdrawalSetupScope,
  onState: (state: WithdrawalSetupState) => void,
  ports: WithdrawalSetupPorts = {},
  pageSlot: PageReadSlot = { pending: null },
  onFinancialChange?: () => void,
) {
  const capturedPorts = {
    owner: ports.owner,
    request: ports.request,
    storage: ports.storage,
    now: ports.now,
  };
  const nativeFetch = globalThis.fetch;
  const owner = capturedPorts.owner ?? panelActorOwner;
  const now = ports.now ?? (() => Date.now());
  const captured = owner.getSnapshot();
  const scopeKey = financialReauthenticationScopeKey({
    ...scope,
    action: "REQUEST_WITHDRAWAL",
  });
  let state: WithdrawalSetupState = {
    status: "idle",
    context: null,
    request: null,
    acknowledgment: null,
    uncertain: false,
    refusal: null,
    busy: false,
    proofRevision: 0,
    discovery: emptyDiscovery(),
  };
  let disposed = false;
  let invalidated = false;
  let revision = 0;
  let busy = false;
  let refreshing: Promise<void> | null = null;
  let validation: Promise<boolean> | null = null;
  let selectedId: string | null = null;
  let mode: "sandbox" | "live" | null = null;
  let marker: WithdrawalMarker | null = null;
  let floor: WithdrawalRequestStatus | null = null;
  const latestRequests = new Map<string, WithdrawalRequestStatus>();
  const knownRequests = new Map<string, WithdrawalRequestStatus>();
  let discoveryAnchor: WithdrawalRequestContext | null = null;
  let discoveryGeneration = 0;
  let discoveryObservedAt = 0;
  const usedCursors = new Set<string>();
  let pageAbort: AbortController | null = null;
  let selecting = false;
  const acknowledgedRequests = new Map<string, WithdrawalIntent>();
  let storageReady = false;
  let observedClock = 0;
  let deadline: ReturnType<typeof setTimeout> | null = null;
  let deadlineKey: string | null = null;
  let expiredKey: string | null = null;
  const listeners = new Set<() => void>();
  function clockCurrent(time: number) {
    return (
      Number.isSafeInteger(time) &&
      time >= observedClock &&
      time >= 0 &&
      !!captured.actor &&
      Date.parse(captured.actor.session.expiresAt) > time
    );
  }
  function frame(sampleClock = true) {
    try {
      const livePorts = {
        owner: ports.owner,
        request: ports.request,
        storage: ports.storage,
        now: ports.now,
      };
      const time = sampleClock ? now() : observedClock;
      const selected = captured.actor?.memberships?.find(
        (value) =>
          value.siteId === scope.siteId &&
          value.userId === captured.actor?.user.id,
      );
      const liveKey = financialReauthenticationScopeKey({
        ...scope,
        access: selected ?? null,
        action: "REQUEST_WITHDRAWAL",
      });
      const finalPorts = {
        now: ports.now,
        storage: ports.storage,
        request: ports.request,
        owner: ports.owner,
      };
      const native = owner.getSnapshot();
      const actualOwner = ports.owner ?? panelActorOwner;
      const valid =
        !disposed &&
        !invalidated &&
        !!scopeKey &&
        livePorts.owner === capturedPorts.owner &&
        livePorts.request === capturedPorts.request &&
        livePorts.storage === capturedPorts.storage &&
        livePorts.now === capturedPorts.now &&
        finalPorts.owner === capturedPorts.owner &&
        finalPorts.request === capturedPorts.request &&
        finalPorts.storage === capturedPorts.storage &&
        finalPorts.now === capturedPorts.now &&
        actualOwner === owner &&
        captured.status === "verified" &&
        captured.actor !== null &&
        captured.sessionEpoch === scope.sessionEpoch &&
        native === captured &&
        clockCurrent(time) &&
        liveKey === scopeKey &&
        !disposed &&
        !invalidated;
      if (valid) observedClock = time;
      return valid;
    } catch {
      return false;
    }
  }
  function publish(next: WithdrawalSetupState) {
    state = next;
    if (!disposed) onState(structuredClone(next));
  }
  function discard() {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {}
    }
  }
  function invalidate() {
    if (disposed || invalidated) return;
    invalidated = true;
    pageAbort?.abort();
    revision++;
    validation = null;
    refreshing = null;
    if (deadline !== null) clearTimeout(deadline);
    deadline = null;
    discard();
    publish({
      ...state,
      status: "denied",
      discovery: emptyDiscovery(),
      context: null,
      request: null,
      acknowledgment: null,
      busy: false,
      proofRevision: state.proofRevision + 1,
    });
  }
  function current() {
    try {
      if (frame()) {
        const time = now();
        if (clockCurrent(time)) {
          observedClock = time;
          if (frame() && !disposed && !invalidated) return true;
        }
      }
    } catch {
      // A failed clock sample cannot lower the accepted observation floor.
    }
    invalidate();
    return false;
  }
  function storage(): WithdrawalStorage {
    return ports.storage ?? window.localStorage;
  }
  function fail(cause: unknown, authentication = false) {
    if (!current()) return;
    if (cause instanceof ApiError && [401, 403].includes(cause.status))
      owner.reportFailure(cause, scope.sessionEpoch);
    else if (authentication) owner.invalidate();
    if (!current()) return;
    discard();
    publish({
      ...state,
      status: "unavailable",
      busy: false,
      proofRevision: state.proofRevision + 1,
    });
  }
  function storageFailure() {
    if (!current()) return;
    storageReady = false;
    discard();
    publish({
      ...state,
      status: "storage_unavailable",
      busy: false,
      proofRevision: state.proofRevision + 1,
    });
  }
  function notifyResult(
    action: Action | "PREVIEW" | "REFRESH",
    succeeded: boolean,
    cause?: unknown,
    expectedRevision = revision,
  ) {
    if (!current() || revision !== expectedRevision) return;
    if (succeeded && action !== "PREVIEW") {
      try {
        onFinancialChange?.();
      } catch {
        // Read invalidation cannot change the acknowledged financial outcome.
      }
      if (!current() || revision !== expectedRevision) return;
    }
    if (!succeeded) {
      toast.error(
        state.status === "storage_unavailable"
          ? "Não foi possível preservar a referência. As ações estão bloqueadas."
          : (cause instanceof ApiError && withdrawalErrors[cause.code]) ||
              (action === "PREVIEW"
                ? "Não foi possível consultar a prévia. Consulte a situação antes de tentar novamente."
                : action === "REFRESH"
                  ? cause !== undefined && isConsistencyFailure(cause)
                    ? refreshConsistencyFailure
                    : "Não foi possível verificar a situação do saque. Consulte novamente."
                  : "Não foi possível confirmar o resultado. Verifique o saque antes de tentar novamente."),
      );
      return;
    }
    if (action === "PREVIEW" && state.request?.state === "OPEN") {
      toast.success(
        "Prévia pronta. Confira o destino, os valores e a validade antes de confirmar.",
      );
      return;
    }
    if (state.request?.state === "SEALED_NOT_CREATED") {
      toast.success("Solicitação encerrada sem reserva.");
      return;
    }
    const withdrawal =
      state.acknowledgment ??
      (state.request?.state === "EXISTING" ? state.request.withdrawal : null);
    // A sent or ended withdrawal is closed into one line on screen, whatever
    // read found it; a toast would repeat it. Pending outcomes keep theirs.
    if (withdrawal && !pendingWithdrawalStates.has(withdrawal.state)) return;
    if (
      withdrawal?.state === "UNKNOWN" ||
      state.request?.state === "UNRESOLVED"
    )
      toast.warning(
        "Resultado em verificação. Acompanhe em Histórico de saques antes de qualquer nova tentativa.",
      );
    else if (
      withdrawal?.state === "FAILED" ||
      withdrawal?.state === "CANCELLED"
    )
      toast.error("O saque não foi concluído. Veja em Histórico de saques.");
    else if (withdrawal?.state === "COMPLETED")
      toast.success("Saque concluído pelo provedor.");
    else if (withdrawal)
      toast.success(
        "Solicitação registrada. A transferência ainda não foi concluída.",
      );
    else if (state.request?.state === "OPEN")
      toast.success("Prévia disponível. Confira os termos antes de confirmar.");
    else if (state.uncertain)
      toast.warning(
        "A referência foi preservada. Consulte a situação antes de qualquer nova tentativa.",
      );
    else if (state.context?.newRequestAllowed)
      toast.success("Situação atualizada. Você pode consultar uma prévia.");
    else
      toast.warning(
        "Saque indisponível. Confira o recebimento e consulte a situação novamente.",
      );
  }
  function validateContext(next: WithdrawalRequestContext) {
    if (aheadOfBrowserClock(next.observedAt, now()))
      throw new Error("Future withdrawal context");
    if (mode && next.mode !== mode)
      throw new Error("Withdrawal environment changed");
    if (
      state.context &&
      ["older", "incomparable"].includes(
        compareWithdrawalContexts(state.context, next),
      )
    )
      throw new Error("Withdrawal context changed");
    if (!current()) throw new Error("Withdrawal context owner changed");
  }
  function installContext(
    next: WithdrawalRequestContext,
    restart = false,
    validated = false,
  ) {
    const active = revision;
    if (!validated) validateContext(next);
    const same =
      discoveryAnchor &&
      compareWithdrawalContexts(discoveryAnchor, next) === "same";
    if (restart || !same) {
      let validRows = true;
      try {
        if (!validated) validateRows(next.recoverableRequests, null);
      } catch {
        validRows = false;
      }
      if (!validated && (!current() || active !== revision))
        throw new Error("Withdrawal discovery owner changed");
      discoveryGeneration++;
      discoveryAnchor = structuredClone(next);
      usedCursors.clear();
      if (validRows) {
        rememberRows(next.recoverableRequests);
        state = {
          ...state,
          discovery: {
            status: "ready",
            requests: structuredClone(next.recoverableRequests),
            nextCursor: next.nextCursor,
            error: "",
          },
        };
      } else {
        state = {
          ...state,
          discovery: {
            ...emptyDiscovery(),
            status: "unavailable",
            error: "Não foi possível verificar o histórico de solicitações.",
          },
        };
      }
    }
    discoveryObservedAt = Math.max(
      discoveryObservedAt,
      Date.parse(next.observedAt),
    );
    mode = next.mode;
    state = { ...state, context: next };
  }
  function validateObservation(next: WithdrawalRequestStatus) {
    const time = now();
    if (!current()) throw new Error("Withdrawal observation owner changed");
    if (aheadOfBrowserClock(next.observedAt, time))
      throw new Error("Future withdrawal observation");

    const acknowledgment = acknowledgedRequests.get(next.requestId);
    if (
      acknowledgment &&
      (next.state === "OPEN" ||
        next.state === "SEALED_NOT_CREATED" ||
        (next.state === "EXISTING" &&
          [
            "id",
            "siteId",
            "mode",
            "amountCents",
            "feeCents",
            "feeSemantics",
            "netCents",
            "destinationVersion",
            "createdAt",
          ].some(
            (field) =>
              next.withdrawal[field as keyof WithdrawalIntent] !==
              acknowledgment[field as keyof WithdrawalIntent],
          )))
    )
      throw new Error("Acknowledged withdrawal history changed");
    const latest = latestRequests.get(next.requestId);
    if (
      latest &&
      ["older", "incomparable"].includes(
        compareWithdrawalObservations(latest, next),
      )
    )
      throw new Error("Latest withdrawal observation changed");
    if (
      floor &&
      floor.requestId === next.requestId &&
      ["older", "incomparable"].includes(
        compareWithdrawalObservations(floor, next),
      )
    )
      throw new Error("Withdrawal observation changed");
    const known = knownRequests.get(next.requestId);
    if (
      known &&
      next.state !== "UNRESOLVED" &&
      ((known.state === "EXISTING" && next.state !== "EXISTING") ||
        (known.state === "SEALED_NOT_CREATED" &&
          next.state !== "SEALED_NOT_CREATED") ||
        ["older", "incomparable"].includes(
          compareWithdrawalObservations(known, next),
        ))
    )
      throw new Error("Known withdrawal history changed");
  }
  function rememberRows(rows: WithdrawalRequestStatus[]) {
    for (const next of rows) {
      latestRequests.set(next.requestId, structuredClone(next));
      if (next.state !== "UNRESOLVED")
        knownRequests.set(next.requestId, structuredClone(next));
    }
  }
  function validateRows(
    rows: WithdrawalRequestStatus[],
    boundary: string | null,
  ) {
    let previous = boundary;
    for (const row of rows) {
      if (
        row.state === "OPEN" ||
        (previous !== null && row.requestId <= previous)
      )
        throw new Error("Withdrawal discovery order changed");
      validateObservation(row);
      previous = row.requestId;
    }
  }
  function installRequest(next: WithdrawalRequestStatus, validated = false) {
    if (next.requestId !== selectedId || next.mode !== mode)
      throw new Error("Withdrawal request changed");
    if (!validated) validateObservation(next);
    rememberRows([next]);
    floor = structuredClone(next);
    state = {
      ...state,
      request: next,
      acknowledgment: null,
      refusal: null,
      uncertain:
        next.state === "UNRESOLVED" ||
        (next.state === "EXISTING" && next.withdrawal.state === "UNKNOWN"),
    };
    const nextKey = next.state === "OPEN" ? JSON.stringify(next.preview) : null;
    if (nextKey !== deadlineKey) {
      if (deadline !== null) clearTimeout(deadline);
      deadline = null;
      deadlineKey = nextKey;
      if (next.state === "OPEN") {
        const expires = Date.parse(next.preview.expiresAt);
        const expire = () => {
          if (!current() || deadlineKey !== nextKey) return;
          if (now() < expires) {
            deadline = setTimeout(
              expire,
              Math.min(expires - now(), 2147483647),
            );
            return;
          }
          deadline = null;
          expiredKey = nextKey;
          discard();
          publish({ ...state, proofRevision: state.proofRevision + 1 });
        };
        if (now() >= expires) expiredKey = nextKey;
        else
          deadline = setTimeout(expire, Math.min(expires - now(), 2147483647));
      }
    }
  }
  function checkObservationClock(
    next: Pick<WithdrawalRequestStatus, "observedAt">,
    active: number,
  ) {
    if (!current() || active !== revision) return;
    const time = now();
    if (!clockCurrent(time)) {
      invalidate();
      return;
    }
    if (aheadOfBrowserClock(next.observedAt, time))
      throw new Error("Future withdrawal observation");
  }
  async function readContext(
    request = ports.request,
    cursor?: string,
  ): Promise<WithdrawalRequestContext> {
    const active = revision;
    const next = await loadWithdrawalContext(scope.siteId, request, cursor);
    checkObservationClock(next, active);
    if (!current() || active !== revision)
      throw new Error("Withdrawal context owner changed");
    return next;
  }
  async function readRequest(
    requestId: string,
    request = ports.request,
  ): Promise<WithdrawalRequestStatus> {
    const active = revision;
    const next = await loadWithdrawalRequest(scope.siteId, requestId, request);
    checkObservationClock(next, active);
    if (!current() || active !== revision)
      throw new Error("Withdrawal observation owner changed");
    return next;
  }
  function installCommandRequest(
    next: WithdrawalRequestStatus,
    active: number,
    retained: string,
  ): boolean {
    if (!current() || active !== revision) return false;
    if (next.requestId !== selectedId || next.mode !== mode)
      throw new Error("Withdrawal request changed");
    validateObservation(next);
    try {
      const stored = readWithdrawalMarker(
        storage(),
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (!current() || active !== revision) return false;
      const finalMarker = readWithdrawalMarker(
        storage(),
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (!frame(false)) {
        invalidate();
        return false;
      }
      const native = owner.getSnapshot();
      const actualOwner = ports.owner ?? panelActorOwner;
      if (
        disposed ||
        invalidated ||
        active !== revision ||
        native !== captured ||
        actualOwner !== owner
      )
        return false;
      if (
        JSON.stringify(stored) !== retained ||
        JSON.stringify(finalMarker) !== retained ||
        JSON.stringify(marker) !== retained
      ) {
        storageFailure();
        return false;
      }
    } catch {
      storageFailure();
      return false;
    }
    installRequest(next, true);
    return true;
  }
  function scopedMarker(requestId: string): WithdrawalMarker {
    if (!mode || !captured.actor)
      throw new Error("Withdrawal scope unavailable");
    return {
      version: 1,
      siteId: scope.siteId,
      operatorUserId: captured.actor.user.id,
      mode,
      requestId,
    };
  }
  function persist(requestId: string, previewInput?: WithdrawalPreviewInput) {
    const next: WithdrawalMarker = previewInput
      ? { ...scopedMarker(requestId), version: 2, previewInput }
      : marker?.requestId === requestId
        ? marker
        : scopedMarker(requestId);
    writeWithdrawalMarker(storage(), next);
    marker = next;
    storageReady = true;
  }
  function canNew() {
    return (
      current() &&
      storageReady &&
      state.status === "ready" &&
      !!state.context?.newRequestAllowed &&
      !state.uncertain &&
      state.request?.state !== "OPEN" &&
      state.request?.state !== "UNRESOLVED" &&
      !(
        state.request?.state === "EXISTING" &&
        state.request.withdrawal.state === "UNKNOWN"
      )
    );
  }
  function termsCurrent() {
    const preview =
      state.request?.state === "OPEN" ? state.request.preview : null;
    const time = now();
    return (
      preview !== null &&
      JSON.stringify(preview) !== expiredKey &&
      time + MAX_SERVER_CLOCK_LEAD_MS >= Date.parse(preview.issuedAt) &&
      time < Date.parse(preview.expiresAt)
    );
  }
  async function compareServer(): Promise<boolean> {
    if (!current()) return false;
    const active = revision;
    let authentication = true;
    try {
      const fresh = meResponseSchema.parse(
        await (ports.request ?? apiRequest)("/v1/me"),
      );
      if (!current() || revision !== active) return false;
      if (
        JSON.stringify(fresh) !== JSON.stringify(captured.actor) ||
        Date.parse(fresh.session.expiresAt) <= now()
      )
        throw new Error("Administrative session changed");
      authentication = false;
      const context = await readContext();
      if (!current() || revision !== active) return false;
      installContext(context);
      if (selectedId) {
        const next = await readRequest(selectedId);
        if (!current() || revision !== active) return false;
        if (next.scopeRevision !== context.scopeRevision)
          throw new Error("Withdrawal scope observation changed");
        installRequest(next);
        if (
          next.state === "OPEN" &&
          context.openRequest?.requestId !== selectedId
        )
          throw new Error("Withdrawal preview no longer current");
      }
      return current();
    } catch (cause) {
      if (revision === active) fail(cause, authentication);
      return false;
    }
  }
  const guard: FinancialReauthenticationGuard = {
    isCurrent() {
      return (
        frame() &&
        storageReady &&
        state.status === "ready" &&
        !!state.request &&
        state.request.state !== "SEALED_NOT_CREATED" &&
        (state.request.state === "EXISTING" || !state.uncertain)
      );
    },
    validate() {
      if (!guard.isCurrent()) return Promise.resolve(false);
      if (validation) return validation;
      const active = revision;
      const work = Promise.resolve()
        .then(async () => {
          if (!guard.isCurrent() || active !== revision) return false;
          const valid = await compareServer();
          if (disposed || invalidated || active !== revision) return false;
          const stillCurrent = guard.isCurrent();
          if (disposed || invalidated || active !== revision) return false;
          if (!valid || !stillCurrent) {
            discard();
            return false;
          }
          publish({ ...state });
          return true;
        })
        .finally(() => {
          if (validation === work) validation = null;
        });
      validation = work;
      return work;
    },
    subscribeInvalidation(listener) {
      listeners.add(listener);
      if (!guard.isCurrent()) listener();
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const unsubscribe = owner.subscribe(() => {
    if (!frame()) invalidate();
  });
  function refresh(requestId?: string, feedback = false): Promise<void> {
    if (!current() || busy) return Promise.resolve();
    if (refreshing) return refreshing;
    const active = ++revision;
    validation = null;
    let failure: unknown;
    const read = async () => {
      if (!current() || active !== revision) return;
      const context = await readContext();
      if (!current() || active !== revision) return;
      installContext(context, true);
      try {
        marker = readWithdrawalMarker(
          storage(),
          scope.siteId,
          captured.actor?.user.id ?? "",
        );
        if (marker && marker.mode !== mode)
          throw new Error("Withdrawal marker scope changed");
        if (marker) state = { ...state, uncertain: true };
        storageReady = true;
      } catch {
        storageFailure();
        return;
      }
      if (!current() || active !== revision) return;
      const id =
        requestId ??
        marker?.requestId ??
        selectedId ??
        context.openRequest?.requestId ??
        null;
      if (marker && id !== marker.requestId) {
        if (selectedId !== marker.requestId) {
          selectedId = marker.requestId;
          floor = latestRequests.get(marker.requestId) ?? null;
          state = { ...state, request: null };
        }
        if (!(await compareServer()) || !current() || active !== revision)
          return;
        if (
          !state.request ||
          state.uncertain ||
          !["EXISTING", "SEALED_NOT_CREATED"].includes(state.request.state)
        )
          throw new Error("Retained withdrawal differs");
        if (!removeWithdrawalMarker(storage(), marker)) {
          storageFailure();
          return;
        }
        marker = null;
        if (!current() || active !== revision) return;
      }
      if (id) {
        if (selectedId !== id) {
          floor = latestRequests.get(id) ?? null;
          selectedId = id;
        }
        const next = await readRequest(id);
        if (!current() || active !== revision) return;
        if (next.scopeRevision !== context.scopeRevision)
          throw new Error("Withdrawal scope observation changed");
        installRequest(next);
      }
      publish({ ...state, status: "ready", busy: false });
    };
    const work = Promise.resolve()
      .then(async () => {
        try {
          try {
            await read();
          } catch (cause) {
            // A client-side consistency check can fail on a transient race
            // between reads; read once more before reporting it.
            if (
              !isConsistencyFailure(cause) ||
              !current() ||
              active !== revision
            )
              throw cause;
            await read();
          }
        } catch (cause) {
          failure = cause;
          if (active === revision) fail(cause);
        }
      })
      .finally(() => {
        if (refreshing === work) refreshing = null;
        if ((feedback || failure) && current() && active === revision)
          notifyResult("REFRESH", state.status === "ready", failure, active);
      });
    refreshing = work;
    pageAbort?.abort();
    if (!current() || active !== revision) return work;
    discard();
    publish({
      ...state,
      status: "loading",
      acknowledgment: null,
      busy: false,
      proofRevision: state.proofRevision + 1,
    });
    return work;
  }
  function pageCurrent(
    active: number,
    generation: number,
    operation: object,
    allowAborted = false,
  ) {
    const valid = current();
    return (
      valid &&
      !disposed &&
      !invalidated &&
      revision === active &&
      discoveryGeneration === generation &&
      pageSlot.pending === operation &&
      pageAbort !== null &&
      (allowAborted || !pageAbort.signal.aborted)
    );
  }
  function loadMore(issuedCursor?: string): Promise<boolean> {
    if (
      !current() ||
      busy ||
      refreshing ||
      selecting ||
      pageSlot.pending ||
      state.status !== "ready" ||
      !discoveryAnchor ||
      !state.discovery.nextCursor
    )
      return Promise.resolve(false);
    const cursor = state.discovery.nextCursor;
    if (
      (issuedCursor !== undefined && issuedCursor !== cursor) ||
      usedCursors.has(cursor)
    )
      return Promise.resolve(false);
    const active = revision;
    const generation = discoveryGeneration;
    const anchor = structuredClone(discoveryAnchor);
    const operation = {};
    const lifetime = new AbortController();
    pageSlot.pending = operation;
    pageAbort = lifetime;
    function valid() {
      return pageCurrent(active, generation, operation);
    }
    async function read(
      path: string,
      options?: Parameters<WithdrawalTransport>[1],
    ) {
      const child = new AbortController();
      const abort = () => child.abort();
      lifetime.signal.addEventListener("abort", abort, { once: true });
      const timeout = setTimeout(() => {
        if (valid()) {
          child.abort();
          lifetime.abort();
          if (!pageCurrent(active, generation, operation, true)) return;
          publish({
            ...state,
            discovery: {
              ...state.discovery,
              status: "unavailable",
              error:
                "A consulta demorou demais. Consulte novamente após o término da leitura.",
            },
          });
          if (valid())
            toast.error(
              "A consulta demorou demais. Aguarde o término da leitura para consultar novamente.",
            );
        } else child.abort();
      }, 45000);
      try {
        if (!valid()) throw new Error("Withdrawal reader no longer current");
        const result = capturedPorts.request
          ? await capturedPorts.request(path, {
              ...options,
              signal: child.signal,
            })
          : await apiRequest(path, options, (url, init) =>
              nativeFetch(url, { ...init, signal: child.signal }),
            );
        if (!valid() || child.signal.aborted)
          throw new Error("Withdrawal read expired");
        return result;
      } finally {
        clearTimeout(timeout);
        lifetime.signal.removeEventListener("abort", abort);
      }
    }
    // Reserve before notifying consumers; no subsequent click is queued.
    const work = Promise.resolve()
      .then(async () => {
        try {
          if (!valid()) return false;
          const fresh = meResponseSchema.parse(await read("/v1/me"));
          if (!valid()) return false;
          const time = now();
          if (!valid()) return false;
          if (
            JSON.stringify(fresh) !== JSON.stringify(captured.actor) ||
            Date.parse(fresh.session.expiresAt) <= time
          ) {
            const revoke = owner.invalidate;
            if (valid()) revoke.call(owner);
            return false;
          }
          const page = await readContext(read, cursor);
          if (!valid()) return false;
          const head = await readContext(read);
          if (!valid()) return false;
          if (
            compareWithdrawalContexts(state.context ?? anchor, head) !==
              "same" ||
            page.siteId !== anchor.siteId ||
            page.mode !== anchor.mode ||
            page.scopeRevision !== anchor.scopeRevision ||
            JSON.stringify(page.observationOrder) !==
              JSON.stringify(anchor.observationOrder) ||
            page.newRequestAllowed !== anchor.newRequestAllowed ||
            page.reason !== anchor.reason ||
            Date.parse(page.observedAt) < discoveryObservedAt ||
            Date.parse(head.observedAt) < Date.parse(page.observedAt) ||
            aheadOfBrowserClock(head.observedAt, now()) ||
            (anchor.openRequest === null
              ? page.openRequest !== null
              : page.openRequest === null ||
                compareWithdrawalObservations(
                  anchor.openRequest,
                  page.openRequest,
                ) !== "same" ||
                head.openRequest === null ||
                compareWithdrawalObservations(
                  page.openRequest,
                  head.openRequest,
                ) !== "same") ||
            (page.nextCursor !== null &&
              (page.nextCursor === cursor ||
                usedCursors.has(page.nextCursor))) ||
            (page.recoverableRequests.length === 0 && page.nextCursor !== null)
          )
            throw new Error("Withdrawal discovery confirmation changed");
          for (const value of [page, head]) {
            if (value.openRequest) {
              validateObservation(value.openRequest);
              if (
                Date.parse(value.openRequest.observedAt) >
                Date.parse(value.observedAt)
              )
                throw new Error("Withdrawal OPEN time changed");
            }
            if (
              value.recoverableRequests.some(
                (row) =>
                  Date.parse(row.observedAt) > Date.parse(value.observedAt),
              )
            )
              throw new Error("Withdrawal discovery time changed");
          }
          validateRows(head.recoverableRequests, null);
          const rows = state.discovery.requests;
          const boundary = rows.at(-1)?.requestId ?? null;
          const ids = new Set(rows.map((row) => row.requestId));
          if (page.recoverableRequests.some((row) => ids.has(row.requestId)))
            throw new Error("Withdrawal discovery overlaps");
          validateRows(page.recoverableRequests, boundary);
          if (!valid()) return false;
          rememberRows(page.recoverableRequests);
          usedCursors.add(cursor);
          discoveryObservedAt = Date.parse(head.observedAt);
          publish({
            ...state,
            discovery: {
              status: "ready",
              requests: [...rows, ...structuredClone(page.recoverableRequests)],
              nextCursor: page.nextCursor,
              error: "",
            },
          });
          return valid();
        } catch (cause) {
          if (!valid()) return false;
          if (cause instanceof ApiError && [401, 403].includes(cause.status)) {
            const report = owner.reportFailure;
            if (valid()) report.call(owner, cause, scope.sessionEpoch);
            if (current()) invalidate();
            return false;
          }
          publish({
            ...state,
            discovery: {
              ...state.discovery,
              status: "unavailable",
              error:
                "Não foi possível verificar outras solicitações. Consulte novamente.",
            },
          });
          if (valid())
            toast.error(
              "Não foi possível consultar outras solicitações. Consulte novamente.",
            );
          return false;
        }
      })
      .finally(() => {
        if (pageSlot.pending === operation) pageSlot.pending = null;
        if (pageAbort === lifetime) pageAbort = null;
      });
    publish({
      ...state,
      discovery: { ...state.discovery, status: "loading", error: "" },
    });
    return work;
  }
  async function selectDiscoveredRequest(requestId: string): Promise<boolean> {
    if (
      !current() ||
      busy ||
      refreshing ||
      selecting ||
      pageSlot.pending ||
      state.status !== "ready" ||
      !state.discovery.requests.some((row) => row.requestId === requestId) ||
      (state.uncertain && selectedId !== requestId)
    )
      return false;
    selecting = true;
    const admission = revision;
    let active = admission;
    let quarantined = false;
    try {
      const retainedStorage = storage();
      const retained = readWithdrawalMarker(
        retainedStorage,
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (
        !current() ||
        admission !== revision ||
        (retained &&
          (retained.mode !== mode || retained.requestId !== requestId))
      )
        return false;
      if (!current() || admission !== revision) return false;
      active = ++revision;
      validation = null;
      quarantined = true;
      discard();
      if (!current() || active !== revision) return false;
      publish({
        ...state,
        status: "loading",
        acknowledgment: null,
        proofRevision: state.proofRevision + 1,
      });
      if (!current() || active !== revision) return false;
      const context = await readContext(capturedPorts.request);
      if (!current() || active !== revision) return false;
      if (
        !state.context ||
        ["older", "incomparable"].includes(
          compareWithdrawalContexts(state.context, context),
        )
      )
        throw new Error("Withdrawal context changed");
      const next = await readRequest(requestId, capturedPorts.request);
      if (!current() || active !== revision) return false;
      if (
        next.state === "OPEN" ||
        next.scopeRevision !== context.scopeRevision ||
        next.mode !== context.mode
      )
        throw new Error("Discovered withdrawal scope changed");
      validateObservation(next);
      if (!current() || active !== revision) return false;
      validateContext(context);
      if (context.openRequest) validateObservation(context.openRequest);
      validateRows(context.recoverableRequests, null);
      const canonicalRow = context.recoverableRequests.find(
        (row) => row.requestId === requestId,
      );
      if (
        canonicalRow &&
        ["older", "incomparable"].includes(
          compareWithdrawalObservations(canonicalRow, next),
        )
      )
        throw new Error("Exact withdrawal predates its canonical observation");
      if (!current() || active !== revision) return false;
      const latestMarker = readWithdrawalMarker(
        retainedStorage,
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (!current() || active !== revision) return false;
      // Repeat after clock/owner callbacks, then finish with private admission checks.
      const finalMarker = readWithdrawalMarker(
        retainedStorage,
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (
        !frame(false) ||
        disposed ||
        invalidated ||
        active !== revision ||
        JSON.stringify(retained) !== JSON.stringify(latestMarker) ||
        JSON.stringify(retained) !== JSON.stringify(finalMarker)
      )
        throw new Error("Retained withdrawal changed during selection");
      const committedMarker = readWithdrawalMarker(
        retainedStorage,
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      // This final native fence intentionally does not call the clock port again.
      const native = owner.getSnapshot();
      const actualOwner = ports.owner ?? panelActorOwner;
      if (
        disposed ||
        invalidated ||
        active !== revision ||
        native !== captured ||
        actualOwner !== owner ||
        JSON.stringify(retained) !== JSON.stringify(committedMarker)
      )
        throw new Error("Retained withdrawal changed after owner comparison");
      installContext(context, false, true);
      selectedId = requestId;
      floor = latestRequests.get(requestId) ?? null;
      installRequest(next, true);
      publish({ ...state, status: "ready" });
      return current() && active === revision;
    } catch (cause) {
      if (active === revision) {
        if (quarantined) fail(cause);
        else if (current()) storageFailure();
      }
      return false;
    } finally {
      selecting = false;
      if (current() && active === revision && quarantined)
        notifyResult("REFRESH", state.status === "ready", undefined, active);
    }
  }
  async function preview(amount: string): Promise<boolean> {
    const amountCents = parseGiftPriceToCents(amount);
    if (!current() || busy) return false;
    if (amountCents === null) {
      toast.error("Informe um valor válido para o saque.");
      return false;
    }
    if (!canNew()) {
      toast.warning("Consulte a situação antes de solicitar uma nova prévia.");
      return false;
    }
    busy = true;
    publish({ ...state, busy: true });
    let dispatched = false;
    let succeeded = false;
    let failure: unknown;
    const active = revision;
    try {
      if (
        !(await compareServer()) ||
        !current() ||
        active !== revision ||
        !canNew()
      )
        return false;
      const context = state.context;
      if (!context) return false;
      const requestId = (ports.newRequestId ?? (() => crypto.randomUUID()))();
      if (
        requestId === selectedId ||
        latestRequests.has(requestId) ||
        knownRequests.has(requestId) ||
        context.recoverableRequests.some(
          (value) => value.requestId === requestId,
        )
      )
        throw new Error("New withdrawal identity repeats history");
      if (marker) {
        if (
          !state.request ||
          state.request.state === "UNRESOLVED" ||
          state.uncertain ||
          !removeWithdrawalMarker(storage(), marker)
        )
          throw new Error("Retained withdrawal cannot retire");
        marker = null;
      }
      const input = {
        requestId,
        amountCents,
        scopeRevision: context.scopeRevision,
      };
      try {
        persist(requestId, input);
      } catch {
        storageFailure();
        return false;
      }
      selectedId = requestId;
      floor = null;
      discard();
      publish({
        ...state,
        request: null,
        acknowledgment: null,
        uncertain: true,
        proofRevision: state.proofRevision + 1,
      });
      if (!current() || active !== revision) return false;
      dispatched = true;
      const result = await previewWithdrawal(
        scope.siteId,
        input,
        ports.request,
      );
      if (!current() || active !== revision) return false;
      const retainedMarker = JSON.stringify(marker);
      checkObservationClock(result, active);
      if (!installCommandRequest(result, active, retainedMarker)) return false;
      if (result.state === "OPEN" && result.preview.amountCents !== amountCents)
        throw new Error("Withdrawal amount changed");
      publish({ ...state, status: "ready" });
      succeeded = true;
      return true;
    } catch (cause) {
      failure = cause;
      if (current() && revision === active) {
        if (dispatched) publish({ ...state, uncertain: true });
        fail(cause);
      }
      return false;
    } finally {
      busy = false;
      if (current() && revision === active) {
        publish({ ...state, busy: false });
        notifyResult("PREVIEW", succeeded, failure, active);
      }
    }
  }
  function canResumePreview(ownsBusy = false) {
    const request = state.request;
    return (
      frame() &&
      storageReady &&
      (!busy || ownsBusy) &&
      !refreshing &&
      !validation &&
      !selecting &&
      !pageSlot.pending &&
      state.status === "ready" &&
      state.uncertain &&
      marker?.version === 2 &&
      marker.mode === mode &&
      marker.requestId === selectedId &&
      request?.requestId === selectedId &&
      request.state === "UNRESOLVED" &&
      request.command === null &&
      request.requestRevision === null &&
      request.observationOrder.recordUpdatedAtMicroseconds === null &&
      !knownRequests.has(request.requestId) &&
      state.context?.newRequestAllowed === true &&
      state.context.scopeRevision === marker.previewInput.scopeRevision &&
      request.scopeRevision === state.context.scopeRevision
    );
  }
  async function resumePreview(): Promise<boolean> {
    if (!current() || !canResumePreview() || marker?.version !== 2)
      return false;
    const retained = structuredClone(marker);
    const serialized = JSON.stringify(retained);
    const active = revision;
    busy = true;
    publish({ ...state, busy: true });
    let succeeded = false;
    let failure: unknown;
    try {
      if (!(await compareServer()) || !current() || active !== revision)
        return false;
      if (!canResumePreview(true) || !current() || active !== revision)
        return false;
      const stored = readWithdrawalMarker(
        storage(),
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (!current() || active !== revision) return false;
      const native = owner.getSnapshot();
      const actualOwner = ports.owner ?? panelActorOwner;
      const finalMarker = readWithdrawalMarker(
        storage(),
        scope.siteId,
        captured.actor?.user.id ?? "",
      );
      if (
        disposed ||
        invalidated ||
        actualOwner !== owner ||
        native !== captured ||
        active !== revision ||
        JSON.stringify(stored) !== serialized ||
        JSON.stringify(finalMarker) !== serialized ||
        JSON.stringify(marker) !== serialized
      ) {
        storageFailure();
        return false;
      }
      discard();
      publish({
        ...state,
        acknowledgment: null,
        proofRevision: state.proofRevision + 1,
      });
      if (!current() || active !== revision) return false;
      if (
        JSON.stringify(
          readWithdrawalMarker(
            storage(),
            scope.siteId,
            captured.actor?.user.id ?? "",
          ),
        ) !== serialized ||
        disposed ||
        invalidated ||
        active !== revision
      ) {
        storageFailure();
        return false;
      }
      const result = await previewWithdrawal(
        scope.siteId,
        retained.previewInput,
        capturedPorts.request,
      );
      if (!current() || active !== revision) return false;
      if (
        JSON.stringify(
          readWithdrawalMarker(
            storage(),
            scope.siteId,
            captured.actor?.user.id ?? "",
          ),
        ) !== serialized ||
        disposed ||
        invalidated ||
        active !== revision
      ) {
        storageFailure();
        return false;
      }
      const retainedMarker = JSON.stringify(marker);
      checkObservationClock(result, active);
      if (!installCommandRequest(result, active, retainedMarker)) return false;
      publish({ ...state, status: "ready" });
      succeeded = true;
      return true;
    } catch (cause) {
      failure = cause;
      if (current() && active === revision) fail(cause);
      return false;
    } finally {
      busy = false;
      if (current() && active === revision) {
        publish({ ...state, busy: false });
        notifyResult("PREVIEW", succeeded, failure, active);
      }
    }
  }
  function canSeal() {
    return (
      frame() &&
      storageReady &&
      state.status === "ready" &&
      state.request?.state === "OPEN" &&
      !state.uncertain
    );
  }
  async function act(
    action: Action,
    consumeProof: () => string | null,
    confirmed: boolean,
    // The account version the holder checked in full, for a new withdrawal.
    confirmedDestinationVersion?: number,
  ): Promise<boolean> {
    const sealing = action === "SEAL";
    if (
      (!sealing && !confirmed) ||
      (confirmedDestinationVersion !== undefined &&
        (action !== "CONFIRM_NEW" ||
          state.request?.state !== "OPEN" ||
          state.request.preview.destinationVersion !==
            confirmedDestinationVersion)) ||
      busy ||
      !current() ||
      (sealing ? !canSeal() : !guard.isCurrent()) ||
      (action === "CONFIRM_NEW" && !termsCurrent()) ||
      (action === "RECOVER_EXISTING" && state.request?.state !== "EXISTING")
    ) {
      if (current() && !busy)
        toast.error(
          sealing
            ? "Não foi possível encerrar esta solicitação. Consulte a situação novamente."
            : action === "CONFIRM_NEW" && !termsCurrent()
              ? "A prévia expirou. Faça uma nova prévia."
              : "Confira os termos e confirme sua senha antes de continuar.",
        );
      return false;
    }
    busy = true;
    publish({ ...state, busy: true, refusal: null });
    let dispatched = false;
    let succeeded = false;
    let failure: unknown;
    const active = revision;
    try {
      if (
        !(await (sealing ? compareServer() : guard.validate())) ||
        !current() ||
        active !== revision ||
        !state.request ||
        (sealing && state.request.state !== "OPEN") ||
        (action === "CONFIRM_NEW" &&
          (!termsCurrent() || state.request.state !== "OPEN")) ||
        (action === "RECOVER_EXISTING" && state.request.state !== "EXISTING")
      )
        return false;
      const retained = structuredClone(state.request);
      try {
        persist(retained.requestId);
      } catch {
        storageFailure();
        return false;
      }
      if (!current() || active !== revision) return false;
      const token = sealing ? null : consumeProof();
      if (!sealing && !token) {
        failure = new ApiError(403, "RECENT_AUTH_REQUIRED");
        return false;
      }
      if (!current() || active !== revision) return false;
      publish({
        ...state,
        uncertain: true,
        acknowledgment: null,
        proofRevision: state.proofRevision + 1,
      });
      discard();
      if (!current() || active !== revision) return false;
      if (
        JSON.stringify(
          readWithdrawalMarker(
            storage(),
            scope.siteId,
            captured.actor?.user.id ?? "",
          ),
        ) !== JSON.stringify(marker)
      ) {
        storageFailure();
        return false;
      }
      if (!current() || active !== revision) return false;
      dispatched = true;
      if (action === "SEAL") {
        const result = await sealWithdrawalRequest(
          scope.siteId,
          retained.requestId,
          ports.request,
        );
        if (!current() || active !== revision) return false;
        const retainedMarker = JSON.stringify(marker);
        checkObservationClock(result, active);
        if (!installCommandRequest(result, active, retainedMarker))
          return false;
        if (result.state === "SEALED_NOT_CREATED") {
          if (!marker || !removeWithdrawalMarker(storage(), marker))
            throw new Error("Withdrawal marker changed");
          marker = null;
        }
        if (!current() || active !== revision) return false;
        publish({ ...state, status: "ready" });
      } else {
        if (!token) throw new ApiError(403, "RECENT_AUTH_REQUIRED");
        const withdrawal = await postWithdrawalAction(
          scope.siteId,
          {
            action,
            requestId: retained.requestId,
            reauthenticationToken: token,
            ...(action === "CONFIRM_NEW" &&
            confirmedDestinationVersion !== undefined
              ? { confirmedDestinationVersion }
              : {}),
          },
          ports.request,
        );
        if (!current() || active !== revision) return false;
        const terms =
          retained.state === "OPEN"
            ? retained.preview
            : retained.state === "EXISTING"
              ? retained.withdrawal
              : null;
        if (
          !terms ||
          withdrawal.mode !== retained.mode ||
          withdrawal.amountCents !== terms.amountCents ||
          withdrawal.feeCents !== terms.feeCents ||
          withdrawal.feeSemantics !== terms.feeSemantics ||
          withdrawal.netCents !== terms.netCents ||
          withdrawal.destinationVersion !== terms.destinationVersion ||
          (retained.state === "EXISTING" &&
            withdrawal.id !== retained.withdrawal.id)
        )
          throw new Error("Withdrawal acknowledgment changed");
        acknowledgedRequests.set(
          retained.requestId,
          structuredClone(withdrawal),
        );
        publish({
          ...state,
          status: "ready",
          acknowledgment: withdrawal,
          uncertain: true,
        });
      }
      succeeded = true;
      return true;
    } catch (cause) {
      failure = cause;
      if (current() && revision === active) {
        const refusal =
          dispatched && action === "CONFIRM_NEW"
            ? withdrawalRefusal(cause)
            : null;
        if (refusal) {
          // The request stays OPEN; its marker remains until it is sealed.
          discard();
          publish({
            ...state,
            status: "ready",
            uncertain: false,
            refusal,
            proofRevision: state.proofRevision + 1,
          });
        } else {
          if (dispatched) publish({ ...state, uncertain: true });
          fail(cause);
        }
      }
      return false;
    } finally {
      busy = false;
      if (current() && active === revision) {
        publish({ ...state, busy: false });
        notifyResult(action, succeeded, failure, active);
      }
    }
  }
  /**
   * Once the server holds a withdrawal that left this browser's hands (sent,
   * ended), its request id is idempotent: the form returns to its initial
   * state and tracking moves to the history. An unknown or never-sent
   * withdrawal keeps its request (and marker) instead. Returns the closed
   * withdrawal, or null.
   */
  async function finishConfirmed(): Promise<WithdrawalIntent | null> {
    const done =
      state.acknowledgment ??
      (state.request?.state === "EXISTING" ? state.request.withdrawal : null);
    if (!current() || busy || !done || pendingWithdrawalStates.has(done.state))
      return null;
    try {
      if (marker && marker.requestId === state.request?.requestId) {
        if (!removeWithdrawalMarker(storage(), marker)) throw new Error();
        marker = null;
      }
    } catch {
      storageFailure();
      return null;
    }
    selectedId = null;
    floor = null;
    discard();
    const closedId = state.request?.requestId;
    publish({
      ...state,
      request: null,
      acknowledgment: null,
      uncertain: false,
      refusal: null,
      proofRevision: state.proofRevision + 1,
      // The closed request is no longer one to resume, even before a re-read.
      discovery: {
        ...state.discovery,
        requests: state.discovery.requests.filter(
          (request) => request.requestId !== closedId,
        ),
      },
    });
    await refresh();
    if (!current()) return null;
    return structuredClone(done);
  }
  if (!frame()) {
    invalidated = true;
    state = { ...state, status: "denied" };
  }
  return {
    guard,
    isBoundTo(
      renderedScope: WithdrawalSetupScope,
      renderedPorts: WithdrawalSetupPorts,
    ) {
      return (
        renderedPorts === ports &&
        financialReauthenticationScopeKey({
          ...renderedScope,
          action: "REQUEST_WITHDRAWAL",
        }) === scopeKey
      );
    },
    getState: (): WithdrawalSetupState =>
      structuredClone(
        frame()
          ? state
          : {
              ...state,
              status: "denied",
              context: null,
              request: null,
              acknowledgment: null,
              discovery: emptyDiscovery(),
            },
      ),
    loadMore,
    selectDiscoveredRequest,
    refresh,
    preview,
    canResumePreview: () => canResumePreview(),
    canSeal,
    resumePreview,
    act,
    finishConfirmed,
    resetConsent() {
      if (!current()) return;
      discard();
      publish({ ...state, proofRevision: state.proofRevision + 1 });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      pageAbort?.abort();
      revision++;
      if (deadline !== null) clearTimeout(deadline);
      deadline = null;
      unsubscribe();
      discard();
      listeners.clear();
      latestRequests.clear();
      knownRequests.clear();
      acknowledgedRequests.clear();
      floor = null;
      marker = null;
      state = {
        ...state,
        context: null,
        request: null,
        acknowledgment: null,
        discovery: emptyDiscovery(),
      };
    },
  };
}

const money = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
type WithdrawalSetupLayout = {
  // Shows "Solicitar saque" first and opens the amount form on demand.
  collapsible?: boolean;
  // Known available balance, used only to prefill "Sacar tudo".
  availableCents?: number | null;
};
export function WithdrawalSetup(
  props: WithdrawalSetupScope &
    WithdrawalSetupLayout & {
      ports?: WithdrawalSetupPorts;
      onFinancialChange?: () => void;
    },
) {
  const pageSlot = useRef<PageReadSlot>({ pending: null });
  const key = financialReauthenticationScopeKey({
    ...props,
    action: "REQUEST_WITHDRAWAL",
  });
  return key ? (
    <WithdrawalSetupRuntime key={key} {...props} pageSlot={pageSlot.current} />
  ) : (
    <WithdrawalSetupView
      scope={props}
      layout={props}
      state={{
        status: "denied",
        context: null,
        request: null,
        acknowledgment: null,
        uncertain: false,
        refusal: null,
        busy: false,
        proofRevision: 0,
        discovery: emptyDiscovery(),
      }}
      controller={null}
    />
  );
}
function WithdrawalSetupRuntime({
  siteId,
  access,
  sessionEpoch,
  ports,
  pageSlot,
  onFinancialChange,
  collapsible,
  availableCents,
}: WithdrawalSetupScope &
  WithdrawalSetupLayout & {
    ports?: WithdrawalSetupPorts;
    pageSlot: PageReadSlot;
    onFinancialChange?: () => void;
  }) {
  const defaultPorts = useRef<WithdrawalSetupPorts>({});
  const activePorts = ports ?? defaultPorts.current;
  const controller = useRef<ReturnType<
    typeof createWithdrawalSetupController
  > | null>(null);
  const [state, setState] = useState<WithdrawalSetupState>({
    status: "idle",
    context: null,
    request: null,
    acknowledgment: null,
    uncertain: false,
    refusal: null,
    busy: false,
    proofRevision: 0,
    discovery: emptyDiscovery(),
  });
  useLayoutEffect(() => {
    const next = createWithdrawalSetupController(
      { siteId, access, sessionEpoch },
      setState,
      activePorts,
      pageSlot,
      onFinancialChange,
    );
    controller.current = next;
    setState(next.getState());
    void next.refresh();
    return () => {
      next.dispose();
      if (controller.current === next) controller.current = null;
    };
  }, [siteId, access, sessionEpoch, activePorts, pageSlot, onFinancialChange]);
  const bound = controller.current?.isBoundTo(
    { siteId, access, sessionEpoch },
    activePorts,
  );
  const projected = bound
    ? (controller.current?.getState() ?? state)
    : {
        ...state,
        status: "denied" as const,
        context: null,
        request: null,
        acknowledgment: null,
        discovery: emptyDiscovery(),
      };
  return (
    <WithdrawalSetupView
      state={projected}
      scope={{ siteId, access, sessionEpoch }}
      layout={{ collapsible, availableCents }}
      controller={bound ? controller.current : null}
      ports={ports}
    />
  );
}

const muted = "m-0 text-sm leading-[1.5] text-admin-text-secondary";
const body = "m-0 text-sm leading-[1.55] text-admin-text";
const amountBox =
  "m-0 grid w-full max-w-[420px] gap-2 rounded-xl bg-admin-canvas px-4 py-3.5 text-sm";
function AmountRows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className={amountBox}>
      {rows.map(([label, value], index) => (
        <div
          key={label}
          className={`flex min-w-0 justify-between gap-3 ${index === rows.length - 1 && rows.length > 1 ? "border-t border-admin-border pt-2 font-bold" : ""}`}
        >
          <dt className="text-admin-text">{label}</dt>
          <dd className="m-0 text-right text-admin-text [overflow-wrap:anywhere]">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const withdrawalFeeCents = PAGARME_WITHDRAWAL_FEE_CENTS;
// Estimates the net while the amount is typed; the preview holds the terms.
function WithdrawalFeeNote({ amount }: { amount: string }) {
  const cents = parseGiftPriceToCents(amount);
  const net =
    cents !== null && cents > withdrawalFeeCents
      ? cents - withdrawalFeeCents
      : null;
  return (
    <p className="m-0 text-[13px] leading-[1.5] text-admin-text-secondary">
      Tarifa de saque: {money.format(withdrawalFeeCents / 100)}, descontada do
      valor.
      {net !== null && (
        <>
          {" "}
          Você recebe{" "}
          <strong className="text-admin-text">{money.format(net / 100)}</strong>
          .
        </>
      )}
    </p>
  );
}

function WithdrawalSetupView({
  state,
  scope,
  layout = {},
  controller,
  ports,
}: {
  state: WithdrawalSetupState;
  scope: WithdrawalSetupScope;
  layout?: WithdrawalSetupLayout;
  controller: ReturnType<typeof createWithdrawalSetupController> | null;
  ports?: WithdrawalSetupPorts;
}) {
  const [amount, setAmount] = useState("");
  const [formOpen, setFormOpen] = useState(!layout.collapsible);
  // The last closed withdrawal, shown once the form is back to its start.
  const [confirmed, setConfirmed] = useState<{
    withdrawal: WithdrawalIntent;
    destination: string | null;
  } | null>(null);
  const deadline =
    state.request?.state === "OPEN"
      ? Date.parse(state.request.preview.expiresAt)
      : null;
  const observedNow = useObservedNow(deadline, ports?.now ?? Date.now);
  // An expired OPEN preview no longer holds its terms: they are hidden.
  const expiredPreview = deadline !== null && observedNow >= deadline;
  const preview =
    state.request?.state === "OPEN"
      ? expiredPreview
        ? null
        : state.request.preview
      : state.request?.state === "EXISTING"
        ? state.request.preview
        : null;
  const withdrawal =
    state.acknowledgment ??
    (state.request?.state === "EXISTING" ? state.request.withdrawal : null);
  const result = withdrawal ? withdrawalResultCopy(withdrawal) : null;
  const confirmedResult = confirmed
    ? withdrawalResultCopy(confirmed.withdrawal)
    : null;
  // A request reserved but never sent to the bank is only sent from here.
  const neverSent =
    state.request || state.status !== "ready"
      ? undefined
      : state.discovery.requests.find(
          (request) =>
            request.state === "EXISTING" &&
            (request.withdrawal.state === "REQUESTED" ||
              request.withdrawal.state === "AWAITING_AUTHORIZATION"),
        );
  // A selected withdrawal that is not sent yet keeps the form for it only.
  const pendingSelected =
    state.request?.state === "EXISTING" &&
    pendingWithdrawalStates.has(state.request.withdrawal.state);
  // Closes a sent or ended withdrawal: the form returns to its start.
  const closing = useRef(false);
  const currentController = useRef(controller);
  useLayoutEffect(() => {
    currentController.current = controller;
  });
  const closeAttempts = useRef(new Set<string>());
  async function close() {
    if (!controller || closing.current) return;
    const owner = controller;
    const snapshot = controller.getState();
    const before = snapshot.request;
    const target =
      snapshot.acknowledgment ??
      (before?.state === "EXISTING" ? before.withdrawal : null);
    // Only a withdrawal that can close counts as an attempt; one attempt
    // per request and state, so a failed close never loops.
    if (!before || !target || pendingWithdrawalStates.has(target.state)) return;
    const attempt = `${before.requestId}:${target.state}`;
    if (closeAttempts.current.has(attempt)) return;
    closeAttempts.current.add(attempt);
    const destination =
      before?.state === "OPEN" || before?.state === "EXISTING"
        ? (before.preview?.maskedDestination ?? null)
        : null;
    closing.current = true;
    try {
      const done = await owner.finishConfirmed();
      if (!done || currentController.current !== owner) return;
      setConfirmed({ withdrawal: done, destination });
      setAmount("");
      setFormOpen(!layout.collapsible);
    } finally {
      closing.current = false;
    }
  }
  // A re-read can find the withdrawal already sent or ended: close it too.
  const settledExisting =
    state.status === "ready" &&
    !state.busy &&
    !state.acknowledgment &&
    state.request?.state === "EXISTING" &&
    !pendingWithdrawalStates.has(state.request.withdrawal.state);
  useEffect(() => {
    if (settledExisting) void close();
  });
  // Another owner or session never sees the previous result.
  // biome-ignore lint/correctness/useExhaustiveDependencies: clears on a new controller
  useEffect(() => {
    setConfirmed(null);
    pagesRead.current = 0;
    closeAttempts.current.clear();
  }, [controller]);
  useEffect(() => {
    if (state.request) setConfirmed(null);
  }, [state.request]);
  // The never-sent request may sit beyond the first page: look for it.
  const pagesRead = useRef(0);
  if (state.discovery.nextCursor === null) pagesRead.current = 0;
  const findNeverSent =
    state.status === "ready" &&
    !state.busy &&
    !state.uncertain &&
    !state.request &&
    !neverSent &&
    state.discovery.nextCursor !== null &&
    state.discovery.status !== "loading" &&
    state.discovery.status !== "unavailable" &&
    pagesRead.current < 20;
  useEffect(() => {
    if (!findNeverSent || !controller) return;
    pagesRead.current += 1;
    void controller.loadMore();
  }, [findNeverSent, controller]);
  const blockedReason = state.context?.reason;
  const blocker =
    blockedReason === "RECIPIENT_REQUIRED"
      ? "Somente o titular dos recebimentos pode solicitar saques."
      : blockedReason === "DESTINATION_UNAVAILABLE"
        ? "A conta bancária do recebedor ainda não foi confirmada."
        : blockedReason === "NOT_CONFIGURED"
          ? "Conclua a ativação dos recebimentos antes de solicitar um saque."
          : blockedReason === "CONTEXT_UNAVAILABLE"
            ? "Não foi possível confirmar a disponibilidade para saque. Consulte a situação novamente."
            : blockedReason === "UNRESOLVED_OPERATION"
              ? "Há um saque em verificação em Histórico de saques. Aguarde o resultado antes de pedir outro."
              : null;
  // A confirmation or a resume whose answer is missing, or a registered
  // withdrawal not sent yet: its own notice and one check.
  const pendingRequest =
    state.request?.state === "OPEN" ||
    (state.request?.state === "EXISTING" &&
      pendingWithdrawalStates.has(state.request.withdrawal.state));
  const ambiguous =
    state.uncertain &&
    !state.busy &&
    state.status !== "loading" &&
    pendingRequest &&
    (!withdrawal || pendingWithdrawalStates.has(withdrawal.state)) &&
    withdrawal?.state !== "UNKNOWN";
  const ambiguousText = state.acknowledgment
    ? withdrawalFlowCopy.registeredNotSent
    : withdrawalFlowCopy.ambiguous;
  // Re-reading is offered only when something is left to check.
  const canRecheck =
    !ambiguous &&
    (state.status === "unavailable" ||
      state.status === "storage_unavailable" ||
      state.discovery.status === "unavailable" ||
      (blockedReason !== undefined &&
        blockedReason !== null &&
        blockedReason !== "RECIPIENT_REQUIRED" &&
        blockedReason !== "OPEN_REQUEST") ||
      state.request?.state === "UNRESOLVED" ||
      (withdrawal !== null && pendingWithdrawalStates.has(withdrawal.state)));
  const closedLine = (() => {
    if (!confirmed) return null;
    const done = confirmed.withdrawal;
    const net = money.format(
      (done.settlement?.netCents ?? done.netCents) / 100,
    );
    const destination = confirmed.destination ?? withdrawalFlowCopy.anyAccount;
    if (done.state === "COMPLETED")
      return withdrawalFlowCopy.completed(net, destination);
    if (done.state === "CANCELLED") return withdrawalFlowCopy.cancelled;
    if (done.state === "FAILED") return null;
    // Sent when it turned PROCESSING (a resumed one leaves later than it was
    // created); past that day, the neutral line instead of a past date.
    return withdrawalFlowCopy.confirmed(
      net,
      destination,
      withdrawalDispatchLine(
        { state: done.state, createdAt: done.updatedAt },
        (ports?.now ?? Date.now)(),
      ),
    );
  })();
  return (
    <section
      className="grid min-w-0 gap-4"
      aria-labelledby="withdrawal-setup-title"
    >
      <h2 id="withdrawal-setup-title" className="sr-only">
        Solicitação de saque
      </h2>
      {showSandboxNotice(state.request?.mode ?? state.context?.mode) && (
        <p className={muted}>Sandbox — valores de teste.</p>
      )}
      {blocker && (
        <p
          role="status"
          className="m-0 rounded-xl bg-admin-canvas px-4 py-3 text-sm leading-[1.5] text-admin-text"
        >
          {blocker}
        </p>
      )}
      {state.status === "denied" && (
        <p className={muted}>Acesso financeiro restrito.</p>
      )}
      {state.status === "storage_unavailable" && (
        <p className={muted}>
          Ações bloqueadas: a referência não pôde ser preservada.
        </p>
      )}
      {ambiguous && (
        <div className="grid min-w-0 justify-items-start gap-2">
          <p role="status" className={body}>
            {ambiguousText}
          </p>
          <button
            type="button"
            className={readyQuietButton}
            disabled={state.busy || state.status === "loading"}
            onClick={() => void controller?.refresh(undefined, true)}
          >
            {withdrawalFlowCopy.verify}
          </button>
        </div>
      )}
      {confirmed && !state.request && state.status !== "denied" && (
        <div
          role="status"
          className="grid min-w-0 max-w-[420px] gap-1 rounded-xl bg-admin-canvas px-4 py-3"
        >
          {closedLine ? (
            <>
              <p className={`${body} font-semibold`}>{closedLine}</p>
              {confirmed.withdrawal.state !== "CANCELLED" && (
                <p className={muted}>{withdrawalFlowCopy.afterConfirmed}</p>
              )}
            </>
          ) : (
            <>
              <p className={`${body} font-semibold`}>
                {confirmedResult?.summary ?? withdrawalFlowCopy.failed}
              </p>
              {confirmedResult && (
                <WithdrawalResultDetail
                  copy={confirmedResult}
                  siteId={scope.siteId}
                  className={body}
                />
              )}
            </>
          )}
        </div>
      )}
      {state.refusal && !state.uncertain && (
        <p
          role="status"
          className="m-0 rounded-xl bg-admin-canvas px-4 py-3 text-sm leading-[1.5] text-admin-text"
        >
          {refusalText(state.refusal)}
        </p>
      )}
      {preview && (
        <div className="grid min-w-0 gap-3">
          <dl className={amountBox}>
            {[
              [
                withdrawalFlowCopy.amount,
                money.format(preview.amountCents / 100),
              ],
              ...(preview.feeCents > 0
                ? [
                    [
                      withdrawalFlowCopy.fee,
                      money.format(preview.feeCents / 100),
                    ],
                    [
                      withdrawalFlowCopy.net,
                      money.format(preview.netCents / 100),
                    ],
                  ]
                : []),
              [withdrawalFlowCopy.destination, preview.maskedDestination],
            ].map(([label, value]) => (
              <div key={label} className="flex min-w-0 justify-between gap-3">
                <dt className="text-admin-text">{label}</dt>
                <dd className="m-0 text-right font-semibold text-admin-text [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {state.request?.state === "OPEN" && (
            <p className="m-0 max-w-[420px] text-[13px] leading-[1.5] text-admin-text-secondary">
              {withdrawalDispatchCopy.beforeConfirm(observedNow)}
            </p>
          )}
          {/* The approved limits stay available, out of the main summary. */}
          <details className="max-w-[420px] text-[13px] text-admin-text-secondary">
            <summary className="cursor-pointer font-semibold">
              {withdrawalFlowCopy.details}
            </summary>
            <div className="mt-2 grid gap-2">
              <AmountRows
                rows={withdrawalAmountRows(
                  withdrawal?.settlement ? withdrawal : preview,
                ).map(([label, cents]) => [label, money.format(cents / 100)])}
              />
              <dl className="m-0 grid gap-1.5">
                {[
                  ...(preview.payoutRecipientName
                    ? [["Titular da conta", preview.payoutRecipientName]]
                    : []),
                  ["Nome no perfil", preview.operatorDisplayName],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex min-w-0 justify-between gap-3"
                  >
                    <dt>{label}</dt>
                    <dd className="m-0 text-right text-admin-text [overflow-wrap:anywhere]">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
              {preview.feeCents > 0 &&
                !withdrawal?.settlement &&
                preview.feeSemantics === "MAXIMUM" && (
                  <p className="m-0">
                    O valor líquido é fixo. A taxa efetiva pode ser menor que o
                    limite; a reserva não utilizada volta ao saldo após a
                    confirmação.
                  </p>
                )}
              {preview.feeCents > 0 &&
                !withdrawal?.settlement &&
                preview.feeSemantics === "MAXIMUM_WITH_MINIMUM_NET" && (
                  <p className="m-0">
                    O débito não ultrapassa o limite aprovado. O valor líquido é
                    o mínimo; uma taxa efetiva menor aumenta o valor enviado ao
                    recebedor.
                  </p>
                )}
            </div>
          </details>
        </div>
      )}
      {!preview && state.request?.state === "EXISTING" && (
        <AmountRows
          rows={withdrawalAmountRows(state.request.withdrawal).map(
            ([label, cents]) => [label, money.format(cents / 100)],
          )}
        />
      )}
      {withdrawal && result ? (
        // One live region: what happened, whose side and the fix together.
        <div role="status" className="grid min-w-0 gap-2">
          {(result.summary || withdrawal.state !== "UNKNOWN") && (
            <p className={`${body} font-semibold`}>
              {result.summary ??
                (withdrawal.state === "FAILED"
                  ? "Saque não concluído."
                  : "Saque cancelado.")}
            </p>
          )}
          <WithdrawalResultDetail
            copy={result}
            siteId={scope.siteId}
            className={body}
          />
        </div>
      ) : (
        withdrawal &&
        !ambiguous && (
          <p role="status" className={body}>
            {withdrawal.state === "COMPLETED"
              ? "Concluído."
              : pendingWithdrawalStates.has(withdrawal.state)
                ? "Este saque ainda não foi enviado ao banco."
                : "Enviado ao banco."}
          </p>
        )
      )}
      {state.request?.state === "EXISTING" &&
        state.request.preview === null &&
        // Only useful while the request can still be resumed; next to an
        // ended result it reads like the reason or the account to fix.
        (!result || withdrawal?.state === "UNKNOWN") && (
          <p className={muted}>
            Os dados do destino original não estão disponíveis.
          </p>
        )}
      {state.request?.state === "SEALED_NOT_CREATED" && (
        <p className={muted}>Solicitação encerrada sem reserva.</p>
      )}
      {state.status === "ready" &&
        state.context?.newRequestAllowed &&
        !state.uncertain &&
        state.request?.state !== "OPEN" &&
        !pendingSelected &&
        (formOpen ? (
          <form
            className={`grid min-w-0 gap-4 ${confirmed ? "border-t border-admin-subtle pt-[18px]" : ""}`}
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              setConfirmed(null);
              void controller?.preview(amount);
            }}
          >
            <div className="grid w-full max-w-[420px] gap-1.5">
              <label
                className="text-sm font-bold text-admin-text"
                htmlFor="withdrawal-amount"
              >
                Quanto quer sacar
              </label>
              <div className="flex min-h-[52px] min-w-0 items-center overflow-hidden rounded-[10px] border border-admin-border-strong bg-admin-surface focus-within:border-2 focus-within:border-admin-accent focus-within:shadow-[0_0_0_3px_var(--color-admin-accent-subtle)]">
                <span
                  aria-hidden="true"
                  className="flex h-full items-center self-stretch bg-admin-subtle px-3.5 text-[15px] font-bold text-admin-text"
                >
                  R$
                </span>
                <input
                  id="withdrawal-amount"
                  inputMode="decimal"
                  autoComplete="off"
                  value={amount}
                  disabled={state.busy}
                  onChange={(event) => {
                    setAmount(event.target.value);
                    controller?.resetConsent();
                  }}
                  className="h-full min-w-0 flex-1 border-0 bg-transparent px-3.5 text-xl font-semibold text-admin-text outline-none disabled:opacity-60"
                />
                {typeof layout.availableCents === "number" &&
                  layout.availableCents > 0 && (
                    <button
                      type="button"
                      disabled={state.busy}
                      onClick={() => {
                        setAmount(
                          ((layout.availableCents as number) / 100)
                            .toFixed(2)
                            .replace(".", ","),
                        );
                        controller?.resetConsent();
                      }}
                      className="mr-1.5 min-h-9 shrink-0 rounded-lg border border-admin-border-strong bg-transparent px-3 text-[13px] font-semibold text-admin-text hover:bg-admin-canvas disabled:opacity-60"
                    >
                      Sacar tudo
                    </button>
                  )}
              </div>
              <WithdrawalFeeNote amount={amount} />
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                type="submit"
                disabled={state.busy}
                className={receivingPrimaryAction}
              >
                {state.busy
                  ? "Consultando prévia…"
                  : "Consultar prévia do saque"}
              </button>
              {layout.collapsible && (
                <button
                  type="button"
                  className={readyLinkButton}
                  disabled={state.busy}
                  onClick={() => {
                    setFormOpen(false);
                    setAmount("");
                    controller?.resetConsent();
                  }}
                >
                  Cancelar
                </button>
              )}
            </div>
          </form>
        ) : (
          <div>
            <button
              type="button"
              className={receivingPrimaryAction}
              // Nothing can be withdrawn yet: keep the request closed.
              disabled={layout.availableCents === 0}
              onClick={() => setFormOpen(true)}
            >
              Solicitar saque
            </button>
          </div>
        ))}
      {(controller?.canResumePreview() ||
        (state.busy && state.request?.state === "UNRESOLVED")) && (
        <button
          type="button"
          className={receivingPrimaryAction}
          disabled={state.busy}
          onClick={() => void controller?.resumePreview()}
        >
          {state.busy ? "Retomando prévia…" : "Retomar prévia"}
        </button>
      )}
      {state.request &&
        !["COMPLETED", "FAILED", "CANCELLED"].includes(
          withdrawal?.state ?? "",
        ) &&
        (controller?.guard.isCurrent() || controller?.canSeal()) && (
          <WithdrawalActions
            key={state.proofRevision}
            controller={controller}
            scope={scope}
            ports={ports}
            state={state}
            onConfirmed={() => void close()}
          />
        )}
      {!!scope.sessionEpoch && state.status !== "denied" && canRecheck && (
        <div>
          <button
            type="button"
            className={readyQuietButton}
            disabled={state.busy || state.status === "loading"}
            onClick={() => void controller?.refresh(undefined, true)}
          >
            {state.status === "loading"
              ? "Consultando…"
              : state.busy
                ? "Processando…"
                : "Consultar situação"}
          </button>
        </div>
      )}
      {neverSent?.state === "EXISTING" && (
        <div className="grid min-w-0 justify-items-start gap-2 border-t border-admin-subtle pt-[18px]">
          <p className={body}>
            {withdrawalFlowCopy.neverSent(
              money.format(neverSent.withdrawal.amountCents / 100),
            )}
          </p>
          <button
            type="button"
            className={receivingSecondaryAction}
            disabled={state.busy || state.status !== "ready" || state.uncertain}
            onClick={() =>
              void controller?.selectDiscoveredRequest(neverSent.requestId)
            }
          >
            {withdrawalFlowCopy.resumeNeverSent}
          </button>
        </div>
      )}
      {state.context?.openRequest &&
        state.context.openRequest.requestId !== state.request?.requestId && (
          <button
            type="button"
            className={receivingSecondaryAction}
            disabled={state.busy}
            onClick={() =>
              void controller?.refresh(
                state.context?.openRequest?.requestId,
                true,
              )
            }
          >
            Retomar solicitação em andamento
          </button>
        )}
    </section>
  );
}
function WithdrawalActions({
  controller,
  scope,
  ports,
  state,
  onConfirmed,
}: {
  controller: ReturnType<typeof createWithdrawalSetupController>;
  scope: WithdrawalSetupScope;
  ports?: WithdrawalSetupPorts;
  state: WithdrawalSetupState;
  onConfirmed?: () => void;
}) {
  const [destinationGate, setDestinationGate] =
    useState<WithdrawalDestinationGate>({ ready: false });
  // Clicks on "Confirmar saque" with the account check still unticked; each
  // one announces the error again.
  const [checkMissing, setCheckMissing] = useState(0);
  const accountCheck = useRef<HTMLInputElement | null>(null);
  const changeDestinationGate = useCallback(
    (gate: WithdrawalDestinationGate) => {
      setDestinationGate(gate);
      if (gate.ready) setCheckMissing(0);
    },
    [],
  );
  const request = state.request;
  const deadline =
    request?.state === "OPEN" ? Date.parse(request.preview.expiresAt) : null;
  const observedNow = useObservedNow(deadline, ports?.now ?? Date.now);
  if (!request) return null;
  const action: Action =
    request.state === "OPEN" ? "CONFIRM_NEW" : "RECOVER_EXISTING";
  const remainingSeconds =
    deadline === null
      ? null
      : Math.max(0, Math.ceil((deadline - observedNow) / 1000));
  const expired = remainingSeconds === 0;
  const countdown =
    remainingSeconds === null
      ? null
      : `${String(Math.floor(remainingSeconds / 60)).padStart(2, "0")}:${String(remainingSeconds % 60).padStart(2, "0")}`;
  const terms =
    request.state === "OPEN"
      ? request.preview
      : request.state === "EXISTING"
        ? {
            ...request.withdrawal,
            maskedDestination: request.preview?.maskedDestination ?? null,
          }
        : null;
  return (
    <div className="grid min-w-0 gap-3">
      {countdown !== null && !expired && (
        <p className="m-0 text-[13px] text-admin-text-secondary">
          Prévia válida por{" "}
          <span
            role="timer"
            aria-label="Tempo restante da prévia"
            aria-live="off"
            className="font-semibold tabular-nums"
          >
            {countdown}
          </span>
          . Depois disso, os valores são consultados de novo.
        </p>
      )}
      {expired && (
        <p
          role="status"
          className="m-0 text-sm font-semibold text-admin-danger-text"
        >
          Prévia expirada: os valores não valem mais. Faça uma nova prévia.
        </p>
      )}
      {request.state === "EXISTING" && (
        <p className="m-0 text-sm leading-[1.5] text-admin-text-secondary">
          Continuamos esta mesma solicitação. Se a transferência já foi enviada,
          apenas estamos verificando o andamento.
        </p>
      )}
      {/* The account check, when needed, is the only thing on the page. */}
      {request.state === "OPEN" && !expired && (
        <WithdrawalDestinationCheck
          // Another account version needs a new read and a new check.
          key={request.preview.destinationVersion}
          siteId={scope.siteId}
          destinationVersion={request.preview.destinationVersion}
          feeCents={request.preview.feeCents}
          request={ports?.request}
          disabled={state.busy}
          onChange={changeDestinationGate}
          reviewStorage={ports?.storage ?? browserReviewStorage()}
          userId={scope.access?.userId}
          error={checkMissing ? withdrawalFlowCopy.accountCheckNeeded : null}
          errorKey={checkMissing}
          checkboxRef={accountCheck}
        />
      )}
      {/* An expired preview has nothing left to confirm: only closing it. */}
      {!expired && (
        <div>
          <FinancialReauthenticationForm
            {...scope}
            action="REQUEST_WITHDRAWAL"
            guard={controller.guard}
            request={ports?.request}
            now={ports?.now}
            label={
              action === "CONFIRM_NEW"
                ? withdrawalFlowCopy.confirm
                : withdrawalFlowCopy.recover
            }
            busyLabel="Processando…"
            busy={state.busy}
            triggerClassName={receivingPrimaryAction}
            disabled={
              state.busy ||
              request.state === "UNRESOLVED" ||
              // Loading, changed or unreadable account: its notice says why.
              (action === "CONFIRM_NEW" &&
                !destinationGate.ready &&
                !destinationGate.awaitingCheck)
            }
            summary={
              terms && (
                <>
                  <p className="m-0 font-semibold">
                    {withdrawalFlowCopy.arrives(
                      money.format(terms.netCents / 100),
                      terms.maskedDestination,
                    )}
                  </p>
                  {terms.feeCents > 0 && (
                    <p className="m-0 text-admin-text-secondary">
                      {withdrawalDestinationCopy.feeWarning(terms.feeCents)}
                    </p>
                  )}
                </>
              )
            }
            beforeOpen={() => {
              if (action !== "CONFIRM_NEW") return true;
              if (destinationGate.awaitingCheck) {
                setCheckMissing((count) => count + 1);
                accountCheck.current?.focus();
                return false;
              }
              return destinationGate.ready;
            }}
            onVerified={(consumeProof) =>
              // The account read again while the dialog was open.
              action === "CONFIRM_NEW" && !destinationGate.ready
                ? // The account must be checked again: say so beside it.
                  setCheckMissing((count) => count + 1)
                : controller
                    .act(
                      action,
                      consumeProof,
                      // The click in the password dialog is the confirmation.
                      true,
                      action === "CONFIRM_NEW"
                        ? destinationGate.confirmedDestinationVersion
                        : undefined,
                    )
                    .then((done) => {
                      if (done) onConfirmed?.();
                    })
            }
          />
        </div>
      )}
      {request.state === "OPEN" && (
        <div>
          <button
            type="button"
            className={expired ? receivingPrimaryAction : readyLinkButton}
            disabled={state.busy}
            onClick={() => void controller.act("SEAL", () => null, false)}
          >
            {state.busy
              ? "Aguarde…"
              : expired
                ? withdrawalFlowCopy.restartExpired
                : withdrawalFlowCopy.changeAmount}
          </button>
        </div>
      )}
    </div>
  );
}
