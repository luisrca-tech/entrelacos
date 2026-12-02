// Couple-facing pt-BR copy for money paid by guests that Pagar.me has not
// released to the balance yet, and for the receiving flow bar. Each fact is
// said once, where it is useful. Every payment has its own release date (card
// installments may be months apart), so no copy states one date or a generic
// delay for the whole amount. A non-breaking space keeps a date with its
// preposition when a line wraps.
const nbsp = " ";

export const releaseCopy = {
  toRelease: "A liberar",
  availableToWithdraw: "Disponível para saque",
  awaitingRelease: "Aguardando liberação",
  awaitingBy: (date: string) =>
    `Aguardando liberação · prevista até${nbsp}${date}`,
  inInstallments: "Liberação em parcelas",
  paidByGuest: "Pago pelo convidado",
  providerRelease: "Liberação pela Pagar.me",
  expectedBy: (date: string) => `prevista até${nbsp}${date}`,
  releasedOn: (date: string) => `liberado em${nbsp}${date}`,
  installment: (amount: string, date: string) => `${amount} em${nbsp}${date}`,
  installmentReleased: (amount: string, date: string) =>
    `✓ ${amount} liberado em${nbsp}${date}`,
  badgeBy: (date: string) => `A liberar · até${nbsp}${date}`,
  badgeNext: (date: string) => `A liberar · próxima em${nbsp}${date}`,
  pendingStep: "aguardando a liberação",
  toReleaseAmount: (amount: string) => `A liberar ${amount}`,
  sameDate: (date: string) => `previsto até${nbsp}${date}`,
  nextRelease: (amount: string, date: string) =>
    `próxima liberação ${amount}${nbsp}em${nbsp}${date}`,
  seeDates: "ver datas",
  receivedHint: "pagos pelos convidados · vocês recebem 100%",
  adjustmentFunded: (amount: string) =>
    `Ajuste do Entrelaços creditado · ${amount}`,
  adjustmentOwed: (amount: string) =>
    `Ajuste do Entrelaços a creditar · ${amount}`,
  flow: {
    fees: "Taxas",
    withdrawn: "Já sacado",
    pending: "Saques em andamento",
    refunded: "Reembolsado",
    unconfirmed: "Saldo ainda não confirmado",
    providerPending: "Ainda não liberado pela Pagar.me",
  },
} as const;
