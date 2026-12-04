import { useEffect, useState } from "react";

/**
 * The time read from `now`, ticking every second until `deadline` (a preview
 * expiry) passes; with no deadline it is read once.
 */
export function useObservedNow(
  deadline: number | null,
  now: () => number,
): number {
  const [observedNow, setObservedNow] = useState(() => now());
  useEffect(() => {
    if (deadline === null) return;
    setObservedNow(now());
    if (now() >= deadline) return;
    const interval = setInterval(() => {
      const time = now();
      setObservedNow(time);
      if (time >= deadline) clearInterval(interval);
    }, 1000);
    return () => clearInterval(interval);
  }, [deadline, now]);
  return observedNow;
}
