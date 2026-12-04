import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const turbo = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../turbo.json"), "utf8"),
) as { tasks: { build: { env: string[] }; dev: { env?: string[] } } };
const astroConfig = readFileSync(
  resolve(import.meta.dirname, "../astro.config.mjs"),
  "utf8",
);

describe("wedding demo build inputs", () => {
  it("forwards the explicit application environment to development tasks", () => {
    expect(turbo.tasks.dev.env).toContain("APP_ENV");
  });

  it("invalidates cached builds when handoff or publication state changes", () => {
    expect(turbo.tasks.build.env).toEqual(
      expect.arrayContaining(["PUBLIC_ADMIN_ORIGIN", "PUBLIC_SITE_INACTIVE"]),
    );
  });

  it("declares the Pagar.me public key for card tokenization", () => {
    expect(turbo.tasks.build.env).toContain("PUBLIC_PAGARME_PUBLIC_KEY");
    const example = readFileSync(
      resolve(import.meta.dirname, "../.env.example"),
      "utf8",
    );
    expect(example).toMatch(/^PUBLIC_PAGARME_PUBLIC_KEY=$/m);
    expect(
      readFileSync(resolve(import.meta.dirname, "env.d.ts"), "utf8"),
    ).toContain("readonly PUBLIC_PAGARME_PUBLIC_KEY?: string;");
  });

  it("forwards the money gifts kill switch to builds", () => {
    expect(turbo.tasks.build.env).toContain("PUBLIC_GIFT_PAYMENTS_ENABLED");
  });

  it("applies local PUBLIC defaults only through the astro dev config", () => {
    expect(astroConfig).toContain("localPublicEnvPatch");
    expect(astroConfig).toContain("astroCliCommand");
    expect(astroConfig).toContain("hasEnvFile");
  });
});

describe("progressive enhancement", () => {
  it("composes runtime gifts in the template seam without enabling live demo payments", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    expect(source).toContain("<GiftSection");
    expect(source).toContain("<GiftRegistry");
    expect(source).toContain("demo={true}");
    expect(source).not.toContain("gift-quotes");
    expect(source).not.toContain("R2_SECRET");
  });
  it("transforms the workspace UI package during SSR development", () => {
    expect(astroConfig).toContain('noExternal: ["@entrelacos/ui"]');
  });

  it("provides section-specific loading states for interactive guest areas", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    expect(source).toContain('client:only="react"');
    expect(source).toContain('slot="fallback"');
    expect(source).toContain("Carregando confirmação de presença…");
    expect(source).toContain("Carregando mural…");
    expect(source).not.toContain("Esta área interativa precisa de JavaScript");
  });

  it("uses the guest confirmation feature as the only section heading", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    expect(source).toContain('id="guest-access"');
    expect(source).toContain("<GuestAccess");
    expect(source).not.toContain("guest-access-section-title");
    expect(source).not.toContain("demo-guest-access__heading");
    expect(source).not.toContain("Seu convite, no seu tempo.");
  });

  it("lists gallery before story to match the default home order", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    const navigation = source.slice(
      source.indexOf("const navigation"),
      source.indexOf("const footer"),
    );
    expect(navigation.indexOf('href: "#gallery"')).toBeGreaterThan(-1);
    expect(navigation.indexOf('href: "#gallery"')).toBeLessThan(
      navigation.indexOf('href: "#story"'),
    );
  });

  it("links the gift section between RSVP and mural", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    const navigation = source.slice(
      source.indexOf("const navigation"),
      source.indexOf("const footer"),
    );
    expect(navigation).toContain('{ label: "Presentes", href: "#gifts" }');
    expect(navigation.indexOf('href: "#guest-access"')).toBeLessThan(
      navigation.indexOf('href: "#gifts"'),
    );
    expect(navigation.indexOf('href: "#gifts"')).toBeLessThan(
      navigation.indexOf('href: "#mural"'),
    );
  });

  it("hides the header monogram on tablet and mobile", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    expect(source).toContain("[@media(max-width:1024px)]:hidden");
  });

  it("keeps the header monogram ring visible after leaving the hero", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "pages/index.astro"),
      "utf8",
    );
    expect(source).toContain(
      "border-[color-mix(in_srgb,currentColor_56%,transparent)]",
    );
    expect(source).not.toContain("border-[rgba(244,240,232");
  });
});
