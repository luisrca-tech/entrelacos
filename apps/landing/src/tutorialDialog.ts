import {
  defineTutorialVideoElement,
  formatTutorialDuration,
  type ResolvedTutorialClip,
  type TutorialVideoElement,
  tutorialVideoTagName,
} from "@entrelacos/ui/tutorial-video";

/** pt-BR action text of the links that open a narrated clip. */
const watchLabel = "Ver como funciona";

export type TutorialTrigger = {
  label: string;
  title: string;
  data: Record<`data-${string}`, string>;
};

/**
 * What a "▶ Ver como funciona · 45 s" trigger renders, or null while the clip
 * is unpublished (no link at all).
 */
export function tutorialTrigger(
  clip: ResolvedTutorialClip | null | undefined,
): TutorialTrigger | null {
  if (!clip) return null;
  return {
    label: `${watchLabel} · ${formatTutorialDuration(clip.durationSeconds)}`,
    title: clip.title,
    data: {
      "data-tutorial-open": "",
      "data-tutorial-title": clip.title,
      "data-tutorial-src": clip.videoUrl,
      "data-tutorial-poster": clip.posterUrl,
      "data-tutorial-captions": clip.captionsUrl ?? "",
    },
  };
}

/**
 * Wires every `[data-tutorial-open]` trigger to the page's single
 * `<dialog data-tutorial-dialog>`. The player is created on open and removed
 * on close, so closing (button, Esc or backdrop) always stops playback and
 * focus returns to the trigger that opened it.
 */
export function mountTutorialDialog(doc: Document): void {
  const dialog = doc.querySelector<HTMLDialogElement>("[data-tutorial-dialog]");
  const slot = dialog?.querySelector<HTMLElement>(
    "[data-tutorial-dialog-player]",
  );
  if (!dialog || !slot) return;
  const heading = dialog.querySelector("[data-tutorial-dialog-title]");
  let opener: HTMLElement | null = null;

  const finish = () => {
    const player =
      slot.querySelector<TutorialVideoElement>(tutorialVideoTagName);
    player?.pause();
    slot.replaceChildren();
    opener?.focus();
    opener = null;
  };
  const close = () => {
    if (typeof dialog.close === "function") dialog.close();
    else if (dialog.hasAttribute("open")) {
      dialog.removeAttribute("open");
      finish();
    }
  };

  dialog.addEventListener("close", finish);
  dialog.addEventListener("click", (event) => {
    // A click on the dialog box itself, outside its content, is the backdrop.
    if (event.target === dialog) close();
  });
  for (const button of dialog.querySelectorAll("[data-tutorial-close]"))
    button.addEventListener("click", close);
  doc.addEventListener("keydown", (event) => {
    // Native modal dialogs close on Esc themselves; this covers the fallback.
    if (
      event.key === "Escape" &&
      typeof dialog.showModal !== "function" &&
      dialog.hasAttribute("open")
    )
      close();
  });

  for (const trigger of doc.querySelectorAll<HTMLElement>(
    "[data-tutorial-open]",
  )) {
    trigger.hidden = false;
    trigger.addEventListener("click", () => {
      const { tutorialTitle, tutorialSrc, tutorialPoster, tutorialCaptions } =
        trigger.dataset;
      if (!tutorialSrc || !tutorialPoster) return;
      defineTutorialVideoElement();
      const player = doc.createElement(tutorialVideoTagName);
      player.className = "tutorial-video";
      player.setAttribute("mode", "narrated");
      player.setAttribute("src", tutorialSrc);
      player.setAttribute("poster", tutorialPoster);
      if (tutorialCaptions) player.setAttribute("captions", tutorialCaptions);
      if (tutorialTitle) player.setAttribute("label", tutorialTitle);
      if (heading) heading.textContent = tutorialTitle ?? "";
      slot.replaceChildren(player);
      opener = trigger;
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    });
  }
}
