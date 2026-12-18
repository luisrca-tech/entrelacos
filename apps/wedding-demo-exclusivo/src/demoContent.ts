import type {
  ArrivalContent,
  ChecklistContent,
  CoverContent,
  DockLink,
  EssentialsContent,
  FooterContent,
  GuideCoverContent,
  GuideTeaserContent,
  OutingsContent,
  PageSeo,
  PostcardContent,
  RouteLink,
  SectionContent,
  StayContent,
  VenueContent,
  WeekendContent,
} from "@entrelacos/template-rota-do-sim/v1";

/*
 * Marina & Caio and their venue are fictional. Facts about real places were
 * checked on 2026-12-17; the sources are named on the page next to them.
 */
export const inactive = import.meta.env.PUBLIC_SITE_INACTIVE === "true";
export const access = {
  siteId: import.meta.env.PUBLIC_SITE_ID ?? "",
  apiOrigin: import.meta.env.PUBLIC_API_URL ?? "",
  panelOrigin: import.meta.env.PUBLIC_ADMIN_ORIGIN ?? "",
};
/** Without a tenant the guest features run as an in-browser preview. */
export const previewFeatures = !access.siteId;
export const landingUrl =
  import.meta.env.PUBLIC_LANDING_URL ?? "https://entrelacosbr.site/";

const siteUrl =
  import.meta.env.PUBLIC_SITE_URL ??
  "https://demo-exclusivo.entrelacosbr.site/";
export const site = { name: "Marina & Caio", href: "/" };
export const pages: RouteLink[] = [
  { label: "Convite", href: "/" },
  { label: "Guia de viagem", href: "/guia/" },
];

function seo(path: string, title: string, description: string): PageSeo {
  return {
    title,
    description,
    canonical: new URL(path, siteUrl).href,
    robots: "noindex, nofollow",
    socialImage: {
      url: new URL("/marina-caio-hero.webp", siteUrl).href,
      alt: "Marina e Caio se beijam sob uma árvore ao pôr do sol",
    },
  };
}

export const homeSeo = seo(
  "/",
  "Rota do Sim — Marina & Caio | EntreLaços",
  "Demonstração do modelo Rota do Sim, para casamentos em outra cidade ou país: roteiro do fim de semana, guia de viagem, confirmação de presença e mural.",
);
export const guideSeo = seo(
  "/guia/",
  "Guia de viagem — Marina & Caio | EntreLaços",
  "Como chegar a Sintra, onde ficar, documentos para entrar em Portugal e o que levar na mala.",
);

const sintraMap = encodeURIComponent("Sintra, Portugal");
const mapsSearch = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

export const footer: FooterContent = {
  names: "Marina & Caio",
  dateLabel: "18 de setembro de 2027",
  placeLabel: "Sintra, Portugal",
  links: [
    { label: "Fim de semana", href: "/#fim-de-semana" },
    { label: "Guia de viagem", href: "/guia/" },
    { label: "Confirmar presença", href: "/#guest-access" },
  ],
  copyright: "Demonstração: Marina & Caio e o local da festa são fictícios.",
  attribution: "Feito com Entrelaços",
};

export const homeDock: DockLink[] = [
  { label: "Convite", href: "#convite", icon: "letter" },
  { label: "Roteiro", href: "#fim-de-semana", icon: "calendar" },
  { label: "Local", href: "#local", icon: "map" },
  { label: "Guia", href: "/guia/", icon: "plane" },
  { label: "Confirmar", href: "#guest-access", icon: "check", emphasis: true },
];

export const guideDock: DockLink[] = [
  { label: "Chegada", href: "#chegada", icon: "plane" },
  { label: "Hotéis", href: "#hospedagem", icon: "bed" },
  { label: "Documentos", href: "#documentos", icon: "passport" },
  { label: "Clima", href: "#essenciais", icon: "sun" },
  { label: "Passeios", href: "#passeios", icon: "map" },
];

