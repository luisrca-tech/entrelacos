import { localToUtc } from "./runtime/timeZones";

export type RouteLink = { label: string; href: string };
export type ImageMedia = {
  src: string;
  alt: string;
  width: number;
  height: number;
};
export type SiteIdentity = { name: string; href: string };
export type PageSeo = {
  title: string;
  description: string;
  canonical: string;
  robots: "index, follow" | "noindex, nofollow";
  socialImage: { url: string; alt: string };
};
export type DockIcon =
  | "letter"
  | "calendar"
  | "map"
  | "plane"
  | "bed"
  | "passport"
  | "sun"
  | "bag"
  | "gift"
  | "chat"
  | "check";
export type DockLink = RouteLink & { icon: DockIcon; emphasis?: boolean };
export type FooterContent = {
  names: string;
  dateLabel: string;
  placeLabel: string;
  links: RouteLink[];
  copyright: string;
  attribution: string;
};
export type RouteLayoutProps = {
  locale: string;
  site: SiteIdentity;
  seo: PageSeo;
  /** The site's pages, shown as a switch at the top. */
  pages: RouteLink[];
  currentPage: string;
  /** The page opens on a dark cover: the top bar is light from the first paint. */
  darkTop?: boolean;
  /** In-page shortcuts in the bottom dock. */
  dock: DockLink[];
  dockLabel?: string;
  footer?: FooterContent;
};

export type BoardRow = { label: string; value: string };
export type CoverContent = {
  id: string;
  eyebrow: string;
  names: [string, string];
  board: BoardRow[];
  boardLabel: string;
  /** YYYY-MM-DD at the destination, for the countdown. */
  date: string;
  timeZone: string;
  /** Fills the cover; keep the couple to the right, the names sit on the left. */
  photo: ImageMedia;
  actions: [RouteLink, RouteLink?];
};

export type PostcardContent = {
  id: string;
  title: string;
  paragraphs: string[];
  signature: string;
  photo: ImageMedia;
  stamp: { code: string; caption: string };
  postmark: { top: string; bottom: string };
};

export type WeekendEvent = {
  id: string;
  time: string;
  title: string;
  place: string;
  body?: string;
  dress?: string;
  /** Wall-clock time at the destination, YYYY-MM-DDTHH:mm. */
  start: string;
  end: string;
};
export type WeekendDay = {
  id: string;
  weekday: string;
  dateLabel: string;
  title: string;
  events: WeekendEvent[];
};
export type WeekendContent = {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  timeZone: string;
  days: WeekendDay[];
  calendar: {
    label: string;
    fileName: string;
    calendarName: string;
    uidDomain: string;
    note?: string;
  };
};

export type VenueContent = {
  id: string;
  eyebrow: string;
  title: string;
  name: string;
  area: string;
  body: string;
  note?: string;
  mapEmbedUrl: string;
  mapTitle: string;
  directions: RouteLink;
};

export type GuideTeaserContent = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  link: RouteLink;
  facts: { label: string; value: string; href: string }[];
};

export type GuideCoverContent = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  route: {
    from: string;
    fromLabel: string;
    to: string;
    toLabel: string;
    end: string;
  };
  clock: {
    homeZone: string;
    homeLabel: string;
    destinationZone: string;
    destinationLabel: string;
    differenceLabel: string;
    /** Instant used for the text rendered before scripts run. */
    referenceInstant: string;
  };
  index: RouteLink[];
};

export type ArrivalContent = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  airport: { code: string; name: string; facts: BoardRow[] };
  options: {
    id: string;
    title: string;
    duration: string;
    body: string;
    steps?: string[];
  }[];
  note?: string;
};

export type StayContent = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  areas: {
    id: string;
    name: string;
    distance: string;
    body: string;
    search: RouteLink;
  }[];
  block?: { title: string; body: string; code: string; note: string };
};

export type ChecklistContent = {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  storageKey: string;
  progressLabel: string;
  items: { id: string; label: string; detail?: string; source?: RouteLink }[];
  footnote?: string;
};

export type EssentialsContent = {
  id: string;
  eyebrow: string;
  title: string;
  tiles: { id: string; label: string; value: string; detail: string }[];
  packing: { title: string; items: string[] };
  footnote?: string;
};

export type OutingsContent = {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  places: { id: string; name: string; area: string; body: string }[];
};

export type SectionContent = {
  id: string;
  eyebrow?: string;
  title: string;
  description?: string;
};

function fail(message: string): never {
  throw new Error(`Rota do Sim: ${message}`);
}

function requireText(value: unknown, field: string) {
  if (typeof value !== "string" || value.trim() === "")
    fail(`${field} must be non-empty text`);
}

function uniqueIds(ids: string[], field: string) {
  const seen = new Set<string>();
  for (const id of ids) {
    requireText(id, `${field} id`);
    if (seen.has(id)) fail(`${field} repeats id ${id}`);
    seen.add(id);
  }
}

const SAFE_HREF = /^(?:#[A-Za-z][\w-]*|\/[\w\-/.#]*|https:\/\/[^\s]+)$/;

function requireHref(href: string, field: string) {
  if (!SAFE_HREF.test(href))
    fail(`${field} href is not a page, anchor or HTTPS link`);
}

function requireZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone });
  } catch {
    fail(`unknown time zone ${timeZone}`);
  }
}

export function validateRouteLayoutProps(props: RouteLayoutProps) {
  requireText(props.site.name, "site.name");
  requireText(props.seo.title, "seo.title");
  if (props.pages.length === 0) fail("pages must not be empty");
  for (const page of [...props.pages, ...props.dock])
    requireHref(page.href, page.label);
  if (!props.pages.some((page) => page.href === props.currentPage))
    fail("currentPage must be one of pages");
  if (props.footer)
    for (const link of props.footer.links) requireHref(link.href, link.label);
}

export function validateCoverContent(content: CoverContent) {
  requireText(content.names[0], "cover.names");
  requireText(content.names[1], "cover.names");
  if (content.board.length === 0) fail("cover.board must not be empty");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(content.date))
    fail("cover.date must be YYYY-MM-DD");
  requireZone(content.timeZone);
  for (const action of content.actions)
    if (action) requireHref(action.href, action.label);
}

export function validateWeekendContent(content: WeekendContent) {
  requireZone(content.timeZone);
  if (content.days.length === 0) fail("weekend.days must not be empty");
  uniqueIds(
    content.days.map((day) => day.id),
    "weekend day",
  );
  const events = content.days.flatMap((day) => day.events);
  if (events.length === 0) fail("weekend needs at least one event");
  uniqueIds(
    events.map((event) => event.id),
    "weekend event",
  );
  for (const event of events) {
    const start = localToUtc(event.start, content.timeZone);
    const end = localToUtc(event.end, content.timeZone);
    if (end <= start) fail(`${event.id} must end after it starts`);
  }
}

export function validateChecklistContent(content: ChecklistContent) {
  requireText(content.storageKey, "storageKey");
  if (content.items.length === 0) fail("checklist items must not be empty");
  uniqueIds(
    content.items.map((item) => item.id),
    "checklist item",
  );
}

export function validateIds(ids: string[], field: string) {
  uniqueIds(ids, field);
}
