// @vitest-environment jsdom
import type { SiteAccess, WithdrawalIntent } from "@entrelacos/contracts";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "../lib/apiClient";
import { WithdrawalHistoryView } from "./WithdrawalHistoryView";

const access: SiteAccess = {
  siteId: "wedding-a",
  userId: "admin-a",
  membershipId: "member-a",
  membershipRole: "SITE_ADMIN",
  capabilities: {
    manageInvitations: true,
    manageMessages: true,
    manageCatalog: true,
    manageTeam: true,
    readFinance: true,
    configureReceiving: true,
    requestWithdrawal: true,
  },
};
// Requested Friday 04/12 09:00 in São Paulo: late Monday 07/12 10:00.
const withdrawal: WithdrawalIntent = {
  id: "withdrawal-late",
  siteId: "wedding-a",
  amountCents: 10000,
  feeCents: 367,
  netCents: 9633,
  currency: "BRL",
  destinationVersion: 1,
  state: "PROCESSING",
  createdAt: "2026-12-04T12:00:00.000Z",
  updatedAt: "2026-12-04T12:00:00.000Z",
  mode: "live",
};

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
});

async function renderLate(
  onReportNotReceived: (id: string) => Promise<unknown>,
  onRefresh?: () => void,
) {
  await act(async () =>
    root.render(
      createElement(WithdrawalHistoryView, {
        siteId: "wedding-a",
        access,
        result: { status: "ready", withdrawals: [withdrawal] },
        now: () => Date.parse("2026-12-07T13:00:00Z"),
        onReportNotReceived: onReportNotReceived as never,
        onRefresh,
      }),
    ),
  );
}

function notReceived() {
  const button = [...container.querySelectorAll("button")].find(
    (entry) => entry.textContent === "Não recebi",
  );
  if (!button) throw new Error("Expected the 'Não recebi' button");
  return button;
}

it("tells the team once and then shows the stored report date", async () => {
  const report = vi.fn().mockResolvedValue({
    reportedAt: "2026-12-07T13:05:00.000Z",
    transferReference: "544417786",
  });
  await renderLate(report);
  const details = container.querySelector("details");
  await act(async () => notReceived().click());
  expect(report).toHaveBeenCalledExactlyOnceWith("withdrawal-late");
  // The click never toggles the record open.
  expect(details?.open).toBe(false);
  const text = container.textContent ?? "";
  expect(text).toContain("Avisamos nossa equipe em 07/12.");
  expect(text).toContain("Falar no WhatsApp");
  expect(text).not.toContain("Não recebi");
});

it("keeps the action and says so when the report fails", async () => {
  const report = vi.fn().mockRejectedValue(new Error("offline"));
  await renderLate(report);
  await act(async () => notReceived().click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Não foi possível avisar agora. Tente de novo.",
  );
  expect(notReceived().disabled).toBe(false);
});

it.each([
  [404, "WITHDRAWAL_NOT_FOUND"],
  [409, "WITHDRAWAL_NOT_PROCESSING"],
] as const)(
  "reloads the history when the server answers %i %s instead of asking to retry",
  async (status, code) => {
    const refresh = vi.fn();
    await renderLate(
      vi.fn().mockRejectedValue(new ApiError(status, code)),
      refresh,
    );
    await act(async () => notReceived().click());
    expect(refresh).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  },
);

it("does not reload in a loop when only the browser clock thinks it is late", async () => {
  const refresh = vi.fn();
  await renderLate(
    vi.fn().mockRejectedValue(new ApiError(409, "WITHDRAWAL_NOT_LATE")),
    refresh,
  );
  await act(async () => notReceived().click());
  expect(refresh).not.toHaveBeenCalled();
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
});
