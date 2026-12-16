import { tutorialClipCatalog } from "@entrelacos/ui/tutorial-video";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  panelTutorialClips,
  tutorialButtonLabel,
  tutorialClipIdsForScreen,
} from "./panelTutorials";

afterEach(() => vi.unstubAllEnvs());

describe("tutorial clips per panel screen", () => {
  it.each([
    ["home", "overview", ["panel-overview"]],
    ["invitations", "overview", ["invitations-rsvp"]],
    ["messages", "overview", ["messages-and-site"]],
    ["gifts", "overview", ["gifts-create-edit", "gifts-guest-checkout"]],
    [
      "receiving",
      "overview",
      ["payouts-activation", "payouts-fees-withdrawal", "data-privacy"],
    ],
    [
      "receiving",
      "activation",
      ["payouts-activation", "payouts-fees-withdrawal", "data-privacy"],
    ],
    ["receiving", "payments", ["payments-history"]],
    ["team", "overview", []],
    ["settings", "overview", []],
  ] as const)("maps %s (%s) to %j", (area, page, ids) => {
    expect(tutorialClipIdsForScreen(area, page, true)).toEqual(ids);
  });

  it("drops the payment clips while money gifts are closed", () => {
    expect(tutorialClipIdsForScreen("gifts", "overview", false)).toEqual([
      "gifts-create-edit",
    ]);
    expect(tutorialClipIdsForScreen("receiving", "overview", false)).toEqual(
      [],
    );
    expect(tutorialClipIdsForScreen("receiving", "payments", false)).toEqual(
      [],
    );
  });

  it("shows nothing while the catalog ships without files", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", "https://videos.example.com/");
    expect(panelTutorialClips("home", "overview", true)).toEqual([]);
  });

  it("shows nothing without a base URL even when the files are named", () => {
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", "");
    const catalog = structuredClone(tutorialClipCatalog);
    catalog["panel-overview"] = {
      ...catalog["panel-overview"],
      video: "a.mp4",
      poster: "a.jpg",
      captions: "a.vtt",
    };
    expect(panelTutorialClips("home", "overview", true, catalog)).toEqual([]);
    vi.stubEnv("VITE_TUTORIAL_VIDEO_BASE_URL", "https://videos.example.com/");
    expect(
      panelTutorialClips("home", "overview", true, catalog).map(
        (clip) => clip.id,
      ),
    ).toEqual(["panel-overview"]);
  });
});

describe("tutorial button label", () => {
  const clip = (durationSeconds: number) => ({ durationSeconds });
  it("shows the duration of a single clip", () => {
    expect(tutorialButtonLabel([clip(45)])).toBe("Ver como faz (45 s)");
    expect(tutorialButtonLabel([clip(70)])).toBe("Ver como faz (1 min 10 s)");
  });
  it("counts the clips when a screen has several", () => {
    expect(tutorialButtonLabel([clip(45), clip(60), clip(30)])).toBe(
      "Ver como faz (3 vídeos)",
    );
  });
});
