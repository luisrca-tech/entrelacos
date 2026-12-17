import { createPlayhead, ease, type Topic, topicFade } from "./playhead";

export type Range = [start: number, end: number];

/** Clips start loading this many screens before they are needed. */
const LOOK_AHEAD = 2.5;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Share of a pinned scene already scrolled, from its top edge and height. */
export function sceneProgress(top: number, height: number, viewport: number) {
  const distance = height - viewport;
  if (distance <= 0) return top < 0 ? 1 : 0;
  return clamp(-top / distance);
}

/** Share of `span` covered when its scene is at `progress`. */
export const spanProgress = (progress: number, [start, end]: Range) =>
  end > start
    ? clamp((progress - start) / (end - start))
    : Number(progress >= start);

/** The clip follows the scroll in a straight line: it never waits. */
export const clipTimeAt = (share: number, [from, to]: Range) =>
  from + (to - from) * clamp(share);

/**
 * Scene progress at which a moment of the clip is on screen. Texts take their
 * cue from this, so each one arrives together with the screen it talks about.
 */
export const progressAtClipTime = (
  seconds: number,
  [start, end]: Range,
  [from, to]: Range,
) => start + (end - start) * clamp((seconds - from) / (to - from));

export function parseRange(value: string | undefined, fallback: Range): Range {
  const numbers = (value ?? "").trim().split(/\s+/).map(Number);
  return numbers.length === 2 && numbers.every(Number.isFinite)
    ? [numbers[0], numbers[1]]
    : fallback;
}

/** Reads "0.1 0.2,0.5 0.6"; anything that is not a pair is left out. */
export const parseRanges = (value: string | undefined): Range[] =>
  (value ?? "")
    .split(",")
    .map((pair) => parseRange(pair, [Number.NaN, Number.NaN]))
    .filter(([start]) => !Number.isNaN(start));

/** Whether the scroll is inside `span` or at most `margin` away from it. */
export const isSpanNear = (
  progress: number,
  [start, end]: Range,
  margin: number,
) => progress >= start - margin && progress <= end + margin;

/** Two videos of the same file share one download. */
const downloads = new Map<string, Promise<string>>();
function download(source: string): Promise<string> {
  let pending = downloads.get(source);
  if (!pending) {
    pending = fetch(source)
      .then((response) => (response.ok ? response.blob() : Promise.reject()))
      .then((clip) => URL.createObjectURL(clip));
    downloads.set(source, pending);
  }
  return pending;
}

/** Keeps a paused video at the wanted time, one seek at a time. */
function createScrubber(video: HTMLVideoElement) {
  let wanted = 0;
  let loading = false;
  const seek = () => {
    if (video.readyState < 1 || video.seeking) return;
    if (Math.abs(video.currentTime - wanted) > 0.02) video.currentTime = wanted;
  };
  video.addEventListener("seeked", seek);
  video.addEventListener("loadeddata", seek);
  return {
    /** Holds the whole clip in memory, so seeking needs no range requests. */
    load() {
      if (loading) return;
      loading = true;
      const source = video.dataset.src ?? video.src;
      // A host may forbid blob: media; the plain file still seeks by range.
      video.addEventListener(
        "error",
        () => {
          if (!video.src.startsWith("blob:")) return;
          video.src = source;
          video.load();
        },
        { once: true },
      );
      download(source)
        .then((url) => {
          video.src = url;
        })
        .catch(() => {
          video.src = source;
        })
        .finally(() => {
          video.preload = "auto";
          video.load();
        });
    },
    moveTo(seconds: number) {
      wanted = seconds;
      seek();
    },
  };
}

/**
 * Drives every `[data-scene]`: a tall section with a sticky view inside. What
 * it shows glides after the scroll and never rests inside one of its
 * `data-passages="0.1 0.2,0.5 0.6"` (see playhead.ts).
 *
 * - `[data-span="0.2 0.6"]` elements get `--t`, their own eased 0 to 1.
 * - `video[data-clip="1.5 8"]` moves from second 1.5 to 8 over its span.
 * - `[data-topic="0.1 0.2 0.5 0.6"]` texts come in over the first pair and go
 *   out over the second: they get `--show`, `--lift` and `data-state`.
 *
 * Under reduced motion nothing is pinned by the CSS, so every text is on and
 * each clip rests on `data-still` (seconds) or on its poster.
 */
