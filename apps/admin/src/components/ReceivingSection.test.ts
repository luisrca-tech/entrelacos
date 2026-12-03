import type { ReceivingReadiness, SiteAccess } from "@entrelacos/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest } from "../lib/apiClient";
import { loadGiftsReadiness } from "./giftsReadiness";
import { panelActorOwner } from "./panelActor";
import {
  ReceivingSection,
  ReceivingSectionView,
  readReceivingSection,
} from "./ReceivingSection";
import type { ReceivingPage } from "./receivingNavigation";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
    activeOptions: _activeOptions,
    ...props
  }: {
    to: string;
    params: { siteId: string; page?: string };
    children: React.ReactNode;
    activeOptions?: { exact: boolean };
  }) =>
    createElement(
      "a",
      {
        ...props,
        href: to
          .replace("$siteId", encodeURIComponent(params.siteId))
          .replace("$page", params.page ?? ""),
      },
      children,
    ),
}));

vi.mock("./ReceivingAccountSetup", () => ({
  ReceivingAccountSetup: ({
    sessionEpoch,
    section,
  }: {
    sessionEpoch: number | null;
    section?: string;
  }) =>
    createElement("div", {
      "data-setup-epoch": sessionEpoch,
      "data-setup-section": section,
    }),
}));

vi.mock("../lib/apiClient", async (original) => ({
  ...(await original<typeof import("../lib/apiClient")>()),
  apiRequest: vi.fn(),
}));
vi.mock("./giftsReadiness", () => ({ loadGiftsReadiness: vi.fn() }));
vi.mock("../features/receiving/ReceivingStatusCard", () => ({
  ReceivingStatusCard: ({
    access,
    action,
  }: {
    access: SiteAccess | null;
    action?: React.ReactNode;
  }) => createElement("div", { "data-receiving-access": !!access }, action),
}));
vi.mock("./FinanceSection", () => ({
  FinanceSection: ({
    access,
    sessionEpoch,
  }: {
    access: SiteAccess | null;
    sessionEpoch: number | null;
  }) =>
    createElement("div", {
      "data-finance-access": !!access,
      "data-finance-epoch": sessionEpoch,
    }),
}));
const access: SiteAccess = {
  siteId: "wedding-1",
  userId: "admin-1",
  membershipId: "membership-1",
  membershipRole: "SITE_ADMIN",
  capabilities: {
    manageInvitations: true,
    manageMessages: true,
    manageCatalog: true,
    manageTeam: true,
    readFinance: true,
    configureReceiving: true,
    requestWithdrawal: false,
  },
};
const readiness: ReceivingReadiness = {
  siteId: "wedding-1",
  state: "NOT_CONFIGURED",
  reason: "PROVIDER_DISABLED",
  observedAt: null,
  destinationVersion: null,
  catalogEligible: false,
  mode: "disabled",
};
const ready: ReceivingReadiness = {
  siteId: "wedding-1",
  state: "READY",
  reason: null,
  observedAt: "2026-10-12T17:00:00.000Z",
  destinationVersion: 1,
  catalogEligible: true,
  mode: "sandbox",
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-12T18:00:00.000Z"));
});
afterEach(() => {
  panelActorOwner.invalidate(false);
  vi.resetAllMocks();
  vi.useRealTimers();
});
async function verify() {
  vi.mocked(apiRequest).mockResolvedValueOnce({
    user: {
      id: "admin-1",
      name: "Admin",
      email: "admin@example.test",
      role: "SITE_ADMIN",
    },
    session: { id: "session-1", expiresAt: "2026-10-19T00:00:00.000Z" },
    siteId: "wedding-1",
    memberships: [access],
  });
  await panelActorOwner.load();
  return panelActorOwner.getSnapshot().sessionEpoch as number;
}
describe("receiving asynchronous session ownership", () => {
  it("does not start readiness while authority is unknown", async () => {
    await readReceivingSection("wedding-1", null, vi.fn());
    expect(loadGiftsReadiness).not.toHaveBeenCalled();
  });
  it("discards readiness settling after the session is invalidated", async () => {
    const epoch = await verify();
    let resolve!: (value: ReceivingReadiness) => void;
    vi.mocked(loadGiftsReadiness).mockReturnValueOnce(
      new Promise((yes) => {
        resolve = yes;
      }),
    );
    const receive = vi.fn();
    const work = readReceivingSection("wedding-1", epoch, receive);
    panelActorOwner.invalidate(false);
    resolve(readiness);
    await work;
    expect(receive).not.toHaveBeenCalled();
  });
  it("discards a response from an unmounted effect", async () => {
    const epoch = await verify();
    let resolve!: (value: ReceivingReadiness) => void;
    let active = true;
    vi.mocked(loadGiftsReadiness).mockReturnValueOnce(
      new Promise((yes) => {
        resolve = yes;
      }),
    );
    const receive = vi.fn();
    const work = readReceivingSection(
      "wedding-1",
      epoch,
      receive,
      () => active,
    );
    active = false;
    resolve(readiness);
    await work;
    expect(receive).not.toHaveBeenCalled();
  });
  it("invalidates a current resource denial before exposing its result", async () => {
    const epoch = await verify();
    vi.mocked(loadGiftsReadiness).mockRejectedValueOnce(
      new ApiError(403, "ACCESS_DENIED"),
    );
    const receive = vi.fn();
    await readReceivingSection("wedding-1", epoch, receive);
    expect(panelActorOwner.getSnapshot().status).toBe("denied");
    expect(receive).not.toHaveBeenCalled();
  });
  it("publishes current readiness and keeps unavailable reads retryable", async () => {
    const epoch = await verify();
    const value = readiness;
    vi.mocked(loadGiftsReadiness).mockResolvedValueOnce(value);
    const receive = vi.fn();
    await readReceivingSection("wedding-1", epoch, receive);
    expect(receive).toHaveBeenCalledWith({
      siteId: "wedding-1",
      epoch,
      readiness: value,
      failed: false,
    });
    vi.mocked(loadGiftsReadiness).mockRejectedValueOnce(new Error("offline"));
    await readReceivingSection("wedding-1", epoch, receive);
    expect(receive).toHaveBeenLastCalledWith({
      siteId: "wedding-1",
      epoch,
      readiness: null,
      failed: true,
    });
  });
});
describe("receiving session boundary", () => {
  it("opens a dedicated guide without mounting finance or account mutations", () => {
    const html = renderToStaticMarkup(
      createElement(ReceivingSection, {
        siteId: "wedding-1",
        access,
        sessionEpoch: 9,
        guide: true,
      }),
    );
    expect(html).toContain("Do cadastro ao saque");
    expect(html).not.toContain("data-setup-epoch");
    expect(html).not.toContain("data-finance-access");
    expect(html).not.toContain("/login/auth");
    expect(loadGiftsReadiness).not.toHaveBeenCalled();
  });
  it("opens the guided setup on the overview until receiving is ready", () => {
    const html = render(9, access, "overview", readiness);
    expect(html).toContain('data-setup-section="overview"');
    expect(html).not.toContain('aria-label="Páginas de recebimentos"');
    expect(html).not.toContain("data-finance-access");
  });
  it("waits for readiness before choosing between the guided setup and the ready tabs", () => {
    for (const page of ["overview", "payments", "withdrawals"] as const) {
      const html = render(9, access, page, null);
      expect(html).toContain('role="status"');
      expect(html).toContain("Verificando os recebimentos");
      expect(html).not.toContain("data-setup-epoch");
      expect(html).not.toContain('aria-label="Páginas de recebimentos"');
      expect(html).not.toContain("data-finance-access");
      expect(html).not.toContain("data-receiving-access");
      expect(html).not.toContain("quando os recebimentos estiverem liberados");
    }
  });
  it("withholds OWNER financial surfaces until selected-site access is returned by the server", () => {
    const html = renderToStaticMarkup(
      createElement(ReceivingSectionView, {
        siteId: "wedding-1",
        access: null,
        sessionEpoch: 9,
        platformOwner: true,
        readiness: null,
        failed: false,
        onRetry: vi.fn(),
      }),
    );
    expect(html).toContain("Consultando o acesso de leitura");
    expect(html).not.toContain("data-finance-access");
  });
  it("lets the owner designate a holder without granting financial capabilities", () => {
    const ownerAccess = {
      ...access,
      membershipRole: "OWNER" as const,
      membershipId: null,
      capabilities: {
        ...access.capabilities,
        configureReceiving: false,
        readFinance: false,
      },
    };
    expect(render(9, ownerAccess, "activation")).toContain(
      'data-setup-epoch="9"',
    );
  });
  it("mounts onboarding only for a verified same-site configuring administrator", () => {
    expect(render(null, access, "activation")).not.toContain(
      "data-setup-epoch",
    );
    expect(render(9, access, "activation")).toContain('data-setup-epoch="9"');
    expect(
      render(9, { ...access, membershipRole: "SITE_ASSISTANT" }, "activation"),
    ).not.toContain("data-setup-epoch");
    expect(
      render(
        9,
        {
          ...access,
          capabilities: { ...access.capabilities, configureReceiving: false },
        },
        "activation",
      ),
    ).not.toContain("data-setup-epoch");
  });
  function render(
    sessionEpoch: number | null,
    candidate = access,
    page: ReceivingPage = "overview",
    current: ReceivingReadiness | null = null,
  ) {
    return renderToStaticMarkup(
      createElement(ReceivingSectionView, {
        siteId: "wedding-1",
        page,
        access: candidate,
        sessionEpoch,
        readiness: current,
        failed: false,
        onRetry: vi.fn(),
      }),
    );
  }
  it("withholds receiving and finance authority while the session is unverified", () => {
    expect(render(null)).toContain('data-receiving-access="false"');
    expect(render(null)).not.toContain("data-finance-access");
    expect(render(null)).not.toContain("data-setup-epoch");
  });
  it("passes current same-site access to the existing read views once ready", () => {
    const html = render(9, access, "overview", ready);
    expect(html).toContain('data-finance-epoch="9"');
    expect(html).toContain('data-finance-access="true"');
    expect(html).toContain('data-receiving-access="true"');
  });
  it("shows the ready tabs only when receiving is ready", () => {
    const html = render(9, access, "overview", ready);
    expect(html).not.toContain("data-setup-epoch");
    for (const page of ["payments", "withdrawals", "settings"])
      expect(html).toContain(`href="/sites/wedding-1/receiving/${page}"`);
    expect(html).toContain(">Configurações</a>");
    expect(html).not.toContain("Configuração concluída");
    expect(html).not.toContain("/receiving/account");
    expect(html).not.toContain("Chave Pix");
    expect(html).toContain('aria-current="page"');
    expect(render(9, access, "overview", readiness)).not.toContain(
      'aria-label="Páginas de recebimentos"',
    );
    expect(render(9, access, "activation", ready)).not.toContain(
      'aria-label="Páginas de recebimentos"',
    );
    expect(render(9, access, "activation")).not.toContain(
      "data-finance-access",
    );
    expect(render(9, access, "activation")).toContain(
      'data-setup-section="activation"',
    );
    const early = render(9, access, "payments", readiness);
    expect(early).not.toContain("data-setup-epoch");
    expect(early).not.toContain("data-finance-access");
    expect(early).toContain("quando os recebimentos estiverem liberados");
    expect(render(9, access, "payments", ready)).toContain(
      'data-finance-access="true"',
    );
  });
  it("groups the bank account, fees and holder under the settings tab", () => {
    const html = render(9, access, "settings", ready);
    expect(html).toContain('aria-label="Páginas de recebimentos"');
    expect(html).toContain('id="bank-account"');
    for (const page of ["fees", "holder"])
      expect(html).toContain(`href="/sites/wedding-1/receiving/${page}"`);
    // The registration data is read-only next to the bank account now.
    expect(html).not.toContain('href="/sites/wedding-1/receiving/details"');
    expect(html).toContain("Taxas");
    expect(html).toContain("Titular");
    expect(html).not.toContain("data-finance-access");
    expect(html).not.toContain("data-receiving-access");
  });
  it("keeps the change link away from read-only owners", () => {
    const owner: SiteAccess = {
      ...access,
      membershipRole: "OWNER",
      membershipId: null,
      capabilities: {
        ...access.capabilities,
        configureReceiving: false,
        requestWithdrawal: false,
      },
    };
    const html = render(9, owner, "overview", ready);
    expect(html).toContain('data-finance-access="true"');
    expect(html).not.toContain(">Alterar</a>");
  });
  it("denies a different-site membership", () => {
    const html = render(9, { ...access, siteId: "other" });
    expect(html).toContain('data-receiving-access="false"');
    expect(html).not.toContain("data-setup-epoch");
  });
});
