import { facts } from "./facts";
import { guidePaths, homeCrumb } from "./links";
import type { GuidePage } from "./types";

export const guestConfirmation: GuidePage = {
  slug: guidePaths.guestConfirmation,
  name: "Confirmação de presença",
  title: "Confirmação de presença online para casamento | Entrelaços",
  description:
    "Cada família confirma pelo celular, com telefone e PIN, sem aplicativo. O casal vê quem respondeu, soma adultos e crianças e baixa a lista em PDF.",
  h1: "Confirmação de presença online para casamento",
  trail: [homeCrumb],
  lede: [
    "No site da Entrelaços, uma pessoa responde pela família inteira. Ela entra com o telefone cadastrado e o PIN que recebeu no convite, marca quem vai e pronto. Não precisa baixar aplicativo nem criar conta.",
  ],
  notice:
    "As telas são de demonstração: Marina e Caio são um casal fictício, e os números do painel são exemplos.",
  actions: [],
  hero: { kind: "plain" },
  sections: [
    {
      title: "O que o convidado faz",
      layout: "beside",
      tone: "sage",
      picture: {
        src: "/product/still-rsvp.webp",
        alt: "Confirmação de presença no celular, com telefone e PIN preenchidos, na demonstração com o casal fictício Marina e Caio",
        width: 540,
        height: 1168,
      },
      blocks: [
        {
          type: "steps",
          items: [
            "Abre o site do casamento pelo celular.",
            "Informa o telefone e o PIN do convite.",
            "Vê os nomes da própria família e marca quem vai.",
          ],
        },
        {
          type: "text",
          text: "Como os nomes já estão cadastrados, a família responde somente pelas pessoas que vocês convidaram.",
        },
      ],
    },
    {
      title: "O que vocês acompanham",
      layout: "wide",
      picture: {
        src: "/product/panel-rsvp.jpg",
        alt: "Painel do casal com dados de exemplo: total de convidados que irão comparecer, separados em adultos e crianças",
        width: 1276,
        height: 700,
      },
      blocks: [
        {
          type: "text",
          text: "O painel mostra quem confirmou e quem ainda não respondeu. Também soma adultos e crianças, um número que o buffet costuma pedir. A lista sai em PDF, e a assessoria pode ter acesso ao painel.",
        },
      ],
    },
    {
      title: "Quando pedir a confirmação",
      layout: "beside",
      tone: "sand",
      blocks: [
        {
          type: "text",
          text: "O prazo depende do contrato com o buffet. Perguntem até que dia ele aceita mudar o número de pessoas e marquem o fim das confirmações alguns dias antes. Essa folga serve para falar com quem não respondeu.",
        },
        {
          type: "message",
          title: "Mensagem para enviar com o convite",
          text: "Oi, [nome]! Nosso site de casamento está no ar: [link]. Para confirmar a presença da família, usem este telefone e o PIN [número]. Conseguem responder até [data]?",
        },
        {
          type: "message",
          title: "Mensagem para quem ainda não respondeu",
          text: "Oi, [nome]! Estamos fechando o número de convidados com o buffet. Vocês conseguem confirmar pelo site até [data]? O link é [link] e o PIN da família é [número].",
        },
      ],
    },
    {
      title: "Site, formulário ou WhatsApp?",
      layout: "beside",
      blocks: [
        {
          type: "text",
          text: "Para poucos convidados, uma conversa no WhatsApp resolve. Um formulário gratuito junta as respostas, mas em geral não sabe quem foi convidado e aceita respostas repetidas, a menos que vocês configurem isso. A confirmação por família ajuda quando a lista é maior e vocês precisam saber quem falta.",
        },
      ],
    },
  ],
  faq: [
    {
      question: "E se o convidado perder o PIN?",
      answer:
        "Vocês podem enviar o número de novo. Se precisarem de ajuda, falem com o nosso suporte.",
    },
    {
      question: "Um convidado pode levar alguém fora da lista?",
      answer:
        "A família vê os nomes que vocês cadastraram. Para incluir alguém, vocês atualizam a lista.",
    },
    {
      question: "Os dados dos convidados são vendidos?",
      answer:
        "Não. Eles são usados no site do casamento, como explica a nossa [política de privacidade](/privacidade).",
    },
    {
      question: "A confirmação custa à parte?",
      answer: `Não. Ela está incluída no Site Modelo, de ${facts.modelPrice}, e no Site Exclusivo.`,
    },
  ],
  contactLabel: "Quero a confirmação no meu site",
  related: [
    {
      label: "Site de casamento personalizado",
      href: guidePaths.customizedSite,
    },
    {
      label: "Exemplos com confirmação de presença",
      href: guidePaths.examples,
    },
    { label: "Lista de presentes em Pix", href: guidePaths.pixGiftList },
  ],
};
