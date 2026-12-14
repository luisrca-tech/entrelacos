import { describe, expect, it } from "vitest";
import {
  assertCanEnable,
  muralCheckConfiguration,
} from "./muralIntegrationCheck";

const siteId = "6ebc21b6-4d5c-4652-93fb-c1d3df281863";
const env = {
  APP_ENV: "production",
  RAILWAY_ENVIRONMENT_NAME: "production",
  ENTRELACOS_DATABASE_TARGET: "production",
  ENTRELACOS_SITE_ID: siteId,
  ENTRELACOS_MURAL_CHECK_STEP: "enable",
  ENTRELACOS_MURAL_CHECK_CONFIRM: `MURAL CHECK production ${siteId}`,
};

describe("mural integration check configuration", () => {
  it("reads a confirmed enable step", () => {
    expect(muralCheckConfiguration(env)).toEqual({
      target: "production",
      siteId,
      step: "enable",
    });
  });

  it("runs the read-only snapshot without a confirmation", () => {
    expect(
      muralCheckConfiguration({
        ...env,
        ENTRELACOS_MURAL_CHECK_STEP: "snapshot",
        ENTRELACOS_MURAL_CHECK_CONFIRM: "",
      }).step,
    ).toBe("snapshot");
  });

  it("requires the enable timestamp and the original update time to reset", () => {
    const reset = {
      ...env,
      ENTRELACOS_MURAL_CHECK_STEP: "reset",
      ENTRELACOS_MURAL_CHECK_SINCE: "2026-12-14T17:58:00.000Z",
      ENTRELACOS_SITE_UPDATED_AT: "2026-12-14T17:17:40.894Z",
    };
    expect(muralCheckConfiguration(reset)).toEqual({
      target: "production",
      siteId,
      step: "reset",
      since: new Date("2026-12-14T17:58:00.000Z"),
      updatedAt: new Date("2026-12-14T17:17:40.894Z"),
    });
    expect(() =>
      muralCheckConfiguration({ ...reset, ENTRELACOS_MURAL_CHECK_SINCE: "" }),
    ).toThrow(/SINCE/);
    expect(() =>
      muralCheckConfiguration({ ...reset, ENTRELACOS_SITE_UPDATED_AT: "soon" }),
    ).toThrow(/UPDATED_AT/);
  });

  it.each([
    [{ ENTRELACOS_MURAL_CHECK_CONFIRM: "" }],
    [{ ENTRELACOS_MURAL_CHECK_CONFIRM: `MURAL CHECK development ${siteId}` }],
    [{ ENTRELACOS_MURAL_CHECK_STEP: "delete" }],
    [{ APP_ENV: "development" }],
    [{ RAILWAY_ENVIRONMENT_NAME: "development" }],
    [{ ENTRELACOS_SITE_ID: "" }],
  ])("refuses an unconfirmed or inconsistent run: %o", (override) => {
    expect(() => muralCheckConfiguration({ ...env, ...override })).toThrow();
  });
});

describe("enable guard", () => {
  const clean = { isDemo: false, muralEnabled: false, messages: 0 };

  it("accepts a client site whose mural is off and empty", () => {
    expect(() => assertCanEnable(clean)).not.toThrow();
  });

  it.each([
    [{ isDemo: true }, /showcase/],
    [{ muralEnabled: true }, /already enabled/],
    [{ messages: 2 }, /already has messages/],
  ])("refuses %o", (override, message) => {
    expect(() => assertCanEnable({ ...clean, ...override })).toThrow(message);
  });
});
