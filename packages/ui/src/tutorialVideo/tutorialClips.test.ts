import { describe, expect, it } from "vitest";
import {
  formatTutorialDuration,
  productionTutorialVideoBaseUrl,
  resolveTutorialClip,
  resolveTutorialClips,
  type TutorialClipCatalog,
  tutorialClipCatalog,
  tutorialClipIds,
  tutorialVideoBaseUrlOrDefault,
} from "./tutorialClips";

const base = "https://videos.example.com/tutorials/";

function catalogWith(
  overrides: Partial<TutorialClipCatalog[keyof TutorialClipCatalog]>,
): TutorialClipCatalog {
  const catalog = structuredClone(tutorialClipCatalog);
  catalog["panel-overview"] = { ...catalog["panel-overview"], ...overrides };
  return catalog;
}

const enabled = {
  video: "panel-overview.mp4",
  poster: "panel-overview.jpg",
  captions: "panel-overview.pt-BR.vtt",
};

describe("tutorial clip catalog", () => {
  it("lists every panel and landing clip exactly once", () => {
    expect([...tutorialClipIds].sort()).toEqual(
      [
        "panel-overview",
        "invitations-rsvp",
        "messages-and-site",
        "payouts-activation",
        "payouts-fees-withdrawal",
        "data-privacy",
        "gifts-create-edit",
        "gifts-guest-checkout",
        "payments-history",
        "landing-how-it-works",
        "landing-loop-site",
        "landing-loop-gifts",
        "landing-loop-payouts",
      ].sort(),
    );
    expect(Object.keys(tutorialClipCatalog).sort()).toEqual(
      [...tutorialClipIds].sort(),
    );
  });

  it("marks only the landing loops as muted loops", () => {
    for (const id of tutorialClipIds)
      expect(tutorialClipCatalog[id].kind, id).toBe(
        id.startsWith("landing-loop-") ? "loop" : "narrated",
      );
  });

  it("files every clip under a help topic", () => {
    const topics = Object.fromEntries(
      tutorialClipIds.map((id) => [id, tutorialClipCatalog[id].topic]),
    );
    expect(topics).toEqual({
      "panel-overview": "panel",
      "invitations-rsvp": "invitations-and-site",
      "messages-and-site": "invitations-and-site",
      "payouts-activation": "payouts",
      "payouts-fees-withdrawal": "payouts",
      "data-privacy": "payouts",
      "payments-history": "payouts",
      "gifts-create-edit": "gifts",
      "gifts-guest-checkout": "gifts",
      "landing-how-it-works": "landing",
      "landing-loop-site": "landing",
      "landing-loop-gifts": "landing",
      "landing-loop-payouts": "landing",
    });
  });

  it("publishes every clip from the production folder", () => {
    const production = "https://media.entrelacosbr.site/tutorials/v1/";
    expect(productionTutorialVideoBaseUrl).toBe(production);
    for (const id of tutorialClipIds) {
      const clip = resolveTutorialClip(
        id,
        productionTutorialVideoBaseUrl,
        undefined,
        {
          allowLoopback: false,
        },
      );
      const folder = `${production}${id.startsWith("landing-") ? "landing" : "panel"}/${id}/${id}`;
      expect(clip, id).toMatchObject({
        videoUrl: `${folder}.mp4`,
        posterUrl: `${folder}.jpg`,
        // Narrated clips need their pt-BR captions; loops have none.
        captionsUrl: clip?.kind === "narrated" ? `${folder}.vtt` : null,
      });
    }
  });

  it("uses the real clip lengths, rounded to the second", () => {
    expect(
      Object.fromEntries(
        tutorialClipIds.map((id) => [
          id,
          tutorialClipCatalog[id].durationSeconds,
        ]),
      ),
    ).toEqual({
      "panel-overview": 51,
      "invitations-rsvp": 63,
      "messages-and-site": 39,
      "payouts-activation": 75,
      "payouts-fees-withdrawal": 75,
      "data-privacy": 58,
      "gifts-create-edit": 70,
      "gifts-guest-checkout": 53,
      "payments-history": 30,
      "landing-how-it-works": 59,
      "landing-loop-site": 12,
      "landing-loop-gifts": 12,
      "landing-loop-payouts": 12,
    });
  });
});

