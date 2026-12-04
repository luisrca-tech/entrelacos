import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminSession: vi.fn(),
  resolveSiteAccess: vi.fn(),
  AdminSessionRequiredError: class extends Error {},
}));
vi.mock("./authHttp", () => ({
  requireAdminSession: mocks.requireAdminSession,
  AdminSessionRequiredError: mocks.AdminSessionRequiredError,
}));
vi.mock("./siteAccess", () => ({ resolveSiteAccess: mocks.resolveSiteAccess }));

import { FinancialReauthenticationError } from "./financialReauthentication";
import { ReceivingBankAccountChangeError } from "./receivingBankAccountChange";
import { createReceivingSetupHttpRouter } from "./receivingSetupHttp";

const origin = "http://localhost:3000";
const access = {
  siteId: "site-one",
  userId: "holder-one",
  membershipRole: "SITE_ADMIN",
  membershipId: "membership-one",
  capabilities: { configureReceiving: true, readFinance: true },
};
const FRESH = `fr1.${"a".repeat(80)}.${"b".repeat(43)}`;
const view = {
  siteId: "site-one",
  mode: "sandbox",
  maskedAccount: "Conta **** 8901",
  destinationVersion: 2,
  bankState: "PENDING",
  isHolder: true,
  holderName: "Fixture Holder",
  changeBlock: null,
  account: null,
  recipient: null,
};
const bankAccount = {
  bank: "336",
  branchNumber: "0001",
  accountNumber: "1234567890",
  accountCheckDigit: "1",
  type: "savings",
};
const body = {
  bankAccount,
  reauthenticationToken: FRESH,
  confirmSameHolderDocument: true,
};

function fixture() {
  const read = vi.fn(async () => view);
  const change = vi.fn(
    async (): Promise<unknown> => ({ outcome: "CHANGED", bankAccount: view }),
  );
  const readProof = vi.fn((actor: object, _action: string, token: string) => {
    if (token !== FRESH)
      throw new FinancialReauthenticationError(403, "RECENT_AUTH_REQUIRED");
    return { ...actor, proofKind: "PASSWORD_REAUTHENTICATION" };
  });
  const router = createReceivingSetupHttpRouter({
    auth: {} as never,
    db: {} as never,
    adminOrigin: origin,
    receivingBankAccount: { read, change } as never,
    financialReauthentication: { readProof } as never,
  });
  return { router, read, change, readProof };
}
function request(payload?: unknown, suppliedOrigin = origin) {
  return new Request(
    "http://localhost:8080/v1/sites/site-one/receiving/bank-account",
    {
      method: payload === undefined ? "GET" : "POST",
      headers: { origin: suppliedOrigin, "content-type": "application/json" },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    },
  );
}
const actor = {
  userId: "holder-one",
  siteId: "site-one",
  sessionId: "session-one",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdminSession.mockResolvedValue({
    user: { id: "holder-one", role: "SITE_ADMIN" },
    session: { id: "session-one" },
  });
  mocks.resolveSiteAccess.mockResolvedValue(access);
});

