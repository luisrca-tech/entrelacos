import {
  financialReauthenticationResponseSchema,
  PASSWORD_VERIFY_MAX_LENGTH,
} from "@entrelacos/contracts";
import {
  Dialog,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
  PasswordInput,
} from "@entrelacos/ui";
import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { AdminButton } from "./AdminButton";
import { AdminDialogContent } from "./AdminDialog";
import {
  createFinancialReauthenticationController,
  type FinancialReauthenticationGuard,
  type FinancialReauthenticationScope,
  type FinancialReauthenticationState,
  financialReauthenticationScopeKey,
} from "./financialReauthenticationClient";

type Props = FinancialReauthenticationScope & {
  guard?: FinancialReauthenticationGuard;
  request?: (
    path: string,
    options: { method: string; body: unknown },
  ) => Promise<unknown>;
  now?: () => number;
  /** The action, on the page button and on the dialog's submit. */
  label: string;
  /** The page button while the caller's action is in flight. */
  busyLabel?: string;
  /** Replaces the admin primary button style of the page button. */
  triggerClassName?: string;
  disabled?: boolean;
  /** The caller's action is in flight (shows `busyLabel` on the page button). */
  busy?: boolean;
  /** What the action does, restated in the dialog above the password. */
  summary?: ReactNode;
  /** Runs on the page button; false keeps the dialog closed. */
  beforeOpen?: () => boolean;
  /**
   * Runs once the password is verified, with that fresh proof. The click on
   * the dialog's submit is the confirmation; the dialog closes after it.
   */
  onVerified: (consumeProof: () => string | null) => unknown;
};

export function mountFinancialReauthenticationController(
  holder: {
    current: ReturnType<
      typeof createFinancialReauthenticationController
    > | null;
  },
  scope: FinancialReauthenticationScope,
  onState: (state: FinancialReauthenticationState) => void,
  options?: Parameters<typeof createFinancialReauthenticationController>[2],
): () => void {
  holder.current?.dispose();
  const controller = createFinancialReauthenticationController(
    scope,
    onState,
    options,
  );
  holder.current = controller;
  return () => {
    controller.dispose();
    if (holder.current === controller) holder.current = null;
  };
}

// A mounted caller must provide the reviewed server-context validation guard.
export function FinancialReauthenticationForm(props: Props) {
  const key = financialReauthenticationScopeKey(props);
  return key && props.guard?.isCurrent() ? (
    <FinancialReauthenticationRuntime key={key} {...props} />
  ) : (
    <FinancialReauthenticationView
      scope={props}
      state={{ status: "denied" }}
      ready={false}
    />
  );
}

