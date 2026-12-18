import {
  GiftRegistry,
  GuestAccess,
  MessageMural,
} from "@entrelacos/wedding-features";
import {
  createPreviewFetcher,
  PREVIEW_API_ORIGIN,
  PREVIEW_SITE_ID,
  previewImageUrl,
} from "../preview/previewApi";

/** One stand-in API per tab, shared by the three islands of the page. */
let fetcher: typeof fetch | undefined;
function previewFetcher(): typeof fetch {
  if (!fetcher) {
    let storage: Storage | null = null;
    try {
      storage = window.sessionStorage;
    } catch {
      storage = null;
    }
    fetcher = createPreviewFetcher({ storage });
  }
  return fetcher;
}

const preview = { siteId: PREVIEW_SITE_ID, apiOrigin: PREVIEW_API_ORIGIN };

export function PreviewGuestAccess() {
  return <GuestAccess {...preview} fetcher={previewFetcher()} />;
}

export function PreviewMural() {
  return (
    <MessageMural
      {...preview}
      fetcher={previewFetcher()}
      refreshIntervalMs={600_000}
    />
  );
}

export function PreviewGifts() {
  return (
    <GiftRegistry
      {...preview}
      demo={true}
      fetcher={previewFetcher()}
      resolveImageUrl={previewImageUrl}
    />
  );
}
