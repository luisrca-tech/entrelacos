import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type EmittedPage,
  robotsTxt,
  sitemapUrls,
  sitemapXml,
  writeCrawlFiles,
} from "./crawlFiles";

const production = "https://entrelacosbr.site";
const page = (
  pathname: string,
  canonical: string,
  robots = "index, follow",
): EmittedPage => ({
  pathname,
  html: `<head><link rel="canonical" href="${canonical}"><meta name="robots" content="${robots}"></head>`,
});

describe("sitemap", () => {
  it("lists emitted pages by their canonical URL, without a trailing slash", () => {
    expect(
      sitemapUrls([
        page("", `${production}/`),
        page("duvidas/", `${production}/duvidas`),
        page("guias/rsvp", `${production}/guias/rsvp`),
      ]),
    ).toEqual([
      `${production}/`,
      `${production}/duvidas`,
      `${production}/guias/rsvp`,
    ]);
  });

  it("leaves out the 404 page, noindex pages and duplicates of another page", () => {
    const warn = vi.fn();
    expect(
      sitemapUrls(
        [
          page("", `${production}/`),
          page("404", `${production}/404`),
          page("obrigado", `${production}/obrigado`, "noindex, nofollow"),
          page("copia", `${production}/`),
        ],
        warn,
      ),
    ).toEqual([`${production}/`]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("/copia"));
  });

  it("reads the head tags whatever their attribute order", () => {
    expect(
      sitemapUrls([
        {
          pathname: "a",
          html: `<meta content='noindex' name='robots'><link href="${production}/a" rel="canonical">`,
        },
        {
          pathname: "b",
          html: `<link href='${production}/b' rel='canonical'>`,
        },
      ]),
    ).toEqual([`${production}/b`]);
  });

  it("never lists a page of another origin", () => {
    expect(
      sitemapUrls([page("", "https://dev.entrelacosbr.site/")], () => {}),
    ).toEqual([]);
  });

  it("escapes URLs and invents no modification date", () => {
    const xml = sitemapXml([`${production}/a&b'c`]);
    expect(xml).toContain(`<loc>${production}/a&amp;b&apos;c</loc>`);
    expect(xml).toContain(
      'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    );
    expect(xml).not.toContain("lastmod");
  });
});

describe("robots.txt", () => {
  it("advertises the sitemap only when there is one", () => {
    expect(robotsTxt(true)).toBe(
      `User-agent: *\nAllow: /\n\nSitemap: ${production}/sitemap.xml\n`,
    );
    expect(robotsTxt(false)).toBe("User-agent: *\nAllow: /\n");
  });
});

describe("build output", () => {
  let directory: string;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "landing-crawl-"));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  const emit = (origin: string, robots: string) => {
    mkdirSync(join(directory, "guias"));
    writeFileSync(
      join(directory, "index.html"),
      page("", `${origin}/`, robots).html,
    );
    writeFileSync(
      join(directory, "duvidas.html"),
      page("", `${origin}/duvidas`, robots).html,
    );
    writeFileSync(
      join(directory, "guias/rsvp.html"),
      page("", `${origin}/guias/rsvp`, robots).html,
    );
    return writeCrawlFiles(pathToFileURL(`${directory}/`), [
      { pathname: "" },
      { pathname: "duvidas" },
      { pathname: "guias/rsvp" },
    ]);
  };
  const read = (file: string) => readFileSync(join(directory, file), "utf8");

  it("writes both files for production", () => {
    emit(production, "index, follow");
    expect(read("sitemap.xml").match(/<loc>/g)).toHaveLength(3);
    expect(read("robots.txt")).toContain("Sitemap:");
  });

  it("writes only a crawlable robots.txt for any other build", () => {
    emit("https://dev.entrelacosbr.site", "noindex, nofollow");
    expect(existsSync(join(directory, "sitemap.xml"))).toBe(false);
    expect(read("robots.txt")).toBe("User-agent: *\nAllow: /\n");
  });

  it("fails when an emitted page has no file", () => {
    expect(() =>
      writeCrawlFiles(pathToFileURL(`${directory}/`), [{ pathname: "x" }]),
    ).toThrow("x.html");
  });
});
