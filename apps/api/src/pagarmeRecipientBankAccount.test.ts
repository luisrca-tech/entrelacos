import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  PAGARME_API_BASE_URL,
  PagarmeRejectedError,
  PagarmeUnknownOutcomeError,
} from "./pagarmeHttpClient";
import {
  createPagarmeRecipientBankAccountClient,
  PagarmeBankAccountNotSentError,
} from "./pagarmeRecipientClient";

const secretKey = "sk_test_fixtureSecret0123456789";
const recipientId = "rp_fixtureRecipient01";

function fixture(name: string): string {
  return readFileSync(
    new URL(`./__fixtures__/pagarme/${name}.json`, import.meta.url),
    "utf8",
  );
}
function edited(
  name: string,
  change: (value: Record<string, unknown>) => void,
) {
  const value = JSON.parse(fixture(name));
  change(value);
  return JSON.stringify(value);
}
function respond(...bodies: Array<[number, string]>) {
  const queue = [...bodies];
  return vi.fn<typeof fetch>(async () => {
    const [status, body] = queue.shift() ?? [500, "{}"];
    return new Response(body, {
      status,
      headers: { "content-type": "application/json" },
    });
  });
}
function call(fetch: ReturnType<typeof respond>, index = 0) {
  const [url, init] = fetch.mock.calls[index] ?? [];
  return {
    url: String(url),
    method: init?.method,
    headers: new Headers(init?.headers),
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
}
const change = {
  bank: "260",
  branchNumber: "0001",
  accountNumber: "1234567890",
  accountCheckDigit: "1",
  type: "savings" as const,
};

describe("Pagar.me default bank account update", () => {
  it("reads the recipient, then sends the new account under its holder and parses the new default account", async () => {
    const fetch = respond(
      [200, fixture("recipient-active")],
      [200, fixture("recipient-bank-account-updated")],
    );
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });

    const updated = await client.updateDefaultBankAccount(
      recipientId,
      change,
      "recipient-bank-account:change-1",
    );

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(call(fetch, 0)).toMatchObject({
      url: `${PAGARME_API_BASE_URL}/recipients/${recipientId}`,
      method: "GET",
    });
    const patch = call(fetch, 1);
    expect(patch.url).toBe(
      `${PAGARME_API_BASE_URL}/recipients/${recipientId}/default-bank-account`,
    );
    expect(patch.method).toBe("PATCH");
    expect(patch.headers.get("idempotency-key")).toBe(
      "recipient-bank-account:change-1",
    );
    expect(patch.body).toEqual({
      bank_account: {
        holder_name: "MARIA DA SILVA",
        holder_type: "individual",
        holder_document: "12345678909",
        bank: "260",
        branch_number: "0001",
        account_number: "1234567890",
        account_check_digit: "1",
        type: "savings",
      },
      payment_mode: "bank_transfer",
    });
    expect(updated).toEqual({
      recipientId,
      bankAccount: {
        id: "ba_fixtureBankAcct02",
        holderDocument: "12345678909",
        maskedAccount: "Conta **** 8901",
      },
      bankAccountStatus: "active",
    });
  });

  it("sends a letter account check digit as 0, so every mask stays digits only", async () => {
    const fetch = respond(
      [200, fixture("recipient-active")],
      [200, fixture("recipient-bank-account-updated")],
    );
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    await client.updateDefaultBankAccount(
      recipientId,
      { ...change, accountCheckDigit: "x" },
      "recipient-bank-account:change-3",
    );
    expect(call(fetch, 1).body.bank_account.account_check_digit).toBe("0");
  });

  it("sends the branch check digit only when there is one", async () => {
    const fetch = respond(
      [200, fixture("recipient-active")],
      [200, fixture("recipient-bank-account-updated")],
    );
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    await client.updateDefaultBankAccount(
      recipientId,
      { ...change, branchCheckDigit: "7" },
      "recipient-bank-account:change-2",
    );
    expect(call(fetch, 1).body.bank_account.branch_check_digit).toBe("7");
  });

  it("takes the holder document from the recipient, never from the current bank account", async () => {
    const fetch = respond([
      200,
      edited("recipient-active", (value) => {
        (
          value.default_bank_account as Record<string, unknown>
        ).holder_document = "98765432100";
      }),
    ]);
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    await expect(
      client.updateDefaultBankAccount(recipientId, change, "key-1"),
    ).rejects.toBeInstanceOf(PagarmeBankAccountNotSentError);
    // A divergent holder is refused before anything is sent.
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("refuses a recipient without its own document before sending", async () => {
    const fetch = respond([
      200,
      edited("recipient-active", (value) => {
        delete value.document;
      }),
    ]);
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    await expect(
      client.updateDefaultBankAccount(recipientId, change, "key-1"),
    ).rejects.toBeInstanceOf(PagarmeBankAccountNotSentError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("says nothing was sent when the recipient read before the PATCH fails", async () => {
    const fetch = respond([502, fixture("error-500")]);
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    const failure = await client
      .updateDefaultBankAccount(recipientId, change, "key-1")
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(PagarmeBankAccountNotSentError);
    expect((failure as Error).cause).toBeInstanceOf(PagarmeUnknownOutcomeError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a 14-digit account", { accountNumber: "1".repeat(14) }],
    ["a 5-digit branch", { branchNumber: "12345" }],
    ["a two-digit bank", { bank: "26" }],
    ["an unknown type", { type: "payment" }],
  ])("refuses %s without calling Pagar.me", async (_label, override) => {
    const fetch = respond();
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    await expect(
      client.updateDefaultBankAccount(
        recipientId,
        { ...change, ...override } as typeof change,
        "key-1",
      ),
    ).rejects.toBeInstanceOf(PagarmeBankAccountNotSentError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses an answer for another holder or another recipient", async () => {
    for (const body of [
      edited("recipient-bank-account-updated", (value) => {
        (
          value.default_bank_account as Record<string, unknown>
        ).holder_document = "98765432100";
      }),
      edited("recipient-bank-account-updated", (value) => {
        value.id = "rp_otherRecipient99";
        value.gateway_recipients = [];
      }),
      edited("recipient-bank-account-updated", (value) => {
        value.default_bank_account = null;
      }),
    ]) {
      const fetch = respond([200, fixture("recipient-active")], [200, body]);
      const client = createPagarmeRecipientBankAccountClient({
        secretKey,
        fetch,
      });
      await expect(
        client.updateDefaultBankAccount(recipientId, change, "key-1"),
      ).rejects.toBeInstanceOf(TypeError);
    }
  });

  it("lets a provider refusal and an unknown outcome through unchanged", async () => {
    const refused = respond(
      [200, fixture("recipient-active")],
      [422, fixture("error-422-validation")],
    );
    await expect(
      createPagarmeRecipientBankAccountClient({
        secretKey,
        fetch: refused,
      }).updateDefaultBankAccount(recipientId, change, "key-1"),
    ).rejects.toBeInstanceOf(PagarmeRejectedError);
    const unknown = respond(
      [200, fixture("recipient-active")],
      [502, fixture("error-500")],
    );
    await expect(
      createPagarmeRecipientBankAccountClient({
        secretKey,
        fetch: unknown,
      }).updateDefaultBankAccount(recipientId, change, "key-1"),
    ).rejects.toBeInstanceOf(PagarmeUnknownOutcomeError);
  });
});

describe("Pagar.me recipient profile read", () => {
  it("reads the default bank account and the registration data in one GET", async () => {
    const fetch = respond([
      200,
      edited("recipient-active", (value) => {
        value.register_information = {
          phone_numbers: [{ ddd: "21", number: "994647568", type: "mobile" }],
          address: { city: "Rio de Janeiro", state: "RJ" },
        };
      }),
    ]);
    const client = createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    });
    const profile = await client.readRecipientProfile(recipientId);
    expect(fetch).toHaveBeenCalledOnce();
    expect(call(fetch).method).toBe("GET");
    expect(profile.recipient.bankAccount?.id).toBe("ba_fixtureBankAcct01");
    expect(profile.bankAccount).toEqual({
      bank: "341",
      branchNumber: "1234",
      branchCheckDigit: "6",
      accountNumber: "12345",
      accountCheckDigit: "6",
      type: "checking",
      holderName: "MARIA DA SILVA",
    });
    expect(profile.person).toEqual({
      name: "MARIA DA SILVA",
      document: "12345678909",
      email: "maria@example.test",
      phone: "21994647568",
      city: "Rio de Janeiro",
      state: "RJ",
    });
  });

  it("keeps what it can read when the registration data is partial", async () => {
    const fetch = respond([
      200,
      edited("recipient-active", (value) => {
        delete value.email;
        (value.default_bank_account as Record<string, unknown>).type = "other";
      }),
    ]);
    const profile = await createPagarmeRecipientBankAccountClient({
      secretKey,
      fetch,
    }).readRecipientProfile(recipientId);
    expect(profile.person).toMatchObject({
      email: null,
      phone: null,
      city: null,
      state: null,
    });
    expect(profile.bankAccount?.type).toBeNull();
  });
});
