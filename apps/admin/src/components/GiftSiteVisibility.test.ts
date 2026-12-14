import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GiftSiteVisibility } from "./GiftSiteVisibility";

const render = (props: Parameters<typeof GiftSiteVisibility>[0]) =>
  renderToStaticMarkup(createElement(GiftSiteVisibility, props));
const rule =
  "A lista de presentes aparece no site automaticamente quando o recebimento estiver configurado e houver pelo menos um presente publicado.";

describe("gift site visibility notice", () => {
  it("states the rule and both pending conditions while receiving is not ready", () => {
    const html = render({ receivingReady: false, publishedCount: null });
    expect(html).toContain(rule);
    expect(html).toContain("Recebimento pendente");
    expect(html).toContain("Publique ao menos um presente");
    expect(html).toContain("ainda não aparece no site");
  });

  it("names only the missing gift when receiving is ready", () => {
    const html = render({ receivingReady: true, publishedCount: 0 });
    expect(html).toContain("Recebimento configurado");
    expect(html).toContain("Nenhum presente publicado");
    expect(html).toContain("ainda não aparece no site");
  });

  it("confirms the list is visible once both conditions hold", () => {
    const html = render({ receivingReady: true, publishedCount: 2 });
    expect(html).toContain("A lista já aparece no site");
    expect(html).toContain("2 presentes publicados");
    expect(html).not.toContain("ainda não aparece");
  });

  it("uses the singular for one published gift", () => {
    expect(render({ receivingReady: true, publishedCount: 1 })).toContain(
      "1 presente publicado",
    );
  });
});
