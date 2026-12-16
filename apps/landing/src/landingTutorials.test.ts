import {
  productionTutorialVideoBaseUrl,
  type TutorialClipCatalog,
  tutorialClipCatalog,
  tutorialClipIds,
} from "@entrelacos/ui/tutorial-video";
import { describe, expect, it } from "vitest";
import { landingTutorialClip, landingTutorials } from "./landingTutorials";

const base = "https://videos.example.com/";

function hiddenCatalog(): TutorialClipCatalog {
  const catalog = structuredClone(tutorialClipCatalog);
  for (const id of tutorialClipIds)
    catalog[id] = { ...catalog[id], video: null, poster: null, captions: null };
  return catalog;
}

function enabledCatalog(): TutorialClipCatalog {
  const catalog = hiddenCatalog();
  for (const id of [
    "landing-how-it-works",
    "landing-loop-site",
    "landing-loop-gifts",
    "landing-loop-payouts",
    "payouts-fees-withdrawal",
    "data-privacy",
  ] as const)
    catalog[id] = {
      ...catalog[id],
      video: `${id}.mp4`,
      poster: `${id}.jpg`,
      captions: `${id}.vtt`,
    };
  return catalog;
}

describe("landing tutorial placements", () => {
  it("serves every placement from the production folder by default", () => {
    const placements = landingTutorials({}, true);
    expect(placements.howItWorks?.clip.captionsUrl).toBe(
      `${productionTutorialVideoBaseUrl}landing/landing-how-it-works/landing-how-it-works.vtt`,
    );
    expect(placements.site?.clip.videoUrl).toBe(
      `${productionTutorialVideoBaseUrl}landing/landing-loop-site/landing-loop-site.mp4`,
    );
    expect(placements.gifts?.clip.id).toBe("landing-loop-gifts");
    expect(placements.payouts?.clip.id).toBe("landing-loop-payouts");
    expect(landingTutorialClip({}, true, "data-privacy")?.posterUrl).toBe(
      `${productionTutorialVideoBaseUrl}panel/data-privacy/data-privacy.jpg`,
    );
  });

  it("lets an explicit base URL override the production folder", () => {
    expect(
      landingTutorials({ PUBLIC_TUTORIAL_VIDEO_BASE_URL: base }, true).site
        ?.clip.videoUrl,
    ).toBe(`${base}landing/landing-loop-site/landing-loop-site.mp4`);
  });

  it("hides every placement whose clip has no files", () => {
    expect(landingTutorials({}, false, hiddenCatalog())).toEqual({
      howItWorks: null,
      site: null,
      gifts: null,
      payouts: null,
    });
  });

  it("resolves the FAQ clips only when they are published", () => {
    const env = { PUBLIC_TUTORIAL_VIDEO_BASE_URL: base };
    expect(
      landingTutorialClip(env, true, "data-privacy", hiddenCatalog()),
    ).toBeNull();
    expect(
      landingTutorialClip(
        env,
        true,
        "payouts-fees-withdrawal",
        enabledCatalog(),
      )?.videoUrl,
    ).toBe(`${base}payouts-fees-withdrawal.mp4`);
  });

  it("places the narrated hero clip and one loop per section", () => {
    const placements = landingTutorials(
      { PUBLIC_TUTORIAL_VIDEO_BASE_URL: base },
      true,
      enabledCatalog(),
    );
    expect(placements.howItWorks?.clip.id).toBe("landing-how-it-works");
    expect(placements.howItWorks?.clip.captionsUrl).toBe(
      `${base}landing-how-it-works.vtt`,
    );
    expect(placements.site?.clip.id).toBe("landing-loop-site");
    expect(placements.gifts?.clip.id).toBe("landing-loop-gifts");
    expect(placements.payouts?.clip.id).toBe("landing-loop-payouts");
    for (const loop of [placements.site, placements.gifts, placements.payouts])
      expect(loop?.overlay).toMatch(/\S/);
  });

  it("keeps a local preview server out of production builds", () => {
    const local = { PUBLIC_TUTORIAL_VIDEO_BASE_URL: "http://localhost:4400/" };
    expect(
      landingTutorials(local, false, enabledCatalog()).site,
    ).not.toBeNull();
    expect(landingTutorials(local, true, enabledCatalog()).site).toBeNull();
  });
});
