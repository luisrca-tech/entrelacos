/**
 * The single source of truth for the tutorial clips shown in the couple panel
 * and on the marketing landing.
 *
 * Files are hosted under one public base URL: the production R2 folder by
 * default, or the folder an app's public build variable names. A clip renders
 * only when that base URL is usable and the entry names its files, so setting
 * an entry's files back to `null` hides it everywhere. Each clip lives at
 * `<panel|landing>/<id>/<id>.{mp4,jpg}`, plus `<id>.vtt` for narrated clips;
 * `durationSeconds` is the real length rounded to the second.
 */

/** Public R2 folder that serves the tutorial clips in production. */
export const productionTutorialVideoBaseUrl =
  "https://media.entrelacosbr.site/tutorials/v1/";

/**
 * The configured base URL, or the production folder when the build variable
 * is unset or empty. An explicitly set folder always wins.
 */
export function tutorialVideoBaseUrlOrDefault(
  value: string | null | undefined,
): string {
  return value?.trim() || productionTutorialVideoBaseUrl;
}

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

function files(
  area: "panel" | "landing",
  id: TutorialClipId,
  captions: boolean,
) {
  const path = `${area}/${id}/${id}`;
  return {
    video: `${path}.mp4`,
    poster: `${path}.jpg`,
    captions: captions ? `${path}.vtt` : null,
  };
}

export const tutorialClipCatalog: TutorialClipCatalog = {
  "panel-overview": {
    title: "Visão geral do painel",
    durationSeconds: 51,
    kind: "narrated",
    topic: "panel",
    ...files("panel", "panel-overview", true),
  },
  "invitations-rsvp": {
    title: "Convites e confirmações",
    durationSeconds: 63,
    kind: "narrated",
    topic: "invitations-and-site",
    ...files("panel", "invitations-rsvp", true),
  },
  "messages-and-site": {
    title: "Mensagens e mural do site",
    durationSeconds: 39,
    kind: "narrated",
    topic: "invitations-and-site",
    ...files("panel", "messages-and-site", true),
  },
  "payouts-activation": {
    title: "Ativar os recebimentos",
    durationSeconds: 75,
    kind: "narrated",
    topic: "payouts",
    ...files("panel", "payouts-activation", true),
  },
  "payouts-fees-withdrawal": {
    title: "Taxas e saques",
    durationSeconds: 75,
    kind: "narrated",
    topic: "payouts",
    ...files("panel", "payouts-fees-withdrawal", true),
  },
  "data-privacy": {
    title: "Como usamos os seus dados",
    durationSeconds: 58,
    kind: "narrated",
    topic: "payouts",
    ...files("panel", "data-privacy", true),
  },
  "gifts-create-edit": {
    title: "Criar e editar presentes",
    durationSeconds: 70,
    kind: "narrated",
    topic: "gifts",
    ...files("panel", "gifts-create-edit", true),
  },
  "gifts-guest-checkout": {
    title: "Como o convidado presenteia",
    durationSeconds: 53,
    kind: "narrated",
    topic: "gifts",
    ...files("panel", "gifts-guest-checkout", true),
  },
  "payments-history": {
    title: "Histórico de pagamentos",
    durationSeconds: 30,
    kind: "narrated",
    topic: "payouts",
    ...files("panel", "payments-history", true),
  },
  "landing-how-it-works": {
    title: "Como funciona o Entrelaços",
    durationSeconds: 59,
    kind: "narrated",
    topic: "landing",
    ...files("landing", "landing-how-it-works", true),
  },
  "landing-loop-site": {
    title: "O site do casamento no celular",
    durationSeconds: 12,
    kind: "loop",
    topic: "landing",
    ...files("landing", "landing-loop-site", false),
  },
  "landing-loop-gifts": {
    title: "Um convidado escolhendo um presente",
    durationSeconds: 12,
    kind: "loop",
    topic: "landing",
    ...files("landing", "landing-loop-gifts", false),
  },
  "landing-loop-payouts": {
    title: "Saldo e saque no painel do casal",
    durationSeconds: 12,
    kind: "loop",
    topic: "landing",
    ...files("landing", "landing-loop-payouts", false),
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
