import * as React from "react";
import { cn } from "../lib/utils";

export type BeforeAfterImage = {
  src: string;
  alt: string;
  width: number;
  height: number;
};

export type BeforeAfterSliderProps = Omit<
  React.ComponentProps<"div">,
  "children" | "onChange"
> & {
  /** Shown on the left of the divider at first. */
  before: BeforeAfterImage;
  /** Shown on the right of the divider at first. */
  after: BeforeAfterImage;
  beforeLabel: string;
  afterLabel: string;
  /** Accessible name of the slider. Defaults to both labels. */
  label?: string;
  /** Share of the width that shows the before photo, from 0 to 100. */
  initialPosition?: number;
  /** Vertical place of the round knob, from 0 to 100, to keep it off a face. */
  knobTop?: number;
  /** Eager, high-priority loading for a photo that is visible on arrival. */
  priority?: boolean;
  sizes?: string;
};

// A finger must travel this far sideways before it counts as a drag; until
// then it may still be a vertical scroll, which the browser takes over.
const touchDragDistance = 8;
const keyStep = 5;
const pageStep = 20;

export function clampSliderPosition(value: number): number {
  if (Number.isNaN(value)) return 50;
  return Math.min(100, Math.max(0, value));
}

export function sliderPositionFromPointer(
  clientX: number,
  rect: { left: number; width: number },
): number | null {
  if (!(rect.width > 0)) return null;
  return clampSliderPosition(((clientX - rect.left) / rect.width) * 100);
}

export function nextSliderPosition(
  key: string,
  current: number,
): number | null {
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return clampSliderPosition(current + keyStep);
    case "ArrowLeft":
    case "ArrowDown":
      return clampSliderPosition(current - keyStep);
    case "PageUp":
      return clampSliderPosition(current + pageStep);
    case "PageDown":
      return clampSliderPosition(current - pageStep);
    case "Home":
      return 0;
    case "End":
      return 100;
    default:
      return null;
  }
}

const labelClass =
  "pointer-events-none absolute bottom-3 rounded-full bg-black/55 px-3 py-1 text-[0.68rem] font-semibold uppercase leading-none tracking-[0.12em] text-white backdrop-blur-sm";

/**
 * Two photos of the same scene with a draggable divider. The photos render in
 * the markup, so the page works before it hydrates; hydration adds the drag.
 * The surface takes its size from `className` (an aspect ratio, a fixed
 * height, or `absolute inset-0` inside a sized parent).
 */
export function BeforeAfterSlider({
  before,
  after,
  beforeLabel,
  afterLabel,
  label,
  initialPosition = 50,
  knobTop = 50,
  priority = false,
  sizes,
  className,
  ...rest
}: BeforeAfterSliderProps) {
  const [position, setPosition] = React.useState(() =>
    clampSliderPosition(initialPosition),
  );
  const dragging = React.useRef(false);
  const touchStart = React.useRef<{ x: number; y: number } | null>(null);
  const surface = React.useRef<HTMLDivElement>(null);
  const percent = Math.round(position);
  const imageProps = {
    loading: priority ? ("eager" as const) : ("lazy" as const),
    fetchPriority: priority ? ("high" as const) : undefined,
    decoding: "async" as const,
    draggable: false,
    sizes,
  };

  function moveTo(clientX: number) {
    const rect = surface.current?.getBoundingClientRect();
    const next = rect ? sliderPositionFromPointer(clientX, rect) : null;
    if (next !== null) setPosition(next);
  }

  return (
    <div
      {...rest}
      ref={surface}
      className={cn(
        "relative isolate touch-pan-y select-none overflow-hidden",
        className,
      )}
      onPointerDown={(event) => {
        if (event.pointerType === "touch") {
          touchStart.current = { x: event.clientX, y: event.clientY };
          return;
        }
        dragging.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        moveTo(event.clientX);
      }}
      onPointerMove={(event) => {
        const start = touchStart.current;
        if (start) {
          const sideways = Math.abs(event.clientX - start.x);
          if (
            sideways > touchDragDistance &&
            sideways > Math.abs(event.clientY - start.y)
          ) {
            touchStart.current = null;
            dragging.current = true;
            moveTo(event.clientX);
          }
          return;
        }
        if (dragging.current) moveTo(event.clientX);
      }}
      onPointerUp={(event) => {
        // A tap that never became a drag puts the divider where it landed.
        if (touchStart.current) moveTo(event.clientX);
        touchStart.current = null;
        dragging.current = false;
      }}
      onPointerCancel={() => {
        touchStart.current = null;
        dragging.current = false;
      }}
    >
      <img
        {...imageProps}
        className="pointer-events-none absolute inset-0 size-full object-cover"
        src={after.src}
        alt={after.alt}
        width={after.width}
        height={after.height}
      />
      <span className={cn(labelClass, "right-3")} aria-hidden="true">
        {afterLabel}
      </span>
      <div
        className="pointer-events-none absolute inset-0"
        style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
      >
        <img
          {...imageProps}
          className="pointer-events-none absolute inset-0 size-full object-cover"
          src={before.src}
          alt={before.alt}
          width={before.width}
          height={before.height}
        />
        <span className={cn(labelClass, "left-3")} aria-hidden="true">
          {beforeLabel}
        </span>
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label ?? `${beforeLabel} e ${afterLabel}`}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% ${beforeLabel}, ${100 - percent}% ${afterLabel}`}
        className="group absolute inset-y-0 z-10 flex w-11 -translate-x-1/2 cursor-ew-resize items-center justify-center outline-none"
        style={{ left: `${position}%` }}
        onKeyDown={(event) => {
          const next = nextSliderPosition(event.key, position);
          if (next === null) return;
          event.preventDefault();
          setPosition(next);
        }}
      >
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0.5rem_rgb(0_0_0/0.35)]"
        />
        <span
          aria-hidden="true"
          style={{ top: `${clampSliderPosition(knobTop)}%` }}
          className="absolute left-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-neutral-900 shadow-[0_0.25rem_1rem_rgb(0_0_0/0.3)] transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-neutral-900 group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-white"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m9 7-5 5 5 5" />
            <path d="m15 7 5 5-5 5" />
          </svg>
        </span>
      </div>
    </div>
  );
}
