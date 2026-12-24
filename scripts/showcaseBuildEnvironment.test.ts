import { describe, expect, it } from "vitest";
import {
  committedVerification,
  LANDING_SITE_VERIFICATION,
  showcaseBuildEnvironment,
} from "./showcaseBuildEnvironment";

describe("reviewed showcase build environments", () => {
  it.each([
    ["botanical", "demo-wedding"],
    ["letters", "demo-wedding-cartas"],
  ])(
    "binds the %s production build to its own showcase only",
    (app, siteId) => {
      expect(showcaseBuildEnvironment(app, "production")).toMatchObject({
        APP_ENV: "production",
        PUBLIC_SITE_ID: siteId,
        PUBLIC_LIVE_DEMO_SITE_ID: siteId,
        PUBLIC_API_URL: "https://api.entrelacosbr.site",
      });
    },
  );
  it("keeps every DEV showcase and the landing in sandbox without a live opt-in", () => {
    for (const app of ["botanical", "letters"])
      expect(
        showcaseBuildEnvironment(app, "development").PUBLIC_LIVE_DEMO_SITE_ID,
      ).toBe("");
    expect(
      showcaseBuildEnvironment("landing", "production")
        .PUBLIC_LIVE_DEMO_SITE_ID,
    ).toBe("");
  });
  it.each([
    ["botanical", "development", "demo-botanico-dev"],
    ["botanical", "production", "demo-botanico"],
    ["letters", "development", "demo-cartas-dev"],
    ["letters", "production", "demo-cartas"],
    ["landing", "development", "dev"],
    ["landing", "production", ""],
  ])(
    "builds %s for %s with the isolated custom domains",
    (app, environment, host) => {
      const suffix = environment === "development" ? "-dev" : "";
      expect(showcaseBuildEnvironment(app, environment)).toMatchObject({
        APP_ENV: environment,
        PUBLIC_SITE_URL: `https://${host ? `${host}.` : ""}entrelacosbr.site/`,
        PUBLIC_BOTANICAL_DEMO_URL: `https://demo-botanico${suffix}.entrelacosbr.site/`,
        PUBLIC_LETTERS_DEMO_URL: `https://demo-cartas${suffix}.entrelacosbr.site/`,
        PUBLIC_API_URL: `https://api${suffix}.entrelacosbr.site`,
        PUBLIC_ADMIN_ORIGIN: `https://admin${suffix}.entrelacosbr.site`,
        PUBLIC_SITE_ID:
          app === "letters" ? "demo-wedding-cartas" : "demo-wedding",
        PUBLIC_SITE_INACTIVE: "false",
        PUBLIC_LANDING_URL:
          environment === "production"
            ? "https://entrelacosbr.site/"
            : "https://dev.entrelacosbr.site/",
      });
    },
  );
  it.each([
    ["botanical", "development", "pk_test_2z6JBOXt1izpDX7l"],
    ["botanical", "production", "pk_V3br2mHMMhDBlE5Z"],
    ["letters", "development", "pk_test_2z6JBOXt1izpDX7l"],
    ["letters", "production", "pk_V3br2mHMMhDBlE5Z"],
  ])(
    "gives the %s %s build the publishable Pagar.me key",
    (app, environment, key) => {
      expect(
        showcaseBuildEnvironment(app, environment).PUBLIC_PAGARME_PUBLIC_KEY,
      ).toBe(key);
    },
  );
  it.each(["development", "production"])(
    "keeps the Pagar.me key out of the %s landing, which renders no card checkout",
    (environment) => {
      expect(
        showcaseBuildEnvironment("landing", environment)
          .PUBLIC_PAGARME_PUBLIC_KEY,
      ).toBe("");
    },
  );
  it("never carries a Pagar.me secret key", () => {
    for (const app of ["botanical", "letters", "exclusive", "landing"])
      for (const environment of ["development", "production"])
        for (const value of Object.values(
          showcaseBuildEnvironment(app, environment),
        ))
          expect(value.startsWith("sk_")).toBe(false);
  });
  it.each([
    ["development", "demo-exclusivo-dev"],
    ["production", "demo-exclusivo"],
  ])(
    "builds the exclusive %s showcase as a tenant-free preview on %s",
    (environment, host) => {
      const values = showcaseBuildEnvironment("exclusive", environment);
      expect(values).toMatchObject({
        APP_ENV: environment,
        PUBLIC_SITE_URL: `https://${host}.entrelacosbr.site/`,
        PUBLIC_EXCLUSIVE_DEMO_URL: "https://demo-exclusivo.entrelacosbr.site/",
        PUBLIC_SITE_ID: "",
        PUBLIC_LIVE_DEMO_SITE_ID: "",
      });
    },
  );
  it.each(["botanical", "letters", "landing"])(
    "links every %s build to the only deployed exclusive showcase",
    (app) => {
      expect(
        showcaseBuildEnvironment(app, "production").PUBLIC_EXCLUSIVE_DEMO_URL,
      ).toBe("https://demo-exclusivo.entrelacosbr.site/");
      expect(
        showcaseBuildEnvironment(app, "development").PUBLIC_EXCLUSIVE_DEMO_URL,
      ).toBe("https://demo-exclusivo.entrelacosbr.site/");
    },
  );
  it("fills committed verification values without overriding the environment", () => {
    const committed = {
      PUBLIC_GOOGLE_SITE_VERIFICATION: "committed-google",
      PUBLIC_BING_SITE_VERIFICATION: "committed-bing",
    };
    expect(committedVerification(committed, {})).toEqual(committed);
    expect(
      committedVerification(committed, {
        PUBLIC_GOOGLE_SITE_VERIFICATION: "from-environment",
        PUBLIC_BING_SITE_VERIFICATION: " ",
      }),
    ).toEqual({ PUBLIC_BING_SITE_VERIFICATION: "committed-bing" });
    expect(
      committedVerification(
        {
          PUBLIC_GOOGLE_SITE_VERIFICATION: "",
          PUBLIC_BING_SITE_VERIFICATION: "",
        },
        { PUBLIC_GOOGLE_SITE_VERIFICATION: "from-environment" },
      ),
    ).toEqual({});
  });
  it("commits verification values for the production landing only", () => {
    expect(showcaseBuildEnvironment("landing", "production", {})).toMatchObject(
      committedVerification(LANDING_SITE_VERIFICATION, {}),
    );
    for (const [app, environment] of [
      ["landing", "development"],
      ["botanical", "production"],
    ])
      for (const key of Object.keys(LANDING_SITE_VERIFICATION))
        expect(
          showcaseBuildEnvironment(app, environment, {}),
        ).not.toHaveProperty(key);
  });
  it("keeps the Google ownership code on the production landing", () => {
    // Google checks it again periodically: removing it drops the ownership.
    const values = showcaseBuildEnvironment("landing", "production", {});
    expect(values.PUBLIC_GOOGLE_SITE_VERIFICATION).toBe(
      "vaIlEB2WYUa0G1yd4iJoxbaQm_Jxp_E_1uG0PVdQs7Q",
    );
    expect(values).not.toHaveProperty("PUBLIC_BING_SITE_VERIFICATION");
  });
  it("rejects unknown targets rather than defaulting to production", () => {
    expect(() => showcaseBuildEnvironment("botanical", "prod")).toThrow();
    expect(() => showcaseBuildEnvironment("unknown", "production")).toThrow();
  });
});
