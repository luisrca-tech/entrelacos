import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceTopBar } from "./WorkspaceTopBar";

const back = createElement("a", { href: "/" }, "← Todos os casamentos");
const tutorial = createElement("button", { type: "button" }, "Ver como faz");
const badge = createElement("span", null, "Rascunho");

function render(props: Parameters<typeof WorkspaceTopBar>[0]) {
  return renderToStaticMarkup(createElement(WorkspaceTopBar, props));
}

describe("workspace top bar", () => {
  it("puts the back link on the left and the tutorial link right before the badge on the right", () => {
    const html = render({ backLink: back, tutorial, badge });
    const end = html.indexOf("data-top-bar-end");
    expect(html.indexOf("Todos os casamentos")).toBeLessThan(end);
    const right = html.slice(end);
    expect(right.indexOf("Ver como faz")).toBeGreaterThan(-1);
    expect(right.indexOf("Ver como faz")).toBeLessThan(
      right.indexOf("Rascunho"),
    );
    // One row: the end group is pushed to the right edge.
    expect(html).toContain("justify-between");
    expect(right).toContain("ml-auto");
  });

  it("keeps the end group on the right without a back link", () => {
    const html = render({ tutorial, badge });
    expect(html).toContain("ml-auto");
    expect(html).not.toContain("Todos os casamentos");
  });

  it("renders only what it has", () => {
    expect(render({ badge })).not.toContain("Ver como faz");
    expect(render({ backLink: back })).not.toContain("data-top-bar-end");
    expect(render({})).toBe("");
  });
});
