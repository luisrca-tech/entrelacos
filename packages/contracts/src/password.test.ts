import { describe, expect, it } from "vitest";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_VERIFY_MAX_LENGTH,
  publicAccessConsumeInputSchema,
  siteTeamAcceptInputSchema,
} from "./index";

const token = "a".repeat(43);
const schemas = [
  ["publicAccessConsumeInputSchema", publicAccessConsumeInputSchema],
  ["siteTeamAcceptInputSchema", siteTeamAcceptInputSchema],
] as const;

describe("new password length bounds", () => {
  it("allows 6 to 128 characters for new passwords and 200 for verification", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(6);
    expect(PASSWORD_MAX_LENGTH).toBe(128);
    expect(PASSWORD_VERIFY_MAX_LENGTH).toBe(200);
  });

  it.each(schemas)(
    "%s keeps 11 and 128 character passwords intact",
    (_, schema) => {
      for (const password of ["Abc123!xyz9", `${"p@ss ".repeat(25)}end`]) {
        expect(password.length === 11 || password.length === 128).toBe(true);
        expect(schema.parse({ token, password }).password).toBe(password);
      }
    },
  );

  it.each(schemas)("%s rejects 5 and 129 character passwords", (_, schema) => {
    expect(schema.safeParse({ token, password: "a".repeat(5) }).success).toBe(
      false,
    );
    expect(schema.safeParse({ token, password: "a".repeat(129) }).success).toBe(
      false,
    );
  });
});
