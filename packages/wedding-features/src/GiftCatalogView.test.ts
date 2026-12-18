import type { PublicGiftItem } from "@entrelacos/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GiftCatalogView } from "./GiftCatalogView";

const gift: PublicGiftItem = {
  id: "gift-1",
  siteId: "site-1",
  title: "Jantar especial",
  description: "Uma contribuição para uma noite inesquecível.",
  nominalCents: 12_345,
  currency: "BRL",
  image: {
    url: "https://images.example.test/jantar.jpg",
    alt: "Mesa posta para um jantar",
  },
  sortOrder: 0,
};

describe("gift catalog view", () => {
  it("hides card actions while recovery is shown separately", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [
          {
            ...gift,
            pricing: { feeAllocation: "BUYER_GROSS_UP", available: false },
          } as PublicGiftItem,
        ],
        mode: "live",
        busy: false,
        recoveryOnly: true,
        onSelect: vi.fn(),
      }),
    );
    expect(html).not.toContain("Escolher presente");
    expect(html).not.toContain("123,45");
    expect(html).not.toContain('disabled=""');
  });
  it("never advertises the internal value when buyer pricing is blocked", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [
          {
            ...gift,
            pricing: { feeAllocation: "BUYER_GROSS_UP", available: false },
          } as PublicGiftItem,
        ],
        mode: "live",
        busy: false,
        onSelect: vi.fn(),
      }),
    );
    expect(html).not.toContain("123,45");
    expect(html).toContain("Preço indisponível");
    expect(html).toContain("disabled");
  });
  it("keeps accessible pagination on an admitted empty page", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [],
        mode: "sandbox",
        busy: false,
        onSelect: vi.fn(),
        paging: {
          page: 2,
          total: 0,
          totalPages: 1,
          loading: false,
          error: false,
          onPage: vi.fn(),
        },
      }),
    );
    expect(html).not.toContain('type="search"');
    expect(html).not.toContain("Buscar presentes");
    expect(html).toContain("Paginação dos presentes");
    expect(html).toContain("Página 2 de 1");
    expect(html).toContain("Página anterior");
    expect(html).toContain("Próxima página");
    expect(html).toContain("Nenhum presente");
    expect(html).not.toContain("Valor:");
  });
  it.each([
    ["development", "sandbox", false],
    ["production", "sandbox", false],
    ["development", "live", false],
    ["production", "live", false],
  ] as const)(
    "keeps sandbox notices outside the catalog (%s, %s)",
    (environment, mode, visible) => {
      vi.stubGlobal("__APP_ENV__", environment);
      const html = renderToStaticMarkup(
        createElement(GiftCatalogView, {
          gifts: [gift],
          mode,
          busy: false,
          onSelect: vi.fn(),
        }),
      );
      expect(html.includes("Ambiente de testes")).toBe(visible);
    },
  );
  it("renders nothing for disabled mode or an empty catalog", () => {
    const render = (
      mode: "disabled" | "sandbox" | "live",
      gifts: PublicGiftItem[],
    ) =>
      renderToStaticMarkup(
        createElement(GiftCatalogView, {
          gifts,
          mode,
          busy: false,
          onSelect: vi.fn(),
        }),
      );

    expect(render("disabled", [gift])).toBe("");
    expect(render("live", [])).toBe("");
  });

  it("shows public gift cards with accessible images and a price label", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [gift],
        mode: "sandbox",
        busy: false,
        onSelect: vi.fn(),
      }),
    );

    expect(html).toContain("Jantar especial");
    expect(html).toContain("Uma contribuição para uma noite inesquecível.");
    expect(html).toContain('src="https://images.example.test/jantar.jpg"');
    expect(html).toContain('alt="Mesa posta para um jantar"');
    expect(html).toContain('loading="lazy"');
    expect(html).toMatch(/Valor: R\$\s*123,45/);
    expect(html).not.toContain("125,92");
    expect(html).not.toMatch(/comissão|taxa/i);
    expect(html).not.toContain("Ambiente de testes — sem pagamentos reais.");
    expect(html).not.toContain("Valor simbólico");
    expect(html).not.toContain("Presentes simbólicos");
    expect(html).not.toContain("não há produto físico ou entrega");
    expect(html).not.toMatch(/RSVP|login|entrar/i);
  });

  it.each([
    { nominalCents: 10_000, displayedPrice: "100,00" },
    { nominalCents: 1_000, displayedPrice: "10,00" },
  ])(
    "keeps the configured public price for $nominalCents cents",
    ({ nominalCents, displayedPrice }) => {
      const html = renderToStaticMarkup(
        createElement(GiftCatalogView, {
          gifts: [{ ...gift, nominalCents }],
          mode: "live",
          busy: false,
          onSelect: vi.fn(),
        }),
      );

      expect(html).toContain(`R$ ${displayedPrice}`);
      expect(html).not.toMatch(/comissão|taxa/i);
    },
  );

  it("disables gift selection while busy and omits sandbox copy in live mode", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [gift],
        mode: "live",
        busy: true,
        onSelect: vi.fn(),
      }),
    );

    expect(html).toContain('disabled=""');
    expect(html).not.toContain("Ambiente de testes");
  });
});

