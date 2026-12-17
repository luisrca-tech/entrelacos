import { GIFT_PLATFORM_TARIFFS } from "../../../../packages/contracts/src/giftTariffs";
import timelines from "../../public/product/timelines.json";
import {
  faqPricingExampleNominalCents,
  faqPricingExamples,
  formatBrl,
} from "../faqPricingExample";
import { landingConfig } from "../landingConfig";
import {
  exclusiveDeliveryLabel,
  formatPlanPrice,
  SITE_PLANS,
  siteDeliveryLabel,
  siteOnlineLabel,
  supportLabel,
} from "../landingOffer";
import { landingTutorialClip } from "../landingTutorials";

/** Facts and copy of the home page; each component owns its composition. */
export function homeContent(
  env: Record<string, string | undefined>,
  production: boolean,
) {
  const config = landingConfig(env, production);
  return {
    config,
    film: landingTutorialClip(env, production, "landing-how-it-works"),
    feesFilm: landingTutorialClip(env, production, "payouts-fees-withdrawal"),
    privacyFilm: landingTutorialClip(env, production, "data-privacy"),
    contactLabel:
      new URL(config.contactUrl).hostname === "wa.me"
        ? "Falar no WhatsApp"
        : "Solicitar proposta",
  };
}

/** Length and moments (in seconds) of each recorded clip. */
export const clips = timelines;

const { model, exclusive } = SITE_PLANS;
export const offer = {
  modelPrice: formatPlanPrice(model.priceCents),
  siteInstallments: model.maxInstallments,
  installmentPrice: formatPlanPrice(model.priceCents / model.maxInstallments),
  /** The Exclusive plan costs up to this, agreed before closing. */
  exclusivePrice: formatPlanPrice(exclusive.upToCents),
  giftInstallments: GIFT_PLATFORM_TARIFFS.maxInstallments,
  delivery: siteDeliveryLabel,
  exclusiveDelivery: exclusiveDeliveryLabel,
  online: siteOnlineLabel,
  support: supportLabel,
  exampleGift: formatBrl(faqPricingExampleNominalCents),
  examplePix: formatBrl(faqPricingExamples[0].totalCents),
  exampleInstallments: formatBrl(faqPricingExamples[2].totalCents),
  withdrawalFee: formatBrl(GIFT_PLATFORM_TARIFFS.withdrawalFeeCents),
};

/**
 * Questions every couple hears, and where the product answers them. They are
 * illustrative, so they name a relative, never a person.
 */
export const family = {
  time: {
    ask: "Gente, que horas é o casamento mesmo?",
    who: "a tia, no grupo da família",
    answer: "Está na programação, com horário, endereço e traje.",
  },
  place: {
    ask: "Alguém manda a localização?",
    who: "o padrinho, já no carro",
    answer: "O mapa abre a rota com um toque.",
  },
  rsvp: {
    ask: "Minha filha, como é que eu confirmo?",
    who: "a avó, por áudio",
    answer:
      "Com o telefone e o PIN que vão no convite. Sem aplicativo e sem criar conta.",
  },
  count: {
    ask: "Quantos já confirmaram?",
    who: "o buffet, toda semana",
    answer:
      "O painel soma adultos e crianças e mostra quem ainda não respondeu. A lista sai em PDF para a assessoria e a recepção.",
  },
  gift: {
    ask: "Qual é o Pix de vocês?",
    who: "o primo, na véspera",
    answer: `O convidado escolhe um presente da lista e paga no Pix ou no cartão, em até ${GIFT_PLATFORM_TARIFFS.maxInstallments}x. O total aparece antes de pagar.`,
  },
  payout: {
    ask: "E o dinheiro cai inteiro?",
    who: "vocês dois, depois da festa",
    answer:
      "Cai. Num presente de R$ 150,00, R$ 150,00 são de vocês: as taxas ficam com o convidado.",
  },
} as const;

