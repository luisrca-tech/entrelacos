export interface WithdrawalOnDemandRefreshOptions {
  /** In-flight withdrawals of the site (PROCESSING or UNKNOWN at Pagar.me). */
  listInFlight(
    siteId: string,
  ): Promise<{ operationId: string; requestId: string }[]>;
  /**
   * One provider read per withdrawal per window, shared by every API
   * instance (a persisted counter). False inside the window.
   */
  consume(operationId: string): Promise<boolean>;
  /** Reads the withdrawal at Pagar.me now and records what it says. */
  reconcile(siteId: string, requestId: string): Promise<unknown>;
  /** Longest wait for the provider before answering from the database. */
  timeoutMs: number;
}

/**
 * The history's page load and "Atualizar" ask Pagar.me right away for the
 * site's in-flight withdrawals, at most once per withdrawal per window,
 * instead of waiting for the next worker poll. It never fails the request:
 * a limited, slow or failed read just leaves the stored state, which the
 * history then answers. A read still running after the timeout finishes in
 * the background and is recorded like a worker poll.
 */
export function createWithdrawalOnDemandRefresh(
  options: WithdrawalOnDemandRefreshOptions,
) {
  return {
    async refresh(
      siteId: string,
    ): Promise<{ checked: number; limited: number }> {
      let inFlight: { operationId: string; requestId: string }[];
      try {
        inFlight = await options.listInFlight(siteId);
      } catch {
        return { checked: 0, limited: 0 };
      }
      let checked = 0;
      let limited = 0;
      const reads: Promise<unknown>[] = [];
      for (const withdrawal of inFlight) {
        let allowed = false;
        try {
          allowed = await options.consume(withdrawal.operationId);
        } catch {
          allowed = false;
        }
        if (!allowed) {
          limited++;
          continue;
        }
        checked++;
        reads.push(
          Promise.resolve()
            .then(() => options.reconcile(siteId, withdrawal.requestId))
            .catch(() => undefined),
        );
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.all(reads),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, options.timeoutMs);
        }),
      ]);
      clearTimeout(timer);
      return { checked, limited };
    },
  };
}
