import {
  defineTutorialVideoElement,
  type ResolvedTutorialClip,
  type TutorialVideoElement,
  tutorialVideoTagName,
} from "@entrelacos/ui/tutorial-video";
import { type Ref, useEffect, useRef } from "react";

/**
 * React host for the shared `<tutorial-video>` element. The element is created
 * on the client only (it extends HTMLElement), so server rendering emits an
 * empty, ratio-sized frame.
 */
export function TutorialVideo({
  clip,
  ref,
}: {
  clip: ResolvedTutorialClip;
  ref?: Ref<TutorialVideoElement | null>;
}) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    defineTutorialVideoElement();
    const element = document.createElement(
      tutorialVideoTagName,
    ) as TutorialVideoElement;
    element.setAttribute("src", clip.videoUrl);
    element.setAttribute("poster", clip.posterUrl);
    element.setAttribute("label", clip.title);
    element.setAttribute("mode", clip.kind);
    if (clip.captionsUrl) element.setAttribute("captions", clip.captionsUrl);
    element.className =
      "[--tutorial-video-accent:var(--color-admin-accent)] [--tutorial-video-accent-subtle:var(--color-admin-accent-subtle)] [--tutorial-video-accent-text:var(--color-admin-accent-hover)] [--tutorial-video-border:var(--color-admin-border)] [--tutorial-video-focus:var(--color-admin-accent)] [--tutorial-video-surface:var(--color-admin-surface)] [--tutorial-video-text:var(--color-admin-text)]";
    container.replaceChildren(element);
    if (typeof ref === "function") ref(element);
    else if (ref) ref.current = element;
    return () => {
      element.pause();
      element.remove();
      if (typeof ref === "function") ref(null);
      else if (ref) ref.current = null;
    };
  }, [clip, ref]);
  return <div ref={host} className="min-w-0" />;
}
