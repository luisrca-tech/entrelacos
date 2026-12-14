import { type ReactNode, useEffect, useState } from "react";
import {
  isOwnerRecognized,
  ownerPreviewNotice,
  subscribeOwnerRecognition,
} from "./ownerPreview";

/** Tracks the server-confirmed recognition published by AdminRecognition. */
export function useOwnerRecognition(siteId: string): boolean {
  const [recognized, setRecognized] = useState(false);
  useEffect(() => {
    setRecognized(isOwnerRecognized());
    return subscribeOwnerRecognition(siteId, setRecognized);
  }, [siteId]);
  return recognized;
}

/**
 * Keeps the closest section visible for the couple only, while the section
 * stays hidden for guests.
 */
export function ownerPreviewSurface(
  surface: HTMLElement | null | undefined,
  active: boolean,
) {
  if (!surface || !active) return;
  surface.hidden = false;
  surface.dataset.ownerPreview = "";
  return () => {
    surface.hidden = true;
    delete surface.dataset.ownerPreview;
  };
}

const actionClass =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-template-line bg-template-ink px-5 py-3 text-sm font-medium text-template-ivory no-underline transition-[background-color,box-shadow] duration-200 ease-out hover:bg-template-olive hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-template-ink motion-reduce:transition-none";

export function OwnerPreviewFrame({
  action,
  children,
}: {
  action: { label: string; href: string };
  children: ReactNode;
}) {
  return (
    <div
      className="relative min-w-0 [@media(max-width:760px)]:flex [@media(max-width:760px)]:flex-col-reverse [@media(max-width:760px)]:gap-4"
      data-owner-preview-frame
    >
      <div
        className="pointer-events-none select-none opacity-35"
        aria-hidden="true"
        // React 19 renders the boolean as the native `inert` attribute.
        inert
      >
        {children}
      </div>
      <div className="pointer-events-none absolute inset-0 grid place-items-center p-4 [@media(max-width:760px)]:static [@media(max-width:760px)]:p-0">
        <div
          role="note"
          className="pointer-events-auto grid max-w-[28rem] justify-items-start [@media(max-width:760px)]:max-w-none gap-4 rounded-[1.35rem] border border-template-line bg-[var(--template-paper,#fffdf8)] p-6 text-template-ink shadow-[0_1rem_2.5rem_rgba(37,53,43,0.18)]"
        >
          <p className="m-0 leading-[1.6]">{ownerPreviewNotice}</p>
          <a className={actionClass} href={action.href}>
            {action.label}
          </a>
        </div>
      </div>
    </div>
  );
}

export function PreviewPlaceholderCards({ count }: { count: number }) {
  return (
    <ul className="m-0 grid min-w-0 list-none grid-cols-3 gap-6 p-0 [@media(max-width:760px)]:grid-cols-1">
      {Array.from({ length: count }, (_, index) => (
        <li
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
          key={index}
          className="grid min-h-48 gap-3 rounded-[1.35rem] border border-template-line bg-[var(--template-paper,#fffdf8)] p-6"
        >
          <span className="h-4 w-2/3 rounded-full bg-template-line" />
          <span className="h-3 w-full rounded-full bg-template-line" />
          <span className="h-3 w-4/5 rounded-full bg-template-line" />
        </li>
      ))}
    </ul>
  );
}
