import type { Step } from "./one-take-timeline";

/** Passages play a little faster than they were recorded. */
const PASS_RATE = 1.3;
/** A passage this long at most is played; anything else is wound. */
const PLAYABLE = 1.3;
const WIND_MS = 700;

const ease = (share: number) => share * share * (3 - 2 * share);

type Goal = Pick<Step, "from" | "land" | "until">;

/**
 * One clip of the scene. Going on to the next step plays it, at the pace it
 * was recorded; going back, or catching up, winds it to the new screen. Either
 * way it then plays up to the end of the step and waits there. A clip without an
 * end loops, and goes on from where it was when its step comes back.
 */
export function createShotPlayer(video: HTMLVideoElement, win: Window) {
  let goal: Goal | undefined;
  let frame = 0;

  const stop = () => {
    win.cancelAnimationFrame(frame);
    frame = 0;
  };
  const play = (until: number, land: number) => {
    if (until === Number.POSITIVE_INFINITY) {
      video.play().catch(() => {});
      return;
    }
    const watch = () => {
      if (video.currentTime >= until - 0.02 || video.ended) {
        video.pause();
        frame = 0;
        return;
      }
      video.playbackRate = video.currentTime < land ? PASS_RATE : 1;
      frame = win.requestAnimationFrame(watch);
    };
    video.play().catch(() => {
      // Playback refused: rest on the right screen instead.
      if (goal?.until !== until) return;
      stop();
      video.currentTime = land;
    });
    watch();
  };
  const wind = ({ land, until }: Goal) => {
    video.pause();
    const start = video.currentTime;
    let began = 0;
    const turn = (now: number) => {
      began ||= now;
      const share = Math.min(1, (now - began) / WIND_MS);
      if (!video.seeking || share === 1)
        video.currentTime = start + (land - start) * ease(share);
      if (share < 1) frame = win.requestAnimationFrame(turn);
      else play(until, land);
    };
    frame = win.requestAnimationFrame(turn);
  };

  const player = {
    /** Shows `second` at once, then plays on. */
    cut(next: Goal, second: number) {
      goal = next;
      stop();
      if (video.readyState < 1) return;
      if (next.until !== Number.POSITIVE_INFINITY) video.currentTime = second;
      play(next.until, next.land);
    },
    /** Travels to the step from whatever is on the screen. */
    travel(next: Goal) {
      goal = next;
      stop();
      if (video.readyState < 1) return;
      const distance = next.land - video.currentTime;
      if (distance >= 0 && distance <= PLAYABLE) play(next.until, next.land);
      else wind(next);
    },
    hold() {
      goal = undefined;
      stop();
      video.pause();
    },
  };
  // A clip that arrives while its step is on goes straight to its screen.
  video.addEventListener(
    "loadeddata",
    () => goal && player.cut(goal, goal.land),
  );
  return player;
}
