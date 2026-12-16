import {
  applyPlaybackSpeed,
  readPreferredSpeed,
  safeLocalStorage,
  storePreferredSpeed,
  tutorialPlaybackSpeeds,
} from "./playbackSpeed";
import { tutorialVideoCopy } from "./tutorialVideoCopy";

export const tutorialVideoTagName = "tutorial-video";

/**
 * `<tutorial-video>`: a framework-free player shared by the panel (React) and
 * the landing (Astro).
 *
 * Attributes (read when the element connects):
 * - `src`, `poster`: video and poster URLs. The source is attached only when
 *   the player approaches the viewport.
 * - `label`: accessible name of the video.
 * - `mode`: `narrated` (default: controls and speeds; subtitles are burned into the clip) or `loop`
 *   (muted autoplay loop with an `overlay` text, a still poster under
 *   reduced motion).
 *
 * Theme it with `--tutorial-video-*` custom properties on the host. Light DOM
 * children (such as a poster `<img>`) render only before the element upgrades
 * or without JavaScript.
 */
export type TutorialVideoElement = HTMLElement & {
  /** Pauses playback (e.g. when the dialog that holds it closes). */
  pause(): void;
};

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

const styles = `
:host {
  display: block;
  min-width: 0;
  max-width: 100%;
  color: var(--tutorial-video-text, #282521);
  font: inherit;
}
.stage {
  position: relative;
  container-type: inline-size;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: var(--tutorial-video-radius, 12px);
  background: var(--tutorial-video-stage, #1c1a18);
}
video {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
:host([mode="loop"]) video {
  object-fit: cover;
}
.overlay {
  position: absolute;
  inset: auto 0 0;
  margin: 0;
  padding: 2.5rem 1rem 0.9rem;
  background: linear-gradient(transparent, rgb(0 0 0 / 80%));
  color: #fff;
  text-shadow: 0 1px 3px rgb(0 0 0 / 70%);
  font-family: var(--tutorial-video-overlay-font, inherit);
  font-size: var(--tutorial-video-overlay-size, 0.95rem);
  font-weight: 600;
  line-height: 1.35;
  pointer-events: none;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-top: 0.75rem;
}
.speeds {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
}
button {
  min-width: 44px;
  min-height: 44px;
  padding: 0 0.75rem;
  border: 1px solid var(--tutorial-video-border, #ddd2c5);
  border-radius: var(--tutorial-video-control-radius, 8px);
  background: var(--tutorial-video-surface, #fffdf9);
  color: inherit;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
}
button[aria-pressed="true"] {
  border-color: var(--tutorial-video-accent, #a84d39);
  background: var(--tutorial-video-accent-subtle, #f3e1d9);
  color: var(--tutorial-video-accent-text, #8e3a2a);
}
button:focus-visible,
video:focus-visible {
  outline: 3px solid var(--tutorial-video-focus, #a84d39);
  outline-offset: 2px;
}
`;