export const cover: CoverContent = {
  id: "inicio",
  eyebrow: "Vamos casar em Portugal",
  names: ["Marina", "Caio"],
  boardLabel: "Cartão de embarque",
  board: [
    { label: "Destino", value: "SINTRA PT" },
    { label: "Data", value: "18 SET 2027" },
    { label: "Cerimônia", value: "16H00" },
    { label: "Confirme até", value: "18 JUN" },
  ],
  date: "2027-09-18",
  timeZone: "Europe/Lisbon",
  photo: {
    src: "/marina-caio-hero.webp",
    alt: "Marina e Caio se beijam em um campo ao pôr do sol",
    width: 1536,
    height: 1024,
  },
  actions: [
    { label: "Confirmar presença", href: "#guest-access" },
    { label: "Guia de viagem", href: "/guia/" },
  ],
};

export const postcard: PostcardContent = {
  id: "convite",
  title: "Vem com a gente para Sintra?",
  paragraphs: [
    "Foi numa viagem a Portugal que decidimos casar, e é lá que vamos dizer sim, numa quinta na serra de Sintra.",
    "Sabemos que atravessar o oceano não é pouca coisa. Por isso juntamos aqui tudo o que ajuda a chegar tranquilo: o roteiro do fim de semana, onde ficar, os documentos e o que levar.",
    "Vai ser no sábado, 18 de setembro de 2027. Vem celebrar com a gente?",
  ],
  signature: "Com carinho, Marina & Caio",
  photo: {
    src: "/marina-caio-story-celebration.webp",
    alt: "Marina e Caio se abraçam ao pôr do sol",
    width: 1448,
    height: 1086,
  },
  stamp: { code: "PT", caption: "Sintra 2027" },
  postmark: { top: "SINTRA · PORTUGAL", bottom: "18 · IX · 2027" },
};

export const weekend: WeekendContent = {
  id: "fim-de-semana",
  eyebrow: "Roteiro",
  title: "Três dias, <em>um sim.</em>",
  description:
    "O casamento é no sábado. Como muita gente vem de longe, marcamos também um encontro na sexta e outro no domingo. Venham nos três dias ou só no sábado, como for melhor para vocês.",
  timeZone: "Europe/Lisbon",
  days: [
    {
      id: "friday",
      weekday: "Sexta",
      dateLabel: "17 set",
      title: "Boas-vindas",
      events: [
        {
          id: "welcome",
          time: "19:00",
          title: "Encontro de boas-vindas",
          place: "Centro histórico de Sintra",
          body: "Petiscos, vinho e reencontros para quem já chegou. Sem traje definido.",
          start: "2027-09-17T19:00",
          end: "2027-09-17T22:00",
        },
      ],
    },
    {
      id: "saturday",
      weekday: "Sábado",
      dateLabel: "18 set",
      title: "O casamento",
      events: [
        {
          id: "vans",
          time: "15:00",
          title: "Saída das vans",
          place: "Lisboa e centro de Sintra",
          body: "Ida e volta para quem preferir não dirigir. O ponto de encontro vai por mensagem uma semana antes.",
          start: "2027-09-18T15:00",
          end: "2027-09-18T15:45",
        },
        {
          id: "ceremony",
          time: "16:00",
          title: "Cerimônia",
          place: "Quinta na serra de Sintra",
          dress: "Social",
          body: "Ao ar livre, no jardim. Sapatos de salto fino afundam na grama: prefira salto largo.",
          start: "2027-09-18T16:00",
          end: "2027-09-18T17:00",
        },
        {
          id: "party",
          time: "17:30",
          title: "Coquetel, jantar e festa",
          place: "Quinta na serra de Sintra",
          body: "Pôr do sol, jantar e pista. As vans voltam à meia-noite e às 2h.",
          start: "2027-09-18T17:30",
          end: "2027-09-19T02:00",
        },
      ],
    },
    {
      id: "sunday",
      weekday: "Domingo",
      dateLabel: "19 set",
      title: "Despedida",
      events: [
        {
          id: "lunch",
          time: "12:30",
          title: "Almoço sem pressa",
          place: "Cascais",
          body: "Perto do mar, para quem ficar mais um dia antes da volta.",
          start: "2027-09-19T12:30",
          end: "2027-09-19T15:00",
        },
      ],
    },
  ],
  calendar: {
    label: "Salvar o fim de semana na agenda",
    fileName: "marina-e-caio-sintra.ics",
    calendarName: "Marina & Caio em Sintra",
    uidDomain: "demo-exclusivo.entrelacosbr.site",
    note: "Horários de Portugal. Na agenda do celular, eles aparecem no seu fuso.",
  },
};

