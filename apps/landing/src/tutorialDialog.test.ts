// @vitest-environment jsdom
import type { ResolvedTutorialClip } from "@entrelacos/ui/tutorial-video";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountTutorialDialog, tutorialTrigger } from "./tutorialDialog";

const clip: ResolvedTutorialClip = {
  id: "landing-how-it-works",
  title: "Como funciona o Entrelaços",
  durationSeconds: 90,
  kind: "narrated",
  topic: "landing",
  videoUrl: "https://videos.example.com/how.mp4",
  posterUrl: "https://videos.example.com/how.jpg",
  captionsUrl: "https://videos.example.com/how.vtt",
};

describe("tutorial trigger", () => {
  it("is absent without a published clip", () => {
    expect(tutorialTrigger(null)).toBeNull();
    expect(tutorialTrigger(undefined)).toBeNull();
  });

  it("names the action and the duration", () => {
    expect(tutorialTrigger(clip)).toEqual({
      label: "Ver como funciona · 1 min 30 s",
      title: "Como funciona o Entrelaços",
      data: {
        "data-tutorial-open": "",
        "data-tutorial-title": "Como funciona o Entrelaços",
        "data-tutorial-src": clip.videoUrl,
        "data-tutorial-poster": clip.posterUrl,
        "data-tutorial-captions": clip.captionsUrl,
      },
    });
  });
});

describe("tutorial dialog", () => {
  let pause: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    pause = vi.fn();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    // jsdom has no modal dialog support: emulate the native contract.
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    };
    document.body.innerHTML = `
      <button type="button" id="hero" hidden data-tutorial-open
        data-tutorial-title="${clip.title}" data-tutorial-src="${clip.videoUrl}"
        data-tutorial-poster="${clip.posterUrl}" data-tutorial-captions="${clip.captionsUrl}">open</button>
      <dialog data-tutorial-dialog aria-labelledby="tutorial-dialog-title">
        <h2 id="tutorial-dialog-title" data-tutorial-dialog-title></h2>
        <button type="button" data-tutorial-close>Fechar</button>
        <div data-tutorial-dialog-player></div>
      </dialog>`;
    mountTutorialDialog(document);
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  const dialog = () =>
    document.querySelector<HTMLDialogElement>("[data-tutorial-dialog]");
  const trigger = () => document.querySelector<HTMLButtonElement>("#hero");
  const player = () => document.querySelector("tutorial-video");

  function open() {
    trigger()?.focus();
    trigger()?.click();
  }

  it("reveals the triggers only once the dialog can open", () => {
    expect(trigger()?.hidden).toBe(false);
  });

  it("opens the clip in the dialog", () => {
    open();
    expect(dialog()?.hasAttribute("open")).toBe(true);
    expect(
      document.querySelector("[data-tutorial-dialog-title]")?.textContent,
    ).toBe(clip.title);
    expect(player()?.getAttribute("src")).toBe(clip.videoUrl);
    expect(player()?.getAttribute("captions")).toBe(clip.captionsUrl);
    expect(player()?.getAttribute("mode")).toBe("narrated");
  });

  it("pauses, clears the player and returns focus when closed with the button", () => {
    open();
    document.querySelector<HTMLButtonElement>("[data-tutorial-close]")?.click();
    expect(dialog()?.hasAttribute("open")).toBe(false);
    expect(pause).toHaveBeenCalled();
    expect(player()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("pauses and returns focus when Esc closes it", () => {
    open();
    // The browser turns Esc into a cancel event followed by close.
    dialog()?.dispatchEvent(new Event("cancel", { cancelable: true }));
    dialog()?.close();
    expect(pause).toHaveBeenCalled();
    expect(player()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("falls back to an open attribute and Esc where showModal is missing", () => {
    // @ts-expect-error Simulate a browser without modal dialogs.
    HTMLDialogElement.prototype.showModal = undefined;
    // @ts-expect-error Simulate a browser without modal dialogs.
    HTMLDialogElement.prototype.close = undefined;
    open();
    expect(dialog()?.hasAttribute("open")).toBe(true);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(dialog()?.hasAttribute("open")).toBe(false);
    expect(document.activeElement).toBe(trigger());
  });
});
