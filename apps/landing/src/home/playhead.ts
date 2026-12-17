import type { Range } from "./scrollScene";

/** Entering passage start and end, then leaving passage start and end. */
export type Topic = readonly [number, number, number, number];

/** How fast the scene catches up with the hand, and finishes a passage alone. */
const FOLLOW_MS = 90;
const SETTLE_MS = 240;
/** Scroll is over after this long without a new position. */
const IDLE_MS = 140;
/** Close enough to count as arrived: a fraction of a pixel on a long scene. */
const ARRIVED = 1e-5;

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The one curve of what follows the scroll: flat at both ends. */
export const ease = (share: number) => share * share * (3 - 2 * share);

/** Where the scene rests when the reader stops at `progress`. */
export function settle(progress: number, passages: readonly Range[]): number {
  for (const [start, end] of passages)
    if (progress > start && progress < end)
      return progress - start < end - progress ? start : end;
  return progress;
}

/**
 * A text leaves over the first part of a passage and the next one arrives over
 * the last, so they dissolve without ever being read on top of each other.
 * `lift` is 1 below its place, 0 in place and -1 above it.
 */
const FADE = 0.6;
export function topicFade(
  progress: number,
  [enter, on, leave, off]: Topic,
): { show: number; lift: number } {
  const share = (start: number, end: number) =>
    end > start ? (progress - start) / (end - start) : Number(progress >= end);
  const arrived = ease(clamp((share(enter, on) - (1 - FADE)) / FADE));
  const left = ease(clamp(share(leave, off) / FADE));
  return { show: arrived * (1 - left), lift: 1 - arrived - left };
}

/**
 * The position the scene shows. It glides after the scroll, and when the
 * reader stops halfway through a passage it goes on to the nearer topic, so
 * the page never rests between two. The page itself is not scrolled.
 */
export function createPlayhead(passages: readonly Range[]) {
  let shown = Number.NaN;
  let goal = 0;
  let last = 0;
  let idle = 0;
  let settling = false;
  const playhead = {
    /** Nothing moves until the next scroll. */
    resting: false,
    /** Shows the next position at once. */
    reset() {
      shown = Number.NaN;
    },
    step(raw: number, elapsed: number): number {
      if (Number.isNaN(shown)) {
        shown = goal = settle(raw, passages);
        last = raw;
        idle = 0;
        settling = false;
        playhead.resting = false;
        return shown;
      }
      if (raw !== last) {
        const ahead = (goal - raw) * Math.sign(raw - last);
        // After a settle the scene may be a little ahead of the hand: it waits
        // there instead of going back.
        const waits = settling && ahead > 0 && settle(raw, passages) !== raw;
        if (!waits) {
          goal = raw;
          settling = false;
        }
        last = raw;
        idle = 0;
      } else {
        idle += elapsed;
        if (idle >= IDLE_MS && !settling) {
          goal = settle(raw, passages);
          settling = true;
        }
      }
      const pace = goal !== raw ? SETTLE_MS : FOLLOW_MS;
      shown += (goal - shown) * (1 - Math.exp(-elapsed / pace));
      if (Math.abs(goal - shown) < ARRIVED) shown = goal;
      playhead.resting = shown === goal && settling;
      return shown;
    },
  };
  return playhead;
}
