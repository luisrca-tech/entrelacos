import { describe, expect, it, vi } from "vitest";
import {
  applyPlaybackSpeed,
  playbackSpeedStorageKey,
  readPreferredSpeed,
  safeLocalStorage,
  storePreferredSpeed,
  tutorialPlaybackSpeeds,
} from "./playbackSpeed";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      values.set(key, value);
    }),
  };
}

const throwingStorage = {
  getItem: () => {
    throw new Error("SecurityError");
  },
  setItem: () => {
    throw new Error("QuotaExceededError");
  },
};

describe("tutorial playback speeds", () => {
  it("offers 1x, 1.25x, 1.5x and 2x with pt-BR labels", () => {
    expect(tutorialPlaybackSpeeds).toEqual([
      { value: 1, label: "1x" },
      { value: 1.25, label: "1,25x" },
      { value: 1.5, label: "1,5x" },
      { value: 2, label: "2x" },
    ]);
  });

  it("restores a stored speed", () => {
    const storage = memoryStorage({ [playbackSpeedStorageKey]: "1.5" });
    expect(readPreferredSpeed(storage)).toBe(1.5);
  });

  it.each(["", "abc", "3", "0", "-1", "1.3", "NaN", "Infinity"])(
    "falls back to 1x for an invalid stored value (%j)",
    (value) => {
      const storage = memoryStorage({ [playbackSpeedStorageKey]: value });
      expect(readPreferredSpeed(storage)).toBe(1);
    },
  );

  it("falls back to 1x without storage or when it throws", () => {
    expect(readPreferredSpeed(null)).toBe(1);
    expect(readPreferredSpeed(memoryStorage())).toBe(1);
    expect(readPreferredSpeed(throwingStorage)).toBe(1);
  });

  it("stores only offered speeds and survives a failing storage", () => {
    const storage = memoryStorage();
    storePreferredSpeed(storage, 2);
    expect(storage.setItem).toHaveBeenCalledWith(playbackSpeedStorageKey, "2");
    storePreferredSpeed(storage, 3);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(() => storePreferredSpeed(throwingStorage, 1.25)).not.toThrow();
    expect(() => storePreferredSpeed(null, 1.25)).not.toThrow();
  });

  it("returns null when reading localStorage itself throws", () => {
    const blocked = {} as Window;
    Object.defineProperty(blocked, "localStorage", {
      get() {
        throw new Error("SecurityError");
      },
    });
    expect(safeLocalStorage(blocked)).toBeNull();
    expect(safeLocalStorage(undefined)).toBeNull();
  });

  it("applies the rate as the default rate and keeps the pitch", () => {
    const video = {
      playbackRate: 1,
      defaultPlaybackRate: 1,
      preservesPitch: false,
    } as HTMLVideoElement;
    applyPlaybackSpeed(video, 1.25);
    expect(video.playbackRate).toBe(1.25);
    expect(video.defaultPlaybackRate).toBe(1.25);
    expect(video.preservesPitch).toBe(true);
  });
});
