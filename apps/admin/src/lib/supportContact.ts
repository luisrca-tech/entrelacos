/** Entrelaços support on WhatsApp Business, with Brazil country code. */
export const supportWhatsAppNumber = "5562991339861";

export type SupportSite = {
  displayName?: string | null;
  publicUrl?: string | null;
  lifecycle?: string | null;
};

/** What the couple needs help with; receiving is the money-related path. */
export type SupportTopic = "receiving" | "general";

/** A card gift Pagar.me did not anticipate in time, as shown to the couple. */
export type AnticipationPendingGift = {
  name: string;
  /** The couple's amount ("Para vocês"). */
  netCents: number;
  /** The confirmed payment time. */
  paidAt: Date;
  /** Receivables with money; 1 for a 1x card. */
  installments: number;
  /**
   * São Paulo civil date (YYYY-MM-DD): a 1x card's receivable date, or the
   * next unpaid installment from today on. Omitted when unknown or past.
   */
  releaseOn?: string;
  /** Short code support looks up (start of the payment id). */
  reference: string;
};

/** A topic that carries the context support needs to act on one gift. */
export type SupportRequest =
  | SupportTopic
  | { topic: "anticipation_pending"; gift: AnticipationPendingGift };

const amount = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const paidDate = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** DD/MM/AAAA of a civil date; null when it is not YYYY-MM-DD. */
function civilDate(value: string | undefined): string | null {
  const match = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : null;
}

/** How the release stands: a 1x date, installments with the next one. */
function releaseStatus(gift: AnticipationPendingGift): string {
  const date = civilDate(gift.releaseOn);
  if (gift.installments > 1)
    return ` e está com liberação em ${gift.installments} parcelas${date ? ` (próxima em ${date})` : ""}`;
  // No date rather than an empty one.
  return date ? ` e está com liberação prevista para ${date}` : "";
}

// Plain spaces: the message is typed text, not a layout.
function anticipationPendingMessage(
  site: string | null,
  gift: AnticipationPendingGift,
): string {
  const who = site
    ? `Sou responsável pelo site ${site} no Entrelaços.`
    : "Sou responsável por um site no Entrelaços.";
  return `Olá! ${who} O presente "${gift.name}", de ${amount.format(gift.netCents / 100).replace(/\s/g, " ")}, pago em ${paidDate.format(gift.paidAt)}, não foi antecipado no prazo${releaseStatus(gift)}. Podem verificar? Referência: ${gift.reference}`;
}

const topicMessages: Record<
  SupportTopic,
  { withSite: (label: string) => string; withoutSite: string }
> = {
  receiving: {
    withSite: (label) =>
      `Olá! Sou responsável pelo site ${label} no Entrelaços e preciso de ajuda com os recebimentos.`,
    withoutSite:
      "Olá! Preciso de ajuda com os recebimentos do meu site no Entrelaços.",
  },
  general: {
    withSite: (label) =>
      `Olá! Sou responsável pelo site ${label} no Entrelaços e tenho uma dúvida.`,
    withoutSite: "Olá! Tenho uma dúvida sobre o painel do Entrelaços.",
  },
};

/** The public host only while the site is live; a draft address does not open. */
function liveSiteHost(site: SupportSite): string | null {
  if (site.lifecycle !== "ACTIVE" || !site.publicUrl) return null;
  try {
    return new URL(site.publicUrl).host || null;
  } catch {
    return null;
  }
}

/** Ready-made message so support knows which site the couple is talking about. */
export function supportMessage(
  site: SupportSite | null,
  request: SupportRequest = "receiving",
): string {
  const name = site?.displayName?.trim();
  const host = site && name ? liveSiteHost(site) : null;
  const label = name ? (host ? `${name} (${host})` : name) : null;
  if (typeof request !== "string")
    return anticipationPendingMessage(label, request.gift);
  const messages = topicMessages[request];
  return label ? messages.withSite(label) : messages.withoutSite;
}

// encodeURIComponent keeps spaces as %20, which WhatsApp renders reliably;
// ! ' ( ) * are encoded too, so a gift name never breaks the link.
export function supportWhatsAppUrl(
  site: SupportSite | null,
  request: SupportRequest = "receiving",
): string {
  const text = encodeURIComponent(supportMessage(site, request)).replace(
    /[!'()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `https://wa.me/${supportWhatsAppNumber}?text=${text}`;
}
