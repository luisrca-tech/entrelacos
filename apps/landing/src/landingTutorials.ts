import {
  type ResolvedTutorialClip,
  resolveTutorialClip,
  type TutorialClipCatalog,
  type TutorialClipId,
  tutorialBaseUrl,
  tutorialClipCatalog,
} from "@entrelacos/ui/tutorial-video";

type Environment = Record<string, string | undefined>;

export type LandingTutorial = {
  clip: ResolvedTutorialClip;
  /** pt-BR caption drawn over a muted loop. */
  overlay: string;
};

const placements = {
  howItWorks: { id: "landing-how-it-works", overlay: "" },
  site: { id: "landing-loop-site", overlay: "No celular do convidado" },
  gifts: { id: "landing-loop-gifts", overlay: "Na tela do convidado" },
  payouts: { id: "landing-loop-payouts", overlay: "No painel do casal" },
} as const satisfies Record<string, { id: TutorialClipId; overlay: string }>;

type Placement = keyof typeof placements;

/**
 * The landing's tutorial videos, each null while its clip is unpublished, so
 * the page renders exactly as before. PUBLIC_TUTORIAL_VIDEO_BASE_URL selects
 * the hosting folder; a production build never points at a local server.
 */
/** A catalog clip shown on the landing outside the fixed placements (FAQ). */
export function landingTutorialClip(
  env: Environment,
  production: boolean,
  id: TutorialClipId,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip | null {
  return resolveTutorialClip(id, env.PUBLIC_TUTORIAL_VIDEO_BASE_URL, catalog, {
    allowLoopback: !production,
  });
}

export function landingTutorials(
  env: Environment,
  production: boolean,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): Record<Placement, LandingTutorial | null> {
  const base = tutorialBaseUrl(env.PUBLIC_TUTORIAL_VIDEO_BASE_URL, {
    allowLoopback: !production,
  });
  const resolve = (placement: Placement) => {
    const { id, overlay } = placements[placement];
    const clip = base ? resolveTutorialClip(id, base.href, catalog) : null;
    return clip ? { clip, overlay } : null;
  };
  return {
    howItWorks: resolve("howItWorks"),
    site: resolve("site"),
    gifts: resolve("gifts"),
    payouts: resolve("payouts"),
  };
}
