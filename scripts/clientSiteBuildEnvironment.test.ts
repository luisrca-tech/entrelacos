import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  clientSiteBuildEnvironment,
  clientSiteHost,
  clientSites,
} from "./clientSiteBuildEnvironment";

describe("client site build environments", () => {
  it("binds the production build to the couple's own production site", () => {
    expect(clientSiteBuildEnvironment("luis-e-isabelly", "production")).toEqual(
      {
        APP_ENV: "production",
        PUBLIC_SITE_INACTIVE: "false",
        PUBLIC_API_URL: "https://api.entrelacosbr.site",
        PUBLIC_ADMIN_ORIGIN: "https://admin.entrelacosbr.site",
        PUBLIC_SITE_ID: "6ebc21b6-4d5c-4652-93fb-c1d3df281863",
        PUBLIC_LIVE_DEMO_SITE_ID: "",
        PUBLIC_PAGARME_PUBLIC_KEY: "pk_V3br2mHMMhDBlE5Z",
        PUBLIC_LANDING_URL: "https://entrelacosbr.site/",
        PUBLIC_SITE_URL: "https://luis-e-isabelly.entrelacosbr.site/",
      },
    );
  });

  it("never opts a client site into the live demo exception", () => {
    for (const slug of Object.keys(clientSites))
      expect(
        clientSiteBuildEnvironment(slug, "production").PUBLIC_LIVE_DEMO_SITE_ID,
      ).toBe("");
  });

  it("derives the public host from the repository slug", () => {
    expect(clientSiteHost("luis-e-isabelly", "production")).toBe(
      "luis-e-isabelly.entrelacosbr.site",
    );
    expect(clientSiteHost("luis-e-isabelly", "development")).toBe(
      "luis-e-isabelly-dev.entrelacosbr.site",
    );
  });

  it("rejects unknown sites and environments without a registered site", () => {
    expect(() => clientSiteBuildEnvironment("unknown", "production")).toThrow(
      /registered client site/,
    );
    expect(() =>
      clientSiteBuildEnvironment("luis-e-isabelly", "staging"),
    ).toThrow(/environment/);
    expect(() =>
      clientSiteBuildEnvironment("luis-e-isabelly", "development"),
    ).toThrow(/not registered in development/);
  });

  it("registers only valid site IDs and existing app directories", () => {
    for (const [slug, entry] of Object.entries(clientSites)) {
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(entry.panelSlug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(entry.directory).toBe(`weddings/${slug}`);
      expect(
        existsSync(
          resolve(
            import.meta.dirname,
            "../apps",
            entry.directory,
            "package.json",
          ),
        ),
      ).toBe(true);
      for (const siteId of Object.values(entry.siteIds))
        expect(siteId).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});
