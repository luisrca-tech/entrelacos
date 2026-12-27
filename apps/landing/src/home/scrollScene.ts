import { createClipQueue } from "./clipQueue";
import type { Step } from "./one-take-timeline";
import { readingStep } from "./readingStep";
import { createShotPlayer } from "./shotPlayer";

/**
 * Where a pinned phone goes along with the texts of the opening. Everywhere else (touch, small screens,
 * reduced motion) it is a page that scrolls. Same text as in
 * one-take.css.
 */
export const STAGE =
  "(min-width: 1024px) and (min-height: 560px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

/** The phone changes at most this often; a fast scroll lands on the last one. */
const PACE_MS = 240;
const COVER_MS = 360;

/** A clip that loops from wherever it is, without an end. */
const TOUR = { land: 0, until: Number.POSITIVE_INFINITY };

/** Reads "3" or "3-5". */
export function parseSteps(value = ""): [first: number, last: number] {
  const [first, last = first] = value.split("-").map(Number);
  return [first, last];
}

/**
 * Drives the `[data-scene]`: texts that scroll like any page, beside a sticky
 * view whose phone shows the screen of the text being read. The scroll belongs
 * to the reader: nothing here moves the page.
 *
 * - `[data-step="3"]` texts get `data-on` while they are the one being read.
 * - `[data-steps="3-5"]` elements get `data-on` while the step is in range.
 * - `video[data-shot]` is the phone's screen: see shotPlayer.ts.
 * - `[data-deck="1"]` are the phones, and the rows naming them, that fan out on
 *   that step: `data-slot` is 0 for the one in front, 1 for the next.
 */
export function mountScrollScene(
  scene: HTMLElement,
  steps: readonly Step[],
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
  texts.sort((one, other) => one.step - other.step);
  const ranged = all("[data-steps]").map((part) => ({
    part,
    range: parseSteps(part.dataset.steps),
  }));
  const still = scene.querySelector<HTMLCanvasElement>("[data-still]");
  /** Lays the current frame over the phone and lets it fade. */
  const cover = (video: HTMLVideoElement) => {
    const paint = still?.getContext("2d");
    if (!still || !paint || video.readyState < 2) return;
    paint.drawImage(video, 0, 0, still.width, still.height);
    still.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: COVER_MS,
      easing: "ease",
    });
  };
  const shots = new Map(
    [...scene.querySelectorAll<HTMLVideoElement>("video[data-shot]")].map(
      (video) => [
        video.dataset.shot,
        {
          video,
          screen: video.closest<HTMLElement>("[data-screen]"),
          player: createShotPlayer(video, win, cover),
        },
      ],
    ),
  );
  const queue = createClipQueue(win);

  const rig = scene.querySelector<HTMLElement>("[data-rig]");
  const decks = all("[data-deck-nav]").map((nav) => {
    const step = Number(nav.dataset.deckNav);
    const mates = all(`[data-deck="${step}"]`);
    const phones = [rig, ...mates].filter((phone) => phone !== null);
    const clips = mates.flatMap((mate) => mate.querySelector("video") ?? []);
    const players = clips.map((video) => createShotPlayer(video, win, cover));
    const rows = [...nav.querySelectorAll<HTMLElement>("[data-row]")];
    return { step, nav, phones, clips, players, rows, front: 0 };
  });

  let shown = -1;
  let frame = 0;
  let pace = 0;
  let away = false;
  /** 1 going on, -1 going back. */
  let heading = 1;

  const fan = () => {
    if (rig) delete rig.dataset.slot;
    for (const { step, phones, players, rows, front } of decks) {
      const open = step === shown && phones.length > 1;
      for (const player of players)
        if (open && !away) player.cut(TOUR);
        else player.hold();
      phones.forEach((phone, index) => {
        if (open)
          phone.dataset.slot = String(
            (index - front + phones.length) % phones.length,
          );
        else if (phone !== rig) delete phone.dataset.slot;
      });
      rows.forEach((row, index) => {
        row.toggleAttribute("data-front", index === front);
      });
    }
  };

  /** The clips on show, then the next one in the direction of the reader. */
  const fetchClips = () => {
    const turn =
      heading > 0 || shown === 0
        ? steps.slice(shown)
        : steps.slice(0, shown + 1).reverse();
    const { shot } = steps[shown];
    const next = turn.find((step) => step.shot !== shot)?.shot;
    const beside = decks.find(({ step }) => step === shown)?.clips ?? [];
    queue.want(
      [shots.get(shot)?.video, ...beside, shots.get(next)?.video].filter(
        (video) => video !== undefined,
      ),
    );
  };

  const show = (next: number, atOnce: boolean) => {
    if (next !== shown) heading = Math.sign(next - shown);
    const before = steps.at(shown);
    const step = steps[next];
    shown = next;
    for (const { part, step: own } of texts)
      part.toggleAttribute("data-on", own === next);
    for (const { part, range } of ranged)
      part.toggleAttribute("data-on", next >= range[0] && next <= range[1]);
    for (const [key, { screen, player }] of shots) {
      screen?.toggleAttribute("data-on", key === step.shot);
      if (key !== step.shot) player.hold();
    }
    if (!away) {
      const player = shots.get(step.shot)?.player;
      if (!atOnce && before?.shot === step.shot) player?.travel(step);
      else player?.cut(step);
      fetchClips();
    }
    fan();
  };

  const read = () => {
    const { top, height } = view.getBoundingClientRect();
    return readingStep(
      texts.map(({ part }) => part.getBoundingClientRect().top - top),
      height,
      Math.max(0, shown),
    );
  };
  const update = () => {
    frame = 0;
    if (pace) return;
    const next = read();
    if (next === shown) return;
    show(next, false);
    pace = win.setTimeout(() => {
      pace = 0;
      update();
    }, PACE_MS);
  };
  const onScroll = () => {
    if (!frame) frame = win.requestAnimationFrame(update);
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
  show(read(), true);
  // Out of sight everything waits, and goes on from there when it is back.
  const sight =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver((entries) => {
          const left = !entries.at(-1)?.isIntersecting;
          if (left === away) return;
          away = left;
          if (away) {
            for (const { player } of shots.values()) player.hold();
            queue.want([]);
          } else show(shown, true);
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
    win.clearTimeout(pace);
    delete scene.dataset.live;
    for (const { player } of shots.values()) player.hold();
    queue.want([]);
    shown = -1;
    fan();
  };
}

/** Pins the scene while the screen suits it, and lets go when it does not. */
export function mountStage(doc: Document, win: Window, steps: readonly Step[]) {
  const scene = doc.querySelector<HTMLElement>("[data-scene]");
  if (!scene) return;
  const stage = win.matchMedia(STAGE);
  let dispose: (() => void) | undefined;
  const sync = () => {
    dispose?.();
    dispose = stage.matches ? mountScrollScene(scene, steps, win) : undefined;
  };
  stage.addEventListener("change", sync);
  sync();
}
