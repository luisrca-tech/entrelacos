import {
  createPublicSiteMessageRequestSchema,
  invitationAccessInputSchema,
  invitationRsvpWriteInputSchema,
  type RsvpGuestRecord,
} from "@entrelacos/contracts";

/**
 * A stand-in for the public API while this showcase has no tenant. It answers
 * the same routes and shapes the shared guest features call, inside the
 * browser: nothing is sent anywhere. Answers and messages stay in the tab.
 */
export const PREVIEW_SITE_ID = "exclusive-preview";
export const PREVIEW_API_ORIGIN = "https://preview.invalid";
/** Shown next to the form: the wedding date, 18/09/27. */
export const PREVIEW_PIN = "180927";

const SESSION_TOKEN = "preview-session-token-0000000000000000000000".slice(
  0,
  43,
);
const INVITATION_ID = "preview-invitation";
const INVITATION_NAME = "Família Duarte (exemplo)";
const STATE_KEY = "entrelacos-exclusive-preview";

type PreviewStorage = Pick<Storage, "getItem" | "setItem">;
type PreviewState = {
  guests: RsvpGuestRecord[];
  messages: {
    id: string;
    authorName: string;
    text: string;
    createdAt: string;
  }[];
  requests: Record<string, string>;
};

const initialGuests: RsvpGuestRecord[] = [
  {
    id: "guest-helena",
    fullName: "Helena Duarte (exemplo)",
    guestType: "ADULT",
    state: "PENDING",
    revision: 0,
  },
  {
    id: "guest-ricardo",
    fullName: "Ricardo Duarte (exemplo)",
    guestType: "ADULT",
    state: "PENDING",
    revision: 0,
  },
  {
    id: "guest-lia",
    fullName: "Lia Duarte (exemplo)",
    guestType: "CHILD",
    state: "PENDING",
    revision: 0,
  },
];

const initialMessages = [
  {
    id: "preview-message-3",
    authorName: "Teresa Azevedo · exemplo",
    text: "Passagem comprada! Já estou treinando para subir as ladeiras de Sintra de salto.",
    createdAt: "2026-12-12T21:10:00.000Z",
  },
  {
    id: "preview-message-2",
    authorName: "Gabriel Lima · exemplo",
    text: "Obrigado pelo guia: reservamos em Cascais e vamos de trem. Nos vemos na sexta!",
    createdAt: "2026-12-09T14:32:00.000Z",
  },
  {
    id: "preview-message-1",
    authorName: "Helena Duarte · exemplo",
    text: "Que alegria atravessar o oceano para ver vocês dois dizendo sim.",
    createdAt: "2026-12-02T10:05:00.000Z",
  },
];