beforeEach(() => vi.stubGlobal("__APP_ENV__", "development"));
afterEach(() => vi.unstubAllGlobals());

it("shows the price with fees from the server, without a starting-at prefix or the nominal amount", () => {
  const html = renderToStaticMarkup(
    createElement(GiftCatalogView, {
      gifts: [
        {
          ...gift,
          pricing: {
            feeAllocation: "BUYER_GROSS_UP",
            available: true,
            startingAtCents: 12800,
          },
        },
      ],
      mode: "sandbox",
      busy: false,
      onSelect: vi.fn(),
    }),
  );
  expect(html).toMatch(/R\$\s*128,00/);
  expect(html).not.toContain("A partir de");
  expect(html).toContain("No Pix, com taxas incluídas");
  expect(html).not.toContain("123,45");
  expect(html).not.toContain("Preço indisponível");
  expect(html).not.toContain('disabled=""');
});

it("shows demonstration prices and images without promising payment or offering checkout", () => {
  const html = renderToStaticMarkup(
    createElement(GiftCatalogView, {
      gifts: [
        {
          ...gift,
          pricing: { feeAllocation: "BUYER_GROSS_UP", available: false },
        },
      ],
      mode: "demonstration",
      busy: false,
      recoveryOnly: true,
      onSelect: vi.fn(),
    }),
  );
  expect(html).toContain("123,45");
  expect(html).toContain(gift.image?.url);
  expect(html).toContain("Demonstração");
  expect(html).toContain("Contribuições indisponíveis");
  expect(html).not.toContain("Escolher presente");
  expect(html).not.toContain("Pix ou cartão");
});

describe("gift image alt text", () => {
  const withAlt = (id: string, alt: string): PublicGiftItem => ({
    ...gift,
    id,
    image: { url: `https://images.example.test/${id}.jpg`, alt },
  });
  const alts = (html: string) =>
    [...html.matchAll(/<img[^>]*alt="([^"]*)"/g)].map((match) => match[1]);

  it("keeps a written description and falls back to the list position", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [
          withAlt("a", "Mesa posta"),
          withAlt("b", ""),
          withAlt("c", "   "),
        ],
        mode: "live",
        busy: false,
        onSelect: vi.fn(),
      }),
    );
    expect(alts(html)).toEqual([
      "Mesa posta",
      "Imagem do presente 2 na lista",
      "Imagem do presente 3 na lista",
    ]);
  });

  it("counts positions across catalog pages", () => {
    const html = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [withAlt("a", ""), withAlt("b", "")],
        mode: "live",
        busy: false,
        onSelect: vi.fn(),
        paging: {
          page: 2,
          total: 22,
          totalPages: 2,
          loading: false,
          error: false,
          onPage: vi.fn(),
        },
      }),
    );
    expect(alts(html)).toEqual([
      "Imagem do presente 21 na lista",
      "Imagem do presente 22 na lista",
    ]);
  });
});

const pagingBase = {
  page: 2,
  total: 100,
  totalPages: 5,
  loading: false,
  error: false,
  onPage: vi.fn(),
  query: "",
  onSearch: vi.fn(),
};
const gifts = [gift, { ...gift, id: "gift-2", title: "Passeio de barco" }];

describe("gift catalog between pages", () => {
  const render = (compact: boolean, paging: Partial<typeof pagingBase>) =>
    renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts,
        mode: "live",
        busy: false,
        onSelect: vi.fn(),
        compact,
        paging: { ...pagingBase, ...paging },
      }),
    );
  it.each([true, false])(
    "says it is loading in the count's own line, so the list keeps its place (compact: %s)",
    (compact) => {
      const html = render(compact, { loading: true });
      expect(html.match(/Carregando presentes/g)).toHaveLength(1);
      expect(html).toMatch(
        /<p[^>]*aria-live="polite"[^>]*>Carregando presentes/,
      );
    },
  );
  it("lets guests try a page again after a failure", () => {
    const next = render(true, { error: true }).match(
      /<button[^>]*>(?:(?!<\/button>).)*Próxima página/,
    )?.[0];
    expect(next).toBeDefined();
    expect(next).not.toContain("disabled=");
  });
});

