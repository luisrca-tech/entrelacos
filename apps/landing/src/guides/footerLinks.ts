import { guidePaths } from "./links";

/** The search pages in the shared footer. */
export const footerGroups = [
  {
    title: "Para decidir",
    links: [
      { label: "Site personalizado", href: guidePaths.customizedSite },
      { label: "Quanto custa", href: guidePaths.pricing },
      { label: "iCasei, Casar.com ou Entrelaços", href: guidePaths.comparison },
      { label: "Lista de presentes em Pix", href: guidePaths.pixGiftList },
      { label: "Confirmação de presença", href: guidePaths.guestConfirmation },
    ],
  },
  {
    title: "Modelos",
    links: [
      { label: "Exemplos de site", href: guidePaths.examples },
      { label: "Cartas do Nosso Sim", href: guidePaths.lettersModel },
      { label: "Cinema Botânico", href: guidePaths.botanicalModel },
      { label: "Rota do Sim", href: guidePaths.routeModel },
    ],
  },
];
