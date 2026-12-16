import {
  formatTutorialDuration,
  type ResolvedTutorialClip,
  resolveTutorialClips,
  type TutorialClipCatalog,
  type TutorialClipId,
  tutorialClipCatalog,
  tutorialVideoCopy,
} from "@entrelacos/ui/tutorial-video";
import type { SiteArea } from "./adminNavigation";
import type { ReceivingPage } from "./receivingNavigation";

const receivingClips: TutorialClipId[] = [
  "payouts-activation",
  "payouts-fees-withdrawal",
  "data-privacy",
];

/** The clips that explain a panel screen, in the order they are offered. */
export function tutorialClipIdsForScreen(
  area: SiteArea,
  receivingPage: ReceivingPage,
): TutorialClipId[] {
  switch (area) {
    case "home":
      return ["panel-overview"];
    case "invitations":
      return ["invitations-rsvp"];
    case "messages":
      return ["messages-and-site"];
    case "gifts":
      return ["gifts-create-edit", "gifts-guest-checkout"];
    case "receiving":
    case "receiving-guide":
      return receivingPage === "payments"
        ? ["payments-history"]
        : receivingClips;
    default:
      return [];
  }
}

/** The screen's clips that can play; empty while no file is published. */
export function panelTutorialClips(
  area: SiteArea,
  receivingPage: ReceivingPage,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip[] {
  return resolveTutorialClips(
    tutorialClipIdsForScreen(area, receivingPage),
    import.meta.env.VITE_TUTORIAL_VIDEO_BASE_URL,
    catalog,
  );
}

export function tutorialButtonLabel(
  clips: readonly Pick<ResolvedTutorialClip, "durationSeconds">[],
): string {
  const detail =
    clips.length === 1 && clips[0]
      ? formatTutorialDuration(clips[0].durationSeconds)
      : `${clips.length} vídeos`;
  return `${tutorialVideoCopy.watchLabel} (${detail})`;
}
