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
  confirmed: (net: string, destination: string, forecast: string | null) =>
    `Saque solicitado: ${net} para ${destination}.${forecast ? ` Previsão de envio: ${forecast}.` : ""}`,
  completed: (net: string, destination: string) =>
    `Saque concluído: ${net} para ${destination}.`,
  cancelled: "Saque cancelado.",
  failed: "Saque não concluído.",
  anyAccount: "a conta cadastrada",
  passwordNeeded: "Confirme a senha para continuar.",
  checkNeeded: "Marque “Confirmo este saque.” para continuar.",
  changeAmount: "Mudar o valor",
  restartExpired: "Fazer nova prévia",
  // History: the one pending state where the couple must wait.
  waitVerification: "Aguarde a verificação antes de pedir outro saque.",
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
