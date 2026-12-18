import { existsSync } from "node:fs";
import {
  createPublicSiteMessageResponseSchema,
  invitationRsvpResponseSchema,
  invitationSessionReadResponseSchema,
  invitationSessionResponseSchema,
  publicGiftCatalogPageResponseSchema,
  publicMuralResponseSchema,
  rsvpWriteResponseSchema,
} from "@entrelacos/contracts";
import { describe, expect, it } from "vitest";
import {
  createPreviewFetcher,
  PREVIEW_API_ORIGIN,
  PREVIEW_PIN,
  PREVIEW_SITE_ID,
  previewImageUrl,
} from "./previewApi";

const now = () => new Date("2026-12-17T12:00:00.000Z");

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

function client(storage = memoryStorage()) {
  const fetcher = createPreviewFetcher({ now, storage });
  const call = async (
    path: string,
    init: { method?: string; body?: unknown; token?: string } = {},
  ) => {
    const response = await fetcher(`${PREVIEW_API_ORIGIN}${path}`, {
      method: init.method ?? "GET",
      headers: init.token ? { Authorization: `Bearer ${init.token}` } : {},
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    return { status: response.status, body: await response.json() };
  };
  return { call, storage };
}

const accessPath = `/v1/public/sites/${PREVIEW_SITE_ID}/invitation/access`;

async function signIn(call: ReturnType<typeof client>["call"]) {
  const { body } = await call(accessPath, {
    method: "POST",
    body: { phone: "(11) 3333-4444", accessPin: PREVIEW_PIN },
  });
  return invitationSessionResponseSchema.parse(body).sessionToken;
}

describe("in-browser preview API", () => {
  it("opens the example invitation with any valid phone and the preview PIN", async () => {
    const { call } = client();
    const token = await signIn(call);
    const session = await call("/v1/public/invitation/session", { token });
    expect(
      invitationSessionReadResponseSchema.parse(session.body).guests,
    ).toHaveLength(3);
    const wrong = await call(accessPath, {
      method: "POST",
      body: { phone: "(11) 3333-4444", accessPin: "000000" },
    });
    expect(wrong).toMatchObject({
      status: 403,
      body: { code: "INVITATION_ACCESS_INVALID" },
    });
  });

  it("refuses session reads without the preview token", async () => {
    const { call } = client();
    expect((await call("/v1/public/invitation/session")).status).toBe(401);
  });

  it("applies RSVP answers with revisions and reports stale ones", async () => {
    const { call } = client();
    const token = await signIn(call);
    const before = invitationRsvpResponseSchema.parse(
      (await call("/v1/public/invitation/rsvp", { token })).body,
    );
    expect(before.canEdit).toBe(true);
    const guest = before.guests[0];
    const write = await call("/v1/public/invitation/rsvp", {
      method: "POST",
      token,
      body: {
        requestId: "6f1d4c56-1111-4a5e-9c1f-6d0b0b1e2a01",
        guests: [
          {
            guestId: guest.id,
            state: "CONFIRMED",
            expectedRevision: guest.revision,
          },
        ],
      },
    });
    const applied = rsvpWriteResponseSchema.parse(write.body);
    expect(applied.result).toBe("APPLIED");
    expect(applied.guests.find((item) => item.id === guest.id)).toMatchObject({
      state: "CONFIRMED",
      revision: guest.revision + 1,
    });
    const stale = await call("/v1/public/invitation/rsvp", {
      method: "POST",
      token,
      body: {
        requestId: "6f1d4c56-1111-4a5e-9c1f-6d0b0b1e2a02",
        guests: [
          {
            guestId: guest.id,
            state: "DECLINED",
            expectedRevision: guest.revision,
          },
        ],
      },
    });
    expect(stale).toMatchObject({
      status: 409,
      body: { code: "RSVP_CONFLICT" },
    });
  });

  it("keeps answers in the given storage across reloads", async () => {
    const storage = memoryStorage();
    const first = client(storage);
    const token = await signIn(first.call);
    const { guests } = invitationRsvpResponseSchema.parse(
      (await first.call("/v1/public/invitation/rsvp", { token })).body,
    );
    await first.call("/v1/public/invitation/rsvp", {
      method: "POST",
      token,
      body: {
        requestId: "6f1d4c56-1111-4a5e-9c1f-6d0b0b1e2a03",
        guests: [
          { guestId: guests[1].id, state: "DECLINED", expectedRevision: 0 },
        ],
      },
    });
    const second = client(storage);
    const again = invitationRsvpResponseSchema.parse(
      (await second.call("/v1/public/invitation/rsvp", { token })).body,
    );
    expect(again.guests[1].state).toBe("DECLINED");
  });

  it("serves example mural messages and adds new ones first, once per request", async () => {
    const { call } = client();
    const mural = `/v1/public/sites/${PREVIEW_SITE_ID}/mural`;
    const before = publicMuralResponseSchema.parse(
      (await call(`${mural}?limit=20`)).body,
    );
    expect(before.enabled).toBe(true);
    expect(
      before.messages.every((message) =>
        message.authorName.includes("exemplo"),
      ),
    ).toBe(true);
    const request = {
      requestId: "6f1d4c56-1111-4a5e-9c1f-6d0b0b1e2a04",
      authorName: "Ana",
      text: "Até Sintra!",
    };
    const created = createPublicSiteMessageResponseSchema.parse(
      (await call(mural, { method: "POST", body: request })).body,
    );
    expect(created.replayed).toBe(false);
    const replay = createPublicSiteMessageResponseSchema.parse(
      (await call(mural, { method: "POST", body: request })).body,
    );
    expect(replay.replayed).toBe(true);
    const after = publicMuralResponseSchema.parse(
      (await call(`${mural}?limit=20`)).body,
    );
    expect(after.messages[0].text).toBe("Até Sintra!");
    expect(after.messages).toHaveLength(before.messages.length + 1);
  });

  it("lists a demonstration gift catalog that passes the public contract, with search", async () => {
    const { call } = client();
    const gifts = `/v1/public/sites/${PREVIEW_SITE_ID}/gifts`;
    const all = publicGiftCatalogPageResponseSchema.parse(
      (await call(gifts)).body,
    );
    expect(all.mode).toBe("demonstration");
    expect(all.gifts.length).toBeGreaterThan(3);
    const found = publicGiftCatalogPageResponseSchema.parse(
      (await call(`${gifts}?q=vinho`)).body,
    );
    expect(found.gifts.length).toBeGreaterThan(0);
    expect(found.gifts.length).toBeLessThan(all.gifts.length);
    expect(found.q).toBe("vinho");
  });

  it("splits the gifts into pages and ships a photo for each one", async () => {
    const { call } = client();
    const gifts = `/v1/public/sites/${PREVIEW_SITE_ID}/gifts`;
    const read = async (page: number) =>
      publicGiftCatalogPageResponseSchema.parse(
        (await call(`${gifts}?page=${page}`)).body,
      );
    const [first, second] = [await read(1), await read(2)];
    expect(first.gifts).toHaveLength(first.pageSize);
    expect(first).toMatchObject({ totalPages: 2, hasNext: true });
    expect(second).toMatchObject({ page: 2, hasNext: false });
    const all = [...first.gifts, ...second.gifts];
    expect(new Set(all.map((gift) => gift.id)).size).toBe(first.total);
    for (const gift of all) {
      const path = previewImageUrl(gift.image?.url ?? "");
      expect(path).toMatch(/^\/gifts\//);
      expect(existsSync(new URL(`../../public${path}`, import.meta.url))).toBe(
        true,
      );
    }
  });

  it("keeps state in memory when the browser gives no storage", async () => {
    const fetcher = createPreviewFetcher({ now, storage: null });
    const mural = `${PREVIEW_API_ORIGIN}/v1/public/sites/${PREVIEW_SITE_ID}/mural`;
    await fetcher(mural, {
      method: "POST",
      body: JSON.stringify({
        requestId: "6f1d4c56-1111-4a5e-9c1f-6d0b0b1e2a05",
        authorName: "Ana",
        text: "Oi",
      }),
    });
    const read = publicMuralResponseSchema.parse(
      await (await fetcher(mural)).json(),
    );
    expect(read.messages[0].text).toBe("Oi");
  });

  it("answers unknown paths with 404 instead of reaching the network", async () => {
    const { call } = client();
    expect((await call("/v1/public/sites/other/gifts")).status).toBe(404);
  });
});
