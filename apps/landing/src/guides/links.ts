import type { Action } from "./types";

/** Addresses of the search pages. The slugs are public content, in Portuguese. */
export const guidePaths = {
  customizedSite: "/site-de-casamento-personalizado",
  pixGiftList: "/lista-de-presentes-em-pix",
  guestConfirmation: "/confirmacao-de-presenca-online",
  pricing: "/quanto-custa-um-site-de-casamento",
  examples: "/exemplos-de-site-de-casamento",
  comparison: "/icasei-casar-com-ou-entrelacos",
  lettersModel: "/modelos/cartas-do-nosso-sim",
  botanicalModel: "/modelos/cinema-botanico",
  routeModel: "/modelos/rota-do-sim",
} as const;

export const homeCrumb: Action = { label: "Início", href: "/" };
export const examplesCrumb: Action = {
  label: "Exemplos",
  href: guidePaths.examples,
};

/** A link to a site outside the landing, or nothing without its address. */
export const externalAction = (label: string, href: string | null): Action[] =>
  href ? [{ label, href, external: true }] : [];
