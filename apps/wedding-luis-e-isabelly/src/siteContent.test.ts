import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
// The v1 entrypoint also exports .astro components, which Vitest cannot
// parse, so the test reads the validators from their source modules.
import { validateNavigation } from "../../../packages/templates/cartas-do-nosso-sim/src/content";
import { validateLetterContent } from "../../../packages/templates/cartas-do-nosso-sim/src/letterContent";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Luis Gustavo & Isabelly site content", () => {
  it("satisfies the Letters template contracts", async () => {
    const { letter, navigation } = await import("./siteContent");
    expect(() => validateLetterContent(letter)).not.toThrow();
    expect(() => validateNavigation(navigation)).not.toThrow();
  });

  it("ships every photo it references", async () => {
    const { letter, seo } = await import("./siteContent");
    const publicDirectory = resolve(import.meta.dirname, "../public");
    for (const path of [
      ...letter.photos.map((photo) => photo.src),
      new URL(seo.socialImage.url).pathname,
    ])
      expect(existsSync(resolve(publicDirectory, `.${path}`))).toBe(true);
  });

  it("points every navigation link at a section on the page", async () => {
    const { details, letter, navigation } = await import("./siteContent");
    const ids = new Set([
      letter.story.id,
      details.id,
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
      "https://luis-e-isabelly.entrelacosbr.site/luis-isabelly-social.jpg",
    );
  });
});
