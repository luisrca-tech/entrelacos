import { facts, plainSpaces } from "./facts";
import { guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

export const pixGiftList: GuidePage = {
  slug: guidePaths.pixGiftList,
  name: "Lista de presentes em Pix",
  title: "Lista de presentes de casamento em Pix | Entrelaços",
  description: plainSpaces(
    `O convidado escolhe um presente simbólico e paga no Pix ou cartão. O casal recebe 100% do valor cadastrado. Veja as taxas com exemplo de ${facts.giftShort}.`,
  ),
  h1: "Lista de presentes de casamento em Pix",
  trail: [homeCrumb],
  lede: [
    "No site de casamento da Entrelaços, o convidado escolhe um item simbólico, como um jantar da lua de mel, e contribui em dinheiro no Pix ou no cartão. Nenhum produto é enviado. O casal recebe 100% do valor cadastrado para o presente, e o convidado vê o total com as taxas antes de pagar.",
  ],
  notice: "Na tela, Marina e Caio são um casal fictício.",
  actions: [],
  hero: {
    kind: "picture",
    pictures: [
      {
        src: "/product/still-gift-list.webp",
        alt: "Lista de presentes no celular, na demonstração com o casal fictício Marina e Caio",
        width: 540,
        height: 1168,
      },
    ],
  },
  sections: [
    {
      title: `Quanto o convidado paga em um presente de ${facts.giftShort}`,
      layout: "wide",
      tone: "sand",
      blocks: [
        {
          type: "table",
          table: {
            caption: `Total do convidado e valor do casal em um presente de ${facts.giftShort}`,
            head: [
              "Forma de pagamento",
              "Total do convidado",
              "O casal recebe",
            ],
            rows: [
              { cells: ["Pix", `**${facts.pixTotal}**`, facts.exampleGift] },
              {
                cells: [
                  "Cartão à vista",
                  `A partir de **${facts.cardOnceTotal}**`,
                  facts.exampleGift,
                ],
              },
              {
                cells: [
                  `Cartão em ${facts.giftInstallments} vezes`,
                  `A partir de **${facts.cardSplitTotal}** (${facts.cardSplitParts})`,
                  facts.exampleGift,
                ],
              },
            ],
          },
        },
        {
          type: "text",
          text: `O valor a mais cobre as taxas do pagamento e o serviço da Entrelaços, de ${facts.serviceFee}. No cartão, são os valores mínimos: conforme a data da compra, o total sobe um pouco, e a diferença cresce com o valor do presente. Cada saque para a conta do casal custa ${facts.withdrawalFee}. Por isso, compensa juntar vários presentes antes de sacar. Valores consultados em ${facts.feesCheckedOn}.`,
        },
      ],
    },
    {
      title: "Quando o dinheiro fica disponível",
      layout: "beside",
      blocks: [
        {
          type: "parts",
          items: [
            { title: "Pix", text: "Assim que o pagamento é confirmado." },
            {
              title: "Cartão",
              text: `Em ${facts.cardRelease}, com o valor inteiro, mesmo quando o convidado parcela.`,
            },
          ],
        },
        {
          type: "text",
          text: "O dinheiro vai para uma pessoa do casal, com CPF e conta bancária no mesmo CPF. Os pagamentos são processados pela Pagar.me, empresa do grupo Stone, e os dados do cartão vão direto do navegador do convidado para ela.",
        },
      ],
    },
    {
      title: "Site com lista ou chave Pix no convite?",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: "Passar a chave Pix no convite não exige site nenhum e pode ser suficiente para uma lista pequena. A lista no site ajuda quando vocês querem:",
        },
        {
          type: "list",
          items: [
            "sugerir valores e contar para que é cada presente;",
            `aceitar cartão, inclusive parcelado, com parcela mínima de ${facts.minimumInstallment};`,
            "deixar presentes, recado e confirmação de presença no mesmo endereço.",
          ],
        },
      ],
    },
    {
      title: "Como montar uma lista que todos consigam usar",
      layout: "beside",
      tone: "sage",
      blocks: [
        {
          type: "text",
          text: `Misturem valores. As contribuições começam em ${facts.minimumGift}, e o mesmo presente pode receber mais de uma. Prefiram nomes que contem algo de vocês: “café da manhã no primeiro dia de viagem” diz mais do que “cota 1”.`,
        },
        {
          type: "message",
          title: "Um texto que vocês podem adaptar",
          text: "A presença de vocês é o que mais importa. Para quem quiser nos presentear, montamos uma lista simbólica. O valor chega em dinheiro e vai nos ajudar a começar a vida a dois.",
        },
      ],
    },
  ],
  faq: [
    {
      question: "O convidado precisa criar conta?",
      answer:
        "Não. Ele escolhe o presente e preenche somente os dados pedidos no pagamento.",
    },
    {
      question: "Quem paga a taxa?",
      answer: `O convidado, e o total aparece antes da confirmação. O casal paga somente ${facts.withdrawalFee} em cada saque.`,
    },
    {
      question: "Os itens da lista são entregues em casa?",
      answer: "Não. São símbolos da contribuição em dinheiro.",
    },
    {
      question: "Duas pessoas podem escolher o mesmo presente?",
      answer: "Sim. O mesmo item pode receber várias contribuições.",
    },
    {
      question: "A conta pode ser de outra pessoa?",
      answer:
        "Não. O titular é uma das pessoas do casal, e a conta precisa estar no mesmo CPF.",
    },
  ],
  contactLabel: "Quero minha lista no site",
  related: [
    {
      label: "Comparar taxas com iCasei e Casar.com",
      href: guidePaths.comparison,
    },
    { label: "Quanto custa um site de casamento", href: guidePaths.pricing },
    { label: "Ver a lista dentro dos modelos", href: guidePaths.examples },
    { label: "Dúvidas sobre pagamentos", href: "/duvidas" },
  ],
};
