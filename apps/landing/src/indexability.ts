/** The only origin search engines may index. */
export const SITE_ORIGIN = "https://entrelacosbr.site";

/** Any other build (dev, CI, localhost) stays out of search results. */
export function isIndexableSite(siteUrl: string): boolean {
  return URL.canParse(siteUrl) && new URL(siteUrl).origin === SITE_ORIGIN;
}

export const robotsContent = (siteUrl: string) =>
  isIndexableSite(siteUrl) ? "index, follow" : "noindex, nofollow";
