import { realCouples, wedding } from "../home/realCouples";
import type { landingConfig } from "../landingConfig";
import { facts } from "./facts";
import { externalAction, guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

type Config = ReturnType<typeof landingConfig>;
const [couple] = realCouples;

export const examples = (config: Config, now: Date): GuidePage => {
  const { day, isOver } = wedding(couple, now);
  return {
    slug: guidePaths.examples,
    name: "Exemplos",
    title: "Exemplos de site de casamento para abrir | Entrelaços",
    description:
      "Veja o site de um casal real e três modelos de site de casamento: carta, cinema e viagem. Abra cada um no celular e escolha o seu estilo.",
    h1: "Exemplos de site de casamento",
    trail: [homeCrumb],
    lede: [
      "Aqui estão um site de casal real e três modelos que vocês podem abrir agora. Nos modelos, os casais e as festas são fictícios. Servem para mostrar como cada visual funciona.",
    ],
    actions: [],
    hero: { kind: "plain" },
    sections: [
      {
        title: "Casal real: Luis Gustavo e Isabelly",
        layout: "wide",
        tone: "sage",
        blocks: [
          {
            type: "text",
            text: `Eles se ${isOver ? "casaram" : "casam"} em ${day}, na ${couple.place}, em ${couple.city}. ${couple.note}`,
          },
          {
            type: "text",
            text: "Comparem este site com a demonstração do mesmo modelo: o desenho é igual, mas as fotos, a cor, a carta e as seções escolhidas mudam o resultado.",
          },
          {
            type: "couple",
            actions: externalAction(
              "Abrir o site de Luis Gustavo e Isabelly",
              couple.url,
            ),
          },
        ],
      },
      {
        title: "Modelos para escolher",
        layout: "wide",
        blocks: [
          {
            type: "models",
            items: [
              {
                title: "Cartas do Nosso Sim",
                text: "Para casais que querem começar pela própria história, em forma de carta. Fotografias e tons de vinho sobre papel claro.",
                clip: "page-letters",
                links: [
                  { label: "Conhecer o modelo", href: guidePaths.lettersModel },
                  ...externalAction("Abrir a demonstração", config.lettersUrl),
                ],
              },
              {
                title: "Cinema Botânico",
                text: "Para quem tem vídeo e muitas fotos. Abre com filme e segue com uma galeria em tons de verde oliva.",
                clip: "page-botanical",
                links: [
                  {
                    label: "Conhecer o modelo",
                    href: guidePaths.botanicalModel,
                  },
                  ...externalAction(
                    "Abrir a demonstração",
                    config.botanicalUrl,
                  ),
                ],
              },
              {
                title: "Rota do Sim",
                text: "Exemplo de Site Exclusivo para casamento com viagem. Tem cartão de embarque, roteiro de três dias e guia para os convidados.",
                clip: "page-exclusive",
                links: [
                  { label: "Conhecer o modelo", href: guidePaths.routeModel },
                  ...externalAction(
                    "Abrir a demonstração",
                    config.exclusiveUrl,
                  ),
                ],
              },
            ],
          },
        ],
      },
      {
        title: "Qual combina com vocês?",
        layout: "beside",
        tone: "sand",
        blocks: [
          {
            type: "table",
            table: {
              caption: "Modelo indicado para cada casal",
              head: ["Se vocês…", "Comecem por"],
              rows: [
                {
                  cells: [
                    "gostam de escrever e têm boas fotos",
                    `[Cartas do Nosso Sim](${guidePaths.lettersModel})`,
                  ],
                },
                {
                  cells: [
                    "têm um vídeo e querem destacar imagens",
                    `[Cinema Botânico](${guidePaths.botanicalModel})`,
                  ],
                },
                {
                  cells: [
                    "vão receber convidados em outra cidade ou país",
                    `[Rota do Sim](${guidePaths.routeModel})`,
                  ],
                },
              ],
            },
          },
        ],
      },
      {
        title: "O que observar em cada exemplo",
        layout: "beside",
        blocks: [
          {
            type: "text",
            text: "Abram pelo celular, porque é assim que muitos convidados vão receber o link. Procurem o endereço da festa, o horário e o botão de confirmar presença. Se vocês acham isso rápido, os convidados também devem achar.",
          },
        ],
      },
    ],
    faq: [
      {
        question: "Podemos mudar as cores e as fotos de um modelo?",
        answer:
          "Sim. Fotos, cores e textos são de vocês. Mudanças na estrutura entram no Site Exclusivo.",
      },
      {
        question: "Marina e Caio são clientes da Entrelaços?",
        answer:
          "Não. São um casal fictício criado para as demonstrações. O casal real desta página é Luis Gustavo e Isabelly.",
      },
      {
        question: "Quanto custa usar um desses modelos?",
        answer: `Cartas do Nosso Sim e Cinema Botânico são Site Modelo, por ${facts.modelPrice}. Rota do Sim é um exemplo de Site Exclusivo, por até ${facts.exclusivePrice}.`,
      },
    ],
    contactLabel: "Contar qual modelo gostamos",
    related: [
      {
        label: "Como funciona o site personalizado",
        href: guidePaths.customizedSite,
      },
      { label: "Quanto custa", href: guidePaths.pricing },
      {
        label: "Confirmação de presença online",
        href: guidePaths.guestConfirmation,
      },
    ],
  };
};
