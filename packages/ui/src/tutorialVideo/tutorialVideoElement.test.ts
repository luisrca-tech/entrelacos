// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { playbackSpeedStorageKey } from "./playbackSpeed";
import {
  defineTutorialVideoElement,
  type TutorialVideoElement,
  tutorialVideoTagName,
} from "./tutorialVideoElement";

type ObserverCallback = (entries: { isIntersecting: boolean }[]) => void;
const observers: {
  callback: ObserverCallback;
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  live: boolean;
}[] = [];

function installIntersectionObserver() {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
      constructor(callback: ObserverCallback) {
        const entry = {
          callback,
          observe: this.observe,
          disconnect: this.disconnect,
          live: true,
        };
        this.disconnect.mockImplementation(() => {
          entry.live = false;
        });
        observers.push(entry);
      }
    },
  );
}

function reduceMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduce && query === "(prefers-reduced-motion: reduce)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

function intersect() {
  for (const observer of observers)
    if (observer.live) observer.callback([{ isIntersecting: true }]);
}

function mount(attributes: Record<string, string>) {
  const element = document.createElement(
    tutorialVideoTagName,
  ) as TutorialVideoElement;
  for (const [name, value] of Object.entries(attributes))
    element.setAttribute(name, value);
  document.body.append(element);
  const root = element.shadowRoot;
  if (!root) throw new Error("Expected an open shadow root");
  const video = root.querySelector("video");
  if (!video) throw new Error("Expected a video");
  return { element, root, video };
}

const narrated = {
  src: "https://videos.example.com/panel-overview.mp4",
  poster: "https://videos.example.com/panel-overview.jpg",
  captions: "https://videos.example.com/panel-overview.pt-BR.vtt",
  label: "Visão geral do painel",
};

let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;

