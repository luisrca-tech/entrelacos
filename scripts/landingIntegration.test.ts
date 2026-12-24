import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { landingConfig } from "../apps/landing/src/landingConfig";
import { publicConsumerApps } from "./publicBuildGate";
import { verifyWorkspaceDiscovery } from "./workspaceGate";

const root = resolve(import.meta.dirname, "..");

describe("landing workspace integration", () => {
  it("provides credential-free build destinations for CI", () => {
    const workflow = readFileSync(
      resolve(root, ".github/workflows/ci.yml"),
      "utf8",
    );
    const environment = Object.fromEntries(
      [...workflow.matchAll(/^\s+(PUBLIC_[A-Z_]+): (https:\S+)$/gm)].map(
        (match) => [match[1], match[2]],
      ),
    );
    expect(landingConfig(environment, true)).toMatchObject({
      siteUrl: expect.stringContaining(".example.test/"),
      botanicalUrl: expect.stringContaining(".example.test/"),
      lettersUrl: expect.stringContaining(".example.test/"),
      exclusiveUrl: expect.stringContaining(".example.test/"),
    });
  });
  it("includes the marketing app and every demo in the public artifact gate", () => {
    expect(publicConsumerApps).toContain("landing");
    expect(publicConsumerApps).toContain("wedding-demo-exclusivo");
  });

  it("tracks every landing build destination in Turbo's cache key", () => {
    const turbo = JSON.parse(readFileSync(resolve(root, "turbo.json"), "utf8"));
    expect(turbo.tasks.build.env).toEqual(
      expect.arrayContaining([
        "PUBLIC_SITE_URL",
        "PUBLIC_BOTANICAL_DEMO_URL",
        "PUBLIC_LETTERS_DEMO_URL",
        "PUBLIC_EXCLUSIVE_DEMO_URL",
        "PUBLIC_CONTACT_URL",
        "PUBLIC_META_PIXEL_ID",
        "PUBLIC_GA4_MEASUREMENT_ID",
        "PUBLIC_GOOGLE_SITE_VERIFICATION",
        "PUBLIC_BING_SITE_VERIFICATION",
      ]),
    );
  });

  it("serves one URL form through the Worker in both environments", () => {
    const wrangler = JSON.parse(
      readFileSync(resolve(root, "apps/landing/wrangler.jsonc"), "utf8"),
    );
    expect(wrangler).toMatchObject({
      main: "worker/index.ts",
      workers_dev: false,
      preview_urls: true,
      assets: {
        binding: "ASSETS",
        html_handling: "drop-trailing-slash",
      },
      routes: [
        { pattern: "entrelacosbr.site", custom_domain: true },
        { pattern: "www.entrelacosbr.site", custom_domain: true },
      ],
    });
    // Wrangler inherits these keys; an override here would drop them from dev.
    expect(wrangler.env.dev).not.toHaveProperty("main");
    expect(wrangler.env.dev).not.toHaveProperty("assets");
  });

  it("skips the Worker only for static folders that exist", () => {
    const { run_worker_first: patterns } = JSON.parse(
      readFileSync(resolve(root, "apps/landing/wrangler.jsonc"), "utf8"),
    ).assets as { run_worker_first: string[] };
    expect(patterns).toContain("/*");
    expect(patterns).toContain("!/_astro/*");
    for (const pattern of patterns.filter(
      (item) => item.startsWith("!") && item !== "!/_astro/*",
    ))
      expect(
        existsSync(resolve(root, "apps/landing/public", pattern.slice(2, -2))),
      ).toBe(true);
  });

  it("discovers and locks the landing with the existing workspaces", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(root, "apps/landing/package.json"), "utf8"),
    );
    expect(manifest.name).toBe("@entrelacos/landing");
    expect(verifyWorkspaceDiscovery(root)).toEqual([]);
  });
});
