import { describe, expect, it } from "vitest";
import { invitationSummaryCopy } from "./invitationSummary";

describe("invitation summary copy", () => {
  it("uses the invitation name for invitations with several guests", () => {
    expect(invitationSummaryCopy("Familia Rocha", 4)).toEqual({
      heading: "Familia Rocha",
      caption: "Convidados neste convite",
    });
  });

  it("does not repeat the guest name for single-guest invitations", () => {
    expect(invitationSummaryCopy("Luis Felipe Da Rocha", 1)).toEqual({
      heading: "Seu convite",
      caption: "Convite individual",
    });
  });

  it("keeps the invitation name when the guest list is empty", () => {
    expect(invitationSummaryCopy("Familia Rocha", 0).heading).toBe(
      "Familia Rocha",
    );
  });
});
