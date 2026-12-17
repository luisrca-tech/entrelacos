import { describe, expect, it } from "vitest";
import { createStepper } from "./stepper";

describe("createStepper", () => {
  it("ignores a nudge and commits to the next step past the limit", () => {
    const stepper = createStepper(5);
    expect(stepper.follow(0.05)).toBe(0);
    expect(stepper.follow(0.15)).toBe(1);
  });

  it("adds up slow scrolling until it passes the limit", () => {
    const stepper = createStepper(5);
    expect([0.04, 0.08, 0.14].map(stepper.follow)).toEqual([0, 0, 1]);
  });

  it("never goes back while the hand goes forward or wavers", () => {
    const stepper = createStepper(5);
    expect([0.15, 0.3, 0.26, 0.9, 1.05].map(stepper.follow)).toEqual([
      1, 1, 1, 1, 1,
    ]);
    expect(stepper.follow(1.15)).toBe(2);
  });

  it("goes back one step on a deliberate turn", () => {
    const stepper = createStepper(5);
    stepper.follow(0.5);
    expect(stepper.follow(0.35)).toBe(0);
  });

  it("goes back from rest with the same small limit", () => {
    const stepper = createStepper(5);
    stepper.jump(3);
    expect(stepper.follow(2.95)).toBe(3);
    expect(stepper.follow(2.8)).toBe(2);
  });

  it("follows a long throw to where it ends and stays in range", () => {
    const stepper = createStepper(5);
    expect(stepper.follow(3.4)).toBe(4);
    expect(stepper.follow(9)).toBe(4);
    expect(stepper.follow(-1)).toBe(0);
  });
});
