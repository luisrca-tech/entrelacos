import { realCouples, wedding } from "../home/realCouples";
import type { landingConfig } from "../landingConfig";
import { facts, plainSpaces } from "./facts";
import { examplesCrumb, externalAction, guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

type Config = ReturnType<typeof landingConfig>;
const [couple] = realCouples;
const trail = [homeCrumb, examplesCrumb];
const modelPriceAnswer = {
  question: "Quanto custa?",
  answer: `${facts.modelPrice}, com tudo incluso, em até ${facts.siteInstallments} vezes de ${facts.installmentPrice}.`,
};

export const lettersModel = (config: Config, now: Date): GuidePage => {
  const { day, isOver } = wedding(couple, now);
  return {
    slug: guidePaths.lettersModel,
    name: "Cartas do Nosso Sim",
    title: "Cartas do Nosso Sim: site de casamento em carta | Entrelaços",
    description: plainSpaces(
      `Modelo de site de casamento romântico que abre com a carta do casal. Fotos, programação, locais, presença e presentes por ${facts.modelPrice}.`,
    ),
    h1: "Cartas do Nosso Sim, um site de casamento em forma de carta",
    trail,
    lede: [
      "O convidado abre o site e encontra uma carta escrita pelo casal. As fotografias aparecem entre os textos, em tons de vinho sobre papel claro. É o modelo para quem quer contar a história com as próprias palavras.",
    ],
    notice: "Na demonstração, Marina e Caio são um casal fictício.",
    actions: externalAction("Abrir a demonstração", config.lettersUrl),
    hero: {
      kind: "tour",
      clip: "page-letters",
      label: "O site Cartas do Nosso Sim no celular: da capa ao rodapé",
      tone: "letters",
    },
    sections: [
      {
        title: "O que o convidado encontra",
        layout: "wide",
        blocks: [
          {
            type: "list",
            items: [
              "**A carta**, com a história e as fotos do casal",
              "**Programação** do dia",
              "**Locais** da cerimônia e da recepção, com endereço e caminho",
              "**Confirmar presença**, por família",
              "**Presentes** em dinheiro, com itens simbólicos",
              "**Mural** de recados",
            ],
          },
        ],
      },
      {
        title: "O mesmo modelo com um casal real",
        layout: "wide",
        tone: "sage",
        blocks: [
          {
            type: "text",
            text: `Luis Gustavo e Isabelly ${isOver ? "usaram" : "usam"} o Cartas do Nosso Sim no casamento deles, ${isOver ? "celebrado" : "marcado para"} ${isOver ? "em " : ""}${day}, em ${couple.city}. As fotos, a carta e o verde são deles. O exemplo mostra que o vinho da demonstração é só um ponto de partida.`,
          },
          {
            type: "couple",
            actions: externalAction("Abrir o site do casal", couple.url),
          },
        ],
      },
      {
        title: "Como começar a carta",
        layout: "beside",
        blocks: [
          {
            type: "text",
            text: "Não precisa ser longa. Respondam a três perguntas, com detalhes que só vocês contariam:",
          },
          {
            type: "steps",
            items: [
              "Onde vocês estavam quando perceberam que era sério?",
              "O que mudou na rotina desde então?",
              "O que vocês querem dizer a quem vai estar na festa?",
            ],
          },
        ],
      },
      {
        title: "Separem este material",
        layout: "beside",
        tone: "sand",
        blocks: [
          {
            type: "text",
            text: `Fotos em boa qualidade, a carta ou um rascunho dela, horários, endereços, orientação de traje e lista de famílias convidadas. O prazo de ${facts.delivery} começa quando recebemos tudo.`,
          },
        ],
      },
    ],
    faq: [
      {
        question:
          "Este modelo serve para cerimônia e festa em lugares diferentes?",
        answer:
          "Sim. A seção de locais apresenta a cerimônia e a recepção separadamente.",
      },
      {
        question: "O casal da demonstração é real?",
        answer:
          "Não. Marina e Caio são fictícios. O casal real que usa este modelo é Luis Gustavo e Isabelly.",
      },
      modelPriceAnswer,
    ],
    contactLabel: "Quero este modelo",
    related: [
      { label: "Todos os exemplos", href: guidePaths.examples },
      { label: "Cinema Botânico", href: guidePaths.botanicalModel },
      { label: "Lista de presentes em Pix", href: guidePaths.pixGiftList },
    ],
  };
};

export const botanicalModel = (config: Config): GuidePage => ({
  slug: guidePaths.botanicalModel,
  name: "Cinema Botânico",
  title: "Cinema Botânico: site de casamento com vídeo | Entrelaços",
  description: plainSpaces(
    `Modelo de site de casamento com vídeo de abertura e galeria de fotos em verde oliva. Presença e presentes inclusos, por ${facts.modelPrice}.`,
  ),
  h1: "Cinema Botânico, um site de casamento com vídeo e galeria",
  trail,
  lede: [
    "Este modelo abre com um vídeo e continua com uma galeria em que cada foto pode ser ampliada. O verde oliva combina com casamento no campo, em chácara ou com muita folhagem na decoração, e a cor pode mudar.",
  ],
  notice: "Na demonstração, Marina e Caio são um casal fictício.",
  actions: externalAction("Abrir a demonstração", config.botanicalUrl),
  hero: {
    kind: "tour",
    clip: "page-botanical",
    label: "O site Cinema Botânico no celular: da capa ao rodapé",
    tone: "botanical",
  },
  sections: [
    {
      title: "O que aparece no site",
      layout: "beside",
      blocks: [
        {
          type: "list",
          items: [
            "**Vídeo de abertura**",
            "**Galeria** com fotos que se expandem",
            "**História do casal**, contada em três momentos",
            "**Programação** da festa",
            "**Traje**, com orientação para madrinhas e padrinhos",
            "**Local**, com mapa",
            "**Confirmação de presença, presentes e mural**",
          ],
        },
      ],
    },
    {
      title: "Que vídeo e fotos usar",
      layout: "beside",
      tone: "sage",
      blocks: [
        {
          type: "text",
          text: "Um trecho curto do ensaio funciona bem: vocês andando, rindo ou se olhando, sem depender de som para fazer sentido. Para a galeria, alternem retratos, fotos abertas e detalhes. Se usarem imagens de um profissional, confirmem com ele a autorização para publicar.",
        },
      ],
    },
    {
      title: "Três momentos para contar a história",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: "A seção é curta de propósito. Escolham uma cena do começo, uma virada e o pedido. Duas ou três frases em cada parte já dizem bastante.",
        },
      ],
    },
    {
      title: "Este ou o Cartas do Nosso Sim?",
      layout: "beside",
      tone: "sand",
      blocks: [
        {
          type: "text",
          text: `Escolham o Cinema Botânico se as imagens contam melhor a história de vocês. Se o texto é o mais importante, vejam o [Cartas do Nosso Sim](${guidePaths.lettersModel}).`,
        },
      ],
    },
  ],
  faq: [
    {
      question: "Não temos vídeo. Podemos usar este modelo?",
      answer:
        "Contem para a gente no WhatsApp quais fotos vocês têm. Assim dizemos qual abertura funciona melhor antes de vocês fecharem.",
    },
    {
      question: "Dá para trocar o verde oliva?",
      answer: "Sim. As cores do Site Modelo são ajustadas para o casal.",
    },
    {
      question: "As pessoas da demonstração são clientes?",
      answer: "Não. A demonstração usa um casal fictício, Marina e Caio.",
    },
    modelPriceAnswer,
  ],
  contactLabel: "Quero este modelo",
  related: [
    { label: "Todos os exemplos", href: guidePaths.examples },
    { label: "Rota do Sim", href: guidePaths.routeModel },
    {
      label: "Confirmação de presença online",
      href: guidePaths.guestConfirmation,
    },
  ],
});

