import { describe, expect, it } from "vitest";
import { INSTAGRAM_URL, LINKEDIN_URL } from "./landingConfig";
import { SITE_PLANS } from "./landingOffer";
import { homeStructuredData, serializeJsonLd } from "./structuredData";

const siteUrl = "https://entrelacosbr.site/";
const graph = homeStructuredData(siteUrl)["@graph"];
const node = (type: string) =>
  graph.find((item) => item["@type"] === type) as Record<string, unknown>;

describe("home structured data", () => {
  it("identifies the organization with its public profiles", () => {
    expect(node("Organization")).toMatchObject({
      "@id": `${siteUrl}#organization`,
      name: "Entrelaços",
      url: siteUrl,
      logo: `${siteUrl}brand/entrelacos-mark.svg`,
      sameAs: [INSTAGRAM_URL, LINKEDIN_URL],
    });
  });

  it("links the site and the service to the organization", () => {
    const organization = { "@id": `${siteUrl}#organization` };
    expect(node("WebSite")).toMatchObject({
      name: "Entrelaços",
      url: siteUrl,
      inLanguage: "pt-BR",
      publisher: organization,
    });
    expect(node("Service")).toMatchObject({
      provider: organization,
      areaServed: { "@type": "Country", name: "Brasil" },
    });
  });

  it("prices the offers from the plans, with the exclusive one as a ceiling", () => {
    expect(node("Service").offers).toEqual([
      {
        "@type": "Offer",
        name: SITE_PLANS.model.name,
        price: SITE_PLANS.model.priceCents / 100,
        priceCurrency: "BRL",
      },
      {
        "@type": "Offer",
        name: SITE_PLANS.exclusive.name,
        priceSpecification: {
          "@type": "PriceSpecification",
          maxPrice: SITE_PLANS.exclusive.upToCents / 100,
          priceCurrency: "BRL",
        },
      },
    ]);
  });

  it("claims no reviews, ratings or awards", () => {
    expect(JSON.stringify(graph)).not.toMatch(/review|rating|award/i);
  });

  it("cannot close its own script element", () => {
    const value = { name: "</script><script>alert(1)</script>" };
    const serialized = serializeJsonLd(value);
    expect(serialized).not.toContain("<");
    expect(JSON.parse(serialized)).toEqual(value);
  });
});
