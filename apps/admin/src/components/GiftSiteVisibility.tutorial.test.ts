// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paymentsAvailabilityStore } from "../lib/paymentsAvailability";
import { GiftSiteVisibility } from "./GiftSiteVisibility";

const published = vi.hoisted(() => ({ value: false }));
vi.mock("./panelTutorials", async (original) => {
  const actual = await original<typeof import("./panelTutorials")>();
  return {
    ...actual,
    panelTutorialClip: (id: string) =>
      published.value
        ? {
            id,
            title: "Como o convidado presenteia",
            durationSeconds: 45,
            kind: "narrated",
            topic: "gifts",
            videoUrl: "https://videos.example.com/a.mp4",
            posterUrl: "https://videos.example.com/a.jpg",
            captionsUrl: "https://videos.example.com/a.vtt",
          }
        : null,
  };
});

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  published.value = false;
  paymentsAvailabilityStore.reset();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
});
const render = () =>
  act(async () =>
    root.render(
      createElement(GiftSiteVisibility, {
        receivingReady: true,
        publishedCount: 1,
      }),
    ),
  );

describe("guest checkout tutorial beside the site visibility notice", () => {
  it("is absent while the clip is unpublished", async () => {
    paymentsAvailabilityStore.reportMode("sandbox");
    await render();
    expect(container.textContent).not.toContain("Ver como faz");
  });

  it("links the published clip only while money gifts are open", async () => {
    published.value = true;
    await render();
    expect(container.textContent).not.toContain("Ver como faz");
    await act(async () => paymentsAvailabilityStore.reportMode("sandbox"));
    expect(container.textContent).toContain("Ver como faz · 45 s");
    expect(container.textContent).toContain("Como o convidado presenteia");
  });
});
