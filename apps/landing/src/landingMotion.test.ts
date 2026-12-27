// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mountLandingMotion } from "./landingMotion";

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-motion");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup(reduced = false, fromPage = false) {
  document.body.innerHTML =
    '<section class="hero"></section><h2 class="reveal">Our story</h2>';
  const heading = document.querySelector("h2") as HTMLElement;
  const rect = vi.spyOn(heading, "getBoundingClientRect").mockReturnValue({
    top: 900,
    bottom: 1000,
    height: 100,
    width: 300,
  } as DOMRect);
  const preference = Object.assign(new EventTarget(), { matches: reduced });
  let dispose = () => {};
  if (fromPage) {
    vi.stubGlobal("matchMedia", () => preference);
    const script = readFileSync(
      new NodeURL("./pages/index.astro", import.meta.url),
      "utf8",
    )
      .split("<script>")[1]
      .split("</script>")[0]
      .replace(/import[\s\S]*?from "[^"]+";/g, "");
    const mount = (...args: Parameters<typeof mountLandingMotion>) => {
      dispose = mountLandingMotion(...args);
      return dispose;
    };
    new Function("mountLandingMotion", script)(mount);
  } else {
    dispose = mountLandingMotion(document, window, preference);
  }
  return { preference, dispose, heading, rect };
}

describe("landing motion lifecycle", () => {
  it.each([
    [1440, 0.65],
    [360, 0.72],
  ])(
    "reveals only after entering the reading area at width %s",
    (width, line) => {
      vi.stubGlobal("innerWidth", width);
      vi.stubGlobal("innerHeight", 1000);
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(window, "requestAnimationFrame").mockImplementation(
        (callback) => {
          frames.push(callback);
          return frames.length;
        },
      );
      const { dispose, heading, rect } = setup();
      expect(heading.classList.contains("is-visible")).toBe(false);
      rect.mockReturnValue({ top: line * 1000 + 1, bottom: 1600 } as DOMRect);
      window.dispatchEvent(new Event("scroll"));
      frames.shift()?.(0);
      expect(heading.classList.contains("is-visible")).toBe(false);
      rect.mockReturnValue({ top: line * 1000 - 1, bottom: 1600 } as DOMRect);
      window.dispatchEvent(new Event("scroll"));
      frames.shift()?.(0);
      expect(heading.classList.contains("is-visible")).toBe(true);
      dispose();
    },
  );
  it.each(["link", "outside", "escape"])(
    "closes the open mobile menu on %s",
    (action) => {
      document.body.innerHTML =
        '<details class="masthead-menu" open><summary>Menu</summary><nav><a href="#models">Models</a></nav></details><section id="models"></section>';
      const menu = document.querySelector("details") as HTMLDetailsElement;
      const dispose = mountLandingMotion(
        document,
        window,
        Object.assign(new EventTarget(), { matches: true }),
      );
      try {
        if (action === "escape")
          menu.querySelector("a")?.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Escape",
              bubbles: true,
            }),
          );
        else if (action === "link") menu.querySelector("a")?.click();
        else document.getElementById("models")?.click();
        expect(menu.open).toBe(false);
        if (action === "escape")
          expect(document.activeElement).toBe(menu.querySelector("summary"));
      } finally {
        dispose();
      }
    },
  );
  it("immediately exposes keyboard destinations", () => {
    const { dispose } = setup();
    const heading = document.querySelector("h2") as HTMLElement;
    heading.tabIndex = -1;
    heading.focus();
    expect(heading.classList.contains("is-visible")).toBe(true);
    expect(heading.classList.contains("reveal-immediate")).toBe(true);
    dispose();
  });
  it("leaves the wheel and the links inside the page to the browser", () => {
    const { dispose, heading } = setup();
    heading.id = "story";
    document.body.insertAdjacentHTML("beforeend", '<a href="#story">Story</a>');
    const link = document.querySelector("a") as HTMLAnchorElement;
    for (const event of [
      new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 }),
      new MouseEvent("click", { bubbles: true, cancelable: true }),
    ]) {
      link.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    dispose();
  });
  it("shows everything once the system asks for reduced motion", () => {
    const { preference, dispose, heading } = setup();
    expect(heading.classList.contains("is-visible")).toBe(false);
    preference.matches = true;
    preference.dispatchEvent(new Event("change"));
    expect(heading.classList.contains("is-visible")).toBe(true);
    dispose();
  });
  it("reveals skipped blocks after fast scrolling and recalculates on resize", () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
      frames.push(callback);
      return frames.length;
    });
    const { dispose, heading, rect } = setup();
    rect.mockReturnValue({ top: -1800, bottom: -100 } as DOMRect);
    window.dispatchEvent(new Event("scroll"));
    frames.shift()?.(0);
    expect(heading.classList.contains("is-visible")).toBe(true);
    dispose();

    const next = setup();
    vi.stubGlobal("innerHeight", 2000);
    window.dispatchEvent(new Event("resize"));
    frames.shift()?.(0);
    expect(next.heading.classList.contains("is-visible")).toBe(true);
    next.dispose();
  });
  it("exposes linked sections and their reveal ancestor immediately", () => {
    const { dispose, heading } = setup();
    heading.id = "story";
    document.body.insertAdjacentHTML("beforeend", '<a href="#story">Story</a>');
    document.querySelector("a")?.click();
    expect(heading.classList.contains("is-visible")).toBe(true);
    expect(heading.classList.contains("reveal-immediate")).toBe(true);
    dispose();
  });
  it("reveals the last block even when the reading line cannot reach it", () => {
    vi.stubGlobal("innerHeight", 1000);
    vi.stubGlobal("scrollY", 1000);
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
      2000,
    );
    const { dispose, heading } = setup();
    expect(heading.classList.contains("is-visible")).toBe(true);
    dispose();
  });
  it("leaves all content exposed after cleanup", () => {
    const { dispose } = setup();
    dispose();
    expect(document.documentElement.classList.contains("motion-ready")).toBe(
      false,
    );
  });
});

describe("cached navigation with the real page script", () => {
  const hide = (persisted: boolean) =>
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted }));
  const ready = () =>
    document.documentElement.classList.contains("motion-ready");

  it("keeps working after a cached return and cleans up on the real exit", () => {
    const { dispose } = setup(false, true);
    hide(true);
    expect(ready()).toBe(true);
    hide(false);
    expect(ready()).toBe(false);
    dispose();
  });
});