export const venue: VenueContent = {
  id: "local",
  eyebrow: "Local",
  title: "Na serra <em>de Sintra.</em>",
  name: "Uma quinta com jardim",
  area: "Sintra · Portugal",
  body: "Cerimônia e festa no mesmo lugar, um jardim com vista para a serra. Sintra fica a cerca de 28 km do aeroporto de Lisboa.",
  note: "Casal e quinta são fictícios: nesta demonstração, o mapa mostra Sintra. No site do casal entram o endereço e o ponto exatos.",
  mapEmbedUrl: `https://maps.google.com/maps?q=${sintraMap}&output=embed`,
  mapTitle: "Mapa de Sintra, Portugal",
  directions: {
    label: "Abrir rota até Sintra",
    href: `https://www.google.com/maps/dir/?api=1&destination=${sintraMap}`,
  },
};

export const guideTeaser: GuideTeaserContent = {
  id: "guia",
  eyebrow: "Guia de viagem",
  title: "Tudo para chegar <em>tranquilo.</em>",
  description:
    "Aeroporto, trem, hotéis, documentos e o que levar, numa página só. Dá para marcar o que já está pronto.",
  link: { label: "Abrir o guia de viagem", href: "/guia/" },
  facts: [
    { label: "Aeroporto", value: "LIS · Lisboa", href: "/guia/#chegada" },
    {
      label: "Do aeroporto a Sintra",
      value: "Cerca de 28 km",
      href: "/guia/#chegada",
    },
    {
      label: "Fuso em setembro",
      value: "4 horas a mais",
      href: "/guia/#essenciais",
    },
    { label: "Documento", value: "Passaporte", href: "/guia/#documentos" },
  ],
};

export const gifts: SectionContent = {
  id: "gifts",
  eyebrow: "Presentes",
  title: "Para a nossa <em>lua de mel.</em>",
  description:
    "Vamos emendar o casamento com alguns dias por Portugal. Se quiser, presenteie com um pedaço da viagem.",
};

export const previewNotes = {
  rsvp: {
    label: "Prévia",
    body: "Use qualquer telefone e o PIN 180927. Nada é enviado: as respostas ficam só neste navegador.",
  },
  mural: {
    label: "Prévia",
    body: "Sua mensagem aparece só neste navegador.",
  },
};

export const guideCover: GuideCoverContent = {
  id: "guia-de-viagem",
  eyebrow: "Guia do convidado",
  title: "De casa até <em>Sintra.</em>",
  description:
    "O caminho do Brasil até a festa, onde ficar e o que levar. A lista de documentos fica salva neste celular.",
  route: {
    from: "BR",
    fromLabel: "BRASIL",
    to: "LIS",
    toLabel: "LISBOA",
    end: "SINTRA",
  },
  clock: {
    homeZone: "America/Sao_Paulo",
    homeLabel: "Agora em Brasília",
    destinationZone: "Europe/Lisbon",
    destinationLabel: "Agora em Sintra",
    differenceLabel: "Diferença hoje",
    referenceInstant: "2027-09-18T15:00:00Z",
  },
  index: [
    { label: "Chegada", href: "#chegada" },
    { label: "Hospedagem", href: "#hospedagem" },
    { label: "Documentos", href: "#documentos" },
    { label: "Clima e mala", href: "#essenciais" },
    { label: "Passeios", href: "#passeios" },
  ],
};

