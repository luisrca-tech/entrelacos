import { buildCalendar, type CalendarEvent } from "./calendar";
import { readChecklist, toggleItem, writeChecklist } from "./checklist";
import { countdownLabel, daysUntil } from "./countdown";
import { flapFrames } from "./splitFlap";
import {
  describeDifference,
  formatClock,
  zoneDifferenceMinutes,
} from "./timeZones";

type Cleanup = () => void;

function reducedMotion(view: Window): boolean {
  return view.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/** Marks `[data-route-reveal]` and `[data-route-stamp]` as shown once seen. */
export function setupReveals(root: Document, view: Window): Cleanup {
  const targets = [
    ...root.querySelectorAll<HTMLElement>(
      "[data-route-reveal], [data-route-stamp], [data-route-trace]",
    ),
  ];
  if (typeof view.IntersectionObserver !== "function") {
    for (const target of targets) target.dataset.shown = "";
    return () => {};
  }
  const observer = new view.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        (entry.target as HTMLElement).dataset.shown = "";
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
  );
  for (const target of targets) observer.observe(target);
  return () => observer.disconnect();
}

/** Flips every `[data-route-flaps]` value to its text, then leaves it still. */
export function setupBoard(root: Document, view: Window): Cleanup {
  const boards = [...root.querySelectorAll<HTMLElement>("[data-route-flaps]")];
  if (reducedMotion(view) || boards.length === 0) return () => {};
  const timers: number[] = [];
  boards.forEach((board, row) => {
    const tiles = [...board.querySelectorAll<HTMLElement>("[data-flap]")];
    const target = tiles.map((tile) => tile.textContent ?? "").join("");
    const frames = flapFrames(target, { minFlips: 7 + row * 3, stagger: 1 });
    frames.forEach((frame, index) => {
      timers.push(
        view.setTimeout(
          () => {
            const characters = Array.from(frame);
            tiles.forEach((tile, position) => {
              const next = characters[position] ?? "";
              if (tile.textContent === next) return;
              tile.textContent = next;
              tile.removeAttribute("data-tick");
              void tile.offsetWidth;
              tile.dataset.tick = "";
            });
          },
          350 + index * 55,
        ),
      );
    });
  });
  return () => {
    for (const timer of timers) view.clearTimeout(timer);
  };
}

/** Replaces the server-rendered countdown with today's value. */
export function setupCountdown(root: Document, now: Date): void {
  for (const node of root.querySelectorAll<HTMLElement>(
    "[data-route-countdown]",
  )) {
    const { date, zone } = node.dataset;
    if (!date || !zone) continue;
    const label = countdownLabel(daysUntil(now, date, zone));
    node.hidden = label === null;
    if (label) node.textContent = label;
  }
}

/** Live clocks for home and destination, updated every 20 seconds. */
export function setupClocks(root: Document, view: Window): Cleanup {
  const groups = [...root.querySelectorAll<HTMLElement>("[data-route-clocks]")];
  if (groups.length === 0) return () => {};
  const update = () => {
    const now = new Date();
    for (const group of groups) {
      const { home, destination } = group.dataset;
      if (!home || !destination) continue;
      for (const clock of group.querySelectorAll<HTMLElement>("[data-zone]"))
        clock.textContent = formatClock(now, clock.dataset.zone ?? home);
      const difference = group.querySelector<HTMLElement>("[data-difference]");
      if (difference)
        difference.textContent = describeDifference(
          zoneDifferenceMinutes(now, home, destination),
        );
    }
  };
  update();
  const timer = view.setInterval(update, 20_000);
  return () => view.clearInterval(timer);
}

/** Saves checked travel items in this browser and shows the progress. */
export function setupChecklists(root: Document, view: Window): void {
  for (const list of root.querySelectorAll<HTMLElement>(
    "[data-route-checklist]",
  )) {
    const key = list.dataset.routeChecklist ?? "";
    const boxes = [
      ...list.querySelectorAll<HTMLInputElement>("input[type=checkbox]"),
    ];
    const ids = boxes.map((box) => box.value);
    let storage: Storage | null = null;
    try {
      storage = view.localStorage;
    } catch {
      storage = null;
    }
    let checked = readChecklist(storage, key, ids);
    const count = list.querySelector<HTMLElement>("[data-count]");
    const bar = list.querySelector<HTMLElement>("[data-progress]");
    const render = () => {
      for (const box of boxes) box.checked = checked.has(box.value);
      if (count) count.textContent = String(checked.size);
      bar?.style.setProperty(
        "--progress",
        String(ids.length ? checked.size / ids.length : 0),
      );
    };
    for (const box of boxes)
      box.addEventListener("change", () => {
        checked = toggleItem(checked, box.value);
        writeChecklist(storage, key, checked);
        render();
      });
    render();
  }
}

