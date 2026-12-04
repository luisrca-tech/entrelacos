import { receivingNominationResponseSchema } from "@entrelacos/contracts";
import { showSandboxNotice } from "@entrelacos/ui";
import {
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FinancialReauthenticationForm } from "./FinancialReauthenticationForm";
import type { FinancialReauthenticationGuard } from "./financialReauthenticationClient";
import {
  createReceivingNominationController,
  type ReceivingNominationScope,
  type ReceivingNominationState,
  receivingNominationScopeKey,
} from "./receivingNominationClient";

type Props = ReceivingNominationScope & {
  guard?: FinancialReauthenticationGuard;
  request?: (
    path: string,
    options: { method: string; body: unknown },
  ) => Promise<unknown>;
  now?: () => number;
  initialUncertainty?: boolean;
  onStateChange?: (state: ReceivingNominationState) => void;
};

export function mountReceivingNominationController(
  holder: {
    current: ReturnType<typeof createReceivingNominationController> | null;
  },
  scope: ReceivingNominationScope,
  onState: (state: ReceivingNominationState) => void,
  options?: Parameters<typeof createReceivingNominationController>[2],
) {
  holder.current?.dispose();
  const controller = createReceivingNominationController(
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

// The guarded setup caller retains the server request and policy across retries.
export function ReceivingNominationForm(props: Props) {
  const key = receivingNominationScopeKey(props);
  return key && props.guard?.isCurrent() ? (
    <ReceivingNominationRuntime key={key} {...props} />
  ) : (
    <ReceivingNominationView
      scope={props}
      state={{ status: "denied", uncertain: false }}
    />
  );
}
function ReceivingNominationRuntime(props: Props) {
  const scope = useRef(props).current;
  const [state, setState] = useState<ReceivingNominationState>({
    status: "idle",
    uncertain: props.initialUncertainty ?? false,
  });
  const [ready, setReady] = useState(false);
  const controller = useRef<ReturnType<
    typeof createReceivingNominationController
  > | null>(null);
  useLayoutEffect(() => {
    const cleanup = mountReceivingNominationController(
      controller,
      scope,
      (next) => {
        setState(next);
        scope.onStateChange?.(next);
      },
      {
        guard: props.guard,
        request: props.request,
        initialUncertainty: scope.initialUncertainty,
      },
    );
    setState({ status: "idle", uncertain: scope.initialUncertainty ?? false });
    setReady(true);
    return cleanup;
  }, [scope, props.guard, props.request]);
  return (
    <ReceivingNominationView
      scope={scope}
      state={state}
      renderAction={(label) => (
        <FinancialReauthenticationForm
          siteId={scope.siteId}
          access={scope.access}
          sessionEpoch={scope.sessionEpoch}
          action="CONFIGURE_RECEIVING"
          guard={props.guard}
          request={props.request}
          now={props.now}
          label={label}
          disabled={!ready || state.status === "loading"}
          summary={
            <p className="m-0">
              Você se indica como recebedor deste casamento.
            </p>
          }
          // The click in the password dialog is the self-indication.
          onVerified={(consumeProof) =>
            controller.current?.submit(true, {
              scope: { ...scope, action: "CONFIGURE_RECEIVING" },
              consumeProof,
            })
          }
        />
      )}
    />
  );
}
const messages: Record<
  Exclude<ReceivingNominationState["status"], "idle" | "pending">,
  string
> = {
  loading: "Registrando sua indicação…",
  unknown:
    "Não foi possível verificar o resultado. Confirme sua senha e verifique esta mesma indicação.",
  unavailable:
    "Indicação indisponível no momento. Aguarde antes de verificar novamente.",
  denied: "Indicação restrita ao administrador autorizado deste casamento.",
  session_expired:
    "Sua sessão expirou. Entre novamente antes de verificar a indicação.",
  reauthentication_required:
    "Confirme sua senha novamente antes de verificar a indicação.",
};
export function ReceivingNominationView({
  scope,
  state,
  renderAction,
}: {
  scope: ReceivingNominationScope;
  state: ReceivingNominationState;
  /** The one action, named for a first nomination or for a check of one. */
  renderAction?: (label: string) => ReactNode;
}) {
  const id = useId();
  const pending =
    state.status === "pending"
      ? receivingNominationResponseSchema.safeParse({
          nomination: state.nomination,
        })
      : null;
  const current = !receivingNominationScopeKey(scope)
    ? { status: "denied" as const, uncertain: false }
    : state.status === "pending" &&
        (!pending?.success ||
          pending.data.nomination.siteId !== scope.siteId ||
          pending.data.nomination.requestId !== scope.requestId)
      ? { status: "unknown" as const, uncertain: true }
      : state;
  const restricted = ["pending", "denied", "session_expired"].includes(
    current.status,
  );
  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-4 rounded-xl border border-admin-border bg-admin-surface p-6 sm:p-8"
    >
      <h2
        id={`${id}-title`}
        className="m-0 font-admin-display text-2xl text-admin-text"
      >
        Indicação de recebedor
      </h2>
      <p className="m-0 text-admin-text-secondary">
        Indique a si mesmo como recebedor deste casamento. A verificação do
        provedor ainda será necessária.
      </p>
      {current.status !== "idle" && (
        <p
          role={
            ["denied", "session_expired", "unknown"].includes(current.status)
              ? "alert"
              : "status"
          }
          className="m-0 text-admin-text-secondary"
        >
          {current.status === "pending" ? (
            <>
              Indicação registrada. Verificação do provedor pendente. Ainda não
              confirma a liberação para receber valores.
              {pending?.success &&
                showSandboxNotice(pending.data.nomination.mode) &&
                " Ambiente de teste."}
            </>
          ) : (
            messages[current.status]
          )}
        </p>
      )}
      {current.uncertain && current.status !== "unknown" && (
        <p role="alert" className="m-0 text-admin-text-secondary">
          Não foi possível verificar o resultado anterior. A mesma indicação
          será verificada após nova confirmação de senha.
        </p>
      )}
      {!restricted &&
        renderAction?.(
          current.uncertain
            ? "Verificar esta indicação"
            : "Confirmar minha indicação",
        )}
    </section>
  );
}
