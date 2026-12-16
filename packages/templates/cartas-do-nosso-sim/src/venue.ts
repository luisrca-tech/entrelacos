export type ClipboardWriter = {
  writeText(value: string): Promise<void>;
};

export async function copyAddress(
  address: string,
  clipboard: ClipboardWriter | undefined,
): Promise<boolean> {
  if (!address.trim() || !clipboard) return false;
  try {
    await clipboard.writeText(address);
    return true;
  } catch {
    return false;
  }
}

// The embed is heavy and slow to paint, so it starts loading well before the
// visitor reaches it (three screens ahead) and, failing that, shortly after
// the page has loaded. Until it is ready the frame stays hidden on the
// section's placeholder color, then fades in.
const MAP_LOOKAHEAD_SCREENS = 3;
const MAP_WARMUP_DELAY_MS = 2500;

type MapEmbedWindow = Pick<
  Window,
  "innerHeight" | "addEventListener" | "removeEventListener"
> &
  Partial<
    Pick<Window, "IntersectionObserver" | "setTimeout" | "clearTimeout">
  > & {
    document: Pick<Document, "readyState">;
  };

export function setupMapEmbeds(
  root: ParentNode,
  browserWindow: MapEmbedWindow,
): () => void {
  const frames = Array.from(
    root.querySelectorAll<HTMLIFrameElement>("iframe[data-map-src]"),
  );
  if (frames.length === 0) return () => undefined;

  let observer: IntersectionObserver | undefined;
  let warmup: ReturnType<typeof setTimeout> | undefined;
  const pending = new Set(frames);

  const load = (frame: HTMLIFrameElement) => {
    if (!pending.delete(frame)) return;
    observer?.unobserve(frame);
    frame.addEventListener(
      "load",
      () => {
        frame.dataset.mapState = "ready";
      },
      { once: true },
    );
    frame.src = frame.dataset.mapSrc ?? "";
    if (pending.size === 0) observer?.disconnect();
  };
  const loadAll = () => {
    frames.forEach(load);
  };

  frames.forEach((frame) => {
    frame.dataset.mapState = "loading";
  });

  const Observer = browserWindow.IntersectionObserver;
  if (!Observer) {
    loadAll();
    return () => undefined;
  }
  observer = new Observer(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) load(entry.target as HTMLIFrameElement);
      });
    },
    {
      rootMargin: `0px 0px ${Math.round(browserWindow.innerHeight * MAP_LOOKAHEAD_SCREENS)}px 0px`,
    },
  );
  frames.forEach((frame) => {
    observer?.observe(frame);
  });

  const scheduleWarmup = () => {
    warmup = browserWindow.setTimeout?.(loadAll, MAP_WARMUP_DELAY_MS);
  };
  if (browserWindow.document.readyState === "complete") scheduleWarmup();
  else browserWindow.addEventListener("load", scheduleWarmup, { once: true });

  return () => {
    browserWindow.removeEventListener("load", scheduleWarmup);
    if (warmup !== undefined) browserWindow.clearTimeout?.(warmup);
    observer?.disconnect();
  };
}
