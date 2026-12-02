import type { GiftCardDecline } from "@entrelacos/contracts";
import { useEffect, useRef } from "react";
import { giftCardDeclineCopy } from "./giftCheckoutSubmission";

type Props = {
  decline: GiftCardDecline;
  onPayWithPix: () => void;
};

const pixButtonClass =
  "min-h-11 cursor-pointer justify-self-start rounded-full border border-current bg-transparent px-4 py-2 font-[inherit] text-sm font-medium text-inherit transition-[background-color,color] duration-200 ease-out hover:bg-[var(--template-danger,#9b2a1e)] hover:text-[var(--template-danger-surface,#fcefec)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current motion-reduce:transition-none";

/**
 * A declined card, right above the pay button. It takes focus once so screen
 * readers announce it a single time (no toast on top of it).
 */
export function GiftCardDeclineAlert({ decline, onPayWithPix }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const { title, guidance } = giftCardDeclineCopy(decline);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    element.scrollIntoView?.({ block: "center" });
    element.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={box}
      role="alert"
      tabIndex={-1}
      data-gift-card-decline=""
      className="flex w-full min-w-0 basis-full gap-3 rounded-xl border border-[var(--template-danger,#9b2a1e)] bg-[var(--template-danger-surface,#fcefec)] p-4 text-[var(--template-danger,#9b2a1e)] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--template-danger,#9b2a1e)]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-0.5 shrink-0"
      >
        <circle cx="12" cy="12" r="10" />
        <line x1="12" x2="12" y1="8" y2="12" />
        <line x1="12" x2="12.01" y1="16" y2="16" />
      </svg>
      <div className="grid min-w-0 gap-2">
        <p className="m-0 font-bold">{title}</p>
        <p className="m-0 text-sm">{guidance}</p>
        <button type="button" className={pixButtonClass} onClick={onPayWithPix}>
          Pagar com Pix
        </button>
      </div>
    </div>
  );
}
