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

/** How much of the list shows before its page controls take the bottom edge. */
const listPeek = 64;

/**
 * True from the moment the start of the list rises above the bottom edge of the
 * viewport, however far it goes after that. A short last page therefore keeps
 * its controls, and so does a jump over the whole list. Without
 * IntersectionObserver it counts as reached, so controls stay available.
 */
export function useListReached(start: Element | null): boolean {
  const [reached, setReached] = useState(
    () => typeof IntersectionObserver === "undefined",
  );
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    if (!start) {
      setReached(false);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1);
        if (last) setReached(last.isIntersecting);
      },
      { rootMargin: `1000000px 0px -${listPeek}px 0px` },
    );
    observer.observe(start);
    return () => observer.disconnect();
  }, [start]);
  return reached;
}
