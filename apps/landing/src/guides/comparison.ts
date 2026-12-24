import { casar, checkedOnLabel, icasei, sourceUrls } from "./competitors";
import { facts } from "./facts";
import { guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

export const comparison: GuidePage = {
  slug: guidePaths.comparison,
  name: "iCasei, Casar.com ou Entrelaços",
  title: "iCasei, Casar.com ou Entrelaços? Preços e taxas | Entrelaços",
  description: `Compare iCasei, Casar.com e Entrelaços: preço do site, taxa dos presentes, saque, prazos e quem monta. Dados oficiais consultados em ${checkedOnLabel}.`,
  h1: "iCasei, Casar.com ou Entrelaços: qual combina com vocês?",
  trail: [homeCrumb],
  lede: [
    `**Resposta curta:** Casar.com e iCasei atendem melhor quem quer começar de graça e montar a própria página. A Entrelaços, site de casamento, atende melhor quem quer receber o site pronto, montado por uma equipe, por ${facts.modelPrice}.`,
  ],
  notice: `Esta comparação foi escrita pela Entrelaços, que é uma das opções. Usamos páginas oficiais, consultadas em ${checkedOnLabel}. Confiram os valores antes de contratar.`,
  actions: [],
  hero: { kind: "plain" },
  sections: [
    {
      title: "Comparação",
      layout: "wide",
      blocks: [
        {
          type: "table",
          table: {
            caption: "iCasei, Casar.com e Entrelaços, item por item",
            head: ["O que comparar", "iCasei", "Casar.com", "Entrelaços"],
            ours: 3,
            rows: [
              {
                cells: [
                  "Preço do site",
                  `Basic grátis por 6 meses; Classic a partir de ${icasei.classic} e Black a partir de ${icasei.black}, por 3 meses; Tailor Made a ${icasei.tailorMade} por 12 meses[^1]`,
                  `${casar.site}; endereço personalizado a partir de ${casar.address}[^5]`,
                  `Modelo ${facts.modelPrice}; Exclusivo até ${facts.exclusivePrice}[^7]`,
                ],
              },
              {
                cells: [
                  "Quem monta",
                  "O casal; o Black tem assessoria na montagem e o Tailor Made tem layout sob medida[^1][^2]",
                  "O casal",
                  "A equipe da Entrelaços",
                ],
              },
              {
                cells: [
                  "Tarifa do presente",
                  `De ${icasei.highestFee} a ${icasei.lowestFee}, conforme plano e faixa[^2]`,
                  `${casar.fee}[^5]`,
                  `Incluída no total do convidado: ${facts.pixFees} em um Pix de ${facts.giftShort}; no cartão, o acréscimo é maior[^7]`,
                ],
              },
              {
                cells: [
                  "Quem paga a tarifa",
                  "O casal escolhe: ele ou o convidado[^3]",
                  "O casal escolhe: ele ou o convidado[^5]",
                  "O convidado",
                ],
              },
              {
                cells: [
                  "Transferência ou saque",
                  "Resgate gratuito e ilimitado do Pix[^4]",
                  "Transferência Pix gratuita e ilimitada[^5]",
                  `${facts.withdrawalFee} por saque`,
                ],
              },
              {
                cells: [
                  "Liberação do Pix",
                  "2 dias úteis; a transferência leva até mais 2 dias úteis após o pedido[^3][^4]",
                  "2 dias úteis na descrição do serviço; 3 dias nas perguntas frequentes da mesma página[^5]",
                  "Assim que confirmado",
                ],
              },
              {
                cells: [
                  "Liberação do cartão",
                  "12 dias[^6]",
                  "Até 8 dias úteis[^5]",
                  facts.cardRelease.replace(/^a/, "A"),
                ],
              },
              {
                cells: [
                  "Parcelamento para o convidado",
                  `Até 6 vezes, com custo de ${icasei.installmentCost} ao mês[^6]`,
                  "Até 6 vezes[^5]",
                  `Até ${facts.giftInstallments} vezes; em um presente de ${facts.giftShort}, o convidado paga a partir de ${facts.cardOnceTotal} à vista ou de ${facts.cardSplitTotal} em ${facts.giftInstallments}\u00a0vezes, conforme a data, e o casal recebe ${facts.giftShort}[^7]`,
                ],
              },
              {
                cells: [
                  "Confirmação de presença",
                  "Site e aplicativo; telefone no Classic e WhatsApp no Black[^2]",
                  "Sim[^5]",
                  "Por família, com telefone e PIN",
                ],
              },
            ],
          },
        },
      ],
    },
    {
      title: `Um presente de ${facts.giftShort} no Pix`,
      layout: "wide",
      tone: "sand",
      blocks: [
        {
          type: "parts",
          items: [
            {
              title: "iCasei",
              text: `Com tarifa de ${icasei.lowestFee} paga pelo convidado, o total é **${icasei.exampleTotal}**, segundo o exemplo da empresa[^3].`,
            },
            {
              title: "Casar.com",
              text: `Se o casal assumir a tarifa de ${casar.fee}, recebe **${casar.netOfHundred}**. Esse cálculo é nosso, a partir da taxa publicada[^5].`,
            },
            {
              title: "Entrelaços",
              text: `O convidado paga **${facts.pixTotal}** e o casal recebe **${facts.giftShort}**. Depois, cada saque custa ${facts.withdrawalFee}, seja qual for o número de presentes reunidos[^7].`,
            },
          ],
        },
        {
          type: "text",
          text: "Os prazos da Entrelaços na tabela indicam quando o valor fica disponível para saque. A chegada à conta bancária ocorre depois do pedido.",
        },
        {
          type: "text",
          text: "O saque pesa mais quando vocês retiram valores pequenos várias vezes. Nesse uso, iCasei e Casar.com levam vantagem.",
        },
      ],
    },
    {
      title: "Escolham o iCasei se…",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: "Vocês querem aplicativo próprio, confirmação por vários canais e planos com recursos diferentes. Confiram o período do plano, porque os preços de entrada do Classic e do Black valem por 3 meses.",
        },
      ],
    },
    {
      title: "Escolham o Casar.com se…",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: "Vocês querem um site sem custo inicial e gostam de cuidar da montagem. A transferência gratuita também ajuda quem pretende retirar os presentes aos poucos.",
        },
      ],
    },
    {
      title: "Escolham a Entrelaços se…",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: `Vocês querem enviar fotos e textos e receber o site montado, com suporte em até ${facts.supportHours} horas todos os dias. O serviço não tem versão gratuita, e o catálogo atual é pequeno: vejam se algum [exemplo](${guidePaths.examples}) agrada antes de decidir.`,
        },
      ],
    },
  ],
  faq: [
    {
      question: "Qual é o mais barato?",
      answer:
        "Para publicar o site, o Casar.com e o iCasei Basic têm opção gratuita. Para o custo total, somem a taxa dos presentes, quem a paga e o valor dos saques.",
    },
    {
      question: "Qual libera o cartão mais rápido?",
      answer: `Pelos prazos publicados, a Entrelaços, em ${facts.cardRelease}. O iCasei informa 12 dias e o Casar.com, até 8 dias úteis.`,
    },
    {
      question: "Dá para usar a lista de uma empresa e o site de outra?",
      answer:
        "Vocês podem divulgar dois links. Só lembrem que os convidados terão de abrir dois lugares.",
    },
  ],
  sources: {
    title: `Fontes consultadas em ${checkedOnLabel}`,
    items: [
      `[iCasei: planos](${sourceUrls.icaseiPlans})`,
      `[iCasei: página de planos e tarifas](${sourceUrls.icaseiFees})`,
      `[iCasei: quem paga a tarifa](${sourceUrls.icaseiPayer})`,
      `[iCasei: prazo e resgate do Pix](${sourceUrls.icaseiPix})`,
      `[Casar.com: preços e serviços](${sourceUrls.casarPrices}) e [lista de casamento](${sourceUrls.casarList})`,
      `[iCasei: formas de pagamento](${sourceUrls.icaseiPayment})`,
      "[Entrelaços: planos](/#planos) e [dúvidas](/duvidas)",
    ],
  },
  contactLabel: "Tirar dúvidas no WhatsApp",
  related: [
    { label: "Quanto custa um site de casamento", href: guidePaths.pricing },
    { label: "Lista de presentes em Pix", href: guidePaths.pixGiftList },
    { label: "Exemplos de site de casamento", href: guidePaths.examples },
  ],
};
