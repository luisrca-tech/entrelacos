/** Share of a step the hand has to travel before the scene moves on. */
export const COMMIT = 0.13;

/**
 * Turns a scroll position, counted in steps, into the step on show. Passing a
 * small limit commits to the next step; nothing in between is ever shown, and
 * going back takes the same small limit in the other direction.
 */
export function createStepper(count: number) {
  const last = count - 1;
  let step = 0;
  let turn = 0;
  let direction = 0;
  const stepper = {
    /** Starts over from a position that needs no passage. */
    jump(position: number) {
      step = Math.min(last, Math.max(0, Math.round(position)));
      return stepper.rest(position);
    },
    /** The hand is at rest here: the next move counts from this position. */
    rest(position: number) {
      turn = position;
      direction = 0;
      return step;
    },
    follow(position: number) {
      const moved = position - turn;
      if (moved * direction <= 0) {
        if (Math.abs(moved) < COMMIT) return step;
        direction = Math.sign(moved);
      }
      turn = position;
      step =
        direction > 0
          ? Math.min(last, Math.max(step, Math.ceil(position - COMMIT)))
          : Math.max(0, Math.min(step, Math.floor(position + COMMIT)));
      return step;
    },
  };
  return stepper;
}