export const arrival: ArrivalContent = {
  id: "chegada",
  eyebrow: "Chegada",
  title: "Do avião <em>à serra.</em>",
  description:
    "Os voos do Brasil pousam em Lisboa. Até Sintra são cerca de 28 km: de carro, de metrô e trem, ou com as vans do casal no sábado.",
  airport: {
    code: "LIS",
    name: "Aeroporto Humberto Delgado, Lisboa",
    facts: [
      { label: "Até Sintra", value: "Cerca de 28 km" },
      { label: "Metrô no aeroporto", value: "Linha Vermelha, das 6h30 à 1h" },
      { label: "Fuso em setembro", value: "4 horas a mais que Brasília" },
    ],
  },
  options: [
    {
      id: "car",
      title: "Táxi ou carro por aplicativo",
      duration: "≈ 25 min sem trânsito",
      body: "O jeito mais simples com malas. Saia pela área de desembarque e siga as placas de táxi.",
    },
    {
      id: "train",
      title: "Metrô e trem",
      duration: "44 min de trem",
      body: "O mais econômico, com uma troca na estação Oriente.",
      steps: [
        "Linha Vermelha do metrô, do aeroporto até Oriente.",
        "Em Oriente, trem da CP para Sintra, cerca de 44 minutos.",
        "Aos sábados há trens a cada 30 minutos.",
      ],
    },
    {
      id: "vans",
      title: "Vans do casal",
      duration: "Só no sábado",
      body: "Saem de Lisboa e do centro de Sintra às 15h e voltam à meia-noite e às 2h. Avise o casal até 1º de setembro.",
    },
  ],
  note: "Fontes: Câmara Municipal de Sintra (distância), Metropolitano de Lisboa e CP – Comboios de Portugal (horários em vigor em dezembro de 2026). Horários mudam: confira perto da viagem.",
};

export const stay: StayContent = {
  id: "hospedagem",
  eyebrow: "Hospedagem",
  title: "Onde <em>ficar.</em>",
  description:
    "Três bases possíveis, cada uma com seu ritmo. Escolha a que combina com o resto da sua viagem.",
  areas: [
    {
      id: "sintra",
      name: "Sintra",
      distance: "Perto da festa",
      body: "Vila histórica na serra, com palácios e ruas de pedra. Para acordar perto da quinta; reserve cedo, porque há menos quartos.",
      search: {
        label: "Ver hotéis em Sintra",
        href: mapsSearch("hotéis em Sintra, Portugal"),
      },
    },
    {
      id: "cascais",
      name: "Cascais",
      distance: "À beira-mar",
      body: "Vila de praia com trem direto para Lisboa: 41 minutos a partir do Cais do Sodré. Boa para emendar dias de mar.",
      search: {
        label: "Ver hotéis em Cascais",
        href: mapsSearch("hotéis em Cascais, Portugal"),
      },
    },
    {
      id: "lisboa",
      name: "Lisboa",
      distance: "40 min de trem",
      body: "Mais opções de hotel e de preço, e a cidade inteira para passear. Do Rossio sai o trem direto para Sintra.",
      search: {
        label: "Ver hotéis em Lisboa",
        href: mapsSearch("hotéis em Lisboa, Portugal"),
      },
    },
  ],
  block: {
    title: "Tarifa combinada com o hotel",
    body: "Quando o casal negocia quartos com um hotel, o código e o prazo aparecem aqui. Nesta demonstração não há hotel real envolvido.",
    note: "Código de exemplo",
    code: "MARINAECAIO27",
  },
};

export const documents: ChecklistContent = {
  id: "documentos",
  eyebrow: "Documentos",
  title: "Pronto para <em>embarcar?</em>",
  description:
    "Brasileiros não precisam de visto para ficar até 90 dias no espaço Schengen. Marque o que já está pronto.",
  storageKey: "rota-do-sim-documentos",
  progressLabel: "prontos",
  items: [
    {
      id: "passport",
      label: "Passaporte válido",
      detail:
        "Emitido há menos de 10 anos e válido por pelo menos 3 meses depois da data de volta.",
      source: {
        label: "Código de Fronteiras Schengen, art. 6.º",
        href: "https://eur-lex.europa.eu/legal-content/PT/TXT/?uri=CELEX:02016R0399-20240710",
      },
    },
    {
      id: "return",
      label: "Passagem de volta",
      detail: "A polícia de fronteira pode pedir o bilhete de regresso.",
    },
    {
      id: "stay",
      label: "Comprovante de hospedagem",
      detail: "Reserva de hotel ou carta-convite de quem vai receber você.",
    },
    {
      id: "money",
      label: "Meios para a estadia",
      detail:
        "Cartão internacional ou extrato que mostre recursos para os dias da viagem.",
    },
    {
      id: "insurance",
      label: "Seguro-viagem",
      detail: "Recomendado para cobrir despesas médicas durante a viagem.",
    },
    {
      id: "etias",
      label: "ETIAS",
      detail:
        "A autorização eletrônica europeia ainda não funciona. A União Europeia vai anunciar a data com meses de antecedência: confira antes de viajar.",
      source: {
        label: "Comissão Europeia",
        href: "https://home-affairs.ec.europa.eu/policies/schengen/smart-borders/european-travel-information-authorisation-system_en",
      },
    },
  ],
  footnote:
    "Na fronteira, o sistema europeu de entrada e saída (EES) registra impressões digitais e foto: reserve alguns minutos a mais no aeroporto. Regras conferidas em dezembro de 2026; podem mudar até a viagem.",
};