/** Who answers, who builds, and what they commit to. */
export const team = {
  intro:
    "Somos Luis Felipe e Thalyne, noivos e sócios no Entrelaços. É com nós dois que vocês falam, da primeira mensagem até depois da festa.",
  people: [
    {
      name: "Thalyne",
      role: "Atendimento",
      text: `É noiva e sabe o que passa pela cabeça de outra. Cuida da conversa, dos detalhes e das escolhas com vocês, e responde em ${offer.support}.`,
      photo: "/team/thalyne.webp",
    },
    {
      name: "Luis Felipe",
      role: "Desenvolvimento",
      text: "Desenvolvedor há mais de 4 anos. Monta o site de vocês, publica e resolve a parte técnica.",
      photo: "/team/luis-felipe.webp",
    },
  ],
  promise:
    "Só fechamos o que conseguimos entregar no prazo. Se a agenda estiver cheia, avisamos no WhatsApp antes de vocês contratarem.",
};

export const included = [
  "Site completo, com as fotos, as cores e os textos de vocês",
  "Programação, mapa e traje",
  "Confirmação de presença por família",
  "Lista de presentes em dinheiro",
  "Mural de recados",
  "Painel do casal, com acesso para a assessoria",
  `Suporte da equipe do Entrelaços em ${offer.support}`,
];

export const steps: [title: string, text: string][] = [
  [
    "Conversa",
    "Vocês nos chamam no WhatsApp, contam a data e o estilo que imaginam, e fechamos o plano.",
  ],
  [
    "Material",
    "Mandem as fotos e as informações do evento. Se ainda não tiverem tudo, pensamos juntos.",
  ],
  [
    "Montagem e aprovação",
    `O site fica pronto em ${offer.delivery}, contados do dia em que recebemos todo o material. Vocês aprovam antes de publicar.`,
  ],
  [
    "Publicação e suporte",
    `Publicamos, entregamos o painel e seguimos no WhatsApp com vocês. O site fica no ar ${offer.online}, ou por mais tempo, se combinarmos antes.`,
  ],
];

export const questions: {
  question: string;
  answer: string;
  film?: "fees" | "privacy";
}[] = [
  {
    question: `O que entra nos ${offer.modelPrice}?`,
    answer: `O site inteiro: programação, mapa, confirmação de presença, lista de presentes, mural e o painel do casal. São ${offer.modelPrice} no total, no Pix, no boleto ou no cartão em até ${offer.siteInstallments}x. Quem quer seções feitas sob medida tem o Site Exclusivo, até ${offer.exclusivePrice}.`,
  },
  {
    question: "Por que pagar, se existe site de casamento grátis?",
    answer:
      "Porque no grátis vocês escolhem, escrevem e montam tudo. Aqui vocês mandam as fotos e as informações, e nós montamos, publicamos e seguimos no suporte enquanto o site estiver no ar.",
  },
  {
    question: "E se a gente precisar de ajuda?",
    answer: `A equipe do Entrelaços responde no WhatsApp em ${offer.support}, do primeiro contato até o site sair do ar.`,
  },
  {
    question: "Quem paga as taxas dos presentes?",
    answer: `O convidado, e ele vê o total antes de pagar. Num presente de ${offer.exampleGift}, ele paga ${offer.examplePix} no Pix, ou ${offer.exampleInstallments} em ${offer.giftInstallments}x no cartão, e ${offer.exampleGift} entram no saldo de vocês. A única tarifa do casal é a de saque: ${offer.withdrawalFee} por saque.`,
    film: "fees",
  },
  {
    question: "Quando o dinheiro fica disponível?",
    answer:
      "No Pix, assim que o pagamento é confirmado. No cartão, em até 2 dias úteis, mesmo que o convidado parcele. A Pagar.me, uma empresa Stone, processa os pagamentos.",
  },
  {
    question: "Minha avó vai conseguir usar?",
    answer:
      "O site abre no navegador do celular, sem instalar nada e sem criar conta. As informações ficam abertas para todos. Só para confirmar presença a família digita o telefone e o PIN que vai no convite.",
  },
  {
    question: "O site pode ficar mais tempo no ar?",
    answer: `Pode. Ele fica no ar ${offer.online}. Se vocês quiserem manter, ou se ainda houver alguma pendência, é só combinar antes: ele continua no ar e nada é apagado.`,
  },
  {
    question: "Como guardamos as fotos e os recados depois?",
    answer:
      "Antes de o site sair do ar, falamos com vocês. A lista de convidados e as confirmações podem ser baixadas pelo painel, e combinamos como entregar as fotos e os recados.",
  },
  {
    question: "O que acontece com os nossos dados?",
    answer:
      "Servem só para o site e o painel funcionarem, e não vendemos dados. Os detalhes estão na política de privacidade, no rodapé.",
    film: "privacy",
  },
];
