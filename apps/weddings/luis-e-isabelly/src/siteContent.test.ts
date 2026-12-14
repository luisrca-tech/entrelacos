import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
// The v1 entrypoint also exports .astro components, which Vitest cannot
// parse, so the test reads the validators from their source modules.
import {
  validateNavigation,
  validateScheduleContent,
  validateVenueContent,
} from "../../../../packages/templates/cartas-do-nosso-sim/src/content";
import { validateLetterContent } from "../../../../packages/templates/cartas-do-nosso-sim/src/letterContent";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Luis Gustavo & Isabelly site content", () => {
  it("satisfies the Letters template contracts", async () => {
    const { letter, navigation, schedule, venue } = await import(
      "./siteContent"
    );
    expect(() => validateLetterContent(letter)).not.toThrow();
    expect(() => validateScheduleContent(schedule)).not.toThrow();
    expect(() => validateVenueContent(venue)).not.toThrow();
    expect(() => validateNavigation(navigation)).not.toThrow();
  });

  it("ships every image it references", async () => {
    const { letter, seo } = await import("./siteContent");
    expect(letter.monogramImage).toBeDefined();
    const publicDirectory = resolve(import.meta.dirname, "../public");
    for (const path of [
      ...letter.photos.map((photo) => photo.src),
      letter.monogramImage?.src,
      new URL(seo.socialImage.url).pathname,
    ])
      expect(existsSync(resolve(publicDirectory, `.${path ?? ""}`))).toBe(true);
  });

  it("points every navigation link at a section on the page", async () => {
    const { letter, navigation, schedule, venue } = await import(
      "./siteContent"
    );
    const ids = new Set([
      letter.story.id,
      schedule.id,
      venue.id,
      "guest-access",
      "gifts",
      "mural",
    ]);
    for (const link of navigation.links)
      expect(ids.has(link.href.slice(1))).toBe(true);
  });

  it("derives canonical and social URLs from the public site URL", async () => {
    vi.stubEnv("PUBLIC_SITE_URL", "https://luis-e-isabelly.entrelacosbr.site/");
    const { seo } = await import("./siteContent");
    expect(seo.canonical).toBe("https://luis-e-isabelly.entrelacosbr.site/");
    expect(seo.socialImage.url).toBe(
      "https://luis-e-isabelly.entrelacosbr.site/luis-isabelly-social-2.jpg",
    );
  });
});
