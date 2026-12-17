import { describe, expect, it } from "vitest";
import { createPlayhead, ease, settle, topicFade } from "./playhead";
import type { Range } from "./scrollScene";

const passages: Range[] = [
  [0.2, 0.3],
  [0.6, 0.7],
];
const run = (
  playhead: ReturnType<typeof createPlayhead>,
  raw: number,
  ms: number,
) => {
  let shown = 0;
  for (let time = 0; time < ms; time += 16) shown = playhead.step(raw, 16);
  return shown;
};

describe("settle", () => {
  it("leaves a topic where it is", () => {
    expect(settle(0.45, passages)).toBe(0.45);
  });
  it("finishes a passage towards its nearer end", () => {
    expect(settle(0.22, passages)).toBe(0.2);
    expect(settle(0.27, passages)).toBe(0.3);
  });
});

describe("topicFade", () => {
  const topic = [0.2, 0.3, 0.6, 0.7] as const;
  it("is fully on through the whole hold", () => {
    for (const at of [0.3, 0.45, 0.6])
      expect(topicFade(at, topic)).toEqual({ show: 1, lift: 0 });
  });
  it("is gone outside its two passages, above or below its place", () => {
    expect(topicFade(0.2, topic)).toEqual({ show: 0, lift: 1 });
    expect(topicFade(0.7, topic)).toEqual({ show: 0, lift: -1 });
  });
  it("never shows two readable texts in the middle of a passage", () => {
    const next = [0.6, 0.7, 0.9, 1] as const;
    for (let at = 0.6; at <= 0.7; at += 0.005)
      expect(
        Math.min(topicFade(at, topic).show, topicFade(at, next).show),
      ).toBeLessThan(0.1);
  });
});

describe("ease", () => {
  it("starts and ends flat and passes through the middle", () => {
    expect([ease(0), ease(0.5), ease(1)]).toEqual([0, 0.5, 1]);
    expect(ease(0.01)).toBeLessThan(0.001);
  });
});

describe("createPlayhead", () => {
  it("shows the scroll position at once on the first frame", () => {
    expect(createPlayhead(passages).step(0.45, 16)).toBe(0.45);
  });
  it("glides after a wheel step instead of jumping", () => {
    const playhead = createPlayhead(passages);
    playhead.step(0.4, 16);
    const next = playhead.step(0.5, 16);
    expect(next).toBeGreaterThan(0.4);
    expect(next).toBeLessThan(0.45);
    expect(run(playhead, 0.5, 1500)).toBe(0.5);
    expect(playhead.resting).toBe(true);
  });
  it("completes the passage when the reader stops in the middle", () => {
    const playhead = createPlayhead(passages);
    playhead.step(0.4, 16);
    expect(run(playhead, 0.66, 4000)).toBe(0.7);
    expect(run(playhead, 0.63, 4000)).toBe(0.6);
  });
  it("does not go backwards when the reader scrolls on after a settle", () => {
    const playhead = createPlayhead(passages);
    playhead.step(0.4, 16);
    run(playhead, 0.66, 4000);
    expect(playhead.step(0.67, 16)).toBe(0.7);
    expect(run(playhead, 0.8, 4000)).toBe(0.8);
  });
  it("turns back as soon as the reader does", () => {
    const playhead = createPlayhead(passages);
    playhead.step(0.4, 16);
    run(playhead, 0.66, 4000);
    expect(playhead.step(0.65, 16)).toBeLessThan(0.7);
  });
  it("jumps on request, with no glide", () => {
    const playhead = createPlayhead(passages);
    playhead.step(0.1, 16);
    playhead.reset();
    expect(playhead.step(0.9, 16)).toBe(0.9);
  });
});
