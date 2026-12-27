import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GIFT_PLATFORM_TARIFFS } from "../../../../packages/contracts/src/giftTariffs";
import { faqPricingExamples, formatBrl } from "../faqPricingExample";
import { landingConfig } from "../landingConfig";
import { formatPlanPrice, SITE_PLANS } from "../landingOffer";
import { guideStructuredData } from "../structuredData";
import { facts } from "./facts";
import { plainText, segments } from "./inline";
import { guidePaths } from "./links";
import { guidePages } from "./registry";
import type { GuidePage } from "./types";

const siteUrl = "https://entrelacosbr.site/";
const landingEnv = {
  PUBLIC_SITE_URL: siteUrl,
  PUBLIC_BOTANICAL_DEMO_URL: "https://demo-botanico.entrelacosbr.site/",
  PUBLIC_LETTERS_DEMO_URL: "https://demo-cartas.entrelacosbr.site/",
  PUBLIC_EXCLUSIVE_DEMO_URL: "https://demo-exclusivo.entrelacosbr.site/",
};
const config = landingConfig(landingEnv, true);
const now = new Date("2026-12-24T12:00:00Z");
const pages = guidePages(config, now);
const page = (slug: string) =>
  pages.find((item) => item.slug === slug) as GuidePage;

/** Every string of a page, however deep, with ordinary spaces. */
const strings = (value: unknown): string[] =>
  typeof value === "string"
    ? [value.replace(/\s/g, " ")]
    : value && typeof value === "object"
      ? Object.values(value).flatMap(strings)
      : [];
const textOf = (item: unknown) => strings(item).join("\n");
const spaced = (value: string) => value.replace(/\s/g, " ");

describe("guide pages registry", () => {
  it("publishes exactly the nine approved addresses", () => {
    expect(pages.map(({ slug }) => slug).sort()).toEqual(
      [
        "/site-de-casamento-personalizado",
        "/lista-de-presentes-em-pix",
        "/confirmacao-de-presenca-online",
        "/quanto-custa-um-site-de-casamento",
        "/exemplos-de-site-de-casamento",
        "/icasei-casar-com-ou-entrelacos",
        "/modelos/cartas-do-nosso-sim",
        "/modelos/cinema-botanico",
        "/modelos/rota-do-sim",
      ].sort(),
    );
  });

  it.each(["title", "description", "h1", "name"] as const)(
    "gives every page its own %s",
    (key) => {
      const values = pages.map((item) => item[key]);
      for (const value of values) expect(value.trim()).not.toBe("");
      expect(new Set(values).size).toBe(pages.length);
    },
  );

  it("keeps titles and descriptions free of non-breaking spaces and markup", () => {
    for (const { title, description, h1 } of pages)
      for (const value of [title, description, h1])
        expect(value).not.toMatch(/\u00a0|\*\*|\]\(/);
  });
});

describe("guide links", () => {
  const home = ["OneTake", "OfferSections"]
    .map((name) =>
      readFileSync(
        new URL(`../components/home/${name}.astro`, import.meta.url),
        "utf8",
      ),
    )
    .join("\n");
  const known = new Set([
    "/",
    "/duvidas",
    "/privacidade",
    ...pages.map(({ slug }) => slug),
  ]);
  const linksOf = (item: GuidePage) => [
    ...strings(item).flatMap((text) =>
      segments(text).flatMap((part) =>
        part.kind === "link" ? [part.href] : [],
      ),
    ),
    ...item.actions.map(({ href }) => href),
    ...item.related.map(({ href }) => href),
    ...item.sections.flatMap(({ blocks }) =>
      blocks.flatMap((block) =>
        block.type === "models"
          ? block.items.flatMap(({ links }) => links.map(({ href }) => href))
          : block.type === "couple"
            ? block.actions.map(({ href }) => href)
            : [],
      ),
    ),
  ];

  it("only leads to addresses that exist, in their canonical form", () => {
    for (const item of pages) {
      const internal = linksOf(item).filter((href) => href.startsWith("/"));
      expect(internal.length, item.slug).toBeGreaterThan(1);
      for (const href of internal) {
        const [path, hash] = href.split("#");
        expect(known, `${item.slug} → ${href}`).toContain(path);
        expect(path === "/" || !path.endsWith("/")).toBe(true);
        if (path === "/" && hash) expect(home).toContain(`id="${hash}"`);
      }
    }
  });

  it("never sends a page to itself among the related ones", () => {
    for (const { slug, related } of pages) {
      expect(related.length).toBeGreaterThan(1);
      expect(related.map(({ href }) => href)).not.toContain(slug);
    }
  });

  it("reaches every page from another one", () => {
    const reached = new Set(
      pages.flatMap((item) =>
        linksOf(item).filter((href) => href !== item.slug),
      ),
    );
    for (const { slug } of pages) expect(reached).toContain(slug);
  });

  it("keeps the WhatsApp link to the shared contact button", () => {
    for (const item of pages) {
      expect(textOf(item)).not.toContain("wa.me");
      expect(item.contactLabel.trim()).not.toBe("");
    }
  });

  it("drops the exclusive demo link while it has no public address", () => {
    const hidden = guidePages({ ...config, exclusiveUrl: null }, now);
    const route = hidden.find(({ slug }) => slug === "/modelos/rota-do-sim");
    expect(route?.actions).toEqual([]);
    expect(textOf(hidden)).not.toContain("demo-exclusivo");
    expect(textOf(hidden)).not.toContain("null");
  });
});

