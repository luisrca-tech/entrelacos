// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
  BeforeAfterSlider,
  type BeforeAfterSliderProps,
  clampSliderPosition,
  nextSliderPosition,
  sliderPositionFromPointer,
} from "./before-after-slider";

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const props: BeforeAfterSliderProps = {
  before: {
    src: "/then.webp",
    alt: "Na praia, anos atrás",
    width: 1000,
    height: 1000,
  },
  after: { src: "/now.webp", alt: "No ensaio", width: 1000, height: 1000 },
  beforeLabel: "Então",
  afterLabel: "Agora",
};

const mounted: Root[] = [];
afterEach(() => {
  for (const root of mounted.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
});

function mount(overrides: Partial<BeforeAfterSliderProps> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push(root);
  act(() =>
    root.render(createElement(BeforeAfterSlider, { ...props, ...overrides })),
  );
  const surface = host.firstElementChild as HTMLElement;
  surface.getBoundingClientRect = () =>
    ({
      left: 100,
      width: 400,
      right: 500,
      top: 0,
      bottom: 300,
      height: 300,
    }) as DOMRect;
  const handle = host.querySelector<HTMLElement>(
    '[role="slider"]',
  ) as HTMLElement;
  return { host, surface, handle };
}

function press(target: HTMLElement, key: string) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  });
}

function pointer(
  target: HTMLElement,
  type: string,
  clientX: number,
  extra: { pointerType?: string; clientY?: number } = {},
) {
  act(() => {
    const event = new MouseEvent(type, {
      clientX,
      clientY: extra.clientY ?? 0,
      bubbles: true,
      cancelable: true,
    });
    if (extra.pointerType)
      Object.defineProperty(event, "pointerType", { value: extra.pointerType });
    target.dispatchEvent(event);
  });
}

describe("slider position helpers", () => {
  it("keeps the position between 0 and 100 and falls back to the middle", () => {
    expect(clampSliderPosition(-12)).toBe(0);
    expect(clampSliderPosition(140)).toBe(100);
    expect(clampSliderPosition(37.5)).toBe(37.5);
    expect(clampSliderPosition(Number.NaN)).toBe(50);
  });

  it("maps a pointer to a percentage of the surface and ignores an empty surface", () => {
    const rect = { left: 100, width: 400 };
    expect(sliderPositionFromPointer(300, rect)).toBe(50);
    expect(sliderPositionFromPointer(50, rect)).toBe(0);
    expect(sliderPositionFromPointer(900, rect)).toBe(100);
    expect(sliderPositionFromPointer(300, { left: 0, width: 0 })).toBeNull();
  });

  it("moves with the arrow, page, home and end keys and ignores the rest", () => {
    expect(nextSliderPosition("ArrowRight", 50)).toBe(55);
    expect(nextSliderPosition("ArrowUp", 50)).toBe(55);
    expect(nextSliderPosition("ArrowLeft", 50)).toBe(45);
    expect(nextSliderPosition("ArrowDown", 50)).toBe(45);
    expect(nextSliderPosition("PageUp", 50)).toBe(70);
    expect(nextSliderPosition("PageDown", 50)).toBe(30);
    expect(nextSliderPosition("Home", 50)).toBe(0);
    expect(nextSliderPosition("End", 50)).toBe(100);
    expect(nextSliderPosition("ArrowRight", 98)).toBe(100);
    expect(nextSliderPosition("a", 50)).toBeNull();
  });
});

