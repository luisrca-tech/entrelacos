import type { WithdrawalIntent } from "@entrelacos/contracts";

// Stub: the copy is implemented in the next commit.
export function formatDispatchDate(_date: string): string {
  return "";
}
export const withdrawalDispatchCopy = {
  beforeConfirm: (_requestedAt: number) => "",
};
export function withdrawalDispatchLine(
  _withdrawal: Pick<WithdrawalIntent, "state" | "createdAt">,
  _now: number,
): string | null {
  return null;
}
