import type { WithdrawalFailureReason } from "@entrelacos/contracts";
import { SupportLink } from "./SupportLink";

/** Status label of a withdrawal the destination bank refused. */
export const bankRefusedLabel = "Recusado pelo banco";

const summaries: Record<WithdrawalFailureReason, string> = {
  DESTINATION_ACCOUNT_INVALID:
    "O banco recusou a transferência porque a agência ou a conta de destino está incorreta. O valor voltou para o saldo disponível.",
  BANK_REJECTED:
    "O banco recusou a transferência. O valor voltou para o saldo disponível.",
};

/** What happened to a refused withdrawal; the bank's own text never shows. */
export function withdrawalFailureSummary(
  reason: WithdrawalFailureReason,
): string {
  return summaries[reason];
}

const supportLink =
  "font-semibold text-admin-accent-hover underline underline-offset-4";

/**
 * The next step after a bank refusal. Bank details cannot be changed in the
 * panel yet, so a wrong account is corrected through support.
 */
export function WithdrawalFailureAction({
  reason,
  className,
}: {
  reason: WithdrawalFailureReason;
  className?: string;
}) {
  return reason === "DESTINATION_ACCOUNT_INVALID" ? (
    <p className={className}>
      Confira os dados bancários e{" "}
      <SupportLink className={supportLink}>
        peça a correção ao suporte
      </SupportLink>
      .
    </p>
  ) : (
    <p className={className}>
      Para saber o motivo,{" "}
      <SupportLink className={supportLink}>fale com o suporte</SupportLink>.
    </p>
  );
}
