import { describe, expect, it } from "vitest";
import { oneTake } from "./one-take-timeline";
import { parseRange, progressAtClipTime } from "./scrollScene";

const range = (value: string) => parseRange(value, [Number.NaN, Number.NaN]);
const { shots, topics, spans, anchors, passages } = oneTake;
const svh = (share: number) => share * oneTake.scroll;
const ordered = Object.values(topics).map((value) =>
  value.split(" ").map(Number),
);

describe("oneTake", () => {
  it("stays under ten screens of scroll", () => {
    expect(oneTake.scroll).toBeLessThanOrEqual(1000);
  });

  it("gives every passage the same length", () => {
    for (const [start, end] of passages)
      expect(svh(end - start)).toBeCloseTo(svh(oneTake.pass), 0);
  });

  it("changes text only inside a passage, the same one for both texts", () => {
    ordered.slice(1).forEach(([start, end], index) => {
      expect([start, end]).toEqual(ordered[index].slice(2));
      expect(passages).toContainEqual([start, end]);
    });
  });

  it("holds each topic for longer than a passage", () => {
    ordered.slice(1, -1).forEach(([, start, end]) => {
      expect(end - start).toBeGreaterThan(oneTake.pass * 1.5);
    });
  });

  it("has the screen of a topic at rest when its text is fully on", () => {
    for (const { topic, shot: key, seconds } of oneTake.landings) {
      const shot = shots.find((item) => item.key === key);
      if (!shot) throw new Error(key);
      const landed = progressAtClipTime(seconds, range(shot.span), [
        shot.from,
        shot.to,
      ]);
      expect(
        range(topics[topic].split(" ").slice(0, 2).join(" "))[1],
      ).toBeCloseTo(landed, 3);
    }
  });

  it("dissolves one clip into the next during a passage", () => {
    shots.slice(1).forEach((shot, index) => {
      const fade = range(shot.fade);
      expect(fade[0]).toBeCloseTo(range(shot.span)[0], 4);
      expect(fade[1]).toBeCloseTo(range(shots[index].span)[1], 3);
      expect(passages).toContainEqual(fade);
    });
    expect(range(shots[shots.length - 1].span)[1]).toBeCloseTo(1, 3);
  });

  it("moves papers, rings and sheets in the passages too", () => {
    for (const span of Object.values(spans))
      expect(passages).toContainEqual(range(span));
  });

  it("never overlaps the stretches it moves through", () => {
    oneTake.moving.slice(1).forEach(([start], index) => {
      expect(start).toBeGreaterThanOrEqual(oneTake.moving[index][1]);
    });
  });

  it("lands each header link on a topic at rest", () => {
    const pairs = [
      [anchors.models, topics.models],
      [anchors.people, topics.people],
      [anchors.gifts, topics.gifts],
      [anchors.couple, topics.couple],
    ] as const;
    for (const [anchor, topic] of pairs) {
      const [, start, end] = topic.split(" ").map(Number);
      expect(anchor).toBeGreaterThan(start);
      expect(anchor).toBeLessThan(end);
    }
  });
});
