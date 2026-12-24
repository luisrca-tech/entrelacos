import { describe, expect, it } from "vitest";
import {
  INSTAGRAM_URL,
  LINKEDIN_URL,
  landingConfig,
  profileLink,
} from "./landingConfig";

describe("landing public destinations", () => {
  it("uses independent local demos during development", () => {
    const config = landingConfig({}, false);
    expect(config.botanicalUrl).toBe("http://localhost:4321/");
    expect(config.lettersUrl).toBe("http://localhost:4322/");
  });
  it("requires verified destinations before production", () => {
    expect(() => landingConfig({}, true)).toThrow("PUBLIC_SITE_URL");
  });
  const env = {
    PUBLIC_SITE_URL: "https://entrelacos.example/",
    PUBLIC_BOTANICAL_DEMO_URL: "https://botanico.example/",
    PUBLIC_LETTERS_DEMO_URL: "https://cartas.example/",
  };
  it("preserves exact HTTPS destinations", () => {
    expect(landingConfig(env, true)).toMatchObject({
      siteUrl: env.PUBLIC_SITE_URL,
      botanicalUrl: env.PUBLIC_BOTANICAL_DEMO_URL,
      lettersUrl: env.PUBLIC_LETTERS_DEMO_URL,
    });
  });
  it.each([
    "javascript:alert(1)",
    "http://demo.example/",
    "https://user:secret@example.com/",
    "https://localhost/",
    "https://127.0.0.1/",
    "not-a-url",
  ])("rejects unsafe production destination %s", (url) => {
    expect(() =>
      landingConfig({ ...env, PUBLIC_LETTERS_DEMO_URL: url }, true),
    ).toThrow("PUBLIC_LETTERS_DEMO_URL");
  });
  it("rejects a demo pointing at the other demo", () => {
    expect(() =>
      landingConfig(
        { ...env, PUBLIC_LETTERS_DEMO_URL: env.PUBLIC_BOTANICAL_DEMO_URL },
        true,
      ),
    ).toThrow("independent");
  });
  it("points the exclusive model at its local demo during development", () => {
    expect(landingConfig({}, false).exclusiveUrl).toBe(
      "http://localhost:4325/",
    );
  });
  it("hides the exclusive model when production has no destination yet", () => {
    expect(landingConfig(env, true).exclusiveUrl).toBeNull();
    expect(
      landingConfig({ ...env, PUBLIC_EXCLUSIVE_DEMO_URL: "" }, true)
        .exclusiveUrl,
    ).toBeNull();
  });
  it("keeps a configured exclusive destination exact and safe", () => {
    expect(
      landingConfig(
        { ...env, PUBLIC_EXCLUSIVE_DEMO_URL: "https://exclusivo.example/" },
        true,
      ).exclusiveUrl,
    ).toBe("https://exclusivo.example/");
    expect(() =>
      landingConfig(
        { ...env, PUBLIC_EXCLUSIVE_DEMO_URL: "http://localhost:4325/" },
        true,
      ),
    ).toThrow("PUBLIC_EXCLUSIVE_DEMO_URL");
    expect(() =>
      landingConfig(
        { ...env, PUBLIC_EXCLUSIVE_DEMO_URL: env.PUBLIC_LETTERS_DEMO_URL },
        true,
      ),
    ).toThrow("independent");
  });
  it("accepts an explicitly configured contact destination", () => {
    expect(
      landingConfig(
        { ...env, PUBLIC_CONTACT_URL: "https://wa.me/5562999999999" },
        true,
      ).contactUrl,
    ).toBe("https://wa.me/5562999999999");
  });
  it.each([false, true])(
    "defaults to the approved WhatsApp contact (production: %s)",
    (production) => {
      const { contactUrl } = landingConfig(
        { ...env, OWNER_EMAIL: "private@example.com" },
        production,
      );
      const contact = new URL(contactUrl);
      expect(`${contact.origin}${contact.pathname}`).toBe(
        "https://wa.me/5562991339861",
      );
      expect(contact.searchParams.get("text")).toBe(
        "Olá! Conheci o Entrelaços pelo site e quero saber mais sobre o site para o nosso casamento.",
      );
      expect(contact.search).toContain("%20");
      expect(contact.search).not.toContain("+");
    },
  );
});

describe("footer profile links", () => {
  it("stays hidden until the profile URL is filled in", () => {
    expect(profileLink("")).toBeNull();
    expect(profileLink("   ")).toBeNull();
    expect(profileLink(INSTAGRAM_URL)).toBe(
      INSTAGRAM_URL ? new URL(INSTAGRAM_URL).href : null,
    );
  });
  it.each([
    "http://instagram.com/entrelacos",
    "javascript:alert(1)",
    "instagram.com/entrelacos",
    "https://user:secret@instagram.com/entrelacos",
  ])("rejects %s", (url) => {
    expect(profileLink(url)).toBeNull();
  });
  it("publishes the LinkedIn company page", () => {
    expect(profileLink(LINKEDIN_URL)).toBe(
      "https://www.linkedin.com/company/entrelacos",
    );
  });
  it("accepts a public HTTPS profile", () => {
    expect(profileLink(" https://www.instagram.com/entrelacos/ ")).toBe(
      "https://www.instagram.com/entrelacos/",
    );
  });
});
