import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isIndexableSite, robotsContent } from "./indexability";

describe("landing indexability", () => {
  it.each(["https://entrelacosbr.site", "https://entrelacosbr.site/"])(
    "indexes the production origin %s",
    (siteUrl) => {
      expect(isIndexableSite(siteUrl)).toBe(true);
      expect(robotsContent(siteUrl)).toBe("index, follow");
    },
  );

  it.each([
    "https://dev.entrelacosbr.site/",
    "https://www.entrelacosbr.site/",
    "http://entrelacosbr.site/",
    "https://entrelacosbr.site:8443/",
    "https://entrelacosbr.site.example.com/",
    "https://entrelacos.example.test/",
    "https://entrelacos.entrelacos.workers.dev/",
    "http://localhost:4323/",
    "not-a-url",
  ])("keeps %s out of search results", (siteUrl) => {
    expect(isIndexableSite(siteUrl)).toBe(false);
    expect(robotsContent(siteUrl)).toBe("noindex, nofollow");
  });

  it("decides the robots meta of every page with the shared helper", () => {
    const pages = new URL("./pages/", import.meta.url);
    const files = readdirSync(pages, { recursive: true, encoding: "utf8" });
    const sources = files.filter((file) => file.endsWith(".astro"));
    expect(sources.length).toBeGreaterThanOrEqual(3);
    for (const file of sources) {
      const source = readFileSync(new URL(file, pages), "utf8");
      expect(source, file).toContain(
        '<meta name="robots" content={robotsContent(config.siteUrl)} />',
      );
    }
  });
});
