/** Arrived whole, or as much as the browser wants for now. */
const settled = (video: HTMLVideoElement) =>
  new Promise<void>((resolve) => {
    for (const event of ["suspend", "error"])
      video.addEventListener(event, () => resolve(), { once: true });
  });

/**
 * Fetches the clips of the scene one at a time, the one on show first.
 *
 * Those of the pinned phone (`data-shot`) are held whole in memory: going to
 * another screen would otherwise need range requests, which the static hosting
 * does not answer. The phones beside it only play on, so they start while they arrive.
 */
export function createClipQueue(win: Window) {
  const { document: doc } = win;
  const isLoaded = (video: HTMLVideoElement) => video.hasAttribute("src");
  /** Not asked again until the reader moves. */
  const failed = new Set<HTMLVideoElement>();
  let wanted: readonly HTMLVideoElement[] = [];
  let current: { video: HTMLVideoElement; drop: AbortController } | undefined;

  const hold = async (source: string, signal: AbortSignal) => {
    try {
      const response = await fetch(source, { signal });
      if (response.ok) return URL.createObjectURL(await response.blob());
    } catch {
      // Not held: the browser gets the address and does what it can.
    }
    return source;
  };
  const load = async (video: HTMLVideoElement, signal: AbortSignal) => {
    const { shot, src: source = "" } = video.dataset;
    const url = shot ? await hold(source, signal) : source;
    if (signal.aborted) return;
    const arrival = settled(video);
    video.preload = "auto";
    video.src = url;
    video.load();
    video.addEventListener(
      "error",
      () => {
        failed.add(video);
        video.removeAttribute("src");
      },
      { once: true },
    );
    if (shot) return;
    signal.addEventListener("abort", () => {
      video.removeAttribute("src");
      video.load();
    });
    await arrival;
  };
  const advance = () => {
    if (current) return;
    // Until the page itself is here, only the clip on show competes with it.
    const turn = doc.readyState === "complete" ? wanted : wanted.slice(0, 1);
    const video = turn.find(
      (clip) => clip.dataset.src && !isLoaded(clip) && !failed.has(clip),
    );
    if (!video) return;
    const request = { video, drop: new AbortController() };
    current = request;
    load(video, request.drop.signal).then(() => {
      if (current !== request) return;
      current = undefined;
      advance();
    });
  };
  win.addEventListener("load", advance, { once: true });

  return {
    /**
     * What to have, most urgent first. A clip on its way is dropped when it is
     * no longer wanted, or when the one on show is still missing.
     */
    want(clips: readonly HTMLVideoElement[]) {
      wanted = clips;
      failed.clear();
      const [first] = clips;
      if (
        current &&
        current.video !== first &&
        (!clips.includes(current.video) || !isLoaded(first))
      ) {
        current.drop.abort();
        current = undefined;
      }
      advance();
    },
  };
}
