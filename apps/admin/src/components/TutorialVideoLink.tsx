import type { ResolvedTutorialClip } from "@entrelacos/ui/tutorial-video";
import { tutorialLinkLabel } from "./panelTutorials";
import { TutorialVideoDialog } from "./TutorialVideoDialog";

/**
 * Discreet "▶ Ver como faz · 45 s" link that opens the clip in a dialog.
 * Renders nothing while the clip has no published files.
 */
export function TutorialVideoLink({
  clip,
  className = "",
}: {
  clip: ResolvedTutorialClip | null;
  className?: string;
}) {
  if (!clip) return null;
  return (
    <TutorialVideoDialog
      clip={clip}
      trigger={
        <button
          type="button"
          title={clip.title}
          className={`inline-flex min-h-9 w-fit items-center gap-1.5 rounded-md bg-transparent px-1 text-sm font-semibold whitespace-nowrap text-admin-accent-hover underline-offset-4 hover:underline ${className}`.trim()}
        />
      }
    >
      <span aria-hidden="true">▶</span>
      {tutorialLinkLabel(clip)}
      <span className="sr-only">: {clip.title}</span>
    </TutorialVideoDialog>
  );
}
