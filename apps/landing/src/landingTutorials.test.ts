import {
  productionTutorialVideoBaseUrl,
  type TutorialClipCatalog,
  tutorialClipCatalog,
} from "@entrelacos/ui/tutorial-video";
import { describe, expect, it } from "vitest";
import { landingTutorialClip } from "./landingTutorials";

const base = "https://videos.example.com/";
const clip = "landing-how-it-works";

function catalog(files: { video: string; poster: string } | null) {
  const copy: TutorialClipCatalog = structuredClone(tutorialClipCatalog);
  copy[clip] = { ...copy[clip], ...(files ?? { video: null, poster: null }) };
  return copy;
}
const published = catalog({ video: `${clip}.mp4`, poster: `${clip}.jpg` });

describe("landing tutorial clips", () => {
  it("come from the production folder by default", () => {
    expect(landingTutorialClip({}, true, clip)?.videoUrl).toBe(
      `${productionTutorialVideoBaseUrl}landing/${clip}/${clip}.mp4`,
    );
    expect(landingTutorialClip({}, true, "data-privacy")?.posterUrl).toBe(
      `${productionTutorialVideoBaseUrl}panel/data-privacy/data-privacy.jpg`,
    );
  });

  it("follow an explicit base URL", () => {
    const env = { PUBLIC_TUTORIAL_VIDEO_BASE_URL: base };
    expect(landingTutorialClip(env, true, clip, published)?.videoUrl).toBe(
      `${base}${clip}.mp4`,
    );
  });

  it("are left out while they have no files", () => {
    expect(landingTutorialClip({}, true, clip, catalog(null))).toBeNull();
  });

  it("never point a production build at a local server", () => {
    const local = { PUBLIC_TUTORIAL_VIDEO_BASE_URL: "http://localhost:4400/" };
    expect(landingTutorialClip(local, false, clip, published)).not.toBeNull();
    expect(landingTutorialClip(local, true, clip, published)).toBeNull();
  });
});
