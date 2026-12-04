// Couple-facing pt-BR copy of the withdrawal form: one summary, one
// confirmation and one result. Tracking lives in "Histórico de saques".
export const withdrawalFlowCopy = {
  amount: "Valor do saque",
  fee: "Tarifa",
  net: "Chega na conta",
  destination: "Conta de destino",
  details: "Detalhes",
  confirmCheck: "Confirmo este saque.",
  recoverCheck: "Confirmo que quero retomar este saque.",
  confirm: "Confirmar saque",
  recover: "Retomar saque",
  confirmed: (net: string, destination: string, forecast: string) =>
    `Saque solicitado: ${net} para ${destination}. Previsão de envio: ${forecast}.`,
  afterConfirmed:
    "Acompanhe em Histórico de saques. Um novo saque é outra transferência, com outra tarifa.",
  // The request may or may not have reached the bank: the same request is
  // checked again, never a new one.
  ambiguous:
    "Não foi possível confirmar se o saque foi feito. Ele aparece em Histórico de saques assim que for registrado. Verifique antes de pedir de novo.",
  verify: "Verificar o saque",
  neverSent: (amount: string) =>
    `Um saque de ${amount} ainda não foi enviado ao banco.`,
  resumeNeverSent: "Retomar este saque",
};
