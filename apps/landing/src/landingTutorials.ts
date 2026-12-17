import {
  type ResolvedTutorialClip,
  resolveTutorialClip,
  type TutorialClipCatalog,
  type TutorialClipId,
  tutorialClipCatalog,
  tutorialVideoBaseUrlOrDefault,
} from "@entrelacos/ui/tutorial-video";

type Environment = Record<string, string | undefined>;

/**
 * A catalog clip for the landing, null while it has no files, so its link is
 * left out. Clips come from the production folder unless
 * PUBLIC_TUTORIAL_VIDEO_BASE_URL names another one; a production build never
 * points at a local server.
 */
export function landingTutorialClip(
  env: Environment,
  production: boolean,
  id: TutorialClipId,
  catalog: TutorialClipCatalog = tutorialClipCatalog,
): ResolvedTutorialClip | null {
  return resolveTutorialClip(
    id,
    tutorialVideoBaseUrlOrDefault(env.PUBLIC_TUTORIAL_VIDEO_BASE_URL),
    catalog,
    { allowLoopback: !production },
  );
}