export const essentials: EssentialsContent = {
  id: "essenciais",
  eyebrow: "Clima e mala",
  title: "Setembro <em>em Sintra.</em>",
  tiles: [
    {
      id: "weather",
      label: "Clima",
      value: "17 °C a 27 °C",
      detail:
        "Médias de setembro em Lisboa. Na serra de Sintra, a manhã costuma ter neblina, que abre à tarde.",
    },
    {
      id: "rain",
      label: "Chuva",
      value: "Pouca",
      detail:
        "Perto de 4 dias de chuva no mês, em média. Um guarda-chuva pequeno resolve.",
    },
    {
      id: "time",
      label: "Fuso",
      value: "4 horas a mais",
      detail:
        "Em setembro Portugal está no horário de verão. A partir de 31 de outubro, a diferença cai para 3 horas.",
    },
    {
      id: "currency",
      label: "Moeda",
      value: "Euro",
      detail:
        "Leve um cartão internacional e alguns euros em espécie para cafés e gorjetas.",
    },
    {
      id: "power",
      label: "Tomadas",
      value: "230 V",
      detail:
        "Leve um adaptador universal e confira se carregadores e secadores aceitam 230 V.",
    },
    {
      id: "emergency",
      label: "Emergência",
      value: "112",
      detail: "Número único de emergência, gratuito em toda a União Europeia.",
    },
  ],
  packing: {
    title: "Na mala",
    items: [
      "Sapato confortável: Sintra tem ladeiras e calçada de pedra",
      "Um casaco leve para a noite na serra",
      "Adaptador de tomada",
      "Roupa social para a cerimônia no jardim",
      "Óculos de sol e protetor solar",
      "Passaporte e documentos na bagagem de mão",
    ],
  },
  footnote:
    "Fontes: IPMA, normais 1991–2020 da estação Lisboa/Gago Coutinho; Parques de Sintra (neblina); Jornal Oficial da UE (horário de verão de 2027); Comissão Europeia (112).",
};

export const outings: OutingsContent = {
  id: "passeios",
  eyebrow: "Passeios",
  title: "Para esticar <em>a viagem.</em>",
  description: "Perto da festa, para quem chegar antes ou ficar depois.",
  places: [
    {
      id: "pena",
      name: "Palácio da Pena",
      area: "Sintra",
      body: "O palácio colorido no alto da serra, cercado por um parque com trilhas.",
    },
    {
      id: "regaleira",
      name: "Quinta da Regaleira",
      area: "Sintra",
      body: "Jardins, grutas e o poço iniciático, perto do centro histórico.",
    },
    {
      id: "roca",
      name: "Cabo da Roca",
      area: "Sintra",
      body: "O ponto mais ocidental da Europa continental, com falésias sobre o Atlântico.",
    },
    {
      id: "cascais",
      name: "Cascais",
      area: "Linha de Cascais",
      body: "Praias, passeio à beira-mar e trem direto para Lisboa.",
    },
    {
      id: "belem",
      name: "Belém",
      area: "Lisboa",
      body: "O Mosteiro dos Jerónimos, a Torre de Belém e os pastéis de Belém.",
    },
  ],
};
