import {
  casar,
  checkedOnLabel,
  icasei,
  listExample,
  sourceUrls,
} from "./competitors";
import { facts, plainSpaces } from "./facts";
import { guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

export const pricing: GuidePage = {
  slug: guidePaths.pricing,
  name: "Quanto custa",
  title: "Quanto custa um site de casamento em 2026? | Entrelaços",
  description: plainSpaces(
    `De ${casar.site} a ${icasei.tailorMade}: compare preços de site de casamento, taxas dos presentes e o que está incluso, com fontes oficiais e data de consulta.`,
  ),
  h1: "Quanto custa um site de casamento?",
  trail: [homeCrumb],
  lede: [
    `Um site de casamento pode custar de ${casar.site} a ${icasei.tailorMade} entre as três opções que consultamos em ${checkedOnLabel}. No gratuito, o casal monta a página. Na Entrelaços, site de casamento, a equipe monta tudo por ${facts.modelPrice}.`,
  ],
  actions: [],
  hero: { kind: "plain" },
  sections: [
    {
      title: "Preços lado a lado",
      layout: "wide",
      blocks: [
        {
          type: "table",
          table: {
            caption: "Preço e montagem do site em três empresas",
            head: ["Opção", "Preço", "Quem monta"],
            rows: [
              {
                cells: [
                  "Casar.com",
                  `${casar.site}; endereço personalizado a partir de ${casar.address}`,
                  "O casal",
                ],
              },
              {
                cells: [
                  "iCasei Basic",
                  "Grátis por 6 meses, com renovação paga",
                  "O casal",
                ],
              },
              {
                cells: [
                  "iCasei Classic",
                  `A partir de ${icasei.classic} por 3 meses`,
                  "O casal",
                ],
              },
              {
                cells: [
                  "iCasei Black",
                  `A partir de ${icasei.black} por 3 meses`,
                  "O casal, com assessoria na montagem",
                ],
              },
              {
                cells: [
                  "iCasei Tailor Made Design",
                  `${icasei.tailorMade} por 12 meses`,
                  "Layout sob medida pela empresa",
                ],
              },
              {
                ours: true,
                cells: [
                  "Entrelaços, Site Modelo",
                  `**${facts.modelPrice}, em até ${facts.siteInstallments} vezes de ${facts.installmentPrice}**`,
                  "**A equipe da Entrelaços**",
                ],
              },
              {
                ours: true,
                cells: [
                  "Entrelaços, Site Exclusivo",
                  `**Até ${facts.exclusivePrice}, combinado antes**`,
                  "**A equipe da Entrelaços**",
                ],
              },
            ],
          },
        },
        {
          type: "text",
          small: true,
          text: `Fontes: [Casar.com, preços e serviços](${sourceUrls.casarPrices}) e [iCasei, planos](${sourceUrls.icaseiPlans}), consultadas em ${checkedOnLabel}. Promoções podem mudar esses valores.`,
        },
      ],
    },
    {
      title: "O preço do site não é o único custo",
      layout: "beside",
      tone: "sand",
      blocks: [
        {
          type: "text",
          text: "Quem recebe presentes em dinheiro também precisa olhar a taxa por presente, quem paga essa taxa, o custo do saque e o prazo de liberação. Um site gratuito com taxa descontada do casal pode custar mais do que parece.",
        },
        {
          type: "text",
          text: `Uma conta simples, supondo que o casal assuma a taxa de ${listExample.rate}: em ${listExample.gifts} de presentes, seriam ${listExample.fee}. Se o convidado pagar a taxa, esse custo sai do bolso dele. Na Entrelaços, o convidado paga as taxas: em um presente de ${facts.giftShort}, são ${facts.pixFees} no Pix; no cartão, a partir de ${facts.cardOnceFees} à vista ou de ${facts.cardSplitFees} em ${facts.giftInstallments}\u00a0vezes. O casal recebe 100% do valor cadastrado e cada saque custa ${facts.withdrawalFee}. Vejam a [comparação completa](${guidePaths.comparison}).`,
        },
      ],
    },
    {
      title: `O que está incluso nos ${facts.modelPrice}`,
      layout: "beside",
      blocks: [
        {
          type: "checks",
          items: [
            "Site com fotos, cores e textos do casal",
            "Programação, mapa e orientação de traje",
            "Confirmação de presença por família",
            "Lista de presentes em dinheiro",
            "Mural de recados",
            "Painel do casal, com acesso para a assessoria",
            `Suporte em ${facts.support}`,
            `Site no ar ${facts.online}`,
          ],
        },
        {
          type: "text",
          text: "O pagamento pode ser feito no Pix, boleto ou cartão.",
        },
      ],
    },
    {
      title: "Quando o gratuito resolve",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: "Se vocês gostam de editar páginas, têm tempo para montar tudo e querem gastar o mínimo, comecem por uma ferramenta gratuita. O serviço pago faz mais sentido quando vocês querem delegar a montagem ou precisam de uma estrutura diferente.",
        },
      ],
    },
    {
      title: "O que perguntar antes de contratar",
      layout: "beside",
      tone: "sage",
      blocks: [
        {
          type: "steps",
          items: [
            "Quem monta e quem altera o site?",
            "Até quando ele fica no ar?",
            "Quem paga a taxa dos presentes, e de quanto ela é no Pix e no cartão?",
            "O saque é cobrado? Quando o dinheiro fica disponível?",
            "A confirmação de presença está incluída?",
          ],
        },
      ],
    },
  ],
  faq: [
    {
      question: "A Entrelaços cobra mensalidade?",
      answer: `Não. O Site Modelo tem valor único de ${facts.modelPrice}, que pode ser dividido em até ${facts.siteInstallments} vezes de ${facts.installmentPrice}.`,
    },
    {
      question: `O Site Exclusivo pode passar de ${facts.exclusivePrice}?`,
      answer: `Não. O valor vai até ${facts.exclusivePrice} e é combinado antes de fechar.`,
    },
    {
      question: "Existe cobrança para receber presentes?",
      answer: `O casal recebe 100% do valor cadastrado e paga ${facts.withdrawalFee} por saque. As taxas do pagamento ficam com o convidado.`,
    },
  ],
  contactLabel: "Perguntar sobre o meu casamento",
  related: [
    {
      label: "Comparação com iCasei e Casar.com",
      href: guidePaths.comparison,
    },
    {
      label: "Site de casamento personalizado",
      href: guidePaths.customizedSite,
    },
    { label: "Lista de presentes em Pix", href: guidePaths.pixGiftList },
  ],
};
