/**
 * The single source of truth for the tutorial clips shown in the couple panel
 * and on the marketing landing.
 *
 * Files are hosted under one public base URL (each app reads it from its own
 * public build variable). A clip renders only when that base URL is usable and
 * the entry names its files; until then it stays hidden everywhere, so the
 * catalog can ship before the recordings exist. To enable a clip, set its
 * `video` and `poster` file names (and `captions` for narrated clips) and
 * update `durationSeconds` to the real length.
 */

export const tutorialClipIds = [
  "panel-overview",
  "invitations-rsvp",
  "messages-and-site",
  "payouts-activation",
  "payouts-fees-withdrawal",
  "data-privacy",
  "gifts-create-edit",
  "gifts-guest-checkout",
  "payments-history",
  "landing-how-it-works",
  "landing-loop-site",
  "landing-loop-gifts",
  "landing-loop-payouts",
] as const;

export type TutorialClipId = (typeof tutorialClipIds)[number];

/** `narrated`: voice, controls and pt-BR captions. `loop`: silent background loop. */
export type TutorialClipKind = "narrated" | "loop";

/** Where a clip is listed: the panel help groups by the first four. */
export type TutorialClipTopic =
  | "panel"
  | "invitations-and-site"
  | "payouts"
  | "gifts"
  | "landing";

export type TutorialClipEntry = {
  /** pt-BR title shown to people (dialog list, accessible name). */
  title: string;
  /** Length used in the "Ver como faz (45 s)" label. */
  durationSeconds: number;
  kind: TutorialClipKind;
  topic: TutorialClipTopic;
  /** MP4 file name, relative to the base URL. `null` keeps the clip hidden. */
  video: string | null;
  /** Poster image file name, relative to the base URL. Required. */
  poster: string | null;
  /** pt-BR WebVTT file name. Required for narrated clips, unused by loops. */
  captions: string | null;
};

export type TutorialClipCatalog = Record<TutorialClipId, TutorialClipEntry>;

export type ResolvedTutorialClip = {
  id: TutorialClipId;
  title: string;
  durationSeconds: number;
  kind: TutorialClipKind;
  topic: TutorialClipTopic;
  videoUrl: string;
  posterUrl: string;
  captionsUrl: string | null;
};

const hidden = { video: null, poster: null, captions: null } as const;

// Durations are planning estimates until the recordings exist.
export const tutorialClipCatalog: TutorialClipCatalog = {
  "panel-overview": {
    title: "Visão geral do painel",
    durationSeconds: 60,
    kind: "narrated",
    topic: "panel",
    ...hidden,
  },
  "invitations-rsvp": {
    title: "Convites e confirmações",
    durationSeconds: 70,
    kind: "narrated",
    topic: "invitations-and-site",
    ...hidden,
  },
  "messages-and-site": {
    title: "Mensagens e mural do site",
    durationSeconds: 45,
    kind: "narrated",
    topic: "invitations-and-site",
    ...hidden,
  },
  "payouts-activation": {
    title: "Ativar os recebimentos",
    durationSeconds: 70,
    kind: "narrated",
    topic: "payouts",
    ...hidden,
  },
  "payouts-fees-withdrawal": {
    title: "Taxas e saques",
    durationSeconds: 60,
    kind: "narrated",
    topic: "payouts",
    ...hidden,
  },
  "data-privacy": {
    title: "Como usamos os seus dados",
    durationSeconds: 45,
    kind: "narrated",
    topic: "payouts",
    ...hidden,
  },
  "gifts-create-edit": {
    title: "Criar e editar presentes",
    durationSeconds: 60,
    kind: "narrated",
    topic: "gifts",
    ...hidden,
  },
  "gifts-guest-checkout": {
    title: "Como o convidado presenteia",
    durationSeconds: 45,
    kind: "narrated",
    topic: "gifts",
    ...hidden,
  },
  "payments-history": {
    title: "Histórico de pagamentos",
    durationSeconds: 45,
    kind: "narrated",
    topic: "payouts",
    ...hidden,
  },
  "landing-how-it-works": {
    title: "Como funciona o Entrelaços",
    durationSeconds: 90,
    kind: "narrated",
    topic: "landing",
    ...hidden,
  },
  "landing-loop-site": {
    title: "O site do casamento no celular",
    durationSeconds: 12,
    kind: "loop",
    topic: "landing",
    ...hidden,
  },
  "landing-loop-gifts": {
    title: "Um convidado escolhendo um presente",
    durationSeconds: 12,
    kind: "loop",
    topic: "landing",
    ...hidden,
  },
  "landing-loop-payouts": {
    title: "Saldo e saque no painel do casal",
    durationSeconds: 12,
    kind: "loop",
    topic: "landing",
    ...hidden,
  },
};

const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
// A plain relative file name or sub-path: no scheme, query, parent or root.
const safeFileName = /^(?!.*\.\.)[A-Za-z0-9_][A-Za-z0-9_./-]*$/;

/**
 * The base folder URL, or null when it cannot host clips: HTTPS only, plain
 * HTTP only for a loopback preview server (when allowed), never with
 * credentials.
 */
export type TutorialBaseUrlOptions = {
  /** Allow plain HTTP on a loopback preview server. Off for production builds. */
  allowLoopback?: boolean;
};

export function tutorialBaseUrl(
  value: string | null | undefined,
  { allowLoopback = true }: TutorialBaseUrlOptions = {},
): URL | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const loopback = loopbackHosts.has(url.hostname);
  if (loopback && !allowLoopback) return null;
  const secure =
    url.protocol === "https:" || (url.protocol === "http:" && loopback);
  if (!secure || url.username || url.password) return null;
  url.search = "";
  url.hash = "";
  if (!url.pathname.endsWith("/")) url.pathname = `${url.pathname}/`;
  return url;
}

function fileUrl(base: URL, name: string | null): string | null {
  if (!name || !safeFileName.test(name)) return null;
  return new URL(name, base).href;
}

/** The clip with absolute file URLs, or null while it must stay hidden. */
export function resolveTutorialClip(
  id: TutorialClipId,
  baseUrl: string | null | undefined,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
  options?: TutorialBaseUrlOptions,
): ResolvedTutorialClip | null {
  const base = tutorialBaseUrl(baseUrl, options);
  const entry = catalog[id];
  if (!base || !entry) return null;
  const videoUrl = fileUrl(base, entry.video);
  const posterUrl = fileUrl(base, entry.poster);
  const captionsUrl =
    entry.kind === "narrated" ? fileUrl(base, entry.captions) : null;
  if (!videoUrl || !posterUrl) return null;
  if (entry.kind === "narrated" && !captionsUrl) return null;
  return {
    id,
    title: entry.title,
    durationSeconds: entry.durationSeconds,
    kind: entry.kind,
    topic: entry.topic,
    videoUrl,
    posterUrl,
    captionsUrl,
  };
}

/** The visible clips among `ids`, in the same order. */
export function resolveTutorialClips(
  ids: readonly TutorialClipId[],
  baseUrl: string | null | undefined,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
  options?: TutorialBaseUrlOptions,
): ResolvedTutorialClip[] {
  return ids.flatMap(
    (id) => resolveTutorialClip(id, baseUrl, catalog, options) ?? [],
  );
}

/** "45 s", "1 min", "1 min 10 s". */
export function formatTutorialDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (!minutes) return `${rest} s`;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}
