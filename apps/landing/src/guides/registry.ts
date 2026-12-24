import type { landingConfig } from "../landingConfig";
import { comparison } from "./comparison";
import { customizedSite } from "./customizedSite";
import { examples } from "./examples";
import { guestConfirmation } from "./guestConfirmation";
import { botanicalModel, lettersModel, routeModel } from "./models";
import { pixGiftList } from "./pixGiftList";
import { pricing } from "./pricing";
import type { GuidePage } from "./types";

/**
 * Every search page. Adding one here publishes it: the route, the sitemap and
 * the structured data follow. Footer links live in footerLinks.ts.
 */
export const guidePages = (
  config: ReturnType<typeof landingConfig>,
  now: Date,
): GuidePage[] => [
  pricing,
  examples(config, now),
  comparison,
  pixGiftList,
  customizedSite,
  guestConfirmation,
  lettersModel(config, now),
  botanicalModel(config),
  routeModel(config),
];