describe("guide facts", () => {
  it("states no amount of ours as a literal", () => {
    const directory = new URL("./", import.meta.url);
    for (const file of readdirSync(directory))
      if (file.endsWith(".ts") && !file.endsWith(".test.ts"))
        expect(
          readFileSync(new URL(file, directory), "utf8").replace(/\s/g, " "),
          file,
        ).not.toMatch(/R\$ ?\d|[Aa]té 2 dias úteis/);
  });

  it("types the card deadline nowhere else on the landing", () => {
    for (const path of [
      "../home/content.ts",
      "../faqContent.ts",
      "../components/home/OneTake.astro",
    ])
      expect(
        readFileSync(new URL(path, import.meta.url), "utf8"),
        path,
      ).not.toMatch(/[Aa]té 2 dias úteis/);
  });

  it("dates our own fees apart from the sources of the competitors", () => {
    const source = readFileSync(
      new URL("./pixGiftList.ts", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain("./competitors");
    expect(textOf(page("/lista-de-presentes-em-pix"))).toContain(
      `Valores consultados em ${facts.feesCheckedOn}.`,
    );
  });

  it("derives the gift example from the checkout pricing", () => {
    const text = textOf(page("/lista-de-presentes-em-pix"));
    for (const { totalCents, recipientNetCents } of faqPricingExamples) {
      expect(text).toContain(spaced(formatBrl(totalCents)));
      expect(text).toContain(spaced(formatBrl(recipientNetCents)));
    }
    const { installmentCents } = faqPricingExamples[2];
    expect(text).toContain(
      spaced(
        `${installmentCents.length - 1} de ${formatBrl(installmentCents[0])} e 1 de ${formatBrl(installmentCents.at(-1) ?? 0)}`,
      ),
    );
    expect(text).toContain(
      spaced(formatBrl(GIFT_PLATFORM_TARIFFS.withdrawalFeeCents)),
    );
  });

  it("states our card cost beside the installment cost of iCasei", () => {
    const [, once, split] = faqPricingExamples.map(({ totalCents }) =>
      spaced(formatBrl(totalCents)),
    );
    const rows = page("/icasei-casar-com-ou-entrelacos").sections.flatMap(
      ({ blocks }) =>
        blocks.flatMap((block) =>
          block.type === "table" ? block.table.rows : [],
        ),
    );
    const ours = (label: string) =>
      spaced(rows.find(({ cells }) => cells[0] === label)?.cells[3] ?? "");
    expect(ours("Parcelamento para o convidado")).toBe(
      `Até 6 vezes; em um presente de R$ 100, o convidado paga a partir de ${once} à vista ou de ${split} em 6 vezes, conforme a data, e o casal recebe R$ 100[^7]`,
    );
    expect(ours("Tarifa do presente")).toContain(
      "no cartão, o acréscimo é maior",
    );
  });

  it("gives card prices as a minimum wherever they appear", async () => {
    const { homeContent } = await import("../home/content");
    const texts = [
      ...pages.flatMap(strings),
      ...strings(homeContent(landingEnv, true)),
    ];
    const [pix, once, split] = faqPricingExamples;
    for (const total of [once, split].map((row) =>
      spaced(formatBrl(row.totalCents)),
    )) {
      const quoted = texts.filter((text) => text.includes(total));
      expect(quoted.length, total).toBeGreaterThan(0);
      for (const text of quoted) expect(text).toMatch(/a partir de/i);
    }
    expect(textOf(page("/quanto-custa-um-site-de-casamento"))).toContain(
      `em um presente de R$ 100, são ${spaced(formatBrl(pix.combinedFeesCents))} no Pix; no cartão, a partir de ${spaced(formatBrl(once.combinedFeesCents))} à vista ou de ${spaced(formatBrl(split.combinedFeesCents))} em 6 vezes`,
    );
    expect(textOf(page("/lista-de-presentes-em-pix"))).toContain(
      "No cartão, são os valores mínimos: conforme a data da compra, o total sobe um pouco, e a diferença cresce com o valor do presente.",
    );
  });

  it("prices both plans from the offer, the exclusive one as a ceiling", () => {
    const model = spaced(formatPlanPrice(SITE_PLANS.model.priceCents));
    const exclusive = spaced(formatPlanPrice(SITE_PLANS.exclusive.upToCents));
    const text = textOf(page("/quanto-custa-um-site-de-casamento"));
    expect(text).toContain(model);
    expect(text).toMatch(new RegExp(`até ${exclusive.replace("$", "\\$")}`));
    for (const item of pages)
      expect(textOf(item)).not.toContain(`a partir de ${exclusive}`);
  });

  it("labels the demonstration couple in the visible text of every page with a demo", () => {
    for (const item of pages) {
      const shown = JSON.stringify(item);
      if (/https:\/\/demo-|\/product\/|"clip"/.test(shown))
        expect(`${item.notice} ${item.lede}`, item.slug).toMatch(/fictíci/);
    }
  });

  it("keeps sources, date and authorship of the comparison in plain sight", () => {
    const comparison = page("/icasei-casar-com-ou-entrelacos");
    expect(comparison.notice).toMatch(/escrita pela Entrelaços/);
    expect(comparison.notice).toContain("24/12/2026");
    expect(comparison.sources?.items).toHaveLength(7);
    const cited = strings(comparison).flatMap((text) =>
      segments(text).flatMap((part) =>
        part.kind === "cite" ? [part.source] : [],
      ),
    );
    expect(new Set(cited)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]));
  });

  it("shows both Pix deadlines that Casar.com publishes, with their source", () => {
    const row = strings(page("/icasei-casar-com-ou-entrelacos")).filter(
      (text) => /^2 dias úteis.*\[\^5\]$/.test(text),
    );
    expect(row).toEqual([
      "2 dias úteis na descrição do serviço; 3 dias nas perguntas frequentes da mesma página[^5]",
    ]);
  });

  it("speaks of the real wedding in the past once it is over", () => {
    const later = guidePages(config, new Date("2027-02-01T12:00:00Z"));
    const examples = (list: GuidePage[]) =>
      textOf(
        list.find(({ slug }) => slug === "/exemplos-de-site-de-casamento"),
      );
    expect(examples(pages)).toContain("se casam em 23 de janeiro de 2027");
    expect(examples(later)).toContain("se casaram em 23 de janeiro de 2027");
  });
});

