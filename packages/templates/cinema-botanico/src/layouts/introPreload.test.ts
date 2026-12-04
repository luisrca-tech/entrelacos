// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const source = readFileSync(
  resolve(import.meta.dirname, "WeddingLayout.astro"),
  "utf8",
);
const headScript =
  source.match(/<script is:inline>([\s\S]*?)<\/script>/)?.[1] ?? "";

type Scenario = {
  navigationType?: string;
  savedScroll?: string | null;
  hash?: string;
  reduced?: boolean;
};

function run({
  navigationType = "navigate",
  savedScroll = null,
  hash = "",
  reduced = false,
}: Scenario = {}) {
  sessionStorage.clear();
  if (savedScroll !== null)
    sessionStorage.setItem(
      `entrelacos:scroll:${window.location.pathname}`,
      savedScroll,
    );
  window.history.replaceState(null, "", `/${hash}`);
  vi.spyOn(window, "matchMedia").mockReturnValue({
    matches: reduced,
  } as MediaQueryList);
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([
    { type: navigationType } as PerformanceNavigationTiming,
  ]);
  new Function(headScript)();
  return document.documentElement.dataset.templateIntroPreload;
}

describe("intro preload decision", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete document.documentElement.dataset.templateIntroPreload;
    delete document.documentElement.dataset.templateJs;
    document.body.innerHTML = "";
  });

  it("marks JavaScript support", () => {
    run();
    expect(document.documentElement.dataset.templateJs).toBe("true");
  });

  it("covers the page on a fresh navigation", () => {
    expect(run()).toBe("true");
  });

  it("covers the page on a reload that restores the top of the page", () => {
    expect(run({ navigationType: "reload", savedScroll: "0" })).toBe("true");
  });

  it("does not cover the page on a reload restoring a scrolled position", () => {
    expect(
      run({ navigationType: "reload", savedScroll: "1200" }),
    ).toBeUndefined();
  });

  it("does not cover the page when opening an anchor", () => {
    expect(run({ hash: "#gifts" })).toBeUndefined();
  });

  it("does not cover the page with reduced motion", () => {
    expect(run({ reduced: true })).toBeUndefined();
  });

  it("saves the scroll position when leaving the page", () => {
    run();
    Object.defineProperty(window, "scrollY", {
      value: 640,
      configurable: true,
    });
    window.dispatchEvent(new Event("pagehide"));
    expect(
      sessionStorage.getItem(`entrelacos:scroll:${window.location.pathname}`),
    ).toBe("640");
  });

  it("releases the cover if the intro never initializes", () => {
    run();
    vi.advanceTimersByTime(10_000);
    expect(
      document.documentElement.dataset.templateIntroPreload,
    ).toBeUndefined();
  });

  it("keeps the cover once the intro has initialized", () => {
    run();
    document.body.innerHTML =
      '<div data-template-home-intro data-template-intro-ready="true"></div>';
    vi.advanceTimersByTime(10_000);
    expect(document.documentElement.dataset.templateIntroPreload).toBe("true");
  });
});
