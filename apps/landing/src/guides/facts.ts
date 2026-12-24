import { GIFT_PLATFORM_TARIFFS } from "../../../../packages/contracts/src/giftTariffs";
import { giftMinimumNominalCents } from "../../../../packages/contracts/src/internalGifts";
import {
  faqPricingExampleNominalCents,
  faqPricingExamples,
  formatBrl,
} from "../faqPricingExample";
import { offer } from "../home/content";
import {
  cardReleaseLabel,
  formatPlanPrice,
  SITE_PLANS,
  SUPPORT_HOURS,
} from "../landingOffer";

const [pix, cardOnce, cardSplit] = faqPricingExamples;
const lastInstallment = cardSplit.installmentCents.length - 1;

/** Our own numbers as the pages print them; each has a single source. */
export const facts = {
  ...offer,
  deliveryDays: SITE_PLANS.model.deliveryDays,
  supportHours: SUPPORT_HOURS,
  cardRelease: cardReleaseLabel,
  /** Day our own fees were last compared with the product. */
  feesCheckedOn: "24/12/2026",
  giftShort: formatPlanPrice(faqPricingExampleNominalCents),
  pixTotal: formatBrl(pix.totalCents),
  pixFees: formatBrl(pix.combinedFeesCents),
  /** Card amounts are the lowest of the year: write "a partir de" before them. */
  cardOnceTotal: formatBrl(cardOnce.totalCents),
  cardOnceFees: formatBrl(cardOnce.combinedFeesCents),
  cardSplitFees: formatBrl(cardSplit.combinedFeesCents),
  cardSplitTotal: formatBrl(cardSplit.totalCents),
  cardSplitParts: `${lastInstallment}\u00a0de ${formatBrl(cardSplit.installmentCents[0])} e 1\u00a0de ${formatBrl(cardSplit.installmentCents[lastInstallment])}`,
  serviceFee: `${GIFT_PLATFORM_TARIFFS.commissionBasisPoints / 100}%`,
  minimumGift: formatBrl(giftMinimumNominalCents),
  minimumInstallment: formatBrl(GIFT_PLATFORM_TARIFFS.minimumInstallmentCents),
};

/** Titles and descriptions are plain text: no non-breaking space. */
export const plainSpaces = (value: string) => value.replace(/\s/g, " ");