export function mountScrollScenes(
  doc: Document,
  win: Window,
  preference: MediaQueryList,
): () => void {
  const scenes = [...doc.querySelectorAll<HTMLElement>("[data-scene]")].map(
    (element) => ({
      element,
      spans: [...element.querySelectorAll<HTMLElement>("[data-span]")]
        .filter((part) => part.closest("[data-scene]") === element)
        .map((part) => ({
          part,
          range: parseRange(part.dataset.span, [0, 1]),
        })),
      clips: [
        ...element.querySelectorAll<HTMLVideoElement>("video[data-clip]"),
      ].map((video) => ({
        video,
        scrubber: createScrubber(video),
        clip: parseRange(video.dataset.clip, [0, 1]),
        span: parseRange(
          video.closest<HTMLElement>("[data-span]")?.dataset.span,
          [0, 1],
        ),
      })),
      topics: [...element.querySelectorAll<HTMLElement>("[data-topic]")].map(
        (part) => ({
          part,
          topic: (part.dataset.topic ?? "")
            .split(" ")
            .map(Number) as unknown as Topic,
        }),
      ),
      playhead: createPlayhead(parseRanges(element.dataset.passages)),
      last: -1,
    }),
  );
  let frame = 0;
  let before = 0;

  /** Writes a property only when it changed: each write restyles a subtree. */
  const written = new WeakMap<HTMLElement, Record<string, string>>();
  const write = (part: HTMLElement, name: string, value: number) => {
    const text = String(Number(value.toFixed(4)));
    let known = written.get(part);
    if (!known) {
      known = {};
      written.set(part, known);
    }
    if (known[name] === text) return;
    known[name] = text;
    part.style.setProperty(name, text);
  };

  const update = (now = 0) => {
    frame = 0;
    // After a pause the first frame counts as one ordinary frame.
    const elapsed = now - before > 100 ? 16 : Math.max(0, now - before);
    before = now;
    const viewport = win.innerHeight;
    const boxes = scenes.map(({ element }) => element.getBoundingClientRect());
    scenes.forEach((scene, index) => {
      const { top, bottom, height } = boxes[index];
      const still = preference.matches;
      const scrolled = still ? 1 : sceneProgress(top, height, viewport);
      let progress = scrolled;
      if (!still) {
        // Off screen there is nothing to glide: be in place on arrival.
        if (top > viewport || bottom < 0) scene.playhead.reset();
        progress = scene.playhead.step(scrolled, elapsed);
        if (!scene.playhead.resting && bottom >= 0 && top <= viewport)
          request();
      }
      if (top < viewport * LOOK_AHEAD && bottom > -viewport) {
        const margin =
          (LOOK_AHEAD * viewport) / Math.max(viewport, height - viewport);
        for (const { scrubber, span } of scene.clips)
          if (still || isSpanNear(progress, span, margin)) scrubber.load();
      }
      if (progress === scene.last) return;
      scene.last = progress;
      for (const { part, range } of scene.spans)
        write(part, "--t", ease(spanProgress(progress, range)));
      for (const { part, topic } of scene.topics) {
        const { show, lift } = still
          ? { show: 1, lift: 0 }
          : topicFade(progress, topic);
        write(part, "--show", show);
        write(part, "--lift", lift);
        const state = show > 0 ? "on" : "off";
        if (part.dataset.state !== state) part.dataset.state = state;
      }
      for (const { video, scrubber, clip, span } of scene.clips)
        scrubber.moveTo(
          still
            ? Number(video.dataset.still ?? clip[0])
            : clipTimeAt(spanProgress(progress, span), clip),
        );
    });
  };
  const request = () => {
    if (!frame) frame = win.requestAnimationFrame(update);
  };
  // Phones resize the page when the address bar hides, in the middle of a
  // scroll: the scene is measured again, but goes on gliding from where it is.
  const refresh = () => {
    for (const scene of scenes) scene.last = -1;
    request();
  };
  // iOS only decodes frames for seeking after a first playback.
  const unlock = () => {
    for (const { clips } of scenes)
      for (const { video } of clips)
        video
          .play()
          .then(() => video.pause())
          .catch(() => {});
  };
  win.addEventListener("scroll", request, { passive: true });
  win.addEventListener("resize", refresh);
  preference.addEventListener("change", refresh);
  doc.addEventListener("touchstart", unlock, { once: true, passive: true });
  update();
  return () => {
    win.cancelAnimationFrame(frame);
    win.removeEventListener("scroll", request);
    win.removeEventListener("resize", refresh);
    preference.removeEventListener("change", refresh);
    doc.removeEventListener("touchstart", unlock);
  };
}
