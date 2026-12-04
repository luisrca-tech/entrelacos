import { readFileSync } from "node:fs";
import {
  PAGARME_WITHDRAWAL_FEE_CENTS,
  receivingSetupAccountSchema,
} from "@entrelacos/contracts";
import { describe, expect, it, vi } from "vitest";
import {
  PAGARME_API_BASE_URL,
  PagarmeRejectedError,
} from "./pagarmeHttpClient";
import {
  createPagarmeRecipientClient,
  mapPagarmeRecipientStatus,
  PAGARME_BANK_RESPONSE_MAX_LENGTH,
  type PagarmeRecipientInput,
  pagarmeWithdrawalTransferCents,
  readPagarmeProviderText,
} from "./pagarmeRecipientClient";

const secretKey = "sk_test_fixtureSecret0123456789";

function fixture(name: string): string {
  return readFileSync(
    new URL(`./__fixtures__/pagarme/${name}.json`, import.meta.url),
    "utf8",
  );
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

const input: PagarmeRecipientInput = {
  name: "MARIA DA SILVA",
  email: "maria@example.test",
  cpf: "12345678909",
  mobilePhone: "21994647568",
  birthDate: "1990-04-12",
  monthlyIncomeCents: 500000,
  professionalOccupation: "Professora",
  address: {
    street: "Av. General Justo",
    streetNumber: "375",
    complement: "Bloco A",
    neighborhood: "Centro",
    city: "Rio de Janeiro",
    state: "RJ",
    zipCode: "20021130",
    referencePoint: "Ao lado da banca",
  },
  bankAccount: {
    bank: "341",
    branchNumber: "1234",
    branchCheckDigit: "6",
    accountNumber: "12345",
    accountCheckDigit: "6",
    holderName: "MARIA SILVA",
    type: "checking",
  },
};

describe("Pagar.me recipient client", () => {
  it("creates an individual recipient with the couple's own bank account and manual transfers, without an anticipation block", async () => {
    const fetch = respond(
      [200, fixture("recipient-created")],
      [200, fixture("recipient-active")],
    );
    const client = createPagarmeRecipientClient({ secretKey, fetch });
    const recipient = await client.createRecipient(
      "receiving-account-1",
      input,
    );
    const request = call(fetch);
    expect(request.url).toBe(`${PAGARME_API_BASE_URL}/recipients`);
    expect(request.method).toBe("POST");
    expect(request.headers.get("idempotency-key")).toBe(
      "recipient:receiving-account-1",
    );
    expect(request.body).toEqual({
      code: "receiving-account-1",
      register_information: {
        type: "individual",
        name: "MARIA DA SILVA",
        email: "maria@example.test",
        document: "12345678909",
        birthdate: "12/04/1990",
        monthly_income: 500000,
        professional_occupation: "Professora",
        phone_numbers: [{ ddd: "21", number: "994647568", type: "mobile" }],
        address: {
          street: "Av. General Justo",
          street_number: "375",
          complementary: "Bloco A",
          neighborhood: "Centro",
          city: "Rio de Janeiro",
          state: "RJ",
          zip_code: "20021130",
          reference_point: "Ao lado da banca",
        },
      },
      default_bank_account: {
        holder_name: "MARIA SILVA",
        holder_type: "individual",
        holder_document: "12345678909",
        bank: "341",
        branch_number: "1234",
        branch_check_digit: "6",
        account_number: "12345",
        account_check_digit: "6",
        type: "checking",
      },
      transfer_settings: {
        transfer_enabled: false,
        transfer_interval: "Daily",
        transfer_day: 0,
      },
    });
    expect(request.body).not.toHaveProperty("automatic_anticipation_settings");
    expect(recipient).toEqual({
      id: "rp_fixtureRecipient01",
      code: "receiving-account-1",
      status: "registration",
      kyc: { status: null, statusReason: null },
      document: "12345678909",
      bankAccount: {
        id: "ba_fixtureBankAcct01",
        holderDocument: "12345678909",
        maskedAccount: "Conta **** 3456",
      },
      // The create answer still shows Pagar.me's defaults: only the PATCH
      // that follows sets the D+1 anticipation.
      automaticAnticipation: {
        enabled: false,
        type: "full",
        delay: 365,
        volumePercentage: 0,
      },
      anticipationApplied: true,
    });
  });

  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])(
    "sends a fallback complementary when the complement is %s, because Pagar.me rejects its absence",
    async (_label, complement) => {
      const fetch = respond([200, fixture("recipient-created")]);
      const { complement: _complement, ...address } = input.address;
      await createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
        "receiving-account-1",
        {
          ...input,
          address:
            complement === undefined ? address : { ...address, complement },
        },
      );
      expect(call(fetch).body.register_information.address.complementary).toBe(
        "Sem complemento",
      );
    },
  );

  it.each([
    ["absent", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])(
    "sends a fallback reference_point when the reference point is %s, because Pagar.me requires it",
    async (_label, referencePoint) => {
      const fetch = respond([200, fixture("recipient-created")]);
      const { referencePoint: _referencePoint, ...address } = input.address;
      await createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
        "receiving-account-1",
        {
          ...input,
          address:
            referencePoint === undefined
              ? address
              : { ...address, referencePoint },
        },
      );
      expect(
        call(fetch).body.register_information.address.reference_point,
      ).toBe("Sem referência");
    },
  );

  it.each(["1234567", "12345678", "012345678"])(
    "sends a Nubank account of %s digits exactly as typed, never padded",
    async (accountNumber) => {
      // Incident 2026-12-03: an 8-digit account reached the bank with 9 digits.
      // The registration contract and the client pass the digits through.
      const parsed = receivingSetupAccountSchema.parse({
        ...input,
        bankAccount: {
          ...input.bankAccount,
          bank: "260",
          branchNumber: "0001",
          branchCheckDigit: undefined,
          accountNumber,
          accountCheckDigit: "1",
        },
      });
      expect(parsed.bankAccount.accountNumber).toBe(accountNumber);
      const fetch = respond(
        [200, fixture("recipient-created")],
        [200, fixture("recipient-active")],
      );
      await createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
        "receiving-account-1",
        parsed,
      );
      expect(call(fetch).body.default_bank_account).toMatchObject({
        bank: "260",
        branch_number: "0001",
        account_number: accountNumber,
        account_check_digit: "1",
      });
    },
  );

  it("repeats the same code and idempotency key so a retry cannot create a second recipient", async () => {
    const fetch = respond(
      [200, fixture("recipient-created")],
      [200, fixture("recipient-active")],
      [200, fixture("recipient-created")],
      [200, fixture("recipient-active")],
    );
    const client = createPagarmeRecipientClient({ secretKey, fetch });
    const first = await client.createRecipient("receiving-account-1", input);
    const second = await client.createRecipient("receiving-account-1", input);
    expect(second.id).toBe(first.id);
    // Each create is followed by its anticipation PATCH.
    expect(call(fetch, 2).method).toBe("POST");
    expect(call(fetch, 2).headers.get("idempotency-key")).toBe(
      call(fetch, 0).headers.get("idempotency-key"),
    );
    expect(call(fetch, 2).body.code).toBe(call(fetch, 0).body.code);
  });

  it("uses a new idempotency key for a later dispatch attempt and keeps the first one", async () => {
    const fetch = respond(
      [200, fixture("recipient-created")],
      [200, fixture("recipient-active")],
      [200, fixture("recipient-created")],
      [200, fixture("recipient-active")],
    );
    const client = createPagarmeRecipientClient({ secretKey, fetch });
    await client.createRecipient("receiving-account-1", input);
    await client.createRecipient("receiving-account-1", input, 2);
    expect(call(fetch, 0).headers.get("idempotency-key")).toBe(
      "recipient:receiving-account-1",
    );
    expect(call(fetch, 2).headers.get("idempotency-key")).toBe(
      "recipient:receiving-account-1:2",
    );
    expect(call(fetch, 2).body.code).toBe("receiving-account-1");
    await expect(
      client.createRecipient("receiving-account-1", input, 0),
    ).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  describe("applying D+1 automatic anticipation after the create", () => {
    const anticipationPath = `${PAGARME_API_BASE_URL}/recipients/rp_fixtureRecipient01/automatic-anticipation-settings`;
    const posts = (fetch: ReturnType<typeof respond>) =>
      fetch.mock.calls.filter(([, init]) => init?.method === "POST").length;
    const patches = (fetch: ReturnType<typeof respond>) =>
      fetch.mock.calls
        .map((_, index) => call(fetch, index))
        .filter((request) => request.method === "PATCH");

    it("sends the anticipation PATCH with the exact path, body and key", async () => {
      const fetch = respond(
        [200, fixture("recipient-created")],
        [200, fixture("recipient-active")],
      );
      const observe = vi.fn();
      const recipient = await createPagarmeRecipientClient({
        secretKey,
        fetch,
        observe,
      }).createRecipient("receiving-account-1", input);
      expect(recipient.id).toBe("rp_fixtureRecipient01");
      expect(fetch).toHaveBeenCalledTimes(2);
      const request = call(fetch, 1);
      expect(request.url).toBe(anticipationPath);
      expect(request.method).toBe("PATCH");
      expect(request.body).toEqual({ enabled: true, type: "1025", delay: 1 });
      expect(request.headers.get("idempotency-key")).toBe(
        "recipient-anticipation:receiving-account-1",
      );
      expect(observe).not.toHaveBeenCalled();
    });

    it("keeps the created recipient and reports a PII-free event when Pagar.me refuses the PATCH", async () => {
      const fetch = respond(
        [200, fixture("recipient-created")],
        [
          412,
          JSON.stringify({
            message:
              "The automatic anticipation settings could not be updated. MARIA DA SILVA 12345678909",
          }),
        ],
      );
      const observe = vi.fn();
      const recipient = await createPagarmeRecipientClient({
        secretKey,
        fetch,
        observe,
      }).createRecipient("receiving-account-1", input);
      expect(recipient.id).toBe("rp_fixtureRecipient01");
      // The caller learns the PATCH failed, so a later check may resend it.
      expect(recipient.anticipationApplied).toBe(false);
      expect(observe).toHaveBeenCalledExactlyOnceWith({
        level: "error",
        event: "pagarme_recipient_anticipation_not_applied",
        operation: "applyAutomaticAnticipation",
        outcome: "rejected",
        status: 412,
      });
      const logged = JSON.stringify(observe.mock.calls);
      for (const value of ["MARIA", "12345678909", "receiving-account-1"])
        expect(logged).not.toContain(value);
    });

    it("forwards the provider code of a refused PATCH", async () => {
      const fetch = respond(
        [200, fixture("recipient-created")],
        [412, JSON.stringify({ code: "action_forbidden", message: "no" })],
      );
      const observe = vi.fn();
      await createPagarmeRecipientClient({
        secretKey,
        fetch,
        observe,
      }).createRecipient("receiving-account-1", input);
      expect(observe).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          outcome: "rejected",
          status: 412,
          providerCode: "action_forbidden",
        }),
      );
    });

    it.each([
      ["a server error", async () => new Response("{}", { status: 503 })],
      [
        "a network failure",
        async (): Promise<Response> => {
          throw new Error("socket hang up");
        },
      ],
    ])(
      "keeps the created recipient when the PATCH outcome is unknown after %s",
      async (_label, anticipation) => {
        const fetch = respond([200, fixture("recipient-created")]);
        fetch.mockImplementationOnce(
          async () =>
            new Response(fixture("recipient-created"), { status: 200 }),
        );
        fetch.mockImplementationOnce(anticipation);
        const observe = vi.fn();
        const recipient = await createPagarmeRecipientClient({
          secretKey,
          fetch,
          observe,
        }).createRecipient("receiving-account-1", input);
        expect(recipient.id).toBe("rp_fixtureRecipient01");
        expect(observe).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            level: "warn",
            event: "pagarme_recipient_anticipation_not_applied",
            outcome: "unknown",
          }),
        );
      },
    );

    it("keeps the created recipient when the PATCH times out", async () => {
      const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) =>
        init?.method === "POST"
          ? new Response(fixture("recipient-created"), { status: 200 })
          : new Promise<Response>((_resolve, reject) =>
              init?.signal?.addEventListener("abort", () =>
                reject(new Error("aborted")),
              ),
            ),
      );
      const observe = vi.fn();
      const recipient = await createPagarmeRecipientClient({
        secretKey,
        fetch,
        timeoutMs: 5,
        observe,
      }).createRecipient("receiving-account-1", input);
      expect(recipient.id).toBe("rp_fixtureRecipient01");
      expect(observe).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ outcome: "unknown", reason: "timeout" }),
      );
    });

    it("treats an unreadable 2xx PATCH answer as applied", async () => {
      const fetch = respond([200, fixture("recipient-created")], [200, ""]);
      const observe = vi.fn();
      await createPagarmeRecipientClient({
        secretKey,
        fetch,
        observe,
      }).createRecipient("receiving-account-1", input);
      expect(patches(fetch)).toHaveLength(1);
      expect(observe).not.toHaveBeenCalled();
    });

    it("never fails the create when the observer throws", async () => {
      const fetch = respond([200, fixture("recipient-created")], [412, "{}"]);
      const recipient = await createPagarmeRecipientClient({
        secretKey,
        fetch,
        observe: () => {
          throw new Error("sink down");
        },
      }).createRecipient("receiving-account-1", input);
      expect(recipient.id).toBe("rp_fixtureRecipient01");
    });

    it("sends no PATCH when the create fails or answers another recipient", async () => {
      const refused = respond([422, fixture("error-422-validation")]);
      await expect(
        createPagarmeRecipientClient({
          secretKey,
          fetch: refused,
        }).createRecipient("receiving-account-1", input),
      ).rejects.toThrow(PagarmeRejectedError);
      expect(refused).toHaveBeenCalledOnce();
      const other = JSON.parse(fixture("recipient-created"));
      other.code = "receiving-account-2";
      const mismatched = respond([200, JSON.stringify(other)]);
      await expect(
        createPagarmeRecipientClient({
          secretKey,
          fetch: mismatched,
        }).createRecipient("receiving-account-1", input),
      ).rejects.toThrow();
      expect(mismatched).toHaveBeenCalledOnce();
    });

    it("tries the PATCH again on every successful create, replay or later attempt", async () => {
      const fetch = respond(
        [200, fixture("recipient-created")],
        [200, fixture("recipient-active")],
        [200, fixture("recipient-created")],
        [200, fixture("recipient-active")],
        [200, fixture("recipient-created")],
        [200, fixture("recipient-active")],
      );
      const client = createPagarmeRecipientClient({ secretKey, fetch });
      await client.createRecipient("receiving-account-1", input);
      await client.createRecipient("receiving-account-1", input);
      await client.createRecipient("receiving-account-1", input, 2);
      expect(posts(fetch)).toBe(3);
      const sent = patches(fetch);
      expect(sent).toHaveLength(3);
      for (const request of sent) {
        expect(request.url).toBe(anticipationPath);
        expect(request.headers.get("idempotency-key")).toBe(
          "recipient-anticipation:receiving-account-1",
        );
      }
    });

    it("applies anticipation to a recovered recipient and answers whether it was applied", async () => {
      const fetch = respond(
        [200, fixture("recipient-active")],
        [412, JSON.stringify({ message: "minimum is 29" })],
      );
      const client = createPagarmeRecipientClient({
        secretKey,
        fetch,
        observe: vi.fn(),
      });
      expect(
        await client.applyAutomaticAnticipation(
          "rp_fixtureRecipient01",
          "receiving-account-1",
        ),
      ).toBe(true);
      expect(
        await client.applyAutomaticAnticipation(
          "rp_fixtureRecipient01",
          "receiving-account-1",
        ),
      ).toBe(false);
      expect(await client.applyAutomaticAnticipation("not-an-id", "code")).toBe(
        false,
      );
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  it("refuses a recipient answer bound to another code or document", async () => {
    const other = JSON.parse(fixture("recipient-created"));
    other.code = "receiving-account-2";
    const fetch = respond([200, JSON.stringify(other)]);
    await expect(
      createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
        "receiving-account-1",
        input,
      ),
    ).rejects.toThrow();
  });

  it.each([
    ["cpf", { cpf: "123" }],
    ["phone", { mobilePhone: "12" }],
    ["birth date", { birthDate: "1990-02-31" }],
    ["income", { monthlyIncomeCents: -1 }],
  ])("rejects an invalid %s before calling Pagar.me", async (_label, patch) => {
    const fetch = respond([200, fixture("recipient-created")]);
    await expect(
      createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
        "receiving-account-1",
        { ...input, ...patch } as PagarmeRecipientInput,
      ),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends the bank holder name typed for the bank, never the full registration name", async () => {
    const fetch = respond([200, fixture("recipient-created")]);
    const name = `MARIA ${"APARECIDA ".repeat(11)}SANTOS`;
    await createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
      "receiving-account-1",
      {
        ...input,
        name,
        bankAccount: { ...input.bankAccount, holderName: "MARIA A SANTOS" },
      },
    );
    const body = call(fetch).body;
    expect(body.register_information.name).toBe(name);
    expect(body.default_bank_account.holder_name).toBe("MARIA A SANTOS");
  });

  it.each([
    ["longer than 30 characters", "MARIA APARECIDA DOS SANTOS LIMA"],
    ["missing", undefined],
  ])(
    "refuses a bank holder name %s before calling Pagar.me",
    async (_label, holderName) => {
      const fetch = respond([200, fixture("recipient-created")]);
      await expect(
        createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
          "receiving-account-1",
          {
            ...input,
            bankAccount: { ...input.bankAccount, holderName },
          } as PagarmeRecipientInput,
        ),
      ).rejects.toThrow(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  describe("finding a recipient by its code", () => {
    function listed(
      items: Array<Record<string, unknown>>,
      total = items.length,
    ): [number, string] {
      return [200, JSON.stringify({ data: items, paging: { total } })];
    }
    const platform = {
      id: "rp_platformRecipient",
      code: "platform",
      status: "active",
    };

    it("returns the recipient whose code matches, read again by id", async () => {
      const created = JSON.parse(fixture("recipient-created"));
      const fetch = respond(
        listed([
          platform,
          { id: created.id, code: created.code, status: "registration" },
        ]),
        [200, JSON.stringify(created)],
      );
      const recipient = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).findRecipientByCode("receiving-account-1");
      expect(recipient?.id).toBe("rp_fixtureRecipient01");
      expect(recipient?.code).toBe("receiving-account-1");
      expect(call(fetch, 0).method).toBe("GET");
      expect(call(fetch, 0).url).toBe(
        `${PAGARME_API_BASE_URL}/recipients?page=1&size=100`,
      );
      expect(call(fetch, 1).url).toBe(
        `${PAGARME_API_BASE_URL}/recipients/rp_fixtureRecipient01`,
      );
      expect(fetch.mock.calls.every(([, init]) => init?.method === "GET")).toBe(
        true,
      );
    });

    it("confirms absence only after reading every page", async () => {
      const full = Array.from({ length: 100 }, (_, index) => ({
        id: `rp_other${index}`,
        code: `other-${index}`,
        status: "active",
      }));
      const fetch = respond(listed(full, 101), listed([platform], 101));
      await expect(
        createPagarmeRecipientClient({ secretKey, fetch }).findRecipientByCode(
          "receiving-account-1",
        ),
      ).resolves.toBeNull();
      expect(call(fetch, 1).url).toBe(
        `${PAGARME_API_BASE_URL}/recipients?page=2&size=100`,
      );
    });

    it("reads the code of a listed recipient that does not show one", async () => {
      const fetch = respond(
        listed([{ id: "rp_platformRecipient", status: "active" }]),
        [200, JSON.stringify({ ...platform, code: null })],
      );
      await expect(
        createPagarmeRecipientClient({ secretKey, fetch }).findRecipientByCode(
          "receiving-account-1",
        ),
      ).resolves.toBeNull();
      expect(call(fetch, 1).url).toBe(
        `${PAGARME_API_BASE_URL}/recipients/rp_platformRecipient`,
      );
    });

    it.each([
      ["an unreadable item", [listed([{ code: "x" }])]],
      ["a short count", [listed([platform], 5)]],
      ["no list", [[200, JSON.stringify({ paging: { total: 0 } })]]],
      ["a provider error", [[500, "{}"]]],
      ["a rejected list", [[429, "{}"]]],
    ] as Array<[string, Array<[number, string]>]>)(
      "never confirms absence after %s",
      async (_label, bodies) => {
        const fetch = respond(...bodies);
        await expect(
          createPagarmeRecipientClient({
            secretKey,
            fetch,
          }).findRecipientByCode("receiving-account-1"),
        ).rejects.toThrow();
      },
    );

    it("refuses a recipient read by id that answers to another code", async () => {
      const created = JSON.parse(fixture("recipient-created"));
      const fetch = respond(
        listed([
          {
            id: created.id,
            code: "receiving-account-1",
            status: "registration",
          },
        ]),
        [200, JSON.stringify({ ...created, code: "other" })],
      );
      await expect(
        createPagarmeRecipientClient({ secretKey, fetch }).findRecipientByCode(
          "receiving-account-1",
        ),
      ).rejects.toThrow();
    });
  });

  it("reads a recipient", async () => {
    const fetch = respond([200, fixture("recipient-active")]);
    const recipient = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).getRecipient("rp_fixtureRecipient01");
    expect(call(fetch).url).toBe(
      `${PAGARME_API_BASE_URL}/recipients/rp_fixtureRecipient01`,
    );
    expect(call(fetch).method).toBe("GET");
    expect(recipient.status).toBe("active");
  });

  it("reads the automatic anticipation settings of a recipient", async () => {
    const raw = JSON.parse(fixture("recipient-active"));
    const read = (settings: unknown) =>
      createPagarmeRecipientClient({
        secretKey,
        fetch: respond([
          200,
          JSON.stringify({
            ...raw,
            automatic_anticipation_settings: settings,
          }),
        ]),
      }).getRecipient("rp_fixtureRecipient01");
    expect(
      (
        await read({
          enabled: true,
          type: "1025",
          delay: 1,
          volume_percentage: 100,
        })
      ).automaticAnticipation,
    ).toEqual({
      enabled: true,
      type: "1025",
      delay: 1,
      volumePercentage: 100,
    });
    expect(
      (await read({ enabled: false, type: "full", delay: "29" }))
        .automaticAnticipation,
    ).toEqual({
      enabled: false,
      type: "full",
      delay: 29,
      volumePercentage: null,
    });
    expect((await read(undefined)).automaticAnticipation).toBeNull();
    // An unreadable block never fails the recipient read.
    expect((await read("on")).automaticAnticipation).toEqual({
      enabled: null,
      type: null,
      delay: null,
      volumePercentage: null,
    });
  });

  describe("identity check (kyc_details)", () => {
    async function readKyc(kycDetails: unknown) {
      const active = JSON.parse(fixture("recipient-active"));
      const body =
        kycDetails === undefined
          ? active
          : { ...active, kyc_details: kycDetails };
      const fetch = respond([200, JSON.stringify(body)]);
      return (
        await createPagarmeRecipientClient({ secretKey, fetch }).getRecipient(
          "rp_fixtureRecipient01",
        )
      ).kyc;
    }
    it.each([
      ["pending", "in_analysis"],
      ["pending", "answered_waiting_analysis"],
      ["pending", "waiting_manual_risk_analysis"],
      ["partially_denied", "additional_documents_required"],
      ["approved", null],
      ["denied", "fully_denied"],
    ] as const)(
      "reads the status %s with reason %s",
      async (status, reason) => {
        expect(await readKyc({ status, status_reason: reason })).toEqual({
          status,
          statusReason: reason,
        });
      },
    );
    it("reports missing KYC details as null", async () => {
      expect(await readKyc(undefined)).toEqual({
        status: null,
        statusReason: null,
      });
      expect(await readKyc(null)).toEqual({ status: null, statusReason: null });
      expect(await readKyc({})).toEqual({ status: null, statusReason: null });
    });
    it("reports undocumented or malformed values as unknown without failing the read", async () => {
      expect(
        await readKyc({ status: "selfie_needed", status_reason: "x-y" }),
      ).toEqual({ status: "unknown", statusReason: "unknown" });
      expect(await readKyc({ status: 42, status_reason: ["a"] })).toEqual({
        status: "unknown",
        statusReason: "unknown",
      });
      expect(await readKyc("partially_denied")).toEqual({
        status: "unknown",
        statusReason: null,
      });
    });
    it("keeps nothing else from the KYC details", async () => {
      const kyc = await readKyc({
        status: "partially_denied",
        status_reason: "additional_documents_required",
        document: "12345678909",
        name: "MARIA DA SILVA",
        url: "https://pagar.me/kyc/secret",
      });
      expect(JSON.stringify(kyc)).not.toMatch(/12345678909|MARIA|https:/);
    });
  });

  it("reads recipients identified by the re_ and pp_ id formats", async () => {
    const active = JSON.parse(fixture("recipient-active"));
    for (const [body, id] of [
      [{ ...active, id: "re_fixtureRecipient01" }, "re_fixtureRecipient01"],
      [
        { ...active, id: null, payment_profile_id: "pp_fixtureProfile01" },
        "pp_fixtureProfile01",
      ],
    ] as const) {
      const fetch = respond([200, JSON.stringify(body)]);
      const recipient = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).getRecipient(id);
      expect(call(fetch).url).toBe(`${PAGARME_API_BASE_URL}/recipients/${id}`);
      expect(recipient.id).toBe(id);
    }
  });

  it("refuses a created recipient whose bank account holder document is not the recipient CPF", async () => {
    const created = JSON.parse(fixture("recipient-created"));
    const fetch = respond([
      200,
      JSON.stringify({
        ...created,
        default_bank_account: {
          ...created.default_bank_account,
          holder_document: "52998224725",
        },
      }),
    ]);
    await expect(
      createPagarmeRecipientClient({ secretKey, fetch }).createRecipient(
        "receiving-account-1",
        input,
      ),
    ).rejects.toThrow(TypeError);
  });

  it("reads available and waiting balances in cents", async () => {
    const fetch = respond([200, fixture("recipient-balance")]);
    const balance = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).getBalance("rp_fixtureRecipient01");
    expect(call(fetch).url).toBe(
      `${PAGARME_API_BASE_URL}/recipients/rp_fixtureRecipient01/balance`,
    );
    expect(balance).toEqual({
      availableCents: 25000,
      waitingFundsCents: 12000,
    });
  });

  it("creates a transfer (the documented replacement for withdrawals) with an idempotency key", async () => {
    const fetch = respond([200, fixture("transfer-pending")]);
    const withdrawal = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).createWithdrawal("rp_fixtureRecipient01", 9633, "withdrawal:op-1");
    const request = call(fetch);
    expect(request.url).toBe(`${PAGARME_API_BASE_URL}/transfers`);
    expect(request.method).toBe("POST");
    expect(request.body).toEqual({
      amount: 9633,
      recipient_id: "rp_fixtureRecipient01",
    });
    expect(request.headers.get("idempotency-key")).toBe("withdrawal:op-1");
    expect(withdrawal).toEqual({
      id: "65485",
      amountCents: 9633,
      status: "pending_transfer",
      updatedAt: "2026-11-20T10:00:00.000Z",
      feeCents: 367,
    });
  });

  it("refuses a transfer drawn from another recipient", async () => {
    const other = fixture("transfer-pending").replace(
      '"source_id": "rp_fixtureRecipient01"',
      '"source_id": "rp_someoneElse01"',
    );
    await expect(
      createPagarmeRecipientClient({
        secretKey,
        fetch: respond([200, other]),
      }).createWithdrawal("rp_fixtureRecipient01", 9633, "withdrawal:op-1"),
    ).rejects.toThrow(TypeError);
  });

  describe("recipient identity across id formats", () => {
    const active = JSON.parse(fixture("recipient-active"));
    // One recipient: core id rp_, gateway id re_ (pgid) and payment profile pp_.
    const recipient = JSON.stringify({
      ...active,
      payment_profile_id: "pp_fixtureProfile01",
    });
    const echoing = (sourceId: string) =>
      fixture("transfer-pending").replace(
        '"source_id": "rp_fixtureRecipient01"',
        `"source_id": "${sourceId}", "recipient_id": "${sourceId}"`,
      );

    it("does not read the recipient when the transfer echoes the stored id", async () => {
      const fetch = respond([200, fixture("transfer-pending")]);
      await createPagarmeRecipientClient({ secretKey, fetch }).createWithdrawal(
        "rp_fixtureRecipient01",
        9633,
        "withdrawal:op-1",
      );
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["rp_fixtureRecipient01", "pp_fixtureProfile01"],
      ["rp_fixtureRecipient01", "re_fixturegatewayrecipient01"],
      ["pp_fixtureProfile01", "rp_fixtureRecipient01"],
      ["pp_fixtureProfile01", "re_fixturegatewayrecipient01"],
      ["re_fixturegatewayrecipient01", "rp_fixtureRecipient01"],
      ["re_fixturegatewayrecipient01", "pp_fixtureProfile01"],
    ])(
      "accepts a transfer of stored %s echoed as %s after reading the recipient",
      async (stored, echoed) => {
        const fetch = respond([200, echoing(echoed)], [200, recipient]);
        const withdrawal = await createPagarmeRecipientClient({
          secretKey,
          fetch,
        }).createWithdrawal(stored, 9633, "withdrawal:op-1");
        expect(withdrawal.id).toBe("65485");
        expect(call(fetch, 1).url).toBe(
          `${PAGARME_API_BASE_URL}/recipients/${stored}`,
        );
        expect(call(fetch, 1).method).toBe("GET");
      },
    );

    it.each(["pp_someoneElse01", "re_someoneElse01", "rp_someoneElse01"])(
      "still refuses a transfer echoed as another recipient (%s)",
      async (echoed) => {
        await expect(
          createPagarmeRecipientClient({
            secretKey,
            fetch: respond([200, echoing(echoed)], [200, recipient]),
          }).createWithdrawal("rp_fixtureRecipient01", 9633, "withdrawal:op-1"),
        ).rejects.toThrow(TypeError);
      },
    );

    it("refuses when the recipient read does not belong to the stored id", async () => {
      const other = JSON.stringify({
        ...active,
        id: "rp_someoneElse01",
        payment_profile_id: "pp_fixtureProfile01",
        gateway_recipients: [],
      });
      await expect(
        createPagarmeRecipientClient({
          secretKey,
          fetch: respond([200, echoing("pp_fixtureProfile01")], [200, other]),
        }).createWithdrawal(
          "re_fixturegatewayrecipient01",
          9633,
          "withdrawal:op-1",
        ),
      ).rejects.toThrow(TypeError);
    });

    it("never reports a created transfer as rejected when the identity read is refused", async () => {
      const fetch = respond(
        [200, echoing("pp_fixtureProfile01")],
        [404, fixture("error-422-validation")],
      );
      const created = createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).createWithdrawal("rp_fixtureRecipient01", 9633, "withdrawal:op-1");
      await expect(created).rejects.toThrow(TypeError);
      await expect(created).rejects.not.toBeInstanceOf(PagarmeRejectedError);
    });

    it("reads a transfer and a recipient stored as pp_ when the provider answers with its core id", async () => {
      const fetch = respond(
        [200, fixture("transfer-transferred")],
        [200, recipient],
        [200, recipient],
      );
      const client = createPagarmeRecipientClient({ secretKey, fetch });
      const withdrawal = await client.getWithdrawal(
        "pp_fixtureProfile01",
        "65485",
      );
      expect(withdrawal.status).toBe("transferred");
      const read = await client.getRecipient("pp_fixtureProfile01");
      expect(read.id).toBe("pp_fixtureProfile01");
    });

    it("reads the recipient once for a whole transfer list", async () => {
      const second = echoing("pp_fixtureProfile01").replace(
        '"id": 65485',
        '"id": 65486',
      );
      const fetch = respond(
        [200, `[${echoing("pp_fixtureProfile01")},${second}]`],
        [200, recipient],
      );
      const listed = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).listWithdrawals("rp_fixtureRecipient01", "2026-11-20T09:59:00.000Z");
      expect(listed.map((item) => item.id)).toEqual(["65485", "65486"]);
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  it("refuses tran_ ids, which are charge transactions, not transfers", async () => {
    const fetch = respond([200, "{}"]);
    await expect(
      createPagarmeRecipientClient({ secretKey, fetch }).getWithdrawal(
        "rp_fixtureRecipient01",
        "tran_fixtureTx0001",
      ),
    ).rejects.toThrow(TypeError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads a transfer by id", async () => {
    const fetch = respond([200, fixture("transfer-transferred")]);
    const withdrawal = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).getWithdrawal("rp_fixtureRecipient01", "65485");
    expect(call(fetch).url).toBe(`${PAGARME_API_BASE_URL}/transfers/65485`);
    expect(withdrawal.status).toBe("transferred");
  });

  describe("fee of a transfer", () => {
    const withFee = (fee: unknown) =>
      JSON.stringify({ ...JSON.parse(fixture("transfer-failed")), fee });

    it("keeps the fee Pagar.me charged on the transfer", async () => {
      const fetch = respond([200, withFee(367)]);
      const withdrawal = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).getWithdrawal("rp_fixtureRecipient01", "65485");
      expect(withdrawal).toMatchObject({ status: "failed", feeCents: 367 });
    });

    it("omits a missing or unreadable fee without refusing the transfer", async () => {
      for (const value of [undefined, null, -1, 1.5, "367", {}]) {
        const fetch = respond([200, withFee(value)]);
        const withdrawal = await createPagarmeRecipientClient({
          secretKey,
          fetch,
        }).getWithdrawal("rp_fixtureRecipient01", "65485");
        expect(withdrawal.status).toBe("failed");
        expect(withdrawal).not.toHaveProperty("feeCents");
      }
    });
  });

  describe("bank_response of a transfer", () => {
    const rejection =
      "A agência ou conta do destino estão incorretas. Por favor, confira os dados e tente novamente";
    const failed = (bankResponse: unknown) =>
      JSON.stringify({
        ...JSON.parse(fixture("transfer-failed")),
        bank_response: bankResponse,
      });

    it("keeps the bank's refusal of a failed transfer read by id", async () => {
      const fetch = respond([200, failed(rejection)]);
      const withdrawal = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).getWithdrawal("rp_fixtureRecipient01", "65485");
      expect(withdrawal).toMatchObject({
        status: "failed",
        bankResponse: rejection,
      });
    });

    it("keeps the bank's refusal answered by the transfer POST", async () => {
      const fetch = respond([200, failed(rejection)]);
      const withdrawal = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).createWithdrawal("rp_fixtureRecipient01", 9633, "withdrawal:op-1");
      expect(withdrawal.bankResponse).toBe(rejection);
    });

    it("omits a missing, null, blank or non-text bank_response", async () => {
      for (const value of [undefined, null, "   ", 42, { message: "x" }]) {
        const fetch = respond([200, failed(value)]);
        const withdrawal = await createPagarmeRecipientClient({
          secretKey,
          fetch,
        }).getWithdrawal("rp_fixtureRecipient01", "65485");
        expect(withdrawal.status).toBe("failed");
        expect(withdrawal).not.toHaveProperty("bankResponse");
      }
    });

    it("drops lone surrogates and joins words split by invisible characters", async () => {
      const fetch = respond([
        200,
        failed("Conta enc\u00aderrada\u200b \ud800"),
      ]);
      const withdrawal = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).getWithdrawal("rp_fixtureRecipient01", "65485");
      expect(withdrawal.bankResponse).toBe("Conta encerrada");
    });

    it("reduces provider text idempotently, so a stored text always verifies", () => {
      let seed = 7;
      const next = () => {
        seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
        return seed;
      };
      const alphabet = [
        "a",
        "e",
        " ",
        ".",
        "\u0301",
        "\u00ad",
        "\u200b",
        "\u200d",
        "\u0000",
        "\n",
        "\ud800",
        "\udc00",
        "\u00e1",
        "\u2028",
        "x",
      ];
      const samples = [
        "a\u200d\u0301",
        "Conta e\u00ad\u0301ncerrada",
        ...Array.from({ length: 2_000 }, () =>
          Array.from(
            { length: 1 + (next() % 260) },
            () => alphabet[next() % alphabet.length],
          ).join(""),
        ),
      ];
      for (const sample of samples) {
        const once = readPagarmeProviderText(sample);
        if (once !== undefined)
          expect(readPagarmeProviderText(once)).toBe(once);
      }
    });

    it("stores bank_response as bounded plain text", async () => {
      const fetch = respond([
        200,
        failed(`  Conta\u0000 inválida\n\tconfira ${"x".repeat(400)}  `),
      ]);
      const withdrawal = await createPagarmeRecipientClient({
        secretKey,
        fetch,
      }).getWithdrawal("rp_fixtureRecipient01", "65485");
      expect(withdrawal.bankResponse).toMatch(/^Conta inválida confira x+$/);
      expect([...(withdrawal.bankResponse ?? "")]).toHaveLength(
        PAGARME_BANK_RESPONSE_MAX_LENGTH,
      );
    });
  });

  it("still reads a withdrawal created through the deprecated withdrawals route", async () => {
    const fetch = respond([200, fixture("recipient-withdrawal-transferred")]);
    const withdrawal = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).getWithdrawal("rp_fixtureRecipient01", "with_fixtureWithdraw01");
    expect(call(fetch).url).toBe(
      `${PAGARME_API_BASE_URL}/recipients/rp_fixtureRecipient01/withdrawals/with_fixtureWithdraw01`,
    );
    expect(withdrawal.status).toBe("transferred");
  });

  it("lists the recipient's transfers created since an instant", async () => {
    const recent = fixture("transfer-pending");
    const older = recent
      .replace('"id": 65485', '"id": 65400')
      .replaceAll("2026-11-20T10:00:00.000Z", "2026-11-19T10:00:00.000Z");
    const fetch = respond([200, `[${recent},${older}]`]);
    const listed = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).listWithdrawals("rp_fixtureRecipient01", "2026-11-20T09:59:00.000Z");
    expect(call(fetch).url).toBe(
      `${PAGARME_API_BASE_URL}/transfers?recipient_id=rp_fixtureRecipient01&count=1000`,
    );
    expect(listed).toEqual([
      {
        id: "65485",
        amountCents: 9633,
        status: "pending_transfer",
        updatedAt: "2026-11-20T10:00:00.000Z",
        feeCents: 367,
      },
    ]);
  });

  it("refuses a listed transfer of another recipient", async () => {
    const other = fixture("transfer-pending").replace(
      '"source_id": "rp_fixtureRecipient01"',
      '"source_id": "rp_someoneElse01"',
    );
    await expect(
      createPagarmeRecipientClient({
        secretKey,
        fetch: respond([200, `[${other}]`]),
      }).listWithdrawals("rp_fixtureRecipient01", "2026-11-20T09:59:00.000Z"),
    ).rejects.toThrow(TypeError);
  });

  it("skips a malformed or undated transfer, logs only a count and keeps the others", async () => {
    const good = fixture("transfer-pending");
    const malformed = JSON.stringify({
      ...JSON.parse(good),
      id: 65486,
      amount: "lots",
    });
    const undated = JSON.parse(good);
    undated.id = 65487;
    delete undated.date_created;
    delete undated.date_updated;
    const observe = vi.fn();
    const listed = await createPagarmeRecipientClient({
      secretKey,
      fetch: respond([
        200,
        `[${malformed},${good},${JSON.stringify(undated)},"x"]`,
      ]),
      observe,
    }).listWithdrawals("rp_fixtureRecipient01", "2026-11-20T09:59:00.000Z");
    expect(listed.map((item) => item.id)).toEqual(["65485"]);
    expect(observe).toHaveBeenCalledExactlyOnceWith({
      level: "warn",
      event: "pagarme_transfer_list_item_skipped",
      operation: "listWithdrawals",
      count: 3,
    });
  });

  it("does not log when every listed transfer is readable", async () => {
    const observe = vi.fn();
    await createPagarmeRecipientClient({
      secretKey,
      fetch: respond([200, `[${fixture("transfer-pending")}]`]),
      observe,
    }).listWithdrawals("rp_fixtureRecipient01", "2026-11-20T09:59:00.000Z");
    expect(observe).not.toHaveBeenCalled();
  });

  it("refuses a full first page of transfers, which may hide the match on a later page", async () => {
    // GET /transfers answers at most `count` (1000) items and signals more
    // pages only in a header. A full page cannot prove the window is
    // complete, so lookup stays unresolved instead of matching a subset.
    const item = fixture("transfer-pending");
    const page = `[${Array.from({ length: 1000 }, () => item).join(",")}]`;
    await expect(
      createPagarmeRecipientClient({
        secretKey,
        fetch: respond([200, page]),
      }).listWithdrawals("rp_fixtureRecipient01", "2026-11-20T09:59:00.000Z"),
    ).rejects.toThrow(TypeError);
  });

  it("lists the payables of one charge in a single bounded page", async () => {
    const fetch = respond([200, fixture("payables-list")]);
    const payables = await createPagarmeRecipientClient({
      secretKey,
      fetch,
    }).listPayables("rp_fixtureRecipient01", {
      chargeId: "ch_fixtureCharge0001",
    });
    const url = new URL(call(fetch).url);
    expect(`${url.origin}${url.pathname}`).toBe(
      `${PAGARME_API_BASE_URL}/payables`,
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      recipient_id: "rp_fixtureRecipient01",
      charge_id: "ch_fixtureCharge0001",
      size: "100",
    });
    expect(payables).toEqual([
      {
        id: "1234567",
        recipientId: "rp_fixtureRecipient01",
        type: "credit",
        status: "waiting_funds",
        amountCents: 1747,
        feeCents: 0,
        anticipationFeeCents: 0,
        installment: 1,
        chargeId: "ch_fixtureCharge0001",
        paymentDate: "2026-12-20T03:00:00.000Z",
      },
      {
        id: "1234568",
        recipientId: "rp_fixtureRecipient01",
        type: "credit",
        status: "waiting_funds",
        amountCents: 1747,
        feeCents: 0,
        anticipationFeeCents: 0,
        installment: 2,
        chargeId: "ch_fixtureCharge0001",
        paymentDate: "2027-01-20T03:00:00.000Z",
      },
    ]);
  });

  it("treats a payables page with a forward cursor as invalid", async () => {
    const page = JSON.parse(fixture("payables-list"));
    page.paging = { forward_cursor: "cursor_next" };
    await expect(
      createPagarmeRecipientClient({
        secretKey,
        fetch: respond([200, JSON.stringify(page)]),
      }).listPayables("rp_fixtureRecipient01", {
        chargeId: "ch_fixtureCharge0001",
      }),
    ).rejects.toThrow(TypeError);
  });

  it("keeps only the couple's credit payables of the charge", async () => {
    const page = JSON.parse(fixture("payables-list"));
    const [first, second] = page.data;
    const { type: _type, ...untyped } = second;
    page.data = [
      first,
      untyped,
      { ...first, id: 1234569, recipient_id: "rp_platformRecipient1" },
      { ...first, id: 1234570, type: "refund", amount: -1747 },
    ];
    const payables = await createPagarmeRecipientClient({
      secretKey,
      fetch: respond([200, JSON.stringify(page)]),
    }).listPayables("rp_fixtureRecipient01", {
      chargeId: "ch_fixtureCharge0001",
    });
    expect(payables.map((item) => [item.id, item.type])).toEqual([
      ["1234567", "credit"],
      ["1234568", null],
    ]);
  });

  it("rejects unsafe recipient identifiers before any request", async () => {
    const fetch = respond([200, "{}"]);
    const client = createPagarmeRecipientClient({ secretKey, fetch });
    await expect(client.getRecipient("../orders")).rejects.toThrow();
    await expect(client.getBalance("rp_a/b")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("propagates typed rejections", async () => {
    const fetch = respond([422, fixture("error-422-validation")]);
    await expect(
      createPagarmeRecipientClient({ secretKey, fetch }).createWithdrawal(
        "rp_fixtureRecipient01",
        100,
        "withdrawal:op-2",
      ),
    ).rejects.toBeInstanceOf(PagarmeRejectedError);
  });
});

describe("Pagar.me recipient status mapping", () => {
  it.each([
    ["registration", "ONBOARDING", false],
    ["affiliation", "UNDER_REVIEW", false],
    ["active", "APPROVED", true],
    ["refused", "BLOCKED", false],
    ["suspended", "SUSPENDED", false],
    ["blocked", "BLOCKED", false],
    ["inactive", "SUSPENDED", false],
    ["something-new", "UNVERIFIED", false],
  ] as const)("maps %s to %s", (status, state, capable) => {
    expect(mapPagarmeRecipientStatus(status)).toEqual({
      providerAccountState: state,
      receivingCapability: capable,
      withdrawalCapability: capable,
    });
  });
});

describe("Pagar.me withdrawal amounts", () => {
  it("charges the 367-cent fee on top of the transferred amount", () => {
    expect(PAGARME_WITHDRAWAL_FEE_CENTS).toBe(367);
    expect(pagarmeWithdrawalTransferCents(10000)).toBe(9633);
  });
  it.each([0, 1, 367])("refuses a gross amount of %i cents", (amount) => {
    expect(() => pagarmeWithdrawalTransferCents(amount)).toThrow();
  });
});
