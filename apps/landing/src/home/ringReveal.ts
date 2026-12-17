import { PHONE, RING, revealAt } from "./one-take-rings";
import { STAGE } from "./scrollScene";

/** Phone top, in screens, at which the bands start and finish. */
const FROM = 0.62;
const TO = 0.12;
/** The bands glide after the hand instead of shaking with it. */
const FOLLOW_MS = 90;
/** The near band reaches this far out of the phone on each side, in %. */
const OVERHANG = (RING.radius / PHONE.width - 0.5) * 100;

export const revealShare = (top: number, viewport: number) =>
  Math.min(1, Math.max(0, (FROM - top / viewport) / (FROM - TO)));

/**
 * In the page layout the rings of the headline slide down the phone with the
 * scroll and uncover it. Without this the phone is simply whole.
 */
export function mountRingReveal(
  doc: Document,
  win: Window,
  stillness: MediaQueryList,
) {
  const rig = doc.querySelector<HTMLElement>("[data-rig]");
  const phone = rig?.querySelector<HTMLElement>(".phone");
  if (!rig || !phone) return;
  const stage = win.matchMedia(STAGE);
  let shown = Number.NaN;
  let frame = 0;
  let before = 0;

  const draw = (share: number) => {
    const { shift, edge, depth } = revealAt(share);
    const { offsetWidth: width, offsetHeight: height } = phone;
    const across = ((50 + OVERHANG) / 100) * width;
    const down = (depth / 100) * height;
    rig.style.setProperty("--ring-shift", `${shift}%`);
    phone.style.clipPath =
      share === 1
        ? ""
        : `inset(-3rem ${-OVERHANG}% ${100 - edge}% round 0 0 ${across}px ${across}px / 0 0 ${down}px ${down}px)`;
  };
  const update = (now: number) => {
    frame = 0;
    if (stage.matches || stillness.matches) {
      shown = Number.NaN;
      rig.style.removeProperty("--ring-shift");
      phone.style.clipPath = "";
      return;
    }
    const { top, bottom } = rig.getBoundingClientRect();
    const goal = revealShare(top, win.innerHeight);
    const unseen = bottom < 0 || top > win.innerHeight;
    if (Number.isNaN(shown) || unseen) shown = goal;
    else {
      const elapsed = Math.min(50, now - before);
      shown += (goal - shown) * (1 - Math.exp(-elapsed / FOLLOW_MS));
      if (Math.abs(goal - shown) < 0.001) shown = goal;
    }
    before = now;
    draw(shown);
    if (shown !== goal) request();
  };
  const request = () => {
    if (frame) return;
    if (!Number.isNaN(shown) && win.performance.now() - before > 50)
      before = win.performance.now();
    frame = win.requestAnimationFrame(update);
  };
  win.addEventListener("scroll", request, { passive: true });
  win.addEventListener("resize", request);
  stage.addEventListener("change", request);
  stillness.addEventListener("change", request);
  request();
}
