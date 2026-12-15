# `@entrelacos/ui`

Shared React primitives for the central admin surface and functional islands. It currently exports `Button`, `buttonVariants`, `Carousel`, `Dialog`, `Toaster`, `cn`, and a small stylesheet.

`Button` follows the shadcn Base UI `base-nova` source shape and uses `@base-ui/react/button`. `Carousel` follows the shadcn composition over Embla, `Dialog` wraps the corresponding Base UI primitives, and `Toaster` wraps Sonner. This package intentionally contains no domain behavior or authentication state.

`components.json` keeps the base-nova registry settings and package aliases available to future shadcn additions. Consuming apps should import their Tailwind entrypoint after `tailwindcss` and include `packages/ui/src` in the source scan.

## BeforeAfterSlider

`BeforeAfterSlider` compares two photos of the same scene with a draggable divider (for a wedding site: "then and now"). Both photos are in the server markup, so the page works before hydration; hydrate it with `client:idle` in Astro. It takes its size from `className` (an aspect ratio, or `absolute inset-0` inside a sized parent), so the host decides the frame. Drag with a mouse or finger, or focus the divider and use the arrow, Page Up/Down, Home and End keys. On touch, the page still scrolls vertically over it and the divider follows only after a clear sideways move. Crop both photos to the same framing so the subject stays aligned, and use `knobTop` to keep the round knob off a face.
