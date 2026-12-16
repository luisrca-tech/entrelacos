# `@entrelacos/ui`

Shared React primitives for the central admin surface and functional islands. It currently exports `Button`, `buttonVariants`, `Carousel`, `Dialog`, `Toaster`, `cn`, and a small stylesheet.

`Button` follows the shadcn Base UI `base-nova` source shape and uses `@base-ui/react/button`. `Carousel` follows the shadcn composition over Embla, `Dialog` wraps the corresponding Base UI primitives, and `Toaster` wraps Sonner. This package intentionally contains no domain behavior or authentication state.

`components.json` keeps the base-nova registry settings and package aliases available to future shadcn additions. Consuming apps should import their Tailwind entrypoint after `tailwindcss` and include `packages/ui/src` in the source scan.

## Tutorial videos (`@entrelacos/ui/tutorial-video`)

Framework-free, so the Astro landing can import it without React:

- `tutorialClipCatalog` is the single list of tutorial clips (title, duration,
  kind, topic, and the `video`, `poster` and `captions` file names). All 13
  clips are published under `<panel|landing>/<id>/<id>.{mp4,jpg,vtt}`; setting
  an entry's file names to `null` hides that clip everywhere.
- `resolveTutorialClip(s)` composes the file URLs from a public base URL. A clip
  stays hidden (null) without a usable base URL (HTTPS, or HTTP on a loopback
  preview server) or without its file names; narrated clips also need captions.
- `defineTutorialVideoElement()` registers `<tutorial-video>`: a native video
  with 1x/1,25x/1,5x/2x speeds (saved in `localStorage`, pitch preserved), pt-BR
  captions on by default with a toggle, `preload="none"`, and a source attached
  only near the viewport. `mode="loop"` plays muted, inline and looping under an
  `overlay` text, and keeps the still poster under reduced motion. Theme it with
  the `--tutorial-video-*` custom properties.

The clips are served from the production R2 folder
`productionTutorialVideoBaseUrl` (`https://media.entrelacosbr.site/tutorials/v1/`).
Both apps use it by default through `tutorialVideoBaseUrlOrDefault`, so
production and development builds need no dashboard variable. A non-empty
`VITE_TUTORIAL_VIDEO_BASE_URL` (panel) or `PUBLIC_TUTORIAL_VIDEO_BASE_URL`
(landing) overrides it, for example to try a new clip version. To add or
replace a clip, upload its files under the same layout, then update the entry's
file names and real `durationSeconds`.

Narrated players request the video with `crossorigin="anonymous"`, because a
captions file from another origin loads only through CORS. The video request
then uses CORS too, so the R2 bucket must allow `GET`/`HEAD` from the panel
and landing origins for every clip file, or narrated clips will not play.
