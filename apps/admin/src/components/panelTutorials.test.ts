import {
  productionTutorialVideoBaseUrl,
  type TutorialClipCatalog,
  type TutorialClipId,
  tutorialClipCatalog,
  tutorialClipIds,
} from "@entrelacos/ui/tutorial-video";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  groupClipsByTopic,
  helpAvailable,
  helpTutorialClips,
  panelTutorialClip,
  panelTutorialClips,
  tutorialClipIdsForScreen,
  tutorialLinkLabel,
} from "./panelTutorials";

afterEach(() => vi.unstubAllEnvs());
const base = "https://videos.example.com/";

// Starts from a catalog with no files, then publishes only `ids`.
function catalogWith(ids: readonly TutorialClipId[]): TutorialClipCatalog {
  const catalog = structuredClone(tutorialClipCatalog);
  for (const id of tutorialClipIds)
    catalog[id] = { ...catalog[id], video: null, poster: null };
  for (const id of ids)
    catalog[id] = {
      ...catalog[id],
      video: `${id}.mp4`,
      poster: `${id}.jpg`,
    };
  return catalog;
}
const everyClip = catalogWith(tutorialClipIds);

describe("tutorial links per panel screen header", () => {
  it.each([
    ["home", "overview", ["panel-overview"]],
    ["invitations", "overview", ["invitations-rsvp"]],
    ["messages", "overview", ["messages-and-site"]],
    // The guest checkout clip sits beside the site visibility notice.
    ["gifts", "overview", ["gifts-create-edit"]],
    // The overview's payments history clip lives in the top bar too.
    ["receiving", "overview", ["payments-history"]],
    ["receiving-guide", "overview", []],
    ["receiving", "holder", []],
    ["receiving", "details", ["data-privacy"]],
    ["receiving", "activation", ["payouts-activation"]],
    ["receiving", "fees", ["payouts-fees-withdrawal"]],
    ["receiving", "withdrawals", ["payouts-fees-withdrawal"]],
    ["receiving", "payments", ["payments-history"]],
    ["receiving", "settings", ["data-privacy"]],
    ["team", "overview", []],
    ["settings", "overview", []],
    ["help", "overview", []],
  ] as const)("maps %s (%s) to %j", (area, page, ids) => {
    expect(tutorialClipIdsForScreen(area, page, true)).toEqual(ids);
  });

  it("drops the payment clips while money gifts are closed", () => {
    expect(tutorialClipIdsForScreen("receiving", "payments", false)).toEqual(
      [],
    );
  });

  it("hides a link whose clip has no files", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", base);
    expect(panelTutorialClip("payments-history", catalogWith([]))).toBeNull();
    expect(
      panelTutorialClips("home", "overview", true, catalogWith([])),
    ).toEqual([]);
    expect(panelTutorialClip("payments-history", everyClip)?.videoUrl).toBe(
      `${base}payments-history.mp4`,
    );
  });

  it("serves the published clips from the production folder by default", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", "");
    expect(panelTutorialClip("payments-history")?.videoUrl).toBe(
      `${productionTutorialVideoBaseUrl}panel/payments-history/payments-history.mp4`,
    );
    expect(
      panelTutorialClips("home", "overview", true).map((clip) => clip.id),
    ).toEqual(["panel-overview"]);
  });
});

describe("tutorial link label", () => {
  it("shows the clip duration", () => {
    expect(tutorialLinkLabel({ durationSeconds: 45 })).toBe(
      "Ver como faz · 45 s",
    );
    expect(tutorialLinkLabel({ durationSeconds: 70 })).toBe(
      "Ver como faz · 1 min 10 s",
    );
  });
});

describe("help area", () => {
  it("is unavailable while no panel clip has files", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", base);
    expect(helpAvailable(true, catalogWith([]))).toBe(false);
    expect(helpTutorialClips(true, catalogWith([]))).toEqual([]);
    // Landing clips never count for the panel help.
    expect(
      helpAvailable(
        true,
        catalogWith(["landing-how-it-works", "landing-loop-site"]),
      ),
    ).toBe(false);
  });

  it("is unavailable when only payment clips are published and money gifts are closed", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", base);
    const paymentOnly = catalogWith(["data-privacy", "gifts-guest-checkout"]);
    expect(helpAvailable(false, paymentOnly)).toBe(false);
    expect(helpAvailable(true, paymentOnly)).toBe(true);
  });

  it("is available with at least one panel clip", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", base);
    expect(helpAvailable(false, catalogWith(["messages-and-site"]))).toBe(true);
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", "");
    // An unset base URL falls back to the production folder.
    expect(helpAvailable(true, catalogWith(["messages-and-site"]))).toBe(true);
    expect(helpAvailable(true)).toBe(true);
  });

  it("lists every panel clip, without payment clips while money gifts are closed", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", base);
    expect(helpTutorialClips(true, everyClip).map((clip) => clip.id)).toEqual(
      tutorialClipIds.filter((id) => !id.startsWith("landing-")),
    );
    expect(helpTutorialClips(false, everyClip).map((clip) => clip.id)).toEqual([
      "panel-overview",
      "invitations-rsvp",
      "messages-and-site",
      "gifts-create-edit",
    ]);
  });

  it("groups clips by topic in a fixed order and hides empty topics", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", base);
    const clips = helpTutorialClips(
      true,
      catalogWith(["gifts-create-edit", "panel-overview", "data-privacy"]),
    );
    expect(
      groupClipsByTopic(clips).map(({ topic, title, clips: items }) => [
        topic,
        title,
        items.map((clip) => clip.id),
      ]),
    ).toEqual([
      ["panel", "Painel", ["panel-overview"]],
      ["payouts", "Recebimentos", ["data-privacy"]],
      ["gifts", "Presentes", ["gifts-create-edit"]],
    ]);
    expect(groupClipsByTopic([])).toEqual([]);
  });
});
