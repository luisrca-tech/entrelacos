import timelines from "../../public/product/timelines.json";

/**
 * The one-take scene: one phone, a chain of clips, one rhythm. The clips are
 * recorded to it (scripts/record_product_clips.py): the screen rests on a
 * topic, then travels to the next one in one PASS. Whatever else changes, the
 * texts, the papers, the rings and the panel sheets, does so in that same PASS.
 *
 * Written in scene seconds and handed to the page as shares of the scene, the
 * unit `data-span` and `data-topic` expect.
 */

/** Scroll, in svh, that one scene second takes. */
const SVH_PER_SECOND = 24;
/** Same value as PASS in the recording script. */
const PASS = 1;

const clipNames = [
  "take-letters",
  "take-botanical",
  "take-rsvp",
  "take-gift",
  "take-real",
] as const;
type ClipName = (typeof clipNames)[number];

// Each clip starts one PASS before the last ends, and they dissolve.
const starts = {} as Record<ClipName, number>;
let seconds = 0;
for (const name of clipNames) {
  starts[name] = Math.max(0, seconds - PASS);
  seconds = starts[name] + timelines[name].duration;
}

const share = (time: number) => Number((time / seconds).toFixed(4));
const range = (from: number, to: number) => `${share(from)} ${share(to)}`;

/** Every text of the scene in order, with the clip moment it rests on. */
const letters = timelines["take-letters"].cues;
const rsvp = timelines["take-rsvp"].cues;
const gift = timelines["take-gift"].cues;
const landings = [
  { topic: "models", shot: "take-letters", seconds: letters.models },
  { topic: "cartas", shot: "take-letters", seconds: letters.letter },
  { topic: "aunt", shot: "take-letters", seconds: letters.schedule },
  { topic: "godfather", shot: "take-letters", seconds: letters.place },
  {
    topic: "botanical",
    shot: "take-botanical",
    seconds: timelines["take-botanical"].cues.cover,
  },
  { topic: "people", shot: "take-rsvp", seconds: rsvp.people },
  { topic: "grandmother", shot: "take-rsvp", seconds: rsvp.typing },
  { topic: "caterer", shot: "take-rsvp", seconds: rsvp.count },
  { topic: "gifts", shot: "take-gift", seconds: gift.list },
  { topic: "cousin", shot: "take-gift", seconds: gift.pay },
  { topic: "payout", shot: "take-gift", seconds: gift.card },
  {
    topic: "couple",
    shot: "take-real",
    seconds: timelines["take-real"].cues.cover,
  },
] as const satisfies {
  topic: string;
  shot: ClipName;
  seconds: number;
}[];
type TopicName = (typeof landings)[number]["topic"];

const passageTo = Object.fromEntries(
  landings.map(({ topic, shot, seconds: rest }) => {
    const landed = starts[shot] + rest;
    return [topic, range(landed - PASS, landed)];
  }),
) as Record<TopicName, string>;

// A text comes in with the passage to its topic and goes out with the next.
const topics = { hero: `-1 0 ${passageTo.models}` } as Record<
  "hero" | TopicName,
  string
>;
landings.forEach(({ topic }, index) => {
  const next = landings[index + 1];
  topics[topic] = `${passageTo[topic]} ${next ? passageTo[next.topic] : "2 3"}`;
});

/** Screen changes inside a topic: the text stays, the phone goes on. */
const inner = (
  [
    ["take-botanical", timelines["take-botanical"].cues.gallery - PASS, PASS],
    // "Escolher presente" and "Pix" are tapped one after the other.
    ["take-gift", gift.pay, 1.28],
    ["take-real", timelines["take-real"].cues.letter - PASS, PASS],
    ["take-real", timelines["take-real"].cues.photo - PASS, PASS],
  ] as [ClipName, number, number][]
).map(([name, from, length]) =>
  range(starts[name] + from, starts[name] + from + length),
);
const pairs = (values: string[]) =>
  values.map((value) => value.split(" ").map(Number) as [number, number]);

/** Just after a title has arrived. */
const anchor = (topic: TopicName) =>
  Number((Number(passageTo[topic].split(" ")[1]) + 0.2 / seconds).toFixed(4));

export const oneTake = {
  scroll: Number((seconds * SVH_PER_SECOND).toFixed(2)),
  pass: PASS / seconds,
  landings,
  topics,
  passages: pairs(Object.values(passageTo)),
  /** Every stretch the scene never rests in. */
  moving: pairs([...Object.values(passageTo), ...inner]).sort(
    ([a], [b]) => a - b,
  ),
  /** In paint order; `fade` is when each clip dissolves over the one before. */
  shots: clipNames.map((name, index) => ({
    key: name,
    from: 0,
    to: timelines[name].duration,
    span: range(starts[name], starts[name] + timelines[name].duration),
    fade: index === 0 ? "0 0" : range(starts[name], starts[name] + PASS),
  })),
  spans: {
    rings: passageTo.models,
    sage: passageTo.people,
    sand: passageTo.gifts,
    paper: passageTo.couple,
    // Each panel sheet comes out with its question and goes back with the next title.
    catererIn: passageTo.caterer,
    catererOut: passageTo.gifts,
    payoutIn: passageTo.payout,
    payoutOut: passageTo.couple,
  },
  /** Scene shares the header links land on. */
  anchors: {
    models: anchor("models"),
    people: anchor("people"),
    gifts: anchor("gifts"),
    couple: anchor("couple"),
  },
};
