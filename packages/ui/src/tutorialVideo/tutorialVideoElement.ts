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
 * - `captions`: pt-BR WebVTT URL (narrated mode), shown by default.
 * - `label`: accessible name of the video.
 * - `mode`: `narrated` (default: controls, speeds, captions toggle) or `loop`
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
video::cue {
  font-size: clamp(15px, 3.4cqi, 26px);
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
button[data-captions] {
  margin-left: auto;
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
    #captionsOn = true;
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
        this.#syncCaptions();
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
      const captions = this.getAttribute("captions");
      if (captions) {
        // A captions file from another origin (the clip host) loads only from
        // a CORS request. This makes the video request CORS too, so the host
        // must allow the page origins for every clip file.
        video.crossOrigin = "anonymous";
        const track = document.createElement("track");
        track.kind = "captions";
        track.srclang = "pt-BR";
        track.label = tutorialVideoCopy.captionsTrackLabel;
        track.default = true;
        video.append(track);
        video.textTracks?.addEventListener?.("change", () => {
          const caption = this.#captionTracks()[0];
          if (caption) this.#setCaptionsPressed(caption.mode === "showing");
        });
      }
      root.append(this.#toolbar(Boolean(captions)));
    }

    #toolbar(withCaptions: boolean) {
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
      if (withCaptions) {
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.dataset.captions = "";
        toggle.textContent = tutorialVideoCopy.captionsToggle;
        toggle.setAttribute("aria-pressed", String(this.#captionsOn));
        toggle.addEventListener("click", () => {
          this.#captionsOn = !this.#captionsOn;
          this.#setCaptionsPressed(this.#captionsOn);
          this.#syncCaptions();
        });
        toolbar.append(toggle);
      }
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

    #captionTracks(): TextTrack[] {
      const tracks = this.#video?.textTracks;
      if (!tracks) return [];
      return Array.from(tracks).filter(
        (track) => track.kind === "captions" || track.kind === "subtitles",
      );
    }

    #setCaptionsPressed(on: boolean) {
      this.#captionsOn = on;
      this.shadowRoot
        ?.querySelector("button[data-captions]")
        ?.setAttribute("aria-pressed", String(on));
    }

    #syncCaptions() {
      for (const track of this.#captionTracks())
        track.mode = this.#captionsOn ? "showing" : "hidden";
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
      const captions = this.getAttribute("captions");
      const track = video.querySelector("track");
      if (track && captions) track.src = captions;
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
