export const ownerRecognitionEventName = "entrelacos:owner-recognition";

export type OwnerRecognitionDetail = { siteId: string; recognized: boolean };
export type OwnerPreviewReason = "mural" | "receiving" | "gifts";

const panelScreens: Record<
  OwnerPreviewReason,
  { label: string; path: string }
> = {
  mural: { label: "Ativar o mural", path: "messages" },
  receiving: { label: "Configurar recebimento", path: "receiving" },
  gifts: { label: "Adicionar presentes", path: "gifts" },
};

export const ownerPreviewNotice =
  "Prévia visível só para vocês, porque entraram pelo painel. Os convidados ainda não veem esta seção.";

/**
 * Publishes the server-confirmed recognition of the couple. Call it only
 * after the API confirmed it, and again with false when it is lost.
 */
export function publishOwnerRecognition(siteId: string, recognized: boolean) {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (recognized) document.documentElement.dataset.ownerPreview = "true";
  else delete document.documentElement.dataset.ownerPreview;
  window.dispatchEvent(
    new CustomEvent<OwnerRecognitionDetail>(ownerRecognitionEventName, {
      detail: { siteId, recognized },
    }),
  );
}

export function isOwnerRecognized(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.dataset.ownerPreview === "true"
  );
}

export function subscribeOwnerRecognition(
  siteId: string,
  listener: (recognized: boolean) => void,
): () => void {
  const onChange = (event: Event) => {
    const detail = (event as CustomEvent<OwnerRecognitionDetail>).detail;
    if (detail?.siteId === siteId) listener(detail.recognized === true);
  };
  window.addEventListener(ownerRecognitionEventName, onChange);
  return () => window.removeEventListener(ownerRecognitionEventName, onChange);
}

export function ownerPreviewAction(
  reason: OwnerPreviewReason,
  panelOrigin: string,
  siteId: string,
) {
  const { label, path } = panelScreens[reason];
  return {
    label,
    href: `${panelOrigin}/sites/${encodeURIComponent(siteId)}/${path}`,
  };
}