describe("receiving bank account HTTP boundary", () => {
  it("reads the masked account for the receiving team", async () => {
    const v = fixture();
    const response = await v.router.request(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ bankAccount: view });
    expect(v.read).toHaveBeenCalledWith(actor);
  });

  it("denies the read to members without receiving configuration", async () => {
    mocks.resolveSiteAccess.mockResolvedValue({
      ...access,
      membershipRole: "SITE_ASSISTANT",
      capabilities: { configureReceiving: false },
    });
    const v = fixture();
    expect((await v.router.request(request())).status).toBe(403);
    expect(v.read).not.toHaveBeenCalled();
  });

  it("refuses an untrusted origin", async () => {
    const v = fixture();
    expect(
      (await v.router.request(request(body, "https://evil.example"))).status,
    ).toBe(403);
    expect(v.change).not.toHaveBeenCalled();
  });

  it("changes the account with a fresh CONFIGURE_RECEIVING proof", async () => {
    const v = fixture();
    const response = await v.router.request(request(body));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      outcome: "CHANGED",
      bankAccount: view,
    });
    expect(v.readProof).toHaveBeenCalledWith(
      actor,
      "CONFIGURE_RECEIVING",
      FRESH,
    );
    expect(v.change).toHaveBeenCalledExactlyOnceWith(actor, bankAccount);
  });

  it("answers 202 while the change is being confirmed", async () => {
    const v = fixture();
    v.change.mockResolvedValueOnce({ outcome: "CONFIRMING" });
    const response = await v.router.request(request(body));
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ outcome: "CONFIRMING" });
  });

  it.each([
    ["without a proof", { ...body, reauthenticationToken: undefined }, 400],
    [
      "with a holder name",
      { ...body, bankAccount: { ...bankAccount, holderName: "X" } },
      400,
    ],
    [
      "without the same-document confirmation",
      { ...body, confirmSameHolderDocument: false },
      400,
    ],
    [
      "with a stale proof",
      {
        ...body,
        reauthenticationToken: `fr1.${"c".repeat(80)}.${"d".repeat(43)}`,
      },
      403,
    ],
  ])("refuses a change %s", async (_label, payload, status) => {
    const v = fixture();
    expect((await v.router.request(request(payload))).status).toBe(status);
    expect(v.change).not.toHaveBeenCalled();
  });

  it("keeps the platform owner out of the holder's change", async () => {
    mocks.requireAdminSession.mockResolvedValue({
      user: { id: "owner-one", role: "OWNER" },
      session: { id: "session-owner" },
    });
    mocks.resolveSiteAccess.mockResolvedValue({
      ...access,
      userId: "owner-one",
      membershipRole: "OWNER",
      membershipId: null,
    });
    const v = fixture();
    const response = await v.router.request(request(body));
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "MEMBERSHIP_DENIED" });
    expect(v.change).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ReceivingBankAccountChangeError(409, "BANK_ACCOUNT_CHANGE_BLOCKED"),
      409,
    ],
    [new ReceivingBankAccountChangeError(403, "RECIPIENT_REQUIRED"), 403],
    [
      new ReceivingBankAccountChangeError(
        502,
        "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
      ),
      502,
    ],
    [
      new ReceivingBankAccountChangeError(409, "RECEIVING_ACCOUNT_REQUIRED"),
      409,
    ],
    [
      new ReceivingBankAccountChangeError(
        503,
        "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
      ),
      503,
    ],
  ])("maps %s to a coded problem", async (error, status) => {
    const v = fixture();
    v.change.mockRejectedValueOnce(error);
    const response = await v.router.request(request(body));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: error.code, status });
  });

  it("returns Pagar.me's correctable reason with a refusal", async () => {
    const v = fixture();
    const rejection = {
      message: "Conta [número] inválida",
      fields: [
        { field: "bank_account.account_number", messages: ["inválido"] },
      ],
    };
    v.change.mockRejectedValueOnce(
      new ReceivingBankAccountChangeError(
        422,
        "BANK_ACCOUNT_CHANGE_REJECTED",
        rejection,
      ),
    );
    const response = await v.router.request(request(body));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: "BANK_ACCOUNT_CHANGE_REJECTED",
      provider: rejection,
    });
  });

  it("answers 503 when the feature is not configured", async () => {
    const router = createReceivingSetupHttpRouter({
      auth: {} as never,
      db: {} as never,
      adminOrigin: origin,
    });
    expect((await router.request(request())).status).toBe(503);
  });

  it("names the bank inputs a bank rule refuses", async () => {
    const v = fixture();
    const response = await v.router.request(
      request({
        ...body,
        bankAccount: {
          bank: "001",
          branchNumber: "1584",
          branchCheckDigit: "9",
          accountNumber: "00210169",
          accountCheckDigit: "7",
          type: "checking",
        },
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      fields: [
        { field: "bankAccount.accountCheckDigit", code: "ACCOUNT_CHECK_DIGIT" },
      ],
    });
    expect(v.change).not.toHaveBeenCalled();
  });

  it("needs the holder's confirmation for a Nubank digit it cannot confirm", async () => {
    const v = fixture();
    const nubank = {
      ...body,
      bankAccount: {
        bank: "260",
        branchNumber: "0001",
        accountNumber: "5216125",
        accountCheckDigit: "1",
        type: "checking",
      },
    };
    const refused = await v.router.request(request(nubank));
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      fields: [
        {
          field: "bankAccount.accountCheckDigit",
          code: "ACCOUNT_CHECK_DIGIT_UNCONFIRMED",
        },
      ],
    });
    const confirmed = await v.router.request(
      request({ ...nubank, confirmBankCheckDigit: true }),
    );
    expect(confirmed.status).toBe(200);
    expect(v.change).toHaveBeenCalledOnce();
  });
});
