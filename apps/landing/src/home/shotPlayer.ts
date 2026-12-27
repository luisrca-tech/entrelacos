import type { Step } from "./one-take-timeline";

/** Passages play a little faster than they were recorded. */
const PASS_RATE = 1.3;
/** A passage this long at most is played; anything else fades. */
const PLAYABLE = 1.3;

type Goal = Pick<Step, "land" | "until">;

/**
 * One clip of the scene. A screen just ahead is played, at the pace it was
 * recorded; any other one, back or far ahead, is there at once under a fading
 * still of the last frame (`cover`), so nobody sees the clip rewind. Either way
 * it then plays up to the end of the step and waits there. A clip without an end
 * loops, and goes on from where it was when its step comes back.
 */
export function createShotPlayer(
  video: HTMLVideoElement,
  win: Window,
  cover: (video: HTMLVideoElement) => void,
) {
  let goal: Goal | undefined;
  let frame = 0;
  let loading = false;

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
  const player = {
    /** Holds the whole clip in memory, so changing screens needs no range requests. */
    load() {
      const source = video.dataset.src;
      if (loading || !source) return;
      loading = true;
      fetch(source)
        .then((response) => (response.ok ? response.blob() : Promise.reject()))
        .then((clip) => URL.createObjectURL(clip))
        .catch(() => source)
        .then((url) => {
          video.preload = "auto";
          video.src = url;
          video.load();
        });
      video.addEventListener("loadeddata", () => goal && player.cut(goal), {
        once: true,
      });
    },
    /** Shows the screen of the step at once, then plays on. */
    cut(next: Goal) {
      goal = next;
      stop();
      if (video.readyState < 1) return;
      if (next.until !== Number.POSITIVE_INFINITY)
        video.currentTime = next.land;
      play(next.until, next.land);
    },
    /** Travels to the step from whatever is on the screen. */
    travel(next: Goal) {
      goal = next;
      stop();
      if (video.readyState < 1) return;
      const distance = next.land - video.currentTime;
      if (distance >= 0 && distance <= PLAYABLE) play(next.until, next.land);
      else {
        cover(video);
        player.cut(next);
      }
    },
    hold() {
      goal = undefined;
      stop();
      video.pause();
    },
  };
  return player;
}
