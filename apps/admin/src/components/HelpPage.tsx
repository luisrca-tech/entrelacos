import {
  formatTutorialDuration,
  type ResolvedTutorialClip,
} from "@entrelacos/ui/tutorial-video";
import { CirclePlay } from "lucide-react";
import { groupClipsByTopic } from "./panelTutorials";
import { TutorialVideoDialog } from "./TutorialVideoDialog";

/** Every published tutorial clip of the panel, grouped by topic. */
export function HelpPage({
  clips,
}: {
  clips: readonly ResolvedTutorialClip[];
}) {
  const groups = groupClipsByTopic(clips);
  if (!groups.length)
    return (
      <p role="status" className="m-0 text-admin-text-secondary">
        Nenhum vídeo disponível no momento.
      </p>
    );
  return (
    <div className="grid max-w-[720px] gap-8" data-area="help">
      {groups.map((group) => (
        <section
          key={group.topic}
          aria-labelledby={`help-${group.topic}`}
          className="grid gap-3"
        >
          <h2
            id={`help-${group.topic}`}
            className="m-0 text-sm font-bold uppercase tracking-[0.06em] text-admin-text-secondary"
          >
            {group.title}
          </h2>
          <ul className="m-0 grid list-none gap-2 p-0">
            {group.clips.map((clip) => (
              <li key={clip.id}>
                <TutorialVideoDialog
                  clip={clip}
                  trigger={
                    <button
                      type="button"
                      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-admin-border bg-admin-surface px-4 py-3 text-left text-admin-text transition-colors hover:bg-admin-subtle motion-reduce:transition-none"
                    />
                  }
                >
                  <CirclePlay
                    aria-hidden="true"
                    className="size-5 shrink-0 text-admin-accent"
                  />
                  <span className="min-w-0 flex-1 font-semibold">
                    {clip.title}
                  </span>
                  <span className="shrink-0 text-sm text-admin-text-secondary">
                    {formatTutorialDuration(clip.durationSeconds)}
                  </span>
                </TutorialVideoDialog>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
