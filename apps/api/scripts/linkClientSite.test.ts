import { describe, expect, it } from "vitest";
import {
  clientSiteLinkConfiguration,
  planClientSiteLink,
} from "./linkClientSite";

const env = {
  APP_ENV: "production",
  RAILWAY_ENVIRONMENT_NAME: "production",
  ENTRELACOS_DATABASE_TARGET: "production",
  ENTRELACOS_SITE_ID: "6ebc21b6-4d5c-4652-93fb-c1d3df281863",
  ENTRELACOS_SITE_SLUG: "luis-e-isabelly",
  ENTRELACOS_SITE_PUBLIC_URL: "https://luis-e-isabelly.entrelacosbr.site/",
  ENTRELACOS_SITE_LINK_CONFIRM: "LINK production luis-e-isabelly",
};
const config = clientSiteLinkConfiguration(env);
const site = {
  id: env.ENTRELACOS_SITE_ID,
  repositorySlug: "luis-e-isabelly",
  isDemo: false,
  publicUrl: null,
  trustedOrigins: [],
};

describe("client site link configuration", () => {
  it("reads an explicitly confirmed target", () => {
    expect(config).toEqual({
      target: "production",
      siteId: env.ENTRELACOS_SITE_ID,
      repositorySlug: "luis-e-isabelly",
      publicUrl: "https://luis-e-isabelly.entrelacosbr.site/",
      origin: "https://luis-e-isabelly.entrelacosbr.site",
    });
  });

  it.each([
    [{ ENTRELACOS_SITE_LINK_CONFIRM: "LINK development luis-e-isabelly" }],
    [{ ENTRELACOS_SITE_LINK_CONFIRM: "" }],
    [{ APP_ENV: "development" }],
    [{ RAILWAY_ENVIRONMENT_NAME: "development" }],
    [{ ENTRELACOS_DATABASE_TARGET: "staging" }],
    [
      {
        ENTRELACOS_SITE_PUBLIC_URL: "http://luis-e-isabelly.entrelacosbr.site/",
      },
    ],
    [
      {
        ENTRELACOS_SITE_PUBLIC_URL:
          "https://luis-e-isabelly.entrelacosbr.site/rsvp",
      },
    ],
    [{ ENTRELACOS_SITE_ID: "" }],
  ])("refuses an unconfirmed or inconsistent run: %o", (override) => {
    expect(() =>
      clientSiteLinkConfiguration({ ...env, ...override }),
    ).toThrow();
  });
});

describe("client site link plan", () => {
  it("sets the public URL and adds its exact origin", () => {
    expect(planClientSiteLink(site, config)).toEqual({
      publicUrl: "https://luis-e-isabelly.entrelacosbr.site/",
      trustedOrigins: ["https://luis-e-isabelly.entrelacosbr.site"],
    });
  });

  it("keeps origins registered by hand", () => {
    expect(
      planClientSiteLink(
        {
          ...site,
          trustedOrigins: ["https://luis-e-isabelly.entrelacos.workers.dev"],
        },
        config,
      )?.trustedOrigins,
    ).toEqual([
      "https://luis-e-isabelly.entrelacos.workers.dev",
      "https://luis-e-isabelly.entrelacosbr.site",
    ]);
  });

  it("is a no-op when the site is already linked", () => {
    expect(
      planClientSiteLink(
        {
          ...site,
          publicUrl: config.publicUrl,
          trustedOrigins: [config.origin],
        },
        config,
      ),
    ).toBeNull();
  });

  it.each([
    [{ repositorySlug: "daphnne-e-samuel" }, /slug/],
    [{ isDemo: true }, /showcase/],
    [{ publicUrl: "https://other.example.com/" }, /different public URL/],
  ])("refuses to link %o", (override, message) => {
    expect(() => planClientSiteLink({ ...site, ...override }, config)).toThrow(
      message,
    );
  });
});