describe("tutorial base URL setting", () => {
  it.each([undefined, null, "", "   "])(
    "falls back to the production folder when unset (%j)",
    (value) => {
      expect(tutorialVideoBaseUrlOrDefault(value)).toBe(
        productionTutorialVideoBaseUrl,
      );
    },
  );

  it("keeps an explicitly configured folder", () => {
    expect(tutorialVideoBaseUrlOrDefault(" https://cdn.example.com/v2/ ")).toBe(
      "https://cdn.example.com/v2/",
    );
  });
});

describe("tutorial clip resolution", () => {
  it("composes every file URL from the base URL", () => {
    expect(
      resolveTutorialClip("panel-overview", base, catalogWith(enabled)),
    ).toEqual({
      id: "panel-overview",
      title: tutorialClipCatalog["panel-overview"].title,
      durationSeconds: tutorialClipCatalog["panel-overview"].durationSeconds,
      kind: "narrated",
      topic: "panel",
      videoUrl: `${base}panel-overview.mp4`,
      posterUrl: `${base}panel-overview.jpg`,
      captionsUrl: `${base}panel-overview.pt-BR.vtt`,
    });
  });

  it("treats a base URL without a trailing slash as a folder", () => {
    const clip = resolveTutorialClip(
      "panel-overview",
      "https://videos.example.com/tutorials",
      catalogWith(enabled),
    );
    expect(clip?.videoUrl).toBe(
      "https://videos.example.com/tutorials/panel-overview.mp4",
    );
  });

  it.each([
    undefined,
    "",
    "   ",
    "not a url",
    "ftp://videos.example.com/",
    "http://videos.example.com/",
    "https://user:secret@videos.example.com/",
  ])("hides clips when the base URL is unusable (%j)", (value) => {
    expect(
      resolveTutorialClip("panel-overview", value, catalogWith(enabled)),
    ).toBeNull();
  });

  it("accepts plain HTTP only for a local preview server", () => {
    const clip = resolveTutorialClip(
      "panel-overview",
      "http://localhost:4400/clips/",
      catalogWith(enabled),
    );
    expect(clip?.posterUrl).toBe(
      "http://localhost:4400/clips/panel-overview.jpg",
    );
  });

  it("refuses a local preview server when loopback is not allowed", () => {
    expect(
      resolveTutorialClip(
        "panel-overview",
        "http://localhost:4400/clips/",
        catalogWith(enabled),
        { allowLoopback: false },
      ),
    ).toBeNull();
    expect(
      resolveTutorialClip("panel-overview", base, catalogWith(enabled), {
        allowLoopback: false,
      }),
    ).not.toBeNull();
  });

  it.each([
    { video: null },
    { video: "" },
    { poster: null },
    { captions: null },
  ])("hides a narrated clip with a missing file name (%j)", (missing) => {
    expect(
      resolveTutorialClip(
        "panel-overview",
        base,
        catalogWith({ ...enabled, ...missing }),
      ),
    ).toBeNull();
  });

  it("shows a muted loop without captions", () => {
    const catalog = structuredClone(tutorialClipCatalog);
    catalog["landing-loop-site"] = {
      ...catalog["landing-loop-site"],
      video: "loop-site.mp4",
      poster: "loop-site.jpg",
      captions: null,
    };
    expect(
      resolveTutorialClip("landing-loop-site", base, catalog)?.captionsUrl,
    ).toBeNull();
  });

  it.each([
    "../secret.mp4",
    "/root.mp4",
    "https://elsewhere.example.com/clip.mp4",
    "//elsewhere.example.com/clip.mp4",
    "clip.mp4?x=1",
  ])("hides a clip whose file name leaves the base folder (%j)", (video) => {
    expect(
      resolveTutorialClip(
        "panel-overview",
        base,
        catalogWith({ ...enabled, video }),
      ),
    ).toBeNull();
  });

  it("keeps the requested order and drops the hidden clips", () => {
    const catalog = structuredClone(tutorialClipCatalog);
    catalog["payouts-fees-withdrawal"] = {
      ...catalog["payouts-fees-withdrawal"],
      video: null,
    };
    expect(
      resolveTutorialClips(
        ["data-privacy", "payouts-fees-withdrawal", "payouts-activation"],
        base,
        catalog,
      ).map((clip) => clip.id),
    ).toEqual(["data-privacy", "payouts-activation"]);
  });
});

describe("tutorial duration label", () => {
  it.each([
    [45, "45 s"],
    [59, "59 s"],
    [60, "1 min"],
    [70, "1 min 10 s"],
    [125, "2 min 5 s"],
    [44.6, "45 s"],
  ])("formats %d seconds as %s", (seconds, label) => {
    expect(formatTutorialDuration(seconds)).toBe(label);
  });
});
