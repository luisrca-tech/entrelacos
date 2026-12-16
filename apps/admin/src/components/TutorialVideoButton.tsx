import { Dialog, DialogDescription, DialogTitle } from "@entrelacos/ui";
import {
  formatTutorialDuration,
  type ResolvedTutorialClip,
  type TutorialVideoElement,
} from "@entrelacos/ui/tutorial-video";
import { CirclePlay } from "lucide-react";
import { useRef, useState } from "react";
import { AdminButton } from "./AdminButton";
import { AdminDialogContent } from "./AdminDialog";
import { tutorialButtonLabel } from "./panelTutorials";
import { TutorialVideo } from "./TutorialVideo";

/**
 * "Ver como faz" entry for a panel screen. Renders nothing while the screen
 * has no published clip; several clips share one dialog with a short list.
 */
export function TutorialVideoButton({
  clips,
}: {
  clips: readonly ResolvedTutorialClip[];
}) {
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(clips[0]?.id);
  const player = useRef<TutorialVideoElement | null>(null);
  const selected = clips.find((clip) => clip.id === selectedId) ?? clips[0];
  if (!selected) return null;
  const several = clips.length > 1;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) player.current?.pause();
        setOpen(next);
      }}
    >
      <AdminButton
        tone="ghost"
        size="sm"
        className="w-fit"
        onClick={() => setOpen(true)}
      >
        <CirclePlay aria-hidden="true" />
        {tutorialButtonLabel(clips)}
      </AdminButton>
      <AdminDialogContent className="max-w-[760px]">
        <DialogTitle className="font-admin-display text-2xl font-normal">
          {several ? "Vídeos desta tela" : selected.title}
        </DialogTitle>
        <DialogDescription className="m-0 text-admin-text-secondary">
          {several
            ? "Escolha um vídeo curto. As legendas começam ligadas."
            : `Vídeo de ${formatTutorialDuration(selected.durationSeconds)}, com legendas.`}
        </DialogDescription>
        {several && (
          <ul className="m-0 grid list-none gap-2 p-0">
            {clips.map((clip) => (
              <li key={clip.id}>
                <button
                  type="button"
                  aria-pressed={clip.id === selected.id}
                  onClick={() => {
                    player.current?.pause();
                    setSelectedId(clip.id);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-admin-border bg-admin-surface px-3 py-2 text-left text-sm font-semibold text-admin-text transition-colors hover:bg-admin-subtle motion-reduce:transition-none aria-pressed:border-admin-accent aria-pressed:bg-admin-accent-subtle aria-pressed:text-admin-accent-hover"
                >
                  <span>{clip.title}</span>
                  <span className="shrink-0 font-normal text-admin-text-secondary">
                    {formatTutorialDuration(clip.durationSeconds)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <TutorialVideo key={selected.id} clip={selected} ref={player} />
      </AdminDialogContent>
    </Dialog>
  );
}
