import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceTopBar } from "./WorkspaceTopBar";

const back = createElement("a", { href: "/" }, "← Todos os casamentos");
const tutorial = createElement("button", { type: "button" }, "Ver como faz");
const badge = createElement("span", null, "Rascunho");

describe("workspace top bar", () => {
  it("keeps the back link on its own line and leads the next row with the tutorial link", () => {
    const html = renderToStaticMarkup(
      createElement(WorkspaceTopBar, { backLink: back, tutorial, badge }),
    );
    const row = html.slice(html.indexOf("data-top-bar-row"));
    expect(html.indexOf("Todos os casamentos")).toBeLessThan(
      html.indexOf("data-top-bar-row"),
    );
    expect(row.indexOf("Ver como faz")).toBeGreaterThan(-1);
    expect(row.indexOf("Ver como faz")).toBeLessThan(row.indexOf("Rascunho"));
    // No spread layout: the badge sits right after the link.
    expect(html).not.toContain("justify-between");
  });

  it("renders only what it has", () => {
    expect(
      renderToStaticMarkup(createElement(WorkspaceTopBar, { badge })),
    ).not.toContain("Ver como faz");
    expect(
      renderToStaticMarkup(createElement(WorkspaceTopBar, { backLink: back })),
    ).not.toContain("data-top-bar-row");
    expect(renderToStaticMarkup(createElement(WorkspaceTopBar, {}))).toBe("");
  });
});
