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
  inInstallments: "Liberação em parcelas",
  inInstallmentsNext: (date: string) =>
    `Liberação em parcelas · próxima em${nbsp}${date}`,
  paidByGuest: "Pago pelo convidado",
  providerRelease: "Liberação pela Pagar.me",
  releasedOn: (date: string) => `liberado em${nbsp}${date}`,
  installment: (amount: string, date: string) => `${amount} em${nbsp}${date}`,
  installmentReleased: (amount: string, date: string) =>
    `${amount} liberado em${nbsp}${date}`,
  // Marks a paid installment, in its own fixed-width slot.
  paidMark: "✓",
  badgeBy: (date: string) => `A liberar · até${nbsp}${date}`,
  badgeNext: (date: string) => `A liberar · próxima em${nbsp}${date}`,
  pendingStep: "depois da liberação",
  releasedSoFar: (amount: string) => `${amount} já liberado`,
  toReleaseAmount: (amount: string) => `A liberar ${amount}`,
  seeDates: "ver datas",
  // A card Pagar.me did not anticipate in time (stored NOT_ANTICIPATED).
  anticipation: {
    title: "A antecipação deste presente não aconteceu no prazo",
    body: "O valor continua registrado e será liberado nas datas informadas pela Pagar.me. Fale com a gente para resolvermos.",
    action: "Falar com o Entrelaços no WhatsApp",
    pill: "Antecipação pendente",
    notice: (count: number) =>
      count === 1
        ? "1 presente com antecipação pendente"
        : `${count} presentes com antecipação pendente`,
    seeGifts: "ver presentes",
  },
  receivedHint: "pagos pelos convidados · vocês recebem 100%",
  adjustmentFunded: (amount: string) =>
    `Ajuste do Entrelaços creditado · ${amount}`,
  adjustmentOwed: (amount: string) =>
    `Ajuste do Entrelaços a creditar · ${amount}`,
  flow: {
    fees: "Taxas",
    withdrawn: "Já sacado",
    keptFee: "Tarifa de saque não devolvida",
    pending: "Saques em andamento",
    refunded: "Reembolsado",
    unconfirmed: "Saldo ainda não confirmado",
    // The ledger is above the Pagar.me balance: an operator checks it. It is
    // never money to be released (cards still held are "A liberar").
    providerPending: "Em conferência",
  },
} as const;
