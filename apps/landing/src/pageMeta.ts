import {
  BRAND_NAME,
  formatPlanPrice,
  SITE_PLANS,
  siteDeliveryLabel,
} from "./landingOffer";

// Search results and link previews show plain text: no non-breaking space.
const modelPrice = formatPlanPrice(SITE_PLANS.model.priceCents).replace(
  /\s/g,
  " ",
);

export const homeMeta = {
  title: `${BRAND_NAME}, site de casamento montado para vocês`,
  description: `Site de casamento com fotos, confirmação de presença e lista de presentes em Pix. A ${BRAND_NAME} monta tudo por ${modelPrice}, em ${siteDeliveryLabel}.`,
};

export const faqMeta = {
  title: `Dúvidas sobre site de casamento, presentes em Pix e taxas | ${BRAND_NAME}`,
  description: `Preço, prazo, personalização, presentes em Pix ou cartão, taxas e saques: respostas para quem quer um site de casamento feito pelo ${BRAND_NAME}.`,
};

const verificationTags = [
  {
    key: "PUBLIC_GOOGLE_SITE_VERIFICATION",
    name: "google-site-verification",
    pattern: /^[\w+/-]{20,100}={0,2}$/,
  },
  {
    key: "PUBLIC_BING_SITE_VERIFICATION",
    name: "msvalidate.01",
    pattern: /^[0-9a-f]{32}$/i,
  },
];

/** Optional ownership metas. Blank means omitted; a typo fails the build. */
export function searchVerification(env: Record<string, string | undefined>) {
  return verificationTags.flatMap(({ key, name, pattern }) => {
    const content = env[key]?.trim();
    if (!content) return [];
    if (!pattern.test(content))
      throw new Error(`${key} must be only the content value of the meta tag.`);
    return [{ name, content }];
  });
}
