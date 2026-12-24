import timelines from "../../public/product/timelines.json";

/**
 * The opening scene: one phone, a chain of clips, a list of steps. The clips
 * are recorded to it (scripts/record_product_clips.py): the screen travels to
 * a topic in one PASS, rests there, and travels to the next one.
 */

/** Same value as PASS in the recording script. */
const PASS = 1;

type WoundClip = keyof typeof timelines;
/** A whole site from cover to footer, looping; the real one is a still. */
type Tour = "page-letters" | "page-real";

const letters = timelines["take-letters"].cues;
const rsvp = timelines["take-rsvp"].cues;
const gift = timelines["take-gift"].cues;

/** Every topic in order, with the clip moment it lands on. */
const landings = [
  { topic: "hero", shot: "take-letters", land: 0 },
  { topic: "models", shot: "page-letters" },
  { topic: "couple", shot: "page-real", land: 0 },
  { topic: "time", shot: "take-letters", land: letters.schedule },
  { topic: "place", shot: "take-letters", land: letters.place },
  { topic: "people", shot: "take-rsvp", land: rsvp.people },
  { topic: "rsvp", shot: "take-rsvp", land: rsvp.typing },
  { topic: "count", shot: "take-rsvp", land: rsvp.count },
  { topic: "gifts", shot: "take-gift", land: gift.list },
  { topic: "gift", shot: "take-gift", land: gift.pay },
  { topic: "payout", shot: "take-gift", land: gift.card },
] as const satisfies (
  | { topic: string; shot: WoundClip; land: number }
  | { topic: string; shot: Tour; land?: 0 }
)[];
export type TopicName = (typeof landings)[number]["topic"];

export type Step = {
  topic: TopicName;
  shot: WoundClip | Tour;
  /** Clip second at which the passage to this step starts. */
  from: number;
  /** Clip second at which its screen is in place. */
  land: number;
  /** The clip plays on by itself up to here, then waits. A tour without a `land` never stops. */
  until: number;
};

const round = (seconds: number) => Number(seconds.toFixed(2));
/** The clip leaves for its next cue one PASS before it; a tour has no cues. */
function restsUntil(shot: WoundClip | Tour, land: number) {
  if (!(shot in timelines)) return land;
  const { duration, cues } = timelines[shot as WoundClip];
  const next = Math.min(...Object.values(cues).filter((cue) => cue > land));
  return Number.isFinite(next) ? round(next - PASS) : duration;
}
export const steps: Step[] = landings.map((landing) =>
  "land" in landing
    ? {
        ...landing,
        from: round(Math.max(0, landing.land - PASS)),
        until: restsUntil(landing.shot, landing.land),
      }
    : { ...landing, from: 0, land: 0, until: Number.POSITIVE_INFINITY },
);

export const stepOf = (topic: TopicName) =>
  steps.findIndex((step) => step.topic === topic);

export const shots = [...new Set(steps.map(({ shot }) => shot))];

/** Scroll between two steps, and after the last one, in steps. */
export const STEP_SVH = 65;
export const TAIL = 0.45;
export const sceneLength = steps.length - 1 + TAIL;