function FinancialReauthenticationRuntime(props: Props) {
  const input = useRef<HTMLInputElement | null>(null);
  const [state, setState] = useState<FinancialReauthenticationState>({
    status: "idle",
  });
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [generation, setGeneration] = useState(0);
  // One password check and one action at a time, from submit to close.
  const running = useRef(false);
  // The action itself started: from then on nothing may close the dialog.
  const acting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  // The current submit; a closed or replaced one settles without effect.
  const run = useRef(0);
  // The action and guard of the latest commit: a password check may rerender
  // the caller (fresh context) before the action runs.
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const scope = useRef(props).current;
  const controller = useRef<ReturnType<
    typeof createFinancialReauthenticationController
  > | null>(null);
  const updateState = useCallback((next: FinancialReauthenticationState) => {
    if (input.current) input.current.value = "";
    setState(next);
  }, []);
  const passwordRef = useCallback((node: HTMLInputElement | null) => {
    if (input.current && input.current !== node) input.current.value = "";
    input.current = node;
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Closing recreates the disposed controller while keeping its modal owner mounted.
  useLayoutEffect(() => {
    const dispose = mountFinancialReauthenticationController(
      controller,
      scope,
      updateState,
      { guard: props.guard, request: props.request, now: props.now },
    );
    setState({ status: "idle" });
    setReady(true);
    return () => {
      if (input.current) input.current.value = "";
      // A password check on the replaced controller can never finish.
      if (!acting.current) abandon();
      dispose();
    };
  }, [scope, updateState, props.guard, props.request, props.now, generation]);
  function abandon() {
    run.current++;
    running.current = false;
    setBusy(false);
  }
  function close() {
    // A password check still pending is abandoned: its controller is gone.
    abandon();
    if (input.current) input.current.value = "";
    // Drops any unspent proof: the next action asks for the password again.
    controller.current?.dispose();
    controller.current = null;
    setReady(false);
    setState({ status: "idle" });
    setGeneration((value) => value + 1);
    setOpen(false);
  }
  function changeOpen(next: boolean) {
    if (!next) {
      // Escape or Cancelar never interrupt an action already sent.
      if (!acting.current) close();
      return;
    }
    if (props.beforeOpen && !props.beforeOpen()) return;
    setOpen(true);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const active = controller.current;
    if (!active || running.current || active.getState().status === "loading")
      return;
    running.current = true;
    setBusy(true);
    const token = ++run.current;
    let done = false;
    void submitFinancialPassword(active, input.current)
      .then(async () => {
        // Closed while the password was checked: nothing else to do.
        if (run.current !== token || controller.current !== active) return;
        const verified = active.getState().status === "verified";
        // A failed password stays in the dialog with its message.
        if (!verified) return;
        done = true;
        // Verified for a context that changed meanwhile: drop the proof.
        if (!latest.current.guard?.isCurrent()) return;
        acting.current = true;
        setLocked(true);
        await latest.current.onVerified(() => active.consumeProof());
      })
      .catch(() => {
        // The caller reports its own failure on the page.
      })
      .finally(() => {
        if (run.current !== token) return;
        acting.current = false;
        setLocked(false);
        running.current = false;
        setBusy(false);
        // The proof is spent or void: the caller's result is on the page.
        if (done) close();
      });
  }
  const { disabled } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Only a change to disabled closes the dialog.
  useEffect(() => {
    // What the dialog restates no longer holds (e.g. the account changed).
    if (disabled && open && !acting.current) close();
  }, [disabled]);
  const failed = failedStatuses.includes(state.status);
  useEffect(() => {
    // After a refused password, the field is where to try again.
    if (open && !busy && failed) input.current?.focus();
  }, [open, busy, failed]);
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={
          props.triggerClassName ? (
            <button
              type="button"
              className={props.triggerClassName}
              disabled={!ready || props.disabled || busy || props.busy}
            />
          ) : (
            <AdminButton
              type="button"
              tone="primary"
              className="w-fit"
              disabled={!ready || props.disabled || busy || props.busy}
            />
          )
        }
      >
        {(busy || props.busy) && props.busyLabel
          ? props.busyLabel
          : props.label}
      </DialogTrigger>
      <AdminDialogContent>
        <FinancialReauthenticationView
          scope={props}
          state={state}
          ready={ready}
          busy={busy}
          locked={locked}
          dialog
          label={props.label}
          summary={props.summary}
          now={props.now?.()}
          passwordRef={passwordRef}
          onSubmit={submit}
          onCancel={() => changeOpen(false)}
        />
      </AdminDialogContent>
    </Dialog>
  );
}

const failedStatuses: readonly FinancialReauthenticationState["status"][] = [
  "error",
  "invalid_password",
  "password_too_long",
  "denied",
  "session_expired",
  "rate_limited",
];
const messages: Record<
  Exclude<FinancialReauthenticationState["status"], "verified" | "idle">,
  string
> = {
  loading: "Confirmando sua senha…",
  denied:
    "Acesso financeiro restrito. Esta confirmação exige o administrador autorizado deste casamento.",
  unavailable:
    "Confirmação de senha indisponível. Nenhuma confirmação foi concluída.",
  error:
    "Não foi possível confirmar a senha. Confira os dados e tente novamente.",
  invalid_password: "Senha incorreta. Tente novamente.",
  password_too_long: `A senha pode ter no máximo ${PASSWORD_VERIFY_MAX_LENGTH} caracteres.`,
  expired:
    "Esta confirmação não está mais válida. Confirme sua senha novamente.",
  consumed:
    "Confirmação utilizada. Uma nova confirmação exige sua senha novamente.",
  session_expired:
    "Sua sessão expirou. Entre novamente para confirmar sua senha.",
  rate_limited: "Muitas tentativas. Aguarde antes de confirmar novamente.",
};
export function FinancialReauthenticationView({
  scope,
  state,
  ready,
  now = Date.now(),
  onSubmit,
  onCancel,
  passwordRef,
  dialog,
  label,
  summary,
  busy = false,
  locked = false,
}: {
  scope: FinancialReauthenticationScope;
  state: FinancialReauthenticationState;
  ready: boolean;
  now?: number;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
  onCancel?: () => void;
  passwordRef?: Ref<HTMLInputElement>;
  dialog?: boolean;
  /** The dialog's submit: the action the password confirms. */
  label?: string;
  summary?: ReactNode;
  /** The password check or the confirmed action is in flight. */
  busy?: boolean;
  /** The confirmed action runs: the dialog can no longer be cancelled. */
  locked?: boolean;
}) {
  const id = useId();
  const allowed = financialReauthenticationScopeKey(scope) !== null;
  const expiry =
    state.status === "verified"
      ? financialReauthenticationResponseSchema.shape.expiresAt.safeParse(
          state.expiresAt,
        )
      : null;
  const current = !allowed
    ? { status: "denied" as const }
    : state.status === "verified" &&
        (!expiry?.success ||
          !Number.isSafeInteger(now) ||
          Date.parse(expiry.data) <= now)
      ? { status: "expired" as const }
      : state;
  const restricted =
    current.status === "denied" || current.status === "session_expired";
  const loading = busy || current.status === "loading";
  const disabled = !ready || !onSubmit || loading;
  // The password is only the way to the action: a verified one runs it at
  // once, so only failures (and, inline, progress) are news.
  const quiet =
    current.status === "idle" ||
    current.status === "verified" ||
    (dialog && (current.status === "loading" || current.status === "consumed"));
  const failed = failedStatuses.includes(current.status);
  const status = !quiet && (
    <p
      id={`${id}-status`}
      role={failed ? "alert" : "status"}
      className={
        failed && dialog
          ? "m-0 text-sm font-semibold text-admin-danger-text"
          : "m-0 text-admin-text-secondary"
      }
    >
      {messages[current.status as keyof typeof messages]}
    </p>
  );
  const cancel = onCancel && (
    <AdminButton
      type="button"
      tone="secondary"
      disabled={locked}
      onClick={onCancel}
    >
      Cancelar
    </AdminButton>
  );
  return (
    <section
      aria-labelledby={dialog ? undefined : `${id}-title`}
      className={
        dialog
          ? "grid gap-4"
          : "grid gap-4 rounded-xl border border-admin-border bg-admin-surface p-6 sm:p-8"
      }
    >
      {dialog ? (
        <DialogTitle>{label ?? "Confirme sua senha"}</DialogTitle>
      ) : (
        <h2
          id={`${id}-title`}
          className="m-0 font-admin-display text-2xl text-admin-text"
        >
          Confirme sua senha
        </h2>
      )}
      {!restricted &&
        (dialog ? (
          summary && (
            <DialogDescription
              id={`${id}-hint`}
              render={<div />}
              className="grid gap-2 text-sm leading-[1.5] text-admin-text"
            >
              {summary}
            </DialogDescription>
          )
        ) : (
          <>
            <p className="m-0 text-admin-text-secondary">
              {scope.action === "CONFIGURE_RECEIVING"
                ? "Confirmação para configurar o recebimento."
                : "Confirmação para solicitar um saque."}
            </p>
            <p
              id={`${id}-hint`}
              className="m-0 text-sm text-admin-text-secondary"
            >
              Esta confirmação não altera o responsável financeiro nem movimenta
              valores.
            </p>
          </>
        ))}
      {/* In the dialog a password error sits under its field. */}
      {(!dialog || restricted) && status}
      {restricted && cancel}
      {!restricted && (
        <form
          method="post"
          action={`/api/v1/sites/${encodeURIComponent(scope.siteId)}/financial-reauthentication`}
          onSubmit={onSubmit}
          className="grid gap-4"
        >
          <div className="grid gap-2">
            <label
              htmlFor={`${id}-password`}
              className="text-sm font-semibold text-admin-text"
            >
              Senha atual
            </label>
            <PasswordInput
              ref={passwordRef}
              id={`${id}-password`}
              name="password"
              autoComplete="current-password"
              required
              disabled={disabled}
              aria-invalid={
                current.status === "invalid_password" ||
                current.status === "password_too_long"
                  ? true
                  : undefined
              }
              aria-describedby={
                [!quiet && `${id}-status`, (!dialog || summary) && `${id}-hint`]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
          </div>
          {dialog && status}
          <div className="flex flex-wrap gap-3">
            <AdminButton
              tone="primary"
              type="submit"
              disabled={disabled}
              className="w-fit"
            >
              {loading ? "Confirmando…" : (label ?? "Confirmar senha")}
            </AdminButton>
            {cancel}
          </div>
        </form>
      )}
    </section>
  );
}

export function submitFinancialPassword(
  controller: { submit(password: string): Promise<void> },
  input: Pick<HTMLInputElement, "value"> | null,
): Promise<void> {
  const password = input?.value ?? "";
  if (input) input.value = "";
  return controller.submit(password);
}
