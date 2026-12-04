import {
  isWithdrawalLate,
  WITHDRAWAL_DISPATCH_CUTOFF_HOUR,
  type WithdrawalIntent,
  withdrawalDispatchDate,
} from "@entrelacos/contracts";
import { saoPauloToday } from "./cardRelease";

// Couple-facing pt-BR copy for when a withdrawal is expected to leave for the
// bank. Informational only: the status shown still comes from the provider.
const weekday = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  timeZone: "America/Sao_Paulo",
});
const dayMonth = new Intl.DateTimeFormat("pt-BR", {
  day: "2-digit",
  month: "2-digit",
  timeZone: "America/Sao_Paulo",
});

/** A São Paulo civil date (`YYYY-MM-DD`) as "sexta, 04/12". */
export function formatDispatchDate(date: string): string {
  // Noon UTC is the same civil date in São Paulo (UTC-03:00).
  const instant = new Date(`${date}T12:00:00.000Z`);
  return `${weekday.format(instant).replace(/-feira$/, "")}, ${dayMonth.format(instant)}`;
}

const forecast = (date: string) =>
  `Previsão de envio: ${formatDispatchDate(date)}`;

/** "sexta, 04/12" for a request instant, or null when it is unreadable. */
export function dispatchForecastLabel(requestedAt: string): string | null {
  try {
    return formatDispatchDate(withdrawalDispatchDate(requestedAt));
  } catch {
    return null;
  }
}

export const withdrawalDispatchCopy = {
  beforeConfirm: (requestedAt: number) =>
    `Saques pedidos até as ${WITHDRAWAL_DISPATCH_CUTOFF_HOUR}h (horário de Brasília) em dias úteis são enviados no mesmo dia. Depois disso, no próximo dia útil. ${forecast(withdrawalDispatchDate(new Date(requestedAt)))}.`,
  // Past the forecast day with no new status: never promise another date.
  sentToBank: "Enviado ao banco. A confirmação pode levar até 1 dia útil.",
  // Past the late threshold: the status stays the provider's, the couple may
  // tell the team the money has not arrived.
  late: "O banco pode já ter creditado; a confirmação às vezes atrasa.",
  notReceived: "Não recebi",
  reported: (day: string) => `Avisamos nossa equipe em ${day}.`,
  whatsApp: "Falar no WhatsApp",
  reportFailed: "Não foi possível avisar agora. Tente de novo.",
};

/**
 * The history line for a withdrawal still processing: its forecast, or a
 * neutral text once the São Paulo date at `now` is past it. Null otherwise.
 */
export function withdrawalDispatchLine(
  withdrawal: Pick<WithdrawalIntent, "state" | "createdAt">,
  now: number,
): string | null {
  if (withdrawal.state !== "PROCESSING") return null;
  try {
    const date = withdrawalDispatchDate(withdrawal.createdAt);
    return saoPauloToday(new Date(now)) > date
      ? withdrawalDispatchCopy.sentToBank
      : forecast(date);
  } catch {
    return null;
  }
}

/** What the history says under a withdrawal still processing. */
export type WithdrawalDispatchNotice =
  | { kind: "text"; text: string }
  | { kind: "late" }
  /** `reportedOn` is the São Paulo "DD/MM" of the stored report. */
  | { kind: "reported"; reportedOn: string };

/**
 * The forecast line within the deadline, then the late line once the shared
 * threshold passes, then the date the team was told. Null once the provider
 * no longer reports the withdrawal as processing.
 */
export function withdrawalDispatchNotice(
  withdrawal: Pick<
    WithdrawalIntent,
    "state" | "createdAt" | "notReceivedReport"
  >,
  now: number,
): WithdrawalDispatchNotice | null {
  if (withdrawal.state !== "PROCESSING") return null;
  if (withdrawal.notReceivedReport)
    return {
      kind: "reported",
      reportedOn: dayMonth.format(
        new Date(withdrawal.notReceivedReport.reportedAt),
      ),
    };
  try {
    if (isWithdrawalLate(withdrawal.createdAt, now)) return { kind: "late" };
  } catch {
    return null;
  }
  const text = withdrawalDispatchLine(withdrawal, now);
  return text ? { kind: "text", text } : null;
}
