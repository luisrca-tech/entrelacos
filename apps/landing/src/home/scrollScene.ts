import type { Step } from "./one-take-timeline";
import { createShotPlayer } from "./shotPlayer";
import { createStepper } from "./stepper";

/**
 * Where the opening is a pinned scene. Everywhere else (touch, small screens,
 * reduced motion) it is a page that scrolls. Same text as in
 * one-take.css.
 */
export const STAGE =
  "(min-width: 1024px) and (min-height: 560px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/** A passage is seen for at least this long before the next one starts. */
const HOLD_MS = 420;
/** Scroll is over after this long without a new position. */
const IDLE_MS = 160;

/** Reads "3" or "3-5". */
export function parseSteps(value = ""): [first: number, last: number] {
  const [first, last = first] = value.split("-").map(Number);
  return [first, last];
}

/**
 * Drives the `[data-scene]`: a tall section with a sticky view inside, whose
 * scroll picks a step and whose changes then run on their own time.
 *
 * - `[data-step="3"]` texts get `data-state`: next, on or past.
 * - `[data-steps="3-5"]` elements get `data-on` while the step is in range.
 * - `video[data-shot]` is the phone's screen: see shotPlayer.ts.
 * - `[data-deck="1"]` are the phones, and the rows naming them, that fan out on
 *   that step: `data-slot` is 0 for the one in front, 1 for the next.
 */
