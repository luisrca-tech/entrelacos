import type { LetterContent } from "@entrelacos/template-cartas-do-nosso-sim/v1";

export const inactive = import.meta.env.PUBLIC_SITE_INACTIVE === "true";
export const access = {
  siteId: import.meta.env.PUBLIC_SITE_ID,
  apiOrigin: import.meta.env.PUBLIC_API_URL,
  panelOrigin: import.meta.env.PUBLIC_ADMIN_ORIGIN,
};
export const guestAccess = {
  siteId: import.meta.env.PUBLIC_SITE_ID ?? "",
  apiOrigin: import.meta.env.PUBLIC_API_URL ?? "",
};

const names = "Luis Gustavo & Isabelly";
const dateLabel = "Sábado, 23 de janeiro de 2027";
const venueName = "Chácara Espaço Beija Flor";
const siteUrl =
  import.meta.env.PUBLIC_SITE_URL ??
  "https://luis-e-isabelly.entrelacosbr.site";

export const site = { name: names, href: "/" };
export const seo = {
  title: `${names} · 23 de janeiro de 2027`,
  description:
    "Casamento de Luis Gustavo e Isabelly em 23 de janeiro de 2027. Confirme sua presença e deixe uma mensagem para o casal.",
  canonical: new URL("/", siteUrl).href,
  robots: "noindex, nofollow" as const,
  socialImage: {
    url: new URL("/luis-isabelly-social.jpg", siteUrl).href,
    alt: "Luis Gustavo e Isabelly abraçados diante de um pôr do sol",
  },
};

export const navigation = {
  ariaLabel: "Navegação principal",
  menuLabel: "Abrir menu",
  links: [
    { label: "A carta", href: "#story" },
    { label: "O dia", href: "#details" },
    { label: "Confirmar presença", href: "#guest-access" },
    { label: "Presentes", href: "#gifts" },
    { label: "Mural", href: "#mural" },
  ],
};

export const footer = {
  names,
  dateLabel: "23 de janeiro de 2027",
  links: navigation.links.filter((link) => link.href !== "#guest-access"),
  rsvp: { label: "Confirmar presença", href: "#guest-access" },
  year: "2027",
  copyright: `© ${names}`,
  attribution: "Feito com Entrelaços",
};

export const letter: LetterContent = {
  cover: { id: "hero", eyebrow: "Nosso casamento", title: names },
  monogram: "L / I",
  dateLabel,
  locationLabel: venueName,
  action: { label: "Confirmar presença", href: "#guest-access" },
  story: {
    id: "story",
    title: "Querida família, queridos amigos,",
    paragraphs: [
      "Com alegria, convidamos você para celebrar a nossa união.",
      "“Assim, eles já não são dois, mas sim uma só carne. Portanto, o que Deus uniu, ninguém separe.” (Mateus 19:6)",
      "No dia 23 de janeiro, ao meio-dia, vamos celebrar nosso casamento civil na Chácara Espaço Beija Flor. Ter você com a gente vai deixar esse dia ainda mais especial.",
    ],
  },
  photos: [
    {
      kind: "image",
      src: "/luis-isabelly-sunset-portrait.webp",
      alt: "Luis Gustavo e Isabelly sorriem abraçados diante de um pôr do sol nas montanhas",
      width: 1200,
      height: 1800,
    },
    {
      kind: "image",
      src: "/luis-isabelly-sunset-kiss.webp",
      alt: "Luis Gustavo beija o rosto de Isabelly ao entardecer",
      width: 1200,
      height: 1728,
    },
  ],
  signature: `Com carinho, ${names}`,
};

// The Letters schedule requires two or more events; this wedding has one,
// so the host renders its own details section with the template tokens.
export const details = {
  id: "details",
  title: dateLabel,
  items: [
    { id: "reception", label: "Recepção", value: "12:00", note: venueName },
    { id: "attire", label: "Traje", value: "Esporte fino" },
  ],
};
