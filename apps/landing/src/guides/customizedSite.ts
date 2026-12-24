import { facts, plainSpaces } from "./facts";
import { guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

export const customizedSite: GuidePage = {
  slug: guidePaths.customizedSite,
  name: "Site personalizado",
  title: "Site de casamento personalizado e montado | Entrelaços",
  description: plainSpaces(
    `Site de casamento personalizado com as fotos, as cores e os textos do casal. A Entrelaços monta tudo por ${facts.modelPrice} e entrega em ${facts.delivery}.`,
  ),
  h1: "Site de casamento personalizado, montado para vocês",
  trail: [homeCrumb],
  lede: [
    `A Entrelaços, site de casamento, monta a página do casal do começo ao fim. Vocês enviam as fotos, os textos e os dados da festa. Nós montamos, mostramos para aprovação e publicamos. O Site Modelo custa ${facts.modelPrice}, com tudo incluso, em até ${facts.siteInstallments} parcelas de ${facts.installmentPrice}.`,
  ],
  actions: [{ label: "Ver os modelos", href: guidePaths.examples }],
  notice: "Nas telas, Marina e Caio são um casal fictício.",
  hero: {
    kind: "picture",
    pictures: [
      {
        src: "/product/page-letters.jpg",
        alt: "Modelo Cartas do Nosso Sim no celular, em tons de vinho, com o casal fictício Marina e Caio",
        width: 540,
        height: 1168,
      },
      {
        src: "/product/page-botanical.jpg",
        alt: "Modelo Cinema Botânico no celular, com imagem de abertura no campo e o casal fictício Marina e Caio",
        width: 540,
        height: 1168,
      },
    ],
  },
  sections: [
    {
      title: "O que muda de um casal para outro",
      layout: "wide",
      blocks: [
        {
          type: "parts",
          items: [
            {
              title: "Site Modelo",
              text: "Vocês escolhem um visual pronto e nós trocamos as fotos, as cores e os textos. A estrutura das seções continua a do modelo escolhido.",
            },
            {
              title: "Site Exclusivo",
              text: `A estrutura também muda. Um casamento em outro país, por exemplo, pode precisar de roteiro de três dias, guia de viagem e horários no fuso do convidado, como no modelo [Rota do Sim](${guidePaths.routeModel}). O valor vai até ${facts.exclusivePrice} e é combinado antes de fechar.`,
            },
          ],
        },
        {
          type: "table",
          table: {
            caption: "O que entra no Site Modelo e no Site Exclusivo",
            compact: true,
            head: ["O que entra", "Site Modelo", "Site Exclusivo"],
            rows: [
              { cells: ["Fotos, cores e textos do casal", "Sim", "Sim"] },
              { cells: ["Programação, mapa e traje", "Sim", "Sim"] },
              { cells: ["Confirmação de presença por família", "Sim", "Sim"] },
              { cells: ["Lista de presentes em dinheiro", "Sim", "Sim"] },
              { cells: ["Mural de recados e painel do casal", "Sim", "Sim"] },
              {
                cells: [
                  "Seções criadas para o casamento de vocês",
                  "Não",
                  "Sim",
                ],
              },
              {
                cells: [
                  "Valor",
                  `**${facts.modelPrice}**`,
                  `**até ${facts.exclusivePrice}**`,
                ],
              },
              {
                cells: [
                  "Prazo depois de recebermos todo o material",
                  facts.delivery,
                  `${facts.deliveryDays} dias, ajustável conforme o projeto`,
                ],
              },
            ],
          },
        },
      ],
    },
    {
      title: "Como o site fica pronto",
      layout: "beside",
      tone: "sand",
      blocks: [
        {
          type: "steps",
          items: [
            "**Conversa.** Vocês contam a data, o local e o estilo da festa pelo WhatsApp.",
            "**Material.** Vocês enviam fotos, textos, programação e lista de famílias convidadas.",
            "**Montagem e aprovação.** Montamos o site e vocês conferem antes de ele ir ao ar.",
            `**Publicação e suporte.** Publicamos e respondemos em ${facts.support}.`,
          ],
        },
      ],
    },
    {
      title: "Quando vale pagar por um site de casamento",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: `Existem boas ferramentas gratuitas, e elas atendem bem quem gosta de montar a própria página. A Entrelaços faz sentido para quem prefere entregar o material e receber o site pronto. Se vocês estão em dúvida, vejam a [comparação com iCasei e Casar.com](${guidePaths.comparison}), com taxas e fontes.`,
        },
      ],
    },
  ],
  faq: [
    {
      question: "Precisamos entender de tecnologia?",
      answer:
        "Não. A equipe monta e publica o site. Vocês acompanham confirmações e presentes por um painel.",
    },
    {
      question: "Dá para mudar um texto depois de publicado?",
      answer:
        "Sim. Falem com a equipe pelo WhatsApp e combinamos o ajuste conforme o que foi contratado. Convidados, mensagens e presentes vocês atualizam pelo painel.",
    },
    {
      question: "Por quanto tempo o site fica no ar?",
      answer: `${facts.online.replace(/^a/, "A")}, ou por mais tempo, se combinarmos antes.`,
    },
    {
      question: "Vocês atendem fora de Goiânia?",
      answer:
        "Sim. O atendimento é feito pelo WhatsApp e o site é publicado na internet.",
    },
    {
      question: "Quanto tempo antes devemos começar?",
      answer: `O prazo é de ${facts.delivery} a partir do recebimento de todo o material. Contem também o tempo de reunir fotos e lista de convidados, e comecem antes de enviar os convites.`,
    },
  ],
  contactLabel: "Conversar no WhatsApp",
  related: [
    { label: "Quanto custa um site de casamento", href: guidePaths.pricing },
    { label: "Exemplos de site de casamento", href: guidePaths.examples },
    { label: "Lista de presentes em Pix", href: guidePaths.pixGiftList },
    {
      label: "Confirmação de presença online",
      href: guidePaths.guestConfirmation,
    },
  ],
};