function createTutorialVideoClass(Base: typeof HTMLElement) {
  return class TutorialVideo extends Base implements TutorialVideoElement {
    #video: HTMLVideoElement | null = null;
    #observer: IntersectionObserver | null = null;
    #motion: MediaQueryList | null = null;
    #speed = 1;
    #onMotionChange = () => {
      if (this.#loop && this.#motion?.matches) this.pause();
    };

    connectedCallback() {
      if (!this.#video) {
        this.#speed = readPreferredSpeed(safeLocalStorage(globalThis.window));
        this.#motion =
          typeof globalThis.matchMedia === "function"
            ? globalThis.matchMedia(reducedMotionQuery)
            : null;
        this.#render();
      }
      this.#motion?.addEventListener?.("change", this.#onMotionChange);
      // A moved element reconnects: keep waiting for the viewport if needed.
      if (!this.#video?.getAttribute("src")) this.#observe();
    }

    disconnectedCallback() {
      this.pause();
      this.#observer?.disconnect();
      this.#observer = null;
      this.#motion?.removeEventListener?.("change", this.#onMotionChange);
    }

    pause() {
      this.#video?.pause();
    }

    get #loop() {
      return this.getAttribute("mode") === "loop";
    }

    get #still() {
      return this.#loop && Boolean(this.#motion?.matches);
    }

    #render() {
      const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = styles;
      const stage = document.createElement("div");
      stage.className = "stage";
      const video = document.createElement("video");
      video.preload = "none";
      video.setAttribute("preload", "none");
      video.setAttribute("playsinline", "");
      const poster = this.getAttribute("poster");
      if (poster) video.poster = poster;
      const label = this.getAttribute("label");
      if (label) video.setAttribute("aria-label", label);
      applyPlaybackSpeed(video, this.#loop ? 1 : this.#speed);
      video.addEventListener("loadedmetadata", () => {
        if (!this.#loop) applyPlaybackSpeed(video, this.#speed);
      });
      // Keep the buttons and the saved speed in step with the browser's own
      // speed menu (native controls).
      video.addEventListener("ratechange", () => {
        if (this.#loop) return;
        if (
          tutorialPlaybackSpeeds.some(
            ({ value }) => value === video.playbackRate,
          )
        )
          this.#rememberSpeed(video.playbackRate);
        else this.#markSpeed(null);
      });
      stage.append(video);
      this.#video = video;
      root.replaceChildren(style, stage);

      if (this.#loop) {
        video.muted = true;
        video.setAttribute("muted", "");
        video.loop = true;
        if (!this.#still) video.autoplay = true;
        const overlay = this.getAttribute("overlay");
        if (overlay) {
          const text = document.createElement("p");
          text.className = "overlay";
          text.dataset.overlay = "";
          text.textContent = overlay;
          stage.append(text);
        }
        return;
      }

      video.controls = true;
      root.append(this.#toolbar());
    }

    #toolbar() {
      const toolbar = document.createElement("div");
      toolbar.className = "toolbar";
      const speeds = document.createElement("div");
      speeds.className = "speeds";
      speeds.setAttribute("role", "group");
      speeds.setAttribute("aria-label", tutorialVideoCopy.speedGroup);
      for (const { value, label } of tutorialPlaybackSpeeds) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.speed = String(value);
        button.textContent = label;
        button.setAttribute("aria-label", tutorialVideoCopy.speedButton(label));
        button.setAttribute("aria-pressed", String(value === this.#speed));
        button.addEventListener("click", () => this.#chooseSpeed(value));
        speeds.append(button);
      }
      toolbar.append(speeds);
      return toolbar;
    }

    #chooseSpeed(speed: number) {
      if (this.#video) applyPlaybackSpeed(this.#video, speed);
      this.#rememberSpeed(speed);
    }

    #rememberSpeed(speed: number) {
      if (!tutorialPlaybackSpeeds.some(({ value }) => value === speed)) return;
      this.#speed = speed;
      storePreferredSpeed(safeLocalStorage(globalThis.window), speed);
      this.#markSpeed(speed);
    }

    #markSpeed(speed: number | null) {
      for (const button of this.shadowRoot?.querySelectorAll<HTMLButtonElement>(
        "button[data-speed]",
      ) ?? [])
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.speed) === speed),
        );
    }

    #observe() {
      if (this.#still) return;
      if (typeof globalThis.IntersectionObserver !== "function") {
        this.#attach();
        return;
      }
      this.#observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          this.#observer?.disconnect();
          this.#observer = null;
          this.#attach();
        },
        { rootMargin: "200px 0px" },
      );
      this.#observer.observe(this);
    }

    #attach() {
      const video = this.#video;
      const src = this.getAttribute("src");
      if (!video || !src || video.getAttribute("src")) return;
      video.src = src;
      if (!this.#loop) {
        applyPlaybackSpeed(video, this.#speed);
        return;
      }
      void video.play()?.catch(() => {
        // Autoplay can be refused (data saver); the poster stays visible.
      });
    }
  };
}

/** Registers `<tutorial-video>` once. Call it in the browser only. */
export function defineTutorialVideoElement(): void {
  if (typeof customElements === "undefined") return;
  if (customElements.get(tutorialVideoTagName)) return;
  customElements.define(
    tutorialVideoTagName,
    createTutorialVideoClass(HTMLElement),
  );
}