export const routeModel = (config: Config): GuidePage => ({
  slug: guidePaths.routeModel,
  name: "Rota do Sim",
  title: "Rota do Sim: site para destination wedding | Entrelaços",
  description: plainSpaces(
    `Site para casamento em outra cidade ou país, com roteiro de três dias, guia de viagem, transporte e agenda no fuso do convidado. Até ${facts.exclusivePrice}.`,
  ),
  h1: "Rota do Sim, um site para casamento com viagem",
  trail,
  lede: [
    "Quem viaja para um casamento precisa saber mais do que o endereço da festa. O Rota do Sim reúne chegada, hospedagem, transporte e programação de três dias em um site com cara de cartão de embarque.",
  ],
  notice:
    "A demonstração mostra um casamento em Sintra, Portugal. O casal, Marina e Caio, e o local da festa são fictícios.",
  actions: externalAction("Abrir a demonstração", config.exclusiveUrl),
  hero: {
    kind: "tour",
    clip: "page-exclusive",
    label: "O site Rota do Sim no celular: da capa ao rodapé",
    tone: "route",
  },
  sections: [
    {
      title: "O que ele resolve para o convidado",
      layout: "wide",
      blocks: [
        {
          type: "parts",
          items: [
            {
              title: "Quando chegar",
              text: "Roteiro de sexta, sábado e domingo.",
            },
            {
              title: "Que horas são lá",
              text: "Evento salvo na agenda no fuso do convidado.",
            },
            { title: "Como ir", text: "Aeroporto, trem, vans e mapa." },
            {
              title: "Onde ficar",
              text: "Regiões indicadas, com link para ver hotéis.",
            },
            {
              title: "O que levar",
              text: "Documentos e mala, em uma lista que dá para marcar.",
            },
          ],
        },
        {
          type: "text",
          text: "O site também traz confirmação de presença e presentes para a lua de mel.",
        },
      ],
    },
    {
      title: "Por que é um Site Exclusivo",
      layout: "beside",
      tone: "sand",
      blocks: [
        {
          type: "text",
          text: `O roteiro, o guia e a abertura foram criados para esse tipo de festa. No casamento de vocês, as seções podem ser outras. O valor vai até ${facts.exclusivePrice} e é combinado antes de fechar. O prazo de ${facts.deliveryDays} dias é ajustado conforme o projeto.`,
        },
      ],
    },
    {
      title: "Informações para reunir antes",
      layout: "beside",
      blocks: [
        {
          type: "steps",
          items: [
            "Dias e horários de cada encontro, não só da cerimônia",
            "Aeroporto ou rodoviária mais próxima",
            "Transporte que vocês vão oferecer, com ponto e horário",
            "Hotéis sugeridos em mais de uma faixa de preço",
            "Contato para emergências durante a viagem",
          ],
        },
        {
          type: "text",
          text: "Para documentos de entrada em outro país, coloquem o link do órgão oficial e a data em que consultaram. As regras podem mudar.",
        },
      ],
    },
  ],
  faq: [
    {
      question: "Serve para casamento em outra cidade do Brasil?",
      answer:
        "Sim. O guia pode trazer estrada, hospedagem e transporte local, sem a parte internacional.",
    },
    {
      question: "O convidado consegue guardar o evento na agenda?",
      answer: "Sim. O horário aparece no fuso dele.",
    },
    {
      question: "A Entrelaços reserva hotel ou transporte?",
      answer: "Não. O site organiza as informações que vocês fornecem.",
    },
  ],
  contactLabel: "Contar sobre a nossa viagem",
  related: [
    { label: "Todos os exemplos", href: guidePaths.examples },
    {
      label: "Diferença entre Modelo e Exclusivo",
      href: guidePaths.customizedSite,
    },
    { label: "Quanto custa", href: guidePaths.pricing },
  ],
});