describe("inline text", () => {
  it("splits links, strong text and citations", () => {
    expect(segments("a [b](/c) **d**[^2]")).toEqual([
      { kind: "text", text: "a " },
      { kind: "link", text: "b", href: "/c" },
      { kind: "text", text: " " },
      { kind: "strong", text: "d" },
      { kind: "cite", source: 2 },
    ]);
    expect(plainText("a [b](/c) **d**[^2]")).toBe("a b d");
  });
});

describe("guide structured data", () => {
  it("builds the breadcrumb and the questions from what the page shows", () => {
    for (const item of pages) {
      const graph = guideStructuredData(item, siteUrl)["@graph"];
      const crumbs = graph.find(
        (node) => node["@type"] === "BreadcrumbList",
      ) as { itemListElement: { name: string; item: string }[] };
      expect(crumbs.itemListElement.map(({ name }) => name)).toEqual([
        ...item.trail.map(({ label }) => label),
        item.name,
      ]);
      expect(crumbs.itemListElement.at(-1)?.item).toBe(
        new URL(item.slug, siteUrl).href,
      );
      const faq = graph.find((node) => node["@type"] === "FAQPage") as
        | {
            mainEntity: { name: string; acceptedAnswer: { text: string } }[];
          }
        | undefined;
      expect(faq?.mainEntity ?? []).toHaveLength(item.faq.length);
      item.faq.forEach(({ question, answer }, index) => {
        expect(faq?.mainEntity[index].name).toBe(question);
        expect(faq?.mainEntity[index].acceptedAnswer.text).toBe(
          plainText(answer),
        );
      });
      expect(JSON.stringify(graph)).not.toMatch(/rating|review|award/i);
    }
  });

  it("omits FAQPage when there are no questions", () => {
    const graph = guideStructuredData({ ...pages[0], faq: [] }, siteUrl)[
      "@graph"
    ];
    expect(graph.map((node) => node["@type"])).toEqual(["BreadcrumbList"]);
  });
});

