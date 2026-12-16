import { Check, Circle } from "lucide-react";
import { adminStyles } from "../lib/adminStyles";
import {
  paymentsAreaOpen,
  usePaymentsAvailability,
} from "../lib/paymentsAvailability";
import { panelTutorialClip } from "./panelTutorials";
import { TutorialVideoLink } from "./TutorialVideoLink";

/**
 * Tells the couple when the guest-facing gift list opens: only once receiving
 * is ready and at least one gift is published. `publishedCount` is null while
 * the catalog is not available yet.
 */
export function GiftSiteVisibility({
  receivingReady,
  publishedCount,
}: {
  receivingReady: boolean;
  publishedCount: number | null;
}) {
  const payments = usePaymentsAvailability();
  // How guests see and pay for the list, offered while money gifts are open.
  const guestTutorial = paymentsAreaOpen(payments)
    ? panelTutorialClip("gifts-guest-checkout")
    : null;
  const published = publishedCount ?? 0;
  const visible = receivingReady && published > 0;
  const conditions = [
    {
      met: receivingReady,
      label: receivingReady
        ? "Recebimento configurado"
        : "Recebimento pendente",
    },
    {
      met: published > 0,
      label:
        published > 0
          ? `${published} ${published === 1 ? "presente publicado" : "presentes publicados"}`
          : receivingReady
            ? "Nenhum presente publicado"
            : "Publique ao menos um presente",
    },
  ];
  return (
    <aside
      className={`${adminStyles.notice} grid gap-2`}
      aria-label="Visibilidade da lista no site"
      data-gift-site-visibility={visible ? "visible" : "hidden"}
    >
      <p className="m-0 font-semibold">
        {visible
          ? "A lista já aparece no site."
          : "A lista ainda não aparece no site."}
      </p>
      <p className="m-0 text-sm text-admin-text-secondary">
        A lista de presentes aparece no site automaticamente quando o
        recebimento estiver configurado e houver pelo menos um presente
        publicado.
      </p>
      <TutorialVideoLink clip={guestTutorial} />
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm">
        {conditions.map(({ met, label }) => (
          <li key={label} className="flex items-center gap-1.5">
            {met ? (
              <Check
                aria-hidden="true"
                className="size-4 text-admin-success-text"
              />
            ) : (
              <Circle
                aria-hidden="true"
                className="size-4 text-admin-text-secondary"
              />
            )}
            {label}
          </li>
        ))}
      </ul>
    </aside>
  );
}
