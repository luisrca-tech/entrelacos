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
    url: new URL("/luis-isabelly-social-2.jpg", siteUrl).href,
    alt: "Luis Gustavo e Isabelly abraçados diante de um pôr do sol",
  },
};

export const navigation = {
  ariaLabel: "Navegação principal",
  menuLabel: "Abrir menu",
  links: [
    { label: "A carta", href: "#story" },
    { label: "Programação", href: "#schedule" },
    { label: "Local", href: "#venue" },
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
  // The couple's monogram from the printed invitation.
  monogramImage: {
    src: "/luis-isabelly-monogram.png",
    width: 289,
    height: 275,
  },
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
      src: "/luis-isabelly-hero-now.webp",
      alt: "Luis Gustavo e Isabelly abraçados diante de um pôr do sol nas montanhas",
      width: 1100,
      height: 1100,
    },
    {
      kind: "image",
      src: "/luis-isabelly-story-now.webp",
      alt: "Luis Gustavo beija o rosto de Isabelly ao entardecer",
      width: 1000,
      height: 1000,
    },
  ],
  // The Rio photos sit on the left of each slider and the sunset photos above
  // on the right. Each pair is cropped so the faces line up.
  photoComparisons: {
    cover: {
      before: {
        kind: "image",
        src: "/luis-isabelly-hero-then.webp",
        alt: "Luis Gustavo beija o rosto de Isabelly, que sorri, com o Cristo Redentor ao fundo",
        width: 1100,
        height: 1100,
      },
      beforeLabel: "Rio",
      afterLabel: "Pôr do sol",
    },
    story: {
      before: {
        kind: "image",
        src: "/luis-isabelly-story-then.webp",
        alt: "Luis Gustavo e Isabelly se beijam com o morro do Corcovado ao fundo",
        width: 1000,
        height: 1000,
      },
      beforeLabel: "Rio",
      afterLabel: "Pôr do sol",
    },
  },
  signature: `Com carinho, ${names}`,
};

export const schedule = {
  id: "schedule",
  title: "Programação",
  guidanceLabel: "Orientações práticas",
  entries: [
    {
      id: "reception",
      time: "12:00",
      title: "Recepção",
      body: "Celebração do nosso casamento civil.",
      location: venueName,
    },
  ],
  guidance: [{ id: "attire", title: "Traje", body: "Esporte fino." }],
};

// Coordinates from the couple's Google Maps pin; the street has no name in
// map data, so the address stops at the neighborhood.
const venueCoordinates = "-16.735811,-49.412010";
const venueAddress = "Residencial Maria Oliveira, Goiânia, GO, 74394-530";

export const venue = {
  id: "venue",
  title: "Recepção · 12h",
  name: venueName,
  address: venueAddress,
  mapEmbedUrl: `https://maps.google.com/maps?q=${venueCoordinates}&z=16&output=embed`,
  directions: {
    label: "Como chegar",
    href: `https://www.google.com/maps/dir/?api=1&destination=${venueCoordinates}`,
  },
  fallback: {
    label: "Abrir no mapa",
    href: "https://www.google.com/maps/search/Espa%C3%A7o%20Beija%20Flor/@-16.735811233520508,-49.412010192871094,17z",
  },
  labels: {
    mapTitle: `Mapa da ${venueName}`,
    addressLabel: "Endereço",
    copyLabel: "Copiar endereço",
    copiedLabel: "Endereço copiado",
    copyErrorLabel: "Não foi possível copiar o endereço",
  },
};
