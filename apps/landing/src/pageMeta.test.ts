import { describe, expect, it } from "vitest";
import { faqMeta, homeMeta, searchVerification } from "./pageMeta";

describe("page titles and descriptions", () => {
  it("publishes the approved home copy with the current price", () => {
    expect(homeMeta).toEqual({
      title: "Entrelaços, site de casamento montado para vocês",
      description:
        "Site de casamento com fotos, confirmação de presença e lista de presentes em Pix. A Entrelaços monta tudo por R$ 300, em até 15 dias.",
    });
  });

  it("publishes the approved FAQ copy", () => {
    expect(faqMeta).toEqual({
      title:
        "Dúvidas sobre site de casamento, presentes em Pix e taxas | Entrelaços",
      description:
        "Preço, prazo, personalização, presentes em Pix ou cartão, taxas e saques: respostas para quem quer um site de casamento feito pelo Entrelaços.",
    });
  });
});

describe("search engine verification", () => {
  const google = "abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234";
  const bing = "0123456789ABCDEF0123456789ABCDEF";

  it("omits the metas while the values are empty", () => {
    expect(searchVerification({})).toEqual([]);
    expect(
      searchVerification({
        PUBLIC_GOOGLE_SITE_VERIFICATION: "",
        PUBLIC_BING_SITE_VERIFICATION: "  ",
      }),
    ).toEqual([]);
  });

  it("trims and publishes valid values", () => {
    expect(
      searchVerification({
        PUBLIC_GOOGLE_SITE_VERIFICATION: ` ${google}\n`,
        PUBLIC_BING_SITE_VERIFICATION: bing,
      }),
    ).toEqual([
      { name: "google-site-verification", content: google },
      { name: "msvalidate.01", content: bing },
    ]);
  });

  it.each([
    ["PUBLIC_GOOGLE_SITE_VERIFICATION", `<meta content="${google}" />`],
    ["PUBLIC_GOOGLE_SITE_VERIFICATION", `google-site-verification=${google}`],
    ["PUBLIC_GOOGLE_SITE_VERIFICATION", "google0123456789abcdef.html"],
    ["PUBLIC_BING_SITE_VERIFICATION", "0123456789ABCDEF"],
    ["PUBLIC_BING_SITE_VERIFICATION", google],
  ])("fails the build on a malformed %s", (key, value) => {
    expect(() => searchVerification({ [key]: value })).toThrow(key);
  });
});