/** Builds the weekend .ics file when the guest asks for it. */
export function setupCalendarDownloads(root: Document, view: Window): void {
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    "[data-route-calendar]",
  )) {
    button.hidden = false;
    button.addEventListener("click", () => {
      const source = root.getElementById(button.dataset.routeCalendar ?? "");
      if (!source?.textContent) return;
      const input = JSON.parse(source.textContent) as {
        calendarName: string;
        uidDomain: string;
        timeZone: string;
        fileName: string;
        events: CalendarEvent[];
      };
      const file = buildCalendar({ ...input, now: new Date() });
      const url = view.URL.createObjectURL(
        new Blob([file], { type: "text/calendar;charset=utf-8" }),
      );
      const link = root.createElement("a");
      link.href = url;
      link.download = input.fileName;
      root.body.append(link);
      link.click();
      link.remove();
      view.setTimeout(() => view.URL.revokeObjectURL(url), 1000);
    });
  }
}

/**
 * Highlights the dock entry of the section in view, tints the top bar off the
 * cover and hides the dock while the gift pages occupy the same bottom edge.
 */
export function setupNavigation(root: Document, view: Window): Cleanup {
  const topbar = root.querySelector<HTMLElement>("[data-route-topbar]");
  const cover = root.querySelector<HTMLElement>("[data-route-dark-top]");
  const dock = root.querySelector<HTMLElement>("[data-route-dock]");
  const gifts = root.querySelector<HTMLElement>("[data-gift-section]");
  const links = [
    ...root.querySelectorAll<HTMLAnchorElement>(
      "[data-route-dock] a[href^='#']",
    ),
  ];
  const sections = links
    .map((link) => root.getElementById(link.hash.slice(1)))
    .filter((section): section is HTMLElement => section !== null);
  const updateDock = () => {
    if (!dock || !gifts) return;
    const pages = gifts.querySelector<HTMLElement>(
      "[data-gift-paging-bar][data-visible=true]",
    );
    const box = pages?.getBoundingClientRect();
    // offsetTop ignores the dock's own slide, so hiding it cannot flicker.
    const yielded =
      box !== undefined &&
      box.bottom > dock.offsetTop &&
      box.top < dock.offsetTop + dock.offsetHeight;
    dock.inert = yielded;
    dock.toggleAttribute("data-yielded", yielded);
  };
  const update = () => {
    updateDock();
    if (topbar) {
      const dark = cover
        ? cover.getBoundingClientRect().bottom > topbar.offsetHeight
        : false;
      topbar.dataset.tone = dark ? "dark" : "paper";
    }
    const line = view.innerHeight * 0.4;
    let current: HTMLElement | undefined;
    for (const section of sections)
      if (section.getBoundingClientRect().top <= line) current = section;
    for (const link of links) {
      if (current && link.hash === `#${current.id}`) link.dataset.active = "";
      else link.removeAttribute("data-active");
    }
  };
  update();
  // The gift list mounts and pages without any scroll.
  const observer = gifts && new MutationObserver(updateDock);
  if (gifts)
    observer?.observe(gifts, {
      attributes: true,
      attributeFilter: ["data-visible"],
      childList: true,
      subtree: true,
    });
  // A shorter page moves the bar without any scroll.
  const resize =
    gifts && typeof ResizeObserver !== "undefined"
      ? new ResizeObserver(updateDock)
      : null;
  if (gifts) resize?.observe(gifts);
  view.addEventListener("scroll", update, { passive: true });
  view.addEventListener("resize", update);
  return () => {
    observer?.disconnect();
    resize?.disconnect();
    view.removeEventListener("scroll", update);
    view.removeEventListener("resize", update);
  };
}

export function setupRoute(root: Document = document, view: Window = window) {
  root.documentElement.dataset.routeJs = "";
  root.documentElement.dataset.routeReady = "";
  setupReveals(root, view);
  setupBoard(root, view);
  setupCountdown(root, new Date());
  setupClocks(root, view);
  setupChecklists(root, view);
  setupCalendarDownloads(root, view);
  setupNavigation(root, view);
}