export function mountScrollScene(
  scene: HTMLElement,
  steps: readonly Step[],
  tail: number,
  win: Window,
): () => void {
  const view = scene.querySelector<HTMLElement>("[data-scene-view]");
  if (!view) return () => {};
  const all = (selector: string) => [
    ...scene.querySelectorAll<HTMLElement>(selector),
  ];
  const listeners = new AbortController();
  const { signal } = listeners;

  const texts = all("[data-step]").map((part) => ({
    part,
    step: Number(part.dataset.step),
  }));
  const ranged = all("[data-steps]").map((part) => ({
    part,
    range: parseSteps(part.dataset.steps),
  }));
  const shots = new Map(
    all("video[data-shot]").map((video) => [
      video.dataset.shot,
      {
        screen: video.closest<HTMLElement>("[data-screen]"),
        player: createShotPlayer(video as HTMLVideoElement, win),
      },
    ]),
  );

  const rig = scene.querySelector<HTMLElement>("[data-rig]");
  const decks = all("[data-deck-nav]").map((nav) => {
    const step = Number(nav.dataset.deckNav);
    const phones = [rig, ...all(`[data-deck="${step}"]`)].filter(
      (phone) => phone !== null,
    );
    const rows = [...nav.querySelectorAll<HTMLElement>("[data-row]")];
    return { step, nav, phones, rows, front: 0 };
  });

  const stepper = createStepper(steps.length);
  let shown = -1;
  let wanted = 0;
  let aligned = true;
  let frame = 0;
  let hold = 0;
  let idle = 0;

  let away = false;

  const fan = () => {
    if (rig) delete rig.dataset.slot;
    for (const { step, phones, rows, front } of decks) {
      const open = step === shown && phones.length > 1;
      const playing = open && !away;
      phones.forEach((phone, index) => {
        if (open)
          phone.dataset.slot = String(
            (index - front + phones.length) % phones.length,
          );
        else if (phone !== rig) delete phone.dataset.slot;
        if (phone === rig) return;
        const video = phone.querySelector("video");
        if (playing && video?.paused) {
          video.src ||= video.dataset.src ?? "";
          video.play().catch(() => {});
        } else if (!playing) video?.pause();
      });
      rows.forEach((row, index) => {
        row.toggleAttribute("data-front", index === front);
      });
    }
  };

  const show = (next: number, atOnce: boolean) => {
    const before = steps.at(shown);
    const step = steps[next];
    const follows = next === shown + 1;
    shown = next;
    for (const { part, step: own } of texts)
      part.dataset.state = own === next ? "on" : own < next ? "past" : "next";
    for (const { part, range } of ranged)
      part.toggleAttribute("data-on", next >= range[0] && next <= range[1]);
    for (const [key, { screen, player }] of shots) {
      screen?.toggleAttribute("data-on", key === step.shot);
      if (key !== step.shot) player.hold();
    }
    const player = shots.get(step.shot)?.player;
    if (!atOnce && before?.shot === step.shot) player?.travel(step);
    else player?.cut(step, follows && !atOnce ? step.from : step.land);
    for (const near of steps.slice(Math.max(0, next - 1), next + 3))
      shots.get(near.shot)?.player.load();
    fan();
  };

  const measure = () => {
    const { top, height } = scene.getBoundingClientRect();
    const box = view.getBoundingClientRect();
    const distance = height - box.height;
    const unit = distance / (steps.length - 1 + tail);
    const scrolled = box.top - top;
    return {
      unit,
      position: unit > 0 ? scrolled / unit : 0,
      pinned: scrolled > 0 && scrolled < distance,
    };
  };

  /**
   * Nothing moves in a pinned view, so once the hand rests the scroll quietly
   * goes to the start of the step: every step takes the same small move.
   */
  const align = () => {
    const { unit, position, pinned } = measure();
    if (aligned || !pinned) return;
    aligned = true;
    win.scrollBy({ top: (wanted - position) * unit, behavior: "instant" });
    stepper.rest(measure().position);
  };

  const commit = () => {
    hold = 0;
    if (wanted === shown) return;
    show(wanted, false);
    hold = win.setTimeout(commit, HOLD_MS);
  };
  const update = () => {
    frame = 0;
    const next = stepper.follow(measure().position);
    if (next !== wanted) aligned = false;
    wanted = next;
    if (!hold) commit();
  };
  const onScroll = () => {
    if (!frame) frame = win.requestAnimationFrame(update);
    win.clearTimeout(idle);
    idle = win.setTimeout(align, IDLE_MS);
  };
  const start = () => {
    wanted = stepper.jump(measure().position);
    show(wanted, true);
  };

  for (const deck of decks) {
    const bring = (index: number) => {
      const count = deck.phones.length;
      const front = (index + count) % count;
      if (front === deck.front) return;
      deck.front = front;
      fan();
    };
    // From three on, only the front row is open: rows move as they change, so
    // they wait for a click instead of following the mouse.
    const events = ["click", "focusin"];
    if (deck.rows.length < 3) events.push("pointermove");
    deck.rows.forEach((row, index) => {
      for (const event of events)
        row.addEventListener(event, () => bring(index), { signal });
    });
    deck.phones.forEach((phone, index) => {
      phone.addEventListener(
        "click",
        () => deck.step === shown && bring(index),
        { signal },
      );
    });
    for (const button of deck.nav.querySelectorAll<HTMLElement>("[data-turn]"))
      button.addEventListener(
        "click",
        () => bring(deck.front + Number(button.dataset.turn)),
        { signal },
      );
  }
  win.addEventListener("scroll", onScroll, { passive: true, signal });
  win.addEventListener("resize", onScroll, { signal });
  start();
  // Out of sight everything waits, and goes on from there when it is back.
  const sight =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(([entry]) => {
          const left = !entry.isIntersecting;
          if (left === away) return;
          away = left;
          if (away) for (const { player } of shots.values()) player.hold();
          else show(shown, true);
          fan();
        })
      : undefined;
  sight?.observe(view);
  // Transitions only from here on: the first state is simply there.
  const live = win.requestAnimationFrame(() => {
    scene.dataset.live = "";
  });
  return () => {
    listeners.abort();
    sight?.disconnect();
    win.cancelAnimationFrame(frame);
    win.cancelAnimationFrame(live);
    win.clearTimeout(hold);
    win.clearTimeout(idle);
    delete scene.dataset.live;
    for (const { player } of shots.values()) player.hold();
    shown = -1;
    fan();
  };
}

/** Pins the scene while the screen suits it, and lets go when it does not. */
export function mountStage(
  doc: Document,
  win: Window,
  steps: readonly Step[],
  tail: number,
) {
  const scene = doc.querySelector<HTMLElement>("[data-scene]");
  if (!scene) return;
  const stage = win.matchMedia(STAGE);
  let dispose: (() => void) | undefined;
  const sync = () => {
    dispose?.();
    dispose = stage.matches
      ? mountScrollScene(scene, steps, tail, win)
      : undefined;
  };
  stage.addEventListener("change", sync);
  sync();
}
