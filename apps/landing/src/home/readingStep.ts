/** Where a text takes over from the one before, as a share of the view. */
const LINE = 0.45;
/** Extra distance to cross the line, so a trembling hand changes nothing. */
const SLACK = 0.03;

/**
 * Which text is being read, from where each one starts in the view (`tops`, in
 * order). A pure reading of the page: it never asks the page to move.
 */
export function readingStep(
  tops: readonly number[],
  height: number,
  current: number,
): number {
  let step = current;
  while (step < tops.length - 1 && tops[step + 1] <= height * (LINE - SLACK))
    step++;
  while (step > 0 && tops[step] > height * (LINE + SLACK)) step--;
  return step;
}
