import { describe, expect, it, vi } from "vitest";
import {
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import {
  PagarmeBankAccountNotSentError,
  type PagarmeRecipientProfile,
} from "./pagarmeRecipientClient";
import {
  createReceivingBankAccountChangeService,
  type ProviderDefaultBankAccount,
  ReceivingBankAccountChangeError,
  type ReceivingBankAccountChangeRepository,
  type ReceivingBankAccountState,
} from "./receivingBankAccountChange";

const actor = { userId: "holder-one", siteId: "site-one", sessionId: "s-1" };
const input = {
  bank: "260",
  branchNumber: "0001",
  accountNumber: "1234567890",
  accountCheckDigit: "1",
  type: "savings" as const,
};
const newAccount: ProviderDefaultBankAccount = {
  id: "ba_fixtureBankAcct02",
  maskedAccount: "Conta **** 8901",
  bankCode: "260",
  accountLastDigits: "90",
};
/** Pagar.me's account details for each fixture bank account id. */
const accountDetails: Record<
  string,
  NonNullable<PagarmeRecipientProfile["bankAccount"]>
> = {
  ba_fixtureBankAcct01: {
    bank: "341",
    branchNumber: "1234",
    branchCheckDigit: null,
    accountNumber: "12345",
    accountCheckDigit: "1",
    type: "checking" as const,
    holderName: "FIXTURE HOLDER",
  },
  ba_fixtureBankAcct02: {
    bank: "260",
    branchNumber: "0001",
    branchCheckDigit: null,
    accountNumber: "1234567890",
    accountCheckDigit: "1",
    type: "savings" as const,
    holderName: "FIXTURE HOLDER",
  },
};
const person = {
  name: "FIXTURE HOLDER",
  document: "12345678909",
  email: "holder@example.test",
  phone: "21994647568",
  city: "Rio de Janeiro",
  state: "RJ",
};
function state(
  overrides: Partial<ReceivingBankAccountState> = {},
): ReceivingBankAccountState {
  return {
    siteId: "site-one",
    accountId: "account-one",
    environment: "sandbox",
    recipientReference: "rp_fixtureRecipient01",
    operatorUserId: "holder-one",
    holderUserId: "holder-one",
    holderName: "Fixture Holder",
    destination: {
      id: "destination-1",
      version: 1,
      bankReference: "ba_fixtureBankAcct01",
      maskedDescriptor: "Conta **** 3456",
      bankState: "VERIFIED",
      paidOut: false,
    },
    changeBlock: null,
    ...overrides,
  };
}
/** An in-memory repository with the lock/record semantics of the real one. */
function repository(initial = state()) {
  let current = initial;
  const attempts: Array<{
    outcome: string;
    bankCode: string;
    accountLastDigits: string;
  }> = [];
  const records: Array<{
    source: "HOLDER_REQUEST" | "PROVIDER_RECONCILE";
    actorUserId: string | null;
    previous: number | null;
    next: number;
  }> = [];
  const record = (
    provider: ProviderDefaultBankAccount,
    actorUserId: string | null,
    source: "HOLDER_REQUEST" | "PROVIDER_RECONCILE",
  ) => {
    const previous = current.destination;
    const version = (previous?.version ?? 0) + 1;
    current = {
      ...current,
      destination: {
        id: `destination-${version}`,
        version,
        bankReference: provider.id,
        maskedDescriptor: provider.maskedAccount,
        bankState: "PENDING",
        paidOut: false,
      },
    };
    records.push({
      source,
      actorUserId,
      previous: previous?.version ?? null,
      next: version,
    });
  };
  const port: ReceivingBankAccountChangeRepository = {
    read: vi.fn(async () => current),
    changeInLock: vi.fn(async (_siteId, actorUserId, dispatch) => {
      if (
        current.operatorUserId !== actorUserId ||
        current.holderUserId !== actorUserId
      )
        throw new ReceivingBankAccountChangeError(403, "RECIPIENT_REQUIRED");
      if (current.changeBlock)
        throw new ReceivingBankAccountChangeError(
          409,
          "BANK_ACCOUNT_CHANGE_BLOCKED",
        );
      const provider = await dispatch(current);
      record(provider, actorUserId, "HOLDER_REQUEST");
      return current;
    }),
    converge: vi.fn(async (_siteId, provider, attribution) => {
      if (current.destination?.bankReference === provider.id)
        return { changed: false, state: current };
      record(
        provider,
        attribution?.actorUserId ?? null,
        attribution ? "HOLDER_REQUEST" : "PROVIDER_RECONCILE",
      );
      return { changed: true, state: current };
    }),
    recordAttempt: vi.fn(async (attempt) => {
      attempts.push({
        outcome: attempt.outcome,
        bankCode: attempt.bankCode,
        accountLastDigits: attempt.accountLastDigits,
      });
    }),
  };
  return { port, records, attempts, current: () => current };
}

function service(
  repo: ReturnType<typeof repository>,
  recipients: {
    updateDefaultBankAccount?: ReturnType<typeof vi.fn>;
    getRecipient?: ReturnType<typeof vi.fn>;
  } = {},
) {
  const refreshVerification = vi.fn(async () => {});
  const observe = vi.fn();
  const updateDefaultBankAccount =
    recipients.updateDefaultBankAccount ??
    vi.fn(async () => ({
      recipientId: "rp_fixtureRecipient01",
      bankAccount: { ...newAccount, holderDocument: "12345678909" },
      bankAccountStatus: "active",
    }));
  const getRecipient =
    recipients.getRecipient ??
    vi.fn(async () => ({
      id: "rp_fixtureRecipient01",
      code: "account-one",
      status: "active",
      document: "12345678909",
      kyc: { status: null, statusReason: null },
      bankAccount: {
        id: "ba_fixtureBankAcct01",
        holderDocument: "12345678909",
        maskedAccount: "Conta **** 3456",
      },
    }));
  const readRecipientProfile = vi.fn(
    async (id: string): Promise<PagarmeRecipientProfile> => {
      const recipient = await getRecipient(id);
      return {
        recipient,
        bankAccount: accountDetails[recipient.bankAccount?.id] ?? null,
        person,
      };
    },
  );
  const value = createReceivingBankAccountChangeService({
    mode: "sandbox",
    repository: repo.port,
    recipients: { updateDefaultBankAccount, readRecipientProfile },
    refreshVerification,
    generateId: () => "change-1",
    observe,
  });
  return {
    value,
    refreshVerification,
    observe,
    updateDefaultBankAccount,
    getRecipient,
  };
}

const movedRecipient = {
  id: "rp_fixtureRecipient01",
  code: "account-one",
  status: "active",
  document: "12345678909",
  kyc: { status: null, statusReason: null },
  bankAccount: { ...newAccount, holderDocument: "12345678909" },
};

describe("receiving bank account change", () => {
  it("sends the change under the lock, records the next destination version and refreshes the verification", async () => {
    const repo = repository();
    const { value, updateDefaultBankAccount, refreshVerification } = service(
      repo,
      { getRecipient: vi.fn(async () => movedRecipient) },
    );

    const result = await value.change(actor, input);

    expect(updateDefaultBankAccount).toHaveBeenCalledExactlyOnceWith(
      "rp_fixtureRecipient01",
      input,
      "recipient-bank-account:account-one:change-1",
    );
    expect(repo.records).toEqual([
      {
        source: "HOLDER_REQUEST",
        actorUserId: "holder-one",
        previous: 1,
        next: 2,
      },
    ]);
    expect(refreshVerification).toHaveBeenCalledWith("site-one");
    expect(result).toEqual({
      outcome: "CHANGED",
      bankAccount: {
        siteId: "site-one",
        mode: "sandbox",
        maskedAccount: "Conta **** 8901",
        destinationVersion: 2,
        bankState: "PENDING",
        isHolder: true,
        holderName: "Fixture Holder",
        changeBlock: null,
        // Masked by the API: the number never leaves it.
        account: {
          bankCode: "260",
          branch: "0001",
          maskedNumber: "•••• 90-1",
          type: "savings",
          holderName: "FIXTURE HOLDER",
        },
        recipient: {
          name: "FIXTURE HOLDER",
          maskedDocument: "***.456.789-**",
          email: "holder@example.test",
          maskedPhone: "(21) *****-7568",
          city: "Rio de Janeiro",
          state: "RJ",
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain("1234567890");
    expect(JSON.stringify(result)).not.toContain("12345678909");
    expect(repo.attempts).toEqual([]);
  });

  it("refuses anyone but the receiving holder without calling Pagar.me", async () => {
    const repo = repository(state({ holderUserId: "someone-else" }));
    const { value, updateDefaultBankAccount } = service(repo);
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 403,
      code: "RECIPIENT_REQUIRED",
    });
    expect(updateDefaultBankAccount).not.toHaveBeenCalled();
  });

  it("blocks the change while a withdrawal is in flight", async () => {
    const repo = repository(state({ changeBlock: "WITHDRAWAL_IN_FLIGHT" }));
    const { value, updateDefaultBankAccount } = service(repo);
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 409,
      code: "BANK_ACCOUNT_CHANGE_BLOCKED",
    });
    expect(updateDefaultBankAccount).not.toHaveBeenCalled();
    expect(repo.records).toEqual([]);
  });

  it("refuses a change before any recipient exists", async () => {
    const repo = repository();
    repo.port.read = vi.fn(async () => null);
    repo.port.changeInLock = vi.fn(async () => {
      throw new ReceivingBankAccountChangeError(
        409,
        "RECEIVING_ACCOUNT_REQUIRED",
      );
    });
    const { value } = service(repo);
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 409,
      code: "RECEIVING_ACCOUNT_REQUIRED",
    });
    await expect(value.read(actor)).rejects.toMatchObject({
      code: "RECEIVING_ACCOUNT_REQUIRED",
    });
  });

  it.each([400, 412, 422])(
    "maps a %i refusal to a correctable rejection, without the typed values",
    async (status) => {
      const repo = repository();
      const { value, getRecipient } = service(repo, {
        updateDefaultBankAccount: vi.fn(async () => {
          throw new PagarmeRejectedError(
            status,
            "validation_error",
            "Conta [número] inválida",
            [{ field: "bank_account.account_number", messages: ["inválido"] }],
          );
        }),
      });
      const error = await value.change(actor, input).catch((cause) => cause);
      expect(error).toBeInstanceOf(ReceivingBankAccountChangeError);
      expect(error).toMatchObject({
        status: 422,
        code: "BANK_ACCOUNT_CHANGE_REJECTED",
        rejection: {
          message: "Conta [número] inválida",
          fields: [
            { field: "bank_account.account_number", messages: ["inválido"] },
          ],
        },
      });
      expect(JSON.stringify(error.rejection)).not.toContain("1234567890");
      expect(repo.records).toEqual([]);
      // A definitive refusal changed nothing: no reconciliation is needed.
      expect(getRecipient).not.toHaveBeenCalled();
    },
  );

  it.each([401, 403, 404])(
    "maps a %i refusal to a platform error",
    async (status) => {
      const repo = repository();
      const { value, observe } = service(repo, {
        updateDefaultBankAccount: vi.fn(async () => {
          throw new PagarmeRejectedError(status, null, null);
        }),
      });
      await expect(value.change(actor, input)).rejects.toMatchObject({
        status: 502,
        code: "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
      });
      expect(repo.records).toEqual([]);
      expect(observe).toHaveBeenCalledWith(
        expect.objectContaining({
          level: "error",
          event: "receiving.bank_account_change.failed",
          result: "platform_error",
          status,
        }),
      );
    },
  );

  it.each([
    ["a timeout", new PagarmeUnknownOutcomeError("timeout")],
    ["a 5xx", new PagarmeUnknownOutcomeError("server", 503)],
    ["a 429", new PagarmeRejectedError(429, null, null)],
    ["an unreadable answer", new TypeError("invalid")],
  ])(
    "after %s, converges from a recipient read that shows the new account",
    async (_label, failure) => {
      const repo = repository();
      const { value, getRecipient, refreshVerification } = service(repo, {
        updateDefaultBankAccount: vi.fn(async () => {
          throw failure;
        }),
        getRecipient: vi.fn(async () => ({
          id: "rp_fixtureRecipient01",
          code: "account-one",
          status: "active",
          document: "12345678909",
          kyc: { status: null, statusReason: null },
          bankAccount: { ...newAccount, holderDocument: "12345678909" },
        })),
      });

      const result = await value.change(actor, input);

      expect(getRecipient).toHaveBeenCalledWith("rp_fixtureRecipient01");
      // The account Pagar.me holds carries the typed account's mask: the
      // holder's own change, attributed to her.
      expect(repo.records).toEqual([
        {
          source: "HOLDER_REQUEST",
          actorUserId: "holder-one",
          previous: 1,
          next: 2,
        },
      ]);
      expect(refreshVerification).toHaveBeenCalledWith("site-one");
      expect(result).toMatchObject({
        outcome: "CHANGED",
        bankAccount: { maskedAccount: "Conta **** 8901" },
      });
    },
  );

  it("answers CONFIRMING when the recipient read still shows the old account", async () => {
    const repo = repository();
    const { value } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeUnknownOutcomeError("timeout");
      }),
    });
    await expect(value.change(actor, input)).resolves.toEqual({
      outcome: "CONFIRMING",
    });
    expect(repo.records).toEqual([]);
  });

  it("answers CONFIRMING when the recipient cannot be read either", async () => {
    const repo = repository();
    const { value } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeUnknownOutcomeError("network");
      }),
      getRecipient: vi.fn(async () => {
        throw new PagarmeUnknownOutcomeError("network");
      }),
    });
    await expect(value.change(actor, input)).resolves.toEqual({
      outcome: "CONFIRMING",
    });
    expect(repo.records).toEqual([]);
  });

  it("converges after Pagar.me accepted the change but the local write failed", async () => {
    const repo = repository();
    const lockAndFail = repo.port.changeInLock;
    repo.port.changeInLock = vi.fn(async (siteId, userId, dispatch) =>
      lockAndFail(siteId, userId, async (locked) => {
        await dispatch(locked);
        throw new Error("commit failed");
      }),
    );
    const { value } = service(repo, {
      getRecipient: vi.fn(async () => ({
        id: "rp_fixtureRecipient01",
        code: "account-one",
        status: "active",
        document: "12345678909",
        kyc: { status: null, statusReason: null },
        bankAccount: { ...newAccount, holderDocument: "12345678909" },
      })),
    });
    await expect(value.change(actor, input)).resolves.toMatchObject({
      outcome: "CHANGED",
    });
    expect(repo.records).toEqual([
      {
        source: "HOLDER_REQUEST",
        actorUserId: "holder-one",
        previous: 1,
        next: 2,
      },
    ]);
  });

  it("refuses, as unchanged, a change the client never sent", async () => {
    const repo = repository();
    const { value, getRecipient } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeBankAccountNotSentError(
          new PagarmeUnknownOutcomeError("timeout"),
        );
      }),
    });
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 503,
      code: "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
    });
    expect(getRecipient).not.toHaveBeenCalled();
    expect(repo.attempts).toEqual([
      expect.objectContaining({ outcome: "UNAVAILABLE" }),
    ]);
  });

  it("names a platform refusal of the recipient read before the PATCH", async () => {
    const repo = repository();
    const { value } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeBankAccountNotSentError(
          new PagarmeRejectedError(404, null, null),
        );
      }),
    });
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 502,
      code: "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
    });
  });

  it("sends support a recipient the client refused before the PATCH", async () => {
    const repo = repository();
    const { value } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => {
        // e.g. the current account sits under another document.
        throw new PagarmeBankAccountNotSentError(new TypeError("invalid"));
      }),
    });
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 502,
      code: "BANK_ACCOUNT_CHANGE_PLATFORM_ERROR",
    });
    expect(repo.attempts).toEqual([
      expect.objectContaining({ outcome: "PLATFORM_ERROR" }),
    ]);
  });

  it("does not attribute to the holder an account of another bank with the same last digits", async () => {
    const repo = repository();
    const { value } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeUnknownOutcomeError("timeout");
      }),
      getRecipient: vi.fn(async () => movedRecipient),
    });
    // Not the account the holder sent: recorded, but not reported as theirs.
    await expect(
      value.change(actor, { ...input, bank: "336" }),
    ).resolves.toEqual({ outcome: "CONFIRMING" });
    expect(repo.records).toEqual([
      expect.objectContaining({
        source: "PROVIDER_RECONCILE",
        actorUserId: null,
      }),
    ]);
  });

  it("confirms by reading again when the local write refuses after Pagar.me accepted", async () => {
    const repo = repository();
    const lock = repo.port.changeInLock;
    repo.port.changeInLock = vi.fn(async (siteId, userId, dispatch) =>
      lock(siteId, userId, async (locked) => {
        await dispatch(locked);
        throw new ReceivingBankAccountChangeError(
          503,
          "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
        );
      }),
    );
    const { value } = service(repo, {
      getRecipient: vi.fn(async () => movedRecipient),
    });
    await expect(value.change(actor, input)).resolves.toMatchObject({
      outcome: "CHANGED",
    });
  });

  it("stores a letter check digit in a destination mask the withdrawals accept", async () => {
    const repo = repository();
    const lettered = { ...newAccount, maskedAccount: "Conta **** 678X" };
    const { value } = service(repo, {
      updateDefaultBankAccount: vi.fn(async () => ({
        recipientId: "rp_fixtureRecipient01",
        bankAccount: { ...lettered, holderDocument: "12345678909" },
        bankAccountStatus: "active",
      })),
    });
    await expect(value.change(actor, input)).resolves.toMatchObject({
      outcome: "CHANGED",
      bankAccount: { maskedAccount: "Conta **** 6780" },
    });
  });

  it("does not treat a failure before Pagar.me was called as an uncertain change", async () => {
    const repo = repository();
    repo.port.changeInLock = vi.fn(async () => {
      throw new Error("database unavailable");
    });
    const { value, getRecipient } = service(repo);
    await expect(value.change(actor, input)).rejects.toMatchObject({
      status: 503,
      code: "BANK_ACCOUNT_CHANGE_UNAVAILABLE",
    });
    expect(getRecipient).not.toHaveBeenCalled();
  });

  it("reads the masked account and converges an account changed outside the panel", async () => {
    const repo = repository();
    const { value, refreshVerification } = service(repo, {
      getRecipient: vi.fn(async () => ({
        id: "rp_fixtureRecipient01",
        code: "account-one",
        status: "active",
        document: "12345678909",
        kyc: { status: null, statusReason: null },
        bankAccount: {
          id: "ba_dashboardChange03",
          holderDocument: "12345678909",
          maskedAccount: "Conta **** 7777",
        },
      })),
    });
    await expect(value.read(actor)).resolves.toMatchObject({
      siteId: "site-one",
      mode: "sandbox",
      maskedAccount: "Conta **** 7777",
      destinationVersion: 2,
      bankState: "PENDING",
      isHolder: true,
      changeBlock: null,
    });
    expect(repo.records).toEqual([
      {
        source: "PROVIDER_RECONCILE",
        actorUserId: null,
        previous: 1,
        next: 2,
      },
    ]);
    expect(refreshVerification).toHaveBeenCalledWith("site-one");
  });

  it("never adopts an account under another holder", async () => {
    const repo = repository();
    const { value, observe } = service(repo, {
      getRecipient: vi.fn(async () => ({
        id: "rp_fixtureRecipient01",
        code: "account-one",
        status: "active",
        document: "12345678909",
        kyc: { status: null, statusReason: null },
        bankAccount: {
          id: "ba_thirdParty04",
          holderDocument: "98765432100",
          maskedAccount: "Conta **** 1111",
        },
      })),
    });
    await expect(value.read(actor)).resolves.toMatchObject({
      maskedAccount: "Conta **** 3456",
      destinationVersion: 1,
      // Not the destination's account: hidden. The registration still shows.
      account: null,
      recipient: { maskedDocument: "***.456.789-**" },
    });
    expect(repo.records).toEqual([]);
    expect(observe).toHaveBeenCalledWith(
      expect.objectContaining({
        level: "error",
        event: "receiving.bank_account_change.holder_mismatch",
      }),
    );
  });

  it("still answers the stored account when Pagar.me cannot be read", async () => {
    const repo = repository();
    const { value } = service(repo, {
      getRecipient: vi.fn(async () => {
        throw new PagarmeUnknownOutcomeError("timeout");
      }),
    });
    await expect(value.read(actor)).resolves.toMatchObject({
      maskedAccount: "Conta **** 3456",
      isHolder: true,
    });
  });

  it("reports the block and the holder to the panel", async () => {
    const repo = repository(
      state({
        changeBlock: "WITHDRAWAL_IN_FLIGHT",
        holderUserId: "holder-one",
      }),
    );
    const { value } = service(repo);
    await expect(
      value.read({ ...actor, userId: "admin-two" }),
    ).resolves.toMatchObject({
      isHolder: false,
      changeBlock: "WITHDRAWAL_IN_FLIGHT",
    });
  });

  it("does not wait for a failed verification refresh", async () => {
    const repo = repository();
    const { value, refreshVerification } = service(repo);
    refreshVerification.mockRejectedValueOnce(new Error("observe failed"));
    await expect(value.change(actor, input)).resolves.toMatchObject({
      outcome: "CHANGED",
    });
  });

  it("audits each refused attempt with the bank code and the last 2 digits only", async () => {
    const blocked = repository(state({ changeBlock: "WITHDRAWAL_IN_FLIGHT" }));
    await service(blocked)
      .value.change(actor, input)
      .catch(() => {});
    const denied = repository(state({ holderUserId: "someone-else" }));
    await service(denied)
      .value.change(actor, input)
      .catch(() => {});
    const rejected = repository();
    await service(rejected, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeRejectedError(422, null, null);
      }),
    })
      .value.change(actor, input)
      .catch(() => {});
    const confirming = repository();
    await service(confirming, {
      updateDefaultBankAccount: vi.fn(async () => {
        throw new PagarmeUnknownOutcomeError("timeout");
      }),
    }).value.change(actor, input);
    for (const [repo, outcome] of [
      [blocked, "BLOCKED"],
      [denied, "DENIED"],
      [rejected, "REJECTED"],
      [confirming, "CONFIRMING"],
    ] as const)
      expect(repo.attempts).toEqual([
        { outcome, bankCode: "260", accountLastDigits: "90" },
      ]);
  });

  it("masks the account, CPF and phone it reads from Pagar.me", async () => {
    const repo = repository();
    const view = await service(repo).value.read(actor);
    expect(view.account).toEqual({
      bankCode: "341",
      branch: "1234",
      maskedNumber: "•••• 45-1",
      type: "checking",
      holderName: "FIXTURE HOLDER",
    });
    expect(view.recipient?.maskedDocument).toBe("***.456.789-**");
    expect(view.recipient?.maskedPhone).toBe("(21) *****-7568");
    expect(view.holderName).toBe("Fixture Holder");
  });
});