describe("gift catalog with a single page", () => {
  const render = (compact: boolean, page: number, totalPages: number) =>
    renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts,
        mode: "live",
        busy: false,
        onSelect: vi.fn(),
        compact,
        paging: { ...pagingBase, page, total: 2, totalPages },
      }),
    );
  it.each([true, false])("shows no page controls (compact: %s)", (compact) => {
    const html = render(compact, 1, 1);
    expect(html).not.toContain("data-gift-paging-bar");
    expect(html).not.toContain("Página");
    expect(html).toContain("presentes");
  });
  it.each([true, false])(
    "shows them from two pages on (compact: %s)",
    (compact) => {
      expect(render(compact, 1, 2)).toContain("data-gift-paging-bar");
    },
  );
});

describe("gift catalog desktop layout", () => {
  const html = renderToStaticMarkup(
    createElement(GiftCatalogView, {
      gifts,
      mode: "live",
      busy: false,
      compact: false,
      onSelect: vi.fn(),
      paging: pagingBase,
    }),
  );
  it("keeps the cards and puts a live search field at the top right", () => {
    expect(html).toContain("Escolher presente");
    expect(html).toContain("data-gift-toolbar");
    expect(html).toMatch(/data-gift-toolbar[\s\S]*type="search"/);
    expect(html).toContain('aria-label="Buscar presentes"');
    expect(html.indexOf('type="search"')).toBeLessThan(
      html.indexOf("<article"),
    );
    expect(html).not.toContain("<dialog");
    expect(html).not.toContain("Apagar busca");
  });
  it("shows the status line and a fixed numbered navigation", () => {
    expect(html).toContain("Página 2 de 5 · 100 presentes");
    expect(html).toContain("data-gift-paging-bar");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("Página anterior");
    expect(html).toContain("Próxima página");
    expect(html.indexOf("<article")).toBeLessThan(
      html.indexOf("data-gift-paging-bar"),
    );
  });
  it("offers no search without a search handler", () => {
    const withoutSearch = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts,
        mode: "live",
        busy: false,
        compact: false,
        onSelect: vi.fn(),
        paging: { ...pagingBase, onSearch: undefined },
      }),
    );
    expect(withoutSearch).not.toContain('type="search"');
  });
  it("fills the field with the active search and offers an X to erase it", () => {
    const searched = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts,
        mode: "live",
        busy: false,
        compact: false,
        onSelect: vi.fn(),
        paging: {
          ...pagingBase,
          page: 1,
          total: 2,
          totalPages: 1,
          query: "jantar",
        },
      }),
    );
    expect(searched).toContain('value="jantar"');
    expect(searched).toContain('aria-label="Apagar busca"');
  });
  it("says when a search finds nothing and offers to clear it", () => {
    const none = renderToStaticMarkup(
      createElement(GiftCatalogView, {
        gifts: [],
        mode: "live",
        busy: false,
        compact: false,
        onSelect: vi.fn(),
        paging: {
          ...pagingBase,
          page: 1,
          total: 0,
          totalPages: 1,
          query: "xyz",
        },
      }),
    );
    expect(none).toContain("Nenhum presente encontrado");
    expect(none).toContain("Limpar busca");
  });
});

describe("gift catalog compact layout", () => {
  const html = renderToStaticMarkup(
    createElement(GiftCatalogView, {
      gifts,
      mode: "live",
      busy: false,
      compact: true,
      onSelect: vi.fn(),
      paging: pagingBase,
    }),
  );
  it("lists each gift as a short row that opens its details", () => {
    expect(html.match(/data-gift-row/g)).toHaveLength(2);
    expect(html).toContain("Jantar especial");
    expect(html).toContain("Passeio de barco");
    expect(html).not.toContain("<article");
    expect(html).not.toContain("Escolher presente");
  });
  it("keeps the search field above the rows and out of the bar", () => {
    expect(html).not.toContain("data-gift-toolbar");
    expect(html.indexOf('type="search"')).toBeLessThan(
      html.indexOf("data-gift-row"),
    );
    expect(html).not.toContain("Ir para a busca");
    expect(html).not.toContain("data-search-active");
    expect(html).not.toContain("<dialog");
    expect(html).toContain("Página 2 de 5");
    expect(html).toContain("21–40 de 100");
  });
});

describe("gift catalog paging bar placement", () => {
  it.each([true, false])(
    "sticks to the viewport inside the catalog and rests after the last gift (compact: %s)",
    (compact) => {
      const html = renderToStaticMarkup(
        createElement(GiftCatalogView, {
          gifts,
          mode: "live",
          busy: false,
          compact,
          onSelect: vi.fn(),
          paging: pagingBase,
        }),
      );
      const bar = html.slice(html.indexOf("<nav"));
      expect(bar).toContain("sticky");
      expect(html).not.toContain("fixed inset-x-0");
      const listEnd = html.lastIndexOf("</ul>");
      expect(listEnd).toBeGreaterThan(-1);
      expect(listEnd).toBeLessThan(html.indexOf("data-gift-paging-bar"));
    },
  );
});
