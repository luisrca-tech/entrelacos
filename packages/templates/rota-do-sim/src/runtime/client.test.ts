// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  setupBoard,
  setupChecklists,
  setupCountdown,
  setupNavigation,
  setupReveals,
} from "./client";

function media(reduce: boolean) {
  return vi.fn().mockReturnValue({ matches: reduce });
}

afterEach(() => {
  document.body.innerHTML = "";
  localStorage.clear();
  vi.useRealTimers();
});

describe("route client behaviour", () => {
  it("shows everything at once when the browser cannot observe", () => {
    document.body.innerHTML =
      "<p data-route-reveal></p><span data-route-stamp></span>";
    const view = { ...window, IntersectionObserver: undefined } as never;
    setupReveals(document, view);
    for (const node of document.querySelectorAll(
      "[data-route-reveal], [data-route-stamp]",
    ))
      expect((node as HTMLElement).dataset.shown).toBe("");
  });

  it("leaves the board on its final text under reduced motion", () => {
    document.body.innerHTML =
      "<span data-route-flaps><i data-flap>L</i><i data-flap>I</i><i data-flap>S</i></span>";
    const view = { ...window, matchMedia: media(true) } as never;
    setupBoard(document, view);
    expect(document.body.textContent).toBe("LIS");
  });

  it("flips the board and settles on the same text", () => {
    vi.useFakeTimers();
    document.body.innerHTML =
      "<span data-route-flaps><i data-flap>L</i><i data-flap>I</i><i data-flap>S</i></span>";
    const view = Object.assign(Object.create(window), {
      matchMedia: media(false),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    setupBoard(document, view);
    vi.advanceTimersByTime(400);
    expect(document.body.textContent).not.toBe("LIS");
    vi.advanceTimersByTime(5000);
    expect(document.body.textContent).toBe("LIS");
  });

  it("hides the countdown after the wedding day", () => {
    document.body.innerHTML =
      '<p data-route-countdown data-date="2027-09-18" data-zone="Europe/Lisbon">x</p>';
    setupCountdown(document, new Date("2027-09-10T12:00:00Z"));
    const node = document.querySelector<HTMLElement>("[data-route-countdown]");
    expect(node?.textContent).toBe("Faltam 8 dias");
    setupCountdown(document, new Date("2027-09-20T12:00:00Z"));
    expect(node?.hidden).toBe(true);
  });

  it("restores and saves the checklist with its progress", () => {
    localStorage.setItem("docs", '["passport"]');
    document.body.innerHTML = `<div data-route-checklist="docs">
      <span data-count></span><span data-progress></span>
      <input type="checkbox" value="passport"><input type="checkbox" value="ticket">
    </div>`;
    setupChecklists(document, window);
    const [passport, ticket] = document.querySelectorAll("input");
    expect(passport.checked).toBe(true);
    expect(document.querySelector("[data-count]")?.textContent).toBe("1");
    ticket.click();
    expect(localStorage.getItem("docs")).toBe('["passport","ticket"]');
    expect(
      document
        .querySelector<HTMLElement>("[data-progress]")
        ?.style.getPropertyValue("--progress"),
    ).toBe("1");
  });

  it("marks the dock link of the section in view", () => {
    document.body.innerHTML = `<nav data-route-dock><a href="#one">1</a><a href="#two">2</a></nav>
      <section id="one"></section><section id="two"></section>`;
    const [one, two] = document.querySelectorAll("section");
    one.getBoundingClientRect = () => ({ top: -400 }) as DOMRect;
    two.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
    setupNavigation(document, window);
    const links = document.querySelectorAll<HTMLAnchorElement>("a");
    expect(links[1].dataset.active).toBe("");
    expect(links[0].hasAttribute("data-active")).toBe(false);
  });

  it("gives the bottom edge to the gift pages while they sit over the dock", async () => {
    document.body.innerHTML =
      '<section data-gift-section><nav data-gift-paging-bar data-visible="false"></nav></section><nav data-route-dock></nav>';
    const dock = document.querySelector<HTMLElement>("[data-route-dock]");
    const bar = document.querySelector<HTMLElement>("[data-gift-paging-bar]");
    if (!dock || !bar) throw new Error("Missing bars");
    Object.defineProperties(dock, {
      offsetTop: { value: 700 },
      offsetHeight: { value: 60 },
    });
    let top = 690;
    bar.getBoundingClientRect = () => ({ top, bottom: top + 72 }) as DOMRect;
    const cleanup = setupNavigation(document, window);
    expect(dock.inert).toBeFalsy();

    bar.dataset.visible = "true";
    await Promise.resolve();
    expect(dock.inert).toBe(true);
    expect(dock.dataset.yielded).toBe("");

    top = 600; // resting after the last gift, above the dock
    window.dispatchEvent(new Event("scroll"));
    expect(dock.inert).toBe(false);
    expect(dock.hasAttribute("data-yielded")).toBe(false);
    cleanup();
  });
});