beforeEach(() => {
  defineTutorialVideoElement();
  observers.length = 0;
  installIntersectionObserver();
  reduceMotion(false);
  localStorage.clear();
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tutorial video element", () => {
  it("registers once and can be defined again safely", () => {
    expect(() => defineTutorialVideoElement()).not.toThrow();
    expect(customElements.get(tutorialVideoTagName)).toBeDefined();
  });

  it("renders a narrated player with captions and no source before it is seen", () => {
    const { root, video } = mount(narrated);
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.getAttribute("poster")).toBe(narrated.poster);
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.getAttribute("aria-label")).toBe(narrated.label);
    expect(video.hasAttribute("src")).toBe(false);
    const track = root.querySelector("track");
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("srclang")).toBe("pt-BR");
    expect(track?.hasAttribute("default")).toBe(true);
    expect(track?.hasAttribute("src")).toBe(false);
    // Cross-origin captions load only from a CORS request.
    expect(video.getAttribute("crossorigin")).toBe("anonymous");
    expect(observers).toHaveLength(1);
  });

  it("attaches the source and captions once the player enters the viewport", () => {
    const { root, video } = mount(narrated);
    intersect();
    expect(video.getAttribute("src")).toBe(narrated.src);
    expect(root.querySelector("track")?.getAttribute("src")).toBe(
      narrated.captions,
    );
    expect(observers[0]?.disconnect).toHaveBeenCalled();
  });

  it("ignores an observer callback while the player is still off screen", () => {
    const { video } = mount(narrated);
    observers[0]?.callback([{ isIntersecting: false }]);
    expect(video.hasAttribute("src")).toBe(false);
  });

  it("attaches the source right away without IntersectionObserver", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const { video } = mount(narrated);
    expect(video.getAttribute("src")).toBe(narrated.src);
  });

  it("offers labelled speed buttons with the current one pressed", () => {
    const { root, video } = mount(narrated);
    const group = root.querySelector('[role="group"]');
    expect(group?.getAttribute("aria-label")).toBe("Velocidade de reprodução");
    const buttons = [...root.querySelectorAll("button[data-speed]")];
    expect(buttons.map((button) => button.textContent)).toEqual([
      "1x",
      "1,25x",
      "1,5x",
      "2x",
    ]);
    expect(
      buttons.map((button) => button.getAttribute("aria-pressed")),
    ).toEqual(["true", "false", "false", "false"]);
    expect(buttons[1]?.getAttribute("aria-label")).toBe("Velocidade 1,25x");
    expect(video.preservesPitch).toBe(true);
  });

  it("changes, persists and keeps the pitch when a speed is chosen", () => {
    const { root, video } = mount(narrated);
    const button = root.querySelector<HTMLButtonElement>(
      'button[data-speed="1.5"]',
    );
    button?.click();
    expect(video.playbackRate).toBe(1.5);
    expect(video.defaultPlaybackRate).toBe(1.5);
    expect(video.preservesPitch).toBe(true);
    expect(button?.getAttribute("aria-pressed")).toBe("true");
    expect(
      root
        .querySelector('button[data-speed="1"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(localStorage.getItem(playbackSpeedStorageKey)).toBe("1.5");
  });

  it("reapplies the stored speed when the source loads", () => {
    localStorage.setItem(playbackSpeedStorageKey, "2");
    const { root, video } = mount(narrated);
    intersect();
    expect(video.playbackRate).toBe(2);
    video.playbackRate = 1;
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.playbackRate).toBe(2);
    expect(
      root
        .querySelector('button[data-speed="2"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("ignores an invalid stored speed", () => {
    localStorage.setItem(playbackSpeedStorageKey, "9");
    const { video } = mount(narrated);
    intersect();
    expect(video.playbackRate).toBe(1);
  });

  it("still works when localStorage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    const { root, video } = mount(narrated);
    root.querySelector<HTMLButtonElement>('button[data-speed="1.25"]')?.click();
    expect(video.playbackRate).toBe(1.25);
  });

  it("shows captions by default and lets the viewer turn them off and on", () => {
    const { root, video } = mount(narrated);
    const track = { kind: "captions", mode: "showing" as TextTrackMode };
    Object.defineProperty(video, "textTracks", {
      value: Object.assign([track], { addEventListener: vi.fn() }),
    });
    const toggle = root.querySelector<HTMLButtonElement>(
      "button[data-captions]",
    );
    expect(toggle?.textContent).toBe("Legendas");
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    toggle?.click();
    expect(toggle?.getAttribute("aria-pressed")).toBe("false");
    expect(track.mode).toBe("hidden");
    toggle?.click();
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(track.mode).toBe("showing");
  });

  it("has no captions toggle when the clip has no captions file", () => {
    const { root } = mount({ ...narrated, captions: "" });
    expect(root.querySelector("track")).toBeNull();
    expect(root.querySelector("button[data-captions]")).toBeNull();
  });

  it("syncs a speed chosen in the browser's own menu", () => {
    const { root, video } = mount(narrated);
    video.playbackRate = 1.25;
    video.dispatchEvent(new Event("ratechange"));
    expect(
      root
        .querySelector('button[data-speed="1.25"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(localStorage.getItem(playbackSpeedStorageKey)).toBe("1.25");
  });

  it("marks no speed when the browser plays at an unoffered one", () => {
    const { root, video } = mount(narrated);
    video.playbackRate = 0.75;
    video.dispatchEvent(new Event("ratechange"));
    expect(
      [...root.querySelectorAll("button[data-speed]")].map((button) =>
        button.getAttribute("aria-pressed"),
      ),
    ).toEqual(["false", "false", "false", "false"]);
  });

  it("resumes waiting for the viewport after being moved", () => {
    const { element, video } = mount(narrated);
    element.remove();
    document.body.append(element);
    intersect();
    expect(video.getAttribute("src")).toBe(narrated.src);
  });

  it("pauses when asked and when it leaves the document", () => {
    const { element } = mount(narrated);
    element.pause();
    expect(pause).toHaveBeenCalledTimes(1);
    element.remove();
    expect(pause).toHaveBeenCalledTimes(2);
  });
});

describe("tutorial video muted loop", () => {
  const loop = {
    mode: "loop",
    src: "https://videos.example.com/loop-site.mp4",
    poster: "https://videos.example.com/loop-site.jpg",
    label: "O site no celular do convidado",
    overlay: "Como o convidado vê o site",
  };

  it("plays muted, inline and looping, without controls, under an overlay", () => {
    const { root, video } = mount(loop);
    expect(video.hasAttribute("controls")).toBe(false);
    expect(video.muted).toBe(true);
    expect(video.hasAttribute("muted")).toBe(true);
    expect(video.hasAttribute("loop")).toBe(true);
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.hasAttribute("autoplay")).toBe(true);
    expect(root.querySelector("[data-overlay]")?.textContent).toBe(
      loop.overlay,
    );
    expect(root.querySelector("button")).toBeNull();
    expect(video.hasAttribute("src")).toBe(false);
    intersect();
    expect(video.getAttribute("src")).toBe(loop.src);
    expect(play).toHaveBeenCalled();
  });

  it("keeps the still poster under reduced motion", () => {
    reduceMotion(true);
    const { video } = mount(loop);
    intersect();
    expect(video.hasAttribute("autoplay")).toBe(false);
    expect(video.hasAttribute("src")).toBe(false);
    expect(video.getAttribute("poster")).toBe(loop.poster);
    expect(play).not.toHaveBeenCalled();
  });
});