describe("guide pictures", () => {
  const pictures = pages.flatMap(({ hero, sections }) => [
    ...(hero.kind === "picture" ? hero.pictures : []),
    ...sections.flatMap(({ picture }) => (picture ? [picture] : [])),
  ]);

  it("uses clean stills, not posters caught between two frames of a clip", () => {
    const sources = pictures.map(({ src }) => src);
    expect(sources).not.toContain("/product/page-gift.jpg");
    expect(sources).not.toContain("/product/page-rsvp.jpg");
    for (const src of sources)
      expect(
        existsSync(new URL(`../../public${src}`, import.meta.url)),
        src,
      ).toBe(true);
  });
});

describe("guide colours", () => {
  const css = ["../styles/landing.css", "../home/base.css"]
    .map((path) => readFileSync(new URL(path, import.meta.url), "utf8"))
    .join("\n");
  const token = (name: string) =>
    css.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))?.[1] as string;
  const luminance = (hex: string) =>
    [1, 3, 5]
      .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((part) =>
        part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
      )
      .reduce(
        (sum, part, index) => sum + part * [0.2126, 0.7152, 0.0722][index],
        0,
      );

  it("keeps the secondary text readable on every background", () => {
    const pink = readFileSync(
      new URL("../styles/guides.css", import.meta.url),
      "utf8",
    ).match(/data-tone="letters"\] \{\s*background: (#[0-9a-f]{6})/)?.[1];
    for (const background of [
      token("paper"),
      token("sage"),
      token("sand"),
      pink as string,
    ]) {
      const [text, back] = [token("muted"), background].map(luminance);
      expect((back + 0.05) / (text + 0.05), background).toBeGreaterThan(4.5);
    }
  });
});

describe("home and footer links to the guides", () => {
  const source = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");
  it("leads from each home topic to its page", () => {
    const home = [
      "../components/home/OneTake.astro",
      "../components/home/SiteDeck.astro",
      "../components/home/CoupleShowcase.astro",
      "../components/home/OfferSections.astro",
    ]
      .map(source)
      .join("\n");
    for (const [target, label] of [
      ["site.page", "Conhecer o modelo"],
      ["guidePaths.examples", "Ver todos os exemplos"],
      [
        "guidePaths.guestConfirmation",
        "Como funciona a confirmação de presença",
      ],
      ["guidePaths.pixGiftList", "Ver taxas e exemplo de"],
    ])
      expect(home).toMatch(new RegExp(`href=\\{${target}\\}>${label}`));
    for (const model of ["lettersModel", "botanicalModel", "routeModel"])
      expect(home).toContain(`page: guidePaths.${model}`);
  });

  it("keeps the pricing and comparison guides out of the plans, not out of the site", async () => {
    const offers = source("../components/home/OfferSections.astro");
    const { footerGroups } = await import("./footerLinks");
    const footer: string[] = footerGroups.flatMap(({ links }) =>
      links.map(({ href }) => href),
    );
    for (const guide of ["pricing", "comparison"] as const) {
      expect(offers).not.toContain(guidePaths[guide]);
      expect(offers).not.toContain(`guidePaths.${guide}`);
      expect(footer).toContain(guidePaths[guide]);
      expect(pages.map(({ slug }) => slug)).toContain(guidePaths[guide]);
    }
  });

  it("plays the real couple's site in one phone and labels the demo couple after it", () => {
    const scene = source("../components/home/OneTake.astro");
    const showcase = source("../components/home/CoupleShowcase.astro");
    expect(scene).toContain('<CoupleShowcase clip="page-real"');
    expect(scene).not.toContain("couple.screens");
    expect(showcase).toContain("<LoopVideo");
    expect(showcase).not.toMatch(/data-deck-nav|data-turn|<img/);
    expect(
      scene.indexOf("Marina & Caio são um casal fictício"),
    ).toBeGreaterThan(scene.indexOf("<CoupleShowcase"));
  });

  it("lists every page in the footer, with the new tagline", async () => {
    const { footerGroups } = await import("./footerLinks");
    const listed = footerGroups.flatMap(({ links }) =>
      links.map(({ href }) => href),
    );
    expect([...listed].sort()).toEqual(pages.map(({ slug }) => slug).sort());
    const footer = source("../components/PublicFooter.astro");
    expect(footer).toContain("footerGroups");
    expect(footer).toContain("{BRAND_NAME}, site de casamento");
    expect(footer).not.toContain("preparados para vocês");
  });
});
