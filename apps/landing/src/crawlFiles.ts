import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { AstroIntegration } from "astro";
import { SITE_ORIGIN } from "./indexability";

export interface EmittedPage {
  /** Path reported by Astro, such as "", "duvidas" or "guias/rsvp/". */
  pathname: string;
  html: string;
}

/** Value of `wanted` in the first `tag` whose `key` attribute is `value`. */
function headValue(
  html: string,
  tag: "link" | "meta",
  [key, value]: [string, string],
  wanted: string,
): string | undefined {
  const attribute = (source: string, name: string) =>
    source.match(new RegExp(`\\s${name}=(["'])(.*?)\\1`, "i"))?.[2];
  const element = [...html.matchAll(new RegExp(`<${tag}\\b[^>]*>`, "gi"))]
    .map(([source]) => source)
    .find((source) => attribute(source, key)?.toLowerCase() === value);
  return element && attribute(element, wanted);
}

/**
 * Canonical URLs of the pages search engines may index. The rendered HTML
 * decides, so the sitemap cannot disagree with a page's robots or canonical.
 */
export function sitemapUrls(
  pages: EmittedPage[],
  warn: (message: string) => void = () => {},
): string[] {
  return pages.flatMap(({ pathname, html }) => {
    const path = `/${pathname.replace(/^\/+|\/+$/g, "")}`;
    if (path === "/404") return [];
    if (
      /noindex/i.test(
        headValue(html, "meta", ["name", "robots"], "content") ?? "",
      )
    )
      return [];
    const url = new URL(path, SITE_ORIGIN).href;
    const canonical = headValue(html, "link", ["rel", "canonical"], "href");
    if (canonical === url) return [url];
    warn(`${path} is not in the sitemap: its canonical is ${canonical}`);
    return [];
  });
}

const escapeXml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/'/g, "&apos;");

export const sitemapXml = (urls: string[]) =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`),
    "</urlset>",
    "",
  ].join("\n");

/** Never disallows: crawlers must reach a page to read its noindex. */
export const robotsTxt = (hasSitemap: boolean) =>
  `User-agent: *\nAllow: /\n${
    hasSitemap ? `\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n` : ""
  }`;

export function writeCrawlFiles(
  directory: URL,
  pages: { pathname: string }[],
  warn?: (message: string) => void,
) {
  const emitted = pages.map(({ pathname }) => {
    const path = pathname.replace(/\/$/, "");
    const file = [`${path || "index"}.html`, `${path}/index.html`]
      .map((candidate) => new URL(`./${candidate}`, directory))
      .find((candidate) => existsSync(candidate));
    if (!file) throw new Error(`No emitted HTML for the page "${pathname}".`);
    return { pathname, html: readFileSync(file, "utf8") };
  });
  const urls = sitemapUrls(emitted, warn);
  if (urls.length > 0)
    writeFileSync(new URL("./sitemap.xml", directory), sitemapXml(urls));
  writeFileSync(new URL("./robots.txt", directory), robotsTxt(urls.length > 0));
}

/** Writes robots.txt and sitemap.xml from the pages Astro emitted. */
export const crawlFiles = (): AstroIntegration => ({
  name: "crawl-files",
  hooks: {
    "astro:build:done": ({ dir, pages, logger }) =>
      writeCrawlFiles(dir, pages, (message) => logger.warn(message)),
  },
});
