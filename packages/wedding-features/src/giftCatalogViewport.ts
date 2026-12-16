import { useEffect, useState, useSyncExternalStore } from "react";

/** Below Tailwind's `sm` breakpoint the catalog switches to short rows. */
const compactQuery = "(max-width: 639px)";

function mediaList(): MediaQueryList | null {
  return typeof window.matchMedia === "function"
    ? window.matchMedia(compactQuery)
    : null;
}

function subscribeCompact(onChange: () => void): () => void {
  const list = mediaList();
  if (!list) return () => {};
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

export function useCompactViewport(): boolean {
  return useSyncExternalStore(
    subscribeCompact,
    () => mediaList()?.matches ?? false,
    () => false,
  );
}

/**
 * True while any part of the element is on screen. Without
 * IntersectionObserver the element counts as visible.
 */
export function useInView(target: Element | null): boolean {
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry) setInView(entry.isIntersecting);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [target]);
  return inView;
}
