import { Dialog, DialogTitle, DialogTrigger } from "@entrelacos/ui";
import type {
  ResolvedTutorialClip,
  TutorialVideoElement,
} from "@entrelacos/ui/tutorial-video";
import { type ReactElement, type ReactNode, useRef } from "react";
import { AdminDialogContent } from "./AdminDialog";
import { TutorialVideo } from "./TutorialVideo";

/**
 * Opens one clip in the responsive admin dialog (full screen on phones). The
 * trigger keeps focus ownership: closing (button or Esc) returns focus to it.
 */
export function TutorialVideoDialog({
  clip,
  trigger,
  children,
}: {
  clip: ResolvedTutorialClip;
  trigger: ReactElement;
  children: ReactNode;
}) {
  const player = useRef<TutorialVideoElement | null>(null);
  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) player.current?.pause();
      }}
    >
      <DialogTrigger render={trigger}>{children}</DialogTrigger>
      <AdminDialogContent className="max-w-[760px]">
        <DialogTitle className="font-admin-display text-2xl font-normal">
          {clip.title}
        </DialogTitle>
        <TutorialVideo clip={clip} ref={player} />
      </AdminDialogContent>
    </Dialog>
  );
}