describe("BeforeAfterSlider markup", () => {
  const markup = renderToStaticMarkup(createElement(BeforeAfterSlider, props));

  it("renders both photos with their text and size, so the page works before hydration", () => {
    expect(markup).toContain('src="/then.webp"');
    expect(markup).toContain('alt="Na praia, anos atrás"');
    expect(markup).toContain('src="/now.webp"');
    expect(markup).toContain('alt="No ensaio"');
    expect(markup.match(/width="1000"/g)).toHaveLength(2);
    expect(markup).toContain("Então");
    expect(markup).toContain("Agora");
  });

  it("starts in the middle with the before photo clipped to the left half", () => {
    expect(markup).toContain("clip-path:inset(0 50% 0 0)");
    expect(markup).toContain('aria-valuenow="50"');
  });

  it("exposes one keyboard slider named after the two labels", () => {
    expect(markup.match(/role="slider"/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Então e Agora"');
    expect(markup).toContain('aria-valuemin="0"');
    expect(markup).toContain('aria-valuemax="100"');
    expect(markup).toContain('aria-valuetext="50% Então, 50% Agora"');
    expect(markup).toContain('tabindex="0"');
  });

  it("lets the page scroll vertically over it and does not let the photos be dragged", () => {
    expect(markup).toContain("touch-pan-y");
    expect(markup.match(/draggable="false"/g)).toHaveLength(2);
  });

  it("loads lazily by default and eagerly with high priority when asked", () => {
    expect(markup.match(/loading="lazy"/g)).toHaveLength(2);
    const hero = renderToStaticMarkup(
      createElement(BeforeAfterSlider, { ...props, priority: true }),
    );
    expect(hero.match(/loading="eager"/g)).toHaveLength(2);
    expect(hero.match(/<img[^>]*fetchPriority="high"/g)).toHaveLength(2);
  });

  it("centers the knob vertically unless told to move it, so it can stay off the faces", () => {
    expect(markup).toContain("top:50%");
    const low = renderToStaticMarkup(
      createElement(BeforeAfterSlider, { ...props, knobTop: 80 }),
    );
    expect(low).toContain("top:80%");
    const clamped = renderToStaticMarkup(
      createElement(BeforeAfterSlider, { ...props, knobTop: 400 }),
    );
    expect(clamped).toContain("top:100%");
  });

  it("takes an initial position, a custom name and extra attributes on the surface", () => {
    const custom = renderToStaticMarkup(
      createElement(BeforeAfterSlider, {
        ...props,
        initialPosition: 30,
        label: "Comparar as fotos",
        "data-curtain-scale": "",
        className: "aspect-square",
      } as BeforeAfterSliderProps),
    );
    expect(custom).toContain("clip-path:inset(0 70% 0 0)");
    expect(custom).toContain('aria-label="Comparar as fotos"');
    expect(custom).toContain("data-curtain-scale");
    expect(custom).toContain("aspect-square");
  });
});

describe("BeforeAfterSlider interaction", () => {
  it("moves with the keyboard and reports the new position", () => {
    const { handle, surface } = mount();
    handle.focus();
    press(handle, "ArrowRight");
    expect(handle.getAttribute("aria-valuenow")).toBe("55");
    press(handle, "End");
    expect(handle.getAttribute("aria-valuenow")).toBe("100");
    expect(surface.innerHTML).toContain("clip-path: inset(0 0% 0 0)");
    press(handle, "Home");
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
    expect(handle.getAttribute("aria-valuetext")).toBe("0% Então, 100% Agora");
  });

  it("does not take over other keys, so the page keeps working", () => {
    const { handle } = mount();
    const event = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      handle.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
  });

  it("follows a drag across the surface and stops when released", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointerdown", 200);
    expect(handle.getAttribute("aria-valuenow")).toBe("25");
    pointer(surface, "pointermove", 400);
    expect(handle.getAttribute("aria-valuenow")).toBe("75");
    pointer(surface, "pointerup", 400);
    pointer(surface, "pointermove", 120);
    expect(handle.getAttribute("aria-valuenow")).toBe("75");
  });

  it("ignores movement before a press and stops on cancel", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointermove", 150);
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
    pointer(surface, "pointerdown", 300);
    pointer(surface, "pointercancel", 300);
    pointer(surface, "pointermove", 150);
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
  });

  it("clamps a drag that leaves the surface", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointerdown", 300);
    pointer(surface, "pointermove", 2000);
    expect(handle.getAttribute("aria-valuenow")).toBe("100");
    pointer(surface, "pointermove", -500);
    expect(handle.getAttribute("aria-valuenow")).toBe("0");
  });
});

describe("BeforeAfterSlider touch", () => {
  const touch = { pointerType: "touch" };

  it("does not jump under a finger that may be scrolling the page", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointerdown", 200, touch);
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
    // The browser takes a vertical pan over and cancels the pointer.
    pointer(surface, "pointercancel", 200, touch);
    pointer(surface, "pointermove", 400, touch);
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
  });

  it("starts following once the finger clearly moves sideways", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointerdown", 300, { ...touch, clientY: 100 });
    pointer(surface, "pointermove", 302, { ...touch, clientY: 101 });
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
    pointer(surface, "pointermove", 360, { ...touch, clientY: 103 });
    expect(handle.getAttribute("aria-valuenow")).toBe("65");
    pointer(surface, "pointermove", 420, { ...touch, clientY: 104 });
    expect(handle.getAttribute("aria-valuenow")).toBe("80");
    pointer(surface, "pointerup", 420, touch);
    pointer(surface, "pointermove", 200, touch);
    expect(handle.getAttribute("aria-valuenow")).toBe("80");
  });

  it("does not follow a mostly vertical movement", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointerdown", 300, { ...touch, clientY: 100 });
    pointer(surface, "pointermove", 310, { ...touch, clientY: 160 });
    expect(handle.getAttribute("aria-valuenow")).toBe("50");
  });

  it("puts the divider where a short tap lands", () => {
    const { surface, handle } = mount();
    pointer(surface, "pointerdown", 200, touch);
    pointer(surface, "pointerup", 200, touch);
    expect(handle.getAttribute("aria-valuenow")).toBe("25");
  });
});
