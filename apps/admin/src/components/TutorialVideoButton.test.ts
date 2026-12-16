// @vitest-environment jsdom
import type { ResolvedTutorialClip } from "@entrelacos/ui/tutorial-video";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TutorialVideoButton } from "./TutorialVideoButton";

function clip(
  id: ResolvedTutorialClip["id"],
  title: string,
  durationSeconds: number,
): ResolvedTutorialClip {
  return {
    id,
    title,
    durationSeconds,
    kind: "narrated",
    videoUrl: `https://videos.example.com/${id}.mp4`,
    posterUrl: `https://videos.example.com/${id}.jpg`,
    captionsUrl: `https://videos.example.com/${id}.vtt`,
  };
}

let root: Root;
let container: HTMLDivElement;
let pause: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  pause = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
});

const render = (clips: ResolvedTutorialClip[]) =>
  act(async () => root.render(createElement(TutorialVideoButton, { clips })));

function buttonNamed(name: string) {
  const found = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].find((entry) => entry.textContent?.trim() === name);
  if (!found) throw new Error(`Button not found: ${name}`);
  return found;
}

function player() {
  const element = document.querySelector("tutorial-video");
  return {
    element,
    video: element?.shadowRoot?.querySelector("video") ?? null,
  };
}

describe("tutorial video button", () => {
  it("renders nothing when the screen has no visible clip", async () => {
    await render([]);
    expect(container.innerHTML).toBe("");
  });

  it("opens a single clip in a dialog and pauses it on close", async () => {
    await render([clip("panel-overview", "Visão geral do painel", 45)]);
    await act(async () => buttonNamed("Ver como faz (45 s)").click());
    const dialog = document.querySelector('[data-slot="dialog-content"]');
    expect(dialog?.getAttribute("data-layout")).toBe("responsive");
    expect(dialog?.textContent).toContain("Visão geral do painel");
    const { element, video } = player();
    expect(element?.getAttribute("captions")).toBe(
      "https://videos.example.com/panel-overview.vtt",
    );
    expect(video?.getAttribute("src")).toBe(
      "https://videos.example.com/panel-overview.mp4",
    );
    await act(async () => buttonNamed("Fechar").click());
    expect(pause).toHaveBeenCalled();
  });

  it("keeps the same player when the parent re-renders with equal clips", async () => {
    await render([clip("panel-overview", "Visão geral do painel", 45)]);
    await act(async () => buttonNamed("Ver como faz (45 s)").click());
    const before = player().element;
    await render([clip("panel-overview", "Visão geral do painel", 45)]);
    expect(player().element).toBe(before);
    expect(pause).not.toHaveBeenCalled();
  });

  it("lists several clips and switches the player to the chosen one", async () => {
    await render([
      clip("gifts-create-edit", "Criar e editar presentes", 60),
      clip("gifts-guest-checkout", "Como o convidado presenteia", 45),
    ]);
    await act(async () => buttonNamed("Ver como faz (2 vídeos)").click());
    const first = buttonNamed("Criar e editar presentes1 min");
    const second = buttonNamed("Como o convidado presenteia45 s");
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(second.getAttribute("aria-pressed")).toBe("false");
    expect(player().element?.getAttribute("src")).toContain(
      "gifts-create-edit.mp4",
    );
    await act(async () => second.click());
    expect(second.getAttribute("aria-pressed")).toBe("true");
    expect(player().element?.getAttribute("src")).toContain(
      "gifts-guest-checkout.mp4",
    );
  });
});
