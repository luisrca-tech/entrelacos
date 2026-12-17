import {
  formatTutorialDuration,
  type ResolvedTutorialClip,
  resolveTutorialClip,
  resolveTutorialClips,
  type TutorialClipCatalog,
  type TutorialClipId,
  type TutorialClipTopic,
  tutorialClipCatalog,
  tutorialClipIds,
  tutorialVideoBaseUrlOrDefault,
  tutorialVideoCopy,
} from "@entrelacos/ui/tutorial-video";
import type { SiteArea } from "./adminNavigation";
import type { ReceivingPage } from "./receivingNavigation";

// Clips about paying or receiving money, offered only while money gifts are open.
const paymentClipIds = new Set<TutorialClipId>([
  "gifts-guest-checkout",
  "payouts-activation",
  "payouts-fees-withdrawal",
  "data-privacy",
  "payments-history",
]);

const receivingPageClips: Partial<Record<ReceivingPage, TutorialClipId>> = {
  details: "data-privacy",
  activation: "payouts-activation",
  fees: "payouts-fees-withdrawal",
  withdrawals: "payouts-fees-withdrawal",
  payments: "payments-history",
  settings: "data-privacy",
};

/**
 * The clips linked from a screen's top bar, in order. Receiving steps keep
 * their own links beside each step.
 */
export function tutorialClipIdsForScreen(
  area: SiteArea,
  receivingPage: ReceivingPage,
  paymentsOpen: boolean,
): TutorialClipId[] {
  const ids: TutorialClipId[] = (() => {
    switch (area) {
      case "home":
        return ["panel-overview"];
      case "invitations":
        return ["invitations-rsvp"];
      case "messages":
        return ["messages-and-site"];
      case "gifts":
        // The guest checkout clip sits beside the site visibility notice.
        return ["gifts-create-edit"];
      case "receiving":
      case "receiving-guide": {
        const id =
          area === "receiving" && receivingPage === "overview"
            ? "payments-history"
            : receivingPageClips[receivingPage];
        return id ? [id] : [];
      }
      default:
        return [];
    }
  })();
  return paymentsOpen ? ids : ids.filter((id) => !paymentClipIds.has(id));
}

function baseUrlOptions() {
  // A production build never points people at a local preview server.
  return { allowLoopback: !import.meta.env.PROD };
}

/** One clip, or null while it has no published files. */
export function panelTutorialClip(
  id: TutorialClipId,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip | null {
  return resolveTutorialClip(
    id,
    tutorialVideoBaseUrlOrDefault(import.meta.env.VITE_TUTORIAL_VIDEO_BASE_URL),
    catalog,
    baseUrlOptions(),
  );
}

/** The clip that explains a receiving page or setup step, if published. */
export function receivingTutorialClip(
  page: ReceivingPage,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip | null {
  const id = receivingPageClips[page];
  return id ? panelTutorialClip(id, catalog) : null;
}

/** The screen's header clips that can play; empty while none is published. */
export function panelTutorialClips(
  area: SiteArea,
  receivingPage: ReceivingPage,
  paymentsOpen: boolean,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip[] {
  return resolveTutorialClips(
    tutorialClipIdsForScreen(area, receivingPage, paymentsOpen),
    tutorialVideoBaseUrlOrDefault(import.meta.env.VITE_TUTORIAL_VIDEO_BASE_URL),
    catalog,
    baseUrlOptions(),
  );
}

export function tutorialLinkLabel(
  clip: Pick<ResolvedTutorialClip, "durationSeconds">,
): string {
  return `${tutorialVideoCopy.watchLabel} · ${formatTutorialDuration(clip.durationSeconds)}`;
}

function publishedPanelClips(catalog: TutorialClipCatalog) {
  return resolveTutorialClips(
    tutorialClipIds.filter((id) => catalog[id].topic !== "landing"),
    tutorialVideoBaseUrlOrDefault(import.meta.env.VITE_TUTORIAL_VIDEO_BASE_URL),
    catalog,
    baseUrlOptions(),
  );
}

/** Whether the help area has anything to show (drives its menu and route). */
export function helpAvailable(
  paymentsOpen: boolean,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): boolean {
  return helpTutorialClips(paymentsOpen, catalog).length > 0;
}

/** Every published panel clip, in catalog order. */
export function helpTutorialClips(
  paymentsOpen: boolean,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip[] {
  return publishedPanelClips(catalog).filter(
    (clip) => paymentsOpen || !paymentClipIds.has(clip.id),
  );
}

type HelpTopic = Exclude<TutorialClipTopic, "landing">;

/** pt-BR topic headings of the help area, in display order. */
const helpTopics: { topic: HelpTopic; title: string }[] = [
  { topic: "panel", title: "Painel" },
  { topic: "invitations-and-site", title: "Convites e site" },
  { topic: "payouts", title: "Recebimentos" },
  { topic: "gifts", title: "Presentes" },
];

export function groupClipsByTopic(clips: readonly ResolvedTutorialClip[]) {
  return helpTopics
    .map(({ topic, title }) => ({
      topic,
      title,
      clips: clips.filter((clip) => clip.topic === topic),
    }))
    .filter((group) => group.clips.length > 0);
}
