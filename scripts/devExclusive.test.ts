import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { devExclusiveCommands, EXCLUSIVE_PORT } from "./devExclusive";

describe("local exclusive preview command", () => {
  it("starts the demo and a landing that links to the local demo", () => {
    const [demo, landing] = devExclusiveCommands("/repo");
    expect(demo.cwd).toBe(resolve("/repo/apps/wedding-demo-exclusivo"));
    expect(landing.cwd).toBe(resolve("/repo/apps/landing"));
    expect(landing.env.PUBLIC_EXCLUSIVE_DEMO_URL).toBe(
      `http://localhost:${EXCLUSIVE_PORT}/`,
    );
  });
});
