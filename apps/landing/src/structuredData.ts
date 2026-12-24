import { plainText } from "./guides/inline";
import type { GuidePage } from "./guides/types";
import { INSTAGRAM_URL, LINKEDIN_URL, profileLink } from "./landingConfig";
import { BRAND_NAME, SITE_PLANS } from "./landingOffer";

const priceCurrency = "BRL";

/** schema.org graph of the home page; states only what the page shows. */
export function homeStructuredData(siteUrl: string) {
  const organization = { "@id": new URL("#organization", siteUrl).href };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        ...organization,
        name: BRAND_NAME,
        url: siteUrl,
        logo: new URL("/brand/entrelacos-mark.svg", siteUrl).href,
        sameAs: [INSTAGRAM_URL, LINKEDIN_URL].map(profileLink).filter(Boolean),
      },
      {
        "@type": "WebSite",
        "@id": new URL("#website", siteUrl).href,
        name: BRAND_NAME,
        url: siteUrl,
        inLanguage: "pt-BR",
        publisher: organization,
      },
      {
        "@type": "Service",
        "@id": new URL("#service", siteUrl).href,
        name: "Site de casamento",
        serviceType: "Site de casamento",
        url: siteUrl,
        provider: organization,
        areaServed: { "@type": "Country", name: "Brasil" },
        offers: [
          {
            "@type": "Offer",
            name: SITE_PLANS.model.name,
            price: SITE_PLANS.model.priceCents / 100,
            priceCurrency,
          },
          {
            "@type": "Offer",
            name: SITE_PLANS.exclusive.name,
            // A ceiling agreed beforehand, never a fixed or starting price.
            priceSpecification: {
              "@type": "PriceSpecification",
              maxPrice: SITE_PLANS.exclusive.upToCents / 100,
              priceCurrency,
            },
          },
        ],
      },
    ],
  };
}

/** Breadcrumb and questions of a search page, from the data it renders. */
export function guideStructuredData(page: GuidePage, siteUrl: string) {
  const crumbs = [...page.trail, { label: page.name, href: page.slug }];
  const breadcrumb = {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(({ label, href }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: label,
      item: new URL(href, siteUrl).href,
    })),
  };
  const questions = {
    "@type": "FAQPage",
    mainEntity: page.faq.map(({ question, answer }) => ({
      "@type": "Question",
      name: question,
      acceptedAnswer: { "@type": "Answer", text: plainText(answer) },
    })),
  };
  return {
    "@context": "https://schema.org",
    "@graph": page.faq.length > 0 ? [breadcrumb, questions] : [breadcrumb],
  };
}

/** JSON for an inline script: an escaped `<` cannot close the element. */
export const serializeJsonLd = (value: unknown) =>
  JSON.stringify(value).replace(/</g, "\\u003c");
