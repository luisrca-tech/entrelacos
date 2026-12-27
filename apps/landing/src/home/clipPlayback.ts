/** A clip starts, and is only then fetched, once this much of it is on screen. */
const STARTS_AT = 0.4;

/**
 * Plays every `[data-loop]` video from the moment a good part of it is on
 * screen, holds it where it was once it is gone, and lets people pause it.
 * Inside `[data-steps]` it also waits for its step of the scene. Under reduced
 * motion nothing starts by itself: the poster stays until the person presses
 * play.
 */
export function mountClipPlayback(
  doc: Document,
  reducedMotion: boolean,
): () => void {
  const clips = [...doc.querySelectorAll<HTMLElement>("[data-loop]")];
  const held = new WeakSet<HTMLElement>();

  const videoOf = (clip: HTMLElement) =>
    clip.querySelector<HTMLVideoElement>("video");
  const sync = (clip: HTMLElement) => {
    const paused = videoOf(clip)?.paused ?? true;
    clip.toggleAttribute("data-paused", paused);
    clip
      .querySelector("[data-loop-toggle]")
      ?.setAttribute("aria-label", paused ? "Tocar vídeo" : "Pausar vídeo");
  };
  const start = (clip: HTMLElement) =>
    videoOf(clip)
      ?.play()
      .catch(() => sync(clip));

  const inView = new WeakSet<Element>();
  const follow = (clip: HTMLElement) => {
    const waiting = clip.closest("[data-steps]:not([data-on])");
    if (waiting) videoOf(clip)?.pause();
    else if (inView.has(clip) && !held.has(clip)) start(clip);
  };
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        const clip = target as HTMLElement;
        if (!isIntersecting) {
          inView.delete(clip);
          videoOf(clip)?.pause();
        } else if (intersectionRatio >= STARTS_AT) {
          inView.add(clip);
          follow(clip);
        }
      }
    },
    { threshold: [0, STARTS_AT] },
  );
  const turns = new MutationObserver((changes) => {
    for (const { target } of changes)
      for (const clip of (target as HTMLElement).querySelectorAll<HTMLElement>(
        "[data-loop]",
      ))
        follow(clip);
  });

  for (const clip of clips) {
    const video = videoOf(clip);
    if (!video) continue;
    if (reducedMotion) held.add(clip);
    video.addEventListener("play", () => sync(clip));
    video.addEventListener("pause", () => sync(clip));
    clip.querySelector("[data-loop-toggle]")?.addEventListener("click", () => {
      if (video.paused) {
        held.delete(clip);
        start(clip);
      } else {
        held.add(clip);
        video.pause();
      }
    });
    sync(clip);
    observer.observe(clip);
    const sheet = clip.closest("[data-steps]");
    if (sheet) turns.observe(sheet, { attributeFilter: ["data-on"] });
  }
  return () => {
    observer.disconnect();
    turns.disconnect();
  };
}