describe("payout destination for the withdrawal confirmation", () => {
  it("gives the holder the full current account and asks for confirmation before its first payout", async () => {
    const { value } = service(repository());
    expect(await value.readPayoutDestination(actor)).toEqual({
      siteId: "site-one",
      mode: "sandbox",
      destinationVersion: 1,
      confirmationRequired: true,
      account: {
        bankCode: "341",
        branchNumber: "1234",
        branchCheckDigit: null,
        accountNumber: "12345",
        accountCheckDigit: "1",
        type: "checking",
        holderName: "FIXTURE HOLDER",
      },
    });
  });

  it("asks nothing and reads nothing from Pagar.me once this version was paid out", async () => {
    const repo = repository(
      state({
        destination: {
          ...(state().destination as NonNullable<
            ReceivingBankAccountState["destination"]
          >),
          paidOut: true,
        },
      }),
    );
    const { value, getRecipient } = service(repo);
    expect(await value.readPayoutDestination(actor)).toMatchObject({
      confirmationRequired: false,
      account: null,
    });
    expect(getRecipient).not.toHaveBeenCalled();
  });

  it("refuses anyone but the receiving holder before reading Pagar.me", async () => {
    const { value, getRecipient } = service(
      repository(state({ holderUserId: "someone-else" })),
    );
    await expect(value.readPayoutDestination(actor)).rejects.toMatchObject({
      status: 403,
      code: "RECIPIENT_REQUIRED",
    });
    expect(getRecipient).not.toHaveBeenCalled();
  });

  it.each([
    ["Pagar.me holds another account", vi.fn(async () => movedRecipient)],
    [
      "Pagar.me cannot be read",
      vi.fn(async () => {
        throw new Error("timeout");
      }),
    ],
  ])(
    "shows no account when %s, still asking for confirmation",
    async (_case, getRecipient) => {
      const { value } = service(repository(), { getRecipient });
      expect(await value.readPayoutDestination(actor)).toMatchObject({
        destinationVersion: 1,
        confirmationRequired: true,
        account: null,
      });
    },
  );

  it("needs a current destination", async () => {
    const { value } = service(repository(state({ destination: null })));
    await expect(value.readPayoutDestination(actor)).rejects.toMatchObject({
      status: 409,
      code: "RECEIVING_ACCOUNT_REQUIRED",
    });
  });
});
