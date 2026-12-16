export const tutorialPlaybackSpeeds = [
  { value: 1, label: "1x" },
  { value: 1.25, label: "1,25x" },
  { value: 1.5, label: "1,5x" },
  { value: 2, label: "2x" },
] as const;

export type TutorialPlaybackSpeed =
  (typeof tutorialPlaybackSpeeds)[number]["value"];

export const playbackSpeedStorageKey = "entrelacos-tutorial-video-speed";

type SpeedStorage = Pick<Storage, "getItem" | "setItem">;

function offeredSpeed(value: number): TutorialPlaybackSpeed | null {
  return (
    tutorialPlaybackSpeeds.find((speed) => speed.value === value)?.value ?? null
  );
}

/** `window.localStorage`, or null where reading it throws (privacy modes). */
export function safeLocalStorage(
  target: Pick<Window, "localStorage"> | undefined,
): SpeedStorage | null {
  try {
    return target?.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The viewer's saved speed, or 1x when nothing valid can be read. */
export function readPreferredSpeed(
  storage: SpeedStorage | null,
): TutorialPlaybackSpeed {
  try {
    const stored = storage?.getItem(playbackSpeedStorageKey);
    return (stored && offeredSpeed(Number(stored))) || 1;
  } catch {
    return 1;
  }
}

export function storePreferredSpeed(
  storage: SpeedStorage | null,
  speed: number,
): void {
  const offered = offeredSpeed(speed);
  if (!storage || offered === null) return;
  try {
    storage.setItem(playbackSpeedStorageKey, String(offered));
  } catch {
    // Storage can be full or blocked; the speed still applies to this video.
  }
}

/**
 * Sets the speed so it survives a source (re)load, which resets
 * `playbackRate` to `defaultPlaybackRate`, and keeps voices at their pitch.
 */
export function applyPlaybackSpeed(
  video: HTMLVideoElement,
  speed: number,
): void {
  video.preservesPitch = true;
  video.defaultPlaybackRate = speed;
  video.playbackRate = speed;
}
