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
 * True once the element has scrolled above the top of the viewport. Without
 * IntersectionObserver it counts as scrolled past, so controls stay available.
 */
export function useScrolledPast(target: Element | null): boolean {
  const [past, setPast] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    if (!target) {
      setPast(false);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry)
          setPast(entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0));
      },
      // Everything below the viewport counts as in view. Otherwise an anchor
      // jump from above the list to below it never changes the intersection.
      { rootMargin: "0px 0px 1000000px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [target]);
  return past;
}