/** Nominal example values, like the other showcases: not retail quotes. */
const gifts = [
  {
    id: "gift-01",
    title: "Jantar à beira do Tejo",
    description: "Uma noite em Lisboa no primeiro dia da lua de mel.",
    nominalCents: 35000,
  },
  {
    id: "gift-02",
    title: "Passeio de elétrico pela Alfama",
    description: "Bilhetes e um pastel de nata no fim da subida.",
    nominalCents: 12000,
  },
  {
    id: "gift-03",
    title: "Garrafa de vinho do Douro",
    description: "Para brindar à nossa primeira noite de casados.",
    nominalCents: 18000,
  },
  {
    id: "gift-04",
    title: "Um dia na praia em Cascais",
    description: "Guarda-sol, almoço e o fim de tarde no mar.",
    nominalCents: 25000,
  },
  {
    id: "gift-05",
    title: "Malas prontas para os Açores",
    description: "Uma contribuição para a segunda parte da viagem.",
    nominalCents: 60000,
  },
  {
    id: "gift-06",
    title: "Aula de azulejo para dois",
    description: "Uma lembrança feita à mão para levar para casa.",
    nominalCents: 22000,
  },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function error(status: number, code: string): Response {
  return json({ code, message: code }, status);
}

function freshState(): PreviewState {
  return {
    guests: structuredClone(initialGuests),
    messages: structuredClone(initialMessages),
    requests: {},
  };
}

function load(storage: PreviewStorage | null): PreviewState {
  try {
    const saved = JSON.parse(
      storage?.getItem(STATE_KEY) ?? "null",
    ) as PreviewState | null;
    if (saved && Array.isArray(saved.guests) && Array.isArray(saved.messages))
      return saved;
  } catch {
    // A broken saved state simply starts over.
  }
  return freshState();
}

function save(storage: PreviewStorage | null, state: PreviewState) {
  try {
    storage?.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Private windows may refuse storage; the preview still works in memory.
  }
}

function bearer(headers: Headers): boolean {
  return headers.get("Authorization") === `Bearer ${SESSION_TOKEN}`;
}

async function body(init?: RequestInit): Promise<unknown> {
  try {
    return JSON.parse(String(init?.body ?? "null"));
  } catch {
    return null;
  }
}

export function createPreviewFetcher(
  options: { now?: () => Date; storage?: PreviewStorage | null } = {},
): typeof fetch {
  const now = options.now ?? (() => new Date());
  const storage = options.storage ?? null;
  let state = load(storage);
  const commit = () => save(storage, state);
  const expiresAt = () =>
    new Date(now().getTime() + 7 * 86_400_000).toISOString();
  const session = () => ({
    siteId: PREVIEW_SITE_ID,
    invitationId: INVITATION_ID,
    invitationName: INVITATION_NAME,
    guests: state.guests.map(
      ({ id, fullName, guestType, state: rsvpState }) => ({
        id,
        fullName,
        guestType,
        rsvpState,
      }),
    ),
    expiresAt: expiresAt(),
  });
  const rsvp = () => ({
    siteId: PREVIEW_SITE_ID,
    invitationId: INVITATION_ID,
    invitationName: INVITATION_NAME,
    deadlineAt: "2027-06-18T22:59:00.000Z",
    deadlineTimezone: "Europe/Lisbon",
    serverNow: now().toISOString(),
    canEdit: true,
    readOnlyReason: null,
    guests: state.guests,
  });

  const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
    // Another island of the same page may have written since the last call.
    if (storage) state = load(storage);
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    const site = `/v1/public/sites/${PREVIEW_SITE_ID}`;
    if (url.origin !== PREVIEW_API_ORIGIN) return error(404, "NOT_FOUND");

    if (url.pathname === `${site}/invitation/access` && method === "POST") {
      const parsed = invitationAccessInputSchema.safeParse(await body(init));
      if (!parsed.success) return error(400, "VALIDATION_ERROR");
      if (parsed.data.accessPin !== PREVIEW_PIN)
        return error(403, "INVITATION_ACCESS_INVALID");
      return json({ sessionToken: SESSION_TOKEN, ...session() });
    }
    if (url.pathname === "/v1/public/invitation/session" && method === "GET")
      return bearer(headers) ? json(session()) : error(401, "UNAUTHORIZED");
    if (
      url.pathname === "/v1/public/invitation/session/leave" &&
      method === "POST"
    )
      return json({ ok: true });
    if (url.pathname === "/v1/public/invitation/rsvp") {
      if (!bearer(headers)) return error(401, "UNAUTHORIZED");
      if (method === "GET") return json(rsvp());
      const parsed = invitationRsvpWriteInputSchema.safeParse(await body(init));
      if (!parsed.success) return error(400, "VALIDATION_ERROR");
      const replay = state.requests[parsed.data.requestId];
      if (replay) return json({ ...JSON.parse(replay), replayed: true });
      const updates = parsed.data.guests;
      const stale = updates.some((update) => {
        const guest = state.guests.find((item) => item.id === update.guestId);
        return !guest || guest.revision !== update.expectedRevision;
      });
      if (stale) return error(409, "RSVP_CONFLICT");
      let changed = false;
      state.guests = state.guests.map((guest) => {
        const update = updates.find((item) => item.guestId === guest.id);
        if (!update || update.state === guest.state) return guest;
        changed = true;
        return { ...guest, state: update.state, revision: guest.revision + 1 };
      });
      const response = {
        requestId: parsed.data.requestId,
        acceptedAt: now().toISOString(),
        result: changed ? "APPLIED" : "NO_CHANGE",
        replayed: false,
        guests: state.guests,
      };
      state.requests[parsed.data.requestId] = JSON.stringify(response);
      commit();
      return json(response);
    }
    if (url.pathname === `${site}/mural`) {
      if (method === "GET")
        return json({
          enabled: true,
          messages: state.messages,
          nextCursor: null,
        });
      const parsed = createPublicSiteMessageRequestSchema.safeParse(
        await body(init),
      );
      if (!parsed.success) return error(400, "VALIDATION_ERROR");
      const replay = state.requests[parsed.data.requestId];
      if (replay) return json({ ...JSON.parse(replay), replayed: true });
      const message = {
        id: `preview-${parsed.data.requestId}`,
        authorName: parsed.data.authorName,
        text: parsed.data.text,
        createdAt: now().toISOString(),
      };
      state.messages = [message, ...state.messages];
      const response = {
        requestId: parsed.data.requestId,
        acceptedAt: message.createdAt,
        replayed: false,
        message,
      };
      state.requests[parsed.data.requestId] = JSON.stringify(response);
      commit();
      return json(response, 201);
    }
    if (url.pathname === `${site}/gifts` && method === "GET") {
      const q = (url.searchParams.get("q") ?? "").trim();
      const needle = q.toLocaleLowerCase("pt-BR");
      const matches = gifts.filter((gift) =>
        `${gift.title} ${gift.description}`
          .toLocaleLowerCase("pt-BR")
          .includes(needle),
      );
      return json({
        siteId: PREVIEW_SITE_ID,
        mode: "demonstration",
        gifts: matches.map((gift, index) => ({
          ...gift,
          siteId: PREVIEW_SITE_ID,
          currency: "BRL",
          image: null,
          sortOrder: index,
        })),
        page: 1,
        pageSize: 20,
        q,
        total: matches.length,
        totalPages: 1,
        hasNext: false,
      });
    }
    return error(404, "NOT_FOUND");
  };
  return fetcher as typeof fetch;
}
