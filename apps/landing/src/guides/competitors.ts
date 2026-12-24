import { formatPlanPrice } from "../landingOffer";

/**
 * What iCasei and Casar.com publish about themselves. Open every source again
 * before changing `checkedOn`: the pages print it as the consultation date.
 */
const checkedOn = "2026-12-24";
export const checkedOnLabel = checkedOn.split("-").reverse().join("/");

const percent = (basisPoints: number) =>
  `${(basisPoints / 100).toFixed(2).replace(".", ",")}%`;

const casarFeeBasisPoints = 389;
const giftsExampleCents = 1_000_000;

export const casar = {
  site: formatPlanPrice(0),
  address: formatPlanPrice(3990),
  fee: percent(casarFeeBasisPoints),
  /** What is left of a hundred reais when the couple takes the fee. */
  netOfHundred: formatPlanPrice(10_000 - casarFeeBasisPoints),
};

/** The fee on a whole list, when the couple takes it. */
export const listExample = {
  gifts: formatPlanPrice(giftsExampleCents),
  fee: formatPlanPrice((giftsExampleCents * casarFeeBasisPoints) / 10_000),
  rate: casar.fee,
};

export const icasei = {
  classic: formatPlanPrice(7990),
  black: formatPlanPrice(14990),
  tailorMade: formatPlanPrice(199990),
  highestFee: percent(389),
  lowestFee: percent(369),
  installmentCost: percent(299),
  /** Total of a hundred-real gift in iCasei's own example. */
  exampleTotal: formatPlanPrice(10384),
};

export const sourceUrls = {
  icaseiPlans: "https://suporte.icasei.com.br/hc/pt-br/articles/360020817531",
  icaseiFees: "https://www.icasei.com.br/planos",
  icaseiPayer: "https://suporte.icasei.com.br/hc/pt-br/articles/360004474992",
  icaseiPix: "https://suporte.icasei.com.br/hc/pt-br/articles/15288987867149",
  icaseiPayment:
    "https://suporte.icasei.com.br/hc/pt-br/articles/13182671228941",
  casarPrices: "https://www.casar.com/precos-e-servicos/",
  casarList: "https://www.casar.com/lista-de-casamento",
};
