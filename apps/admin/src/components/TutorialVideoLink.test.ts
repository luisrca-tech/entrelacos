// @vitest-environment jsdom
import type { ResolvedTutorialClip } from "@entrelacos/ui/tutorial-video";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HelpPage } from "./HelpPage";
import { TutorialVideoLink } from "./TutorialVideoLink";

function clip(
  id: ResolvedTutorialClip["id"],
  title: string,
  durationSeconds: number,
  topic: ResolvedTutorialClip["topic"],
): ResolvedTutorialClip {
  return {
    id,
    title,
    durationSeconds,
    kind: "narrated",
    topic,
    videoUrl: `https://videos.example.com/${id}.mp4`,
    posterUrl: `https://videos.example.com/${id}.jpg`,
    captionsUrl: `https://videos.example.com/${id}.vtt`,
  };
}
const overview = clip("panel-overview", "Visão geral do painel", 45, "panel");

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

const render = (element: ReturnType<typeof createElement>) =>
  act(async () => root.render(element));

function trigger(text: string) {
  const found = [...document.querySelectorAll<HTMLElement>("button")].find(
    (entry) => entry.textContent?.includes(text),
  );
  if (!found) throw new Error(`Trigger not found: ${text}`);
  return found;
}
const player = () => document.querySelector("tutorial-video");
const pressEscape = () =>
  act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });

describe("tutorial video link", () => {
  it("renders nothing when its clip has no URL", async () => {
    await render(createElement(TutorialVideoLink, { clip: null }));
    expect(container.innerHTML).toBe("");
  });

  it("shows the duration and names the clip for assistive technology", async () => {
    await render(createElement(TutorialVideoLink, { clip: overview }));
    const link = trigger("Ver como faz · 45 s");
    expect(link.textContent).toContain("Visão geral do painel");
    expect(link.querySelector(".sr-only")?.textContent).toContain(
      "Visão geral do painel",
    );
    // The name already carries the title; a tooltip would repeat it.
    expect(link.hasAttribute("title")).toBe(false);
  });

  it("opens the player in a responsive dialog", async () => {
    await render(createElement(TutorialVideoLink, { clip: overview }));
    await act(async () => trigger("Ver como faz").click());
    const dialog = document.querySelector('[data-slot="dialog-content"]');
    expect(dialog?.getAttribute("data-layout")).toBe("responsive");
    expect(dialog?.textContent).toContain("Visão geral do painel");
    expect(player()?.getAttribute("src")).toBe(overview.videoUrl);
  });

  it("pauses and returns focus to the link when closed with the button", async () => {
    await render(createElement(TutorialVideoLink, { clip: overview }));
    const link = trigger("Ver como faz");
    link.focus();
    await act(async () => link.click());
    await act(async () => trigger("Fechar").click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(pause).toHaveBeenCalled();
    expect(document.activeElement).toBe(link);
  });

  it("closes with Escape and returns focus to the link", async () => {
    await render(createElement(TutorialVideoLink, { clip: overview }));
    const link = trigger("Ver como faz");
    link.focus();
    await act(async () => link.click());
    await pressEscape();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(document.activeElement).toBe(link);
  });
});

describe("help page", () => {
  const gifts = clip(
    "gifts-create-edit",
    "Criar e editar presentes",
    60,
    "gifts",
  );

  it("shows a neutral note and no topic when no clip is published", async () => {
    await render(createElement(HelpPage, { clips: [] }));
    expect(container.querySelectorAll("h2")).toHaveLength(0);
    expect(container.textContent).toContain("Nenhum vídeo disponível");
  });

  it("lists published clips by topic and opens the player", async () => {
    await render(createElement(HelpPage, { clips: [gifts, overview] }));
    expect(
      [...container.querySelectorAll("h2")].map(
        (heading) => heading.textContent,
      ),
    ).toEqual(["Painel", "Presentes"]);
    const item = trigger("Criar e editar presentes");
    expect(item.textContent).toContain("1 min");
    await act(async () => item.click());
    expect(player()?.getAttribute("src")).toBe(gifts.videoUrl);
  });
});
