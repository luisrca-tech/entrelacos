// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isOwnerRecognized,
  ownerPreviewAction,
  ownerRecognitionEventName,
  publishOwnerRecognition,
  subscribeOwnerRecognition,
} from "./ownerPreview";

afterEach(() => {
  delete document.documentElement.dataset.ownerPreview;
});

describe("owner recognition signal", () => {
  it("publishes the confirmed state on the document and as an event", () => {
    const listener = vi.fn();
    window.addEventListener(ownerRecognitionEventName, listener);
    try {
      expect(isOwnerRecognized()).toBe(false);
      publishOwnerRecognition("wedding-a", true);
      expect(document.documentElement.dataset.ownerPreview).toBe("true");
      expect(isOwnerRecognized()).toBe(true);
      const event = listener.mock.calls[0]?.[0] as CustomEvent;
      expect(event.detail).toEqual({ siteId: "wedding-a", recognized: true });
      publishOwnerRecognition("wedding-a", false);
      expect(document.documentElement.dataset.ownerPreview).toBeUndefined();
      expect(isOwnerRecognized()).toBe(false);
    } finally {
      window.removeEventListener(ownerRecognitionEventName, listener);
    }
  });

  it("notifies subscribers only for their site and stops after unsubscribe", () => {
    const listener = vi.fn();
    const stop = subscribeOwnerRecognition("wedding-a", listener);
    publishOwnerRecognition("wedding-b", true);
    expect(listener).not.toHaveBeenCalled();
    publishOwnerRecognition("wedding-a", true);
    expect(listener).toHaveBeenCalledWith(true);
    stop();
    publishOwnerRecognition("wedding-a", false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("owner preview actions", () => {
  it("maps each reason to its panel screen", () => {
    expect(ownerPreviewAction("mural", "https://panel.test", "a b")).toEqual({
      label: "Ativar o mural",
      href: "https://panel.test/sites/a%20b/messages",
    });
    expect(
      ownerPreviewAction("receiving", "https://panel.test", "wedding-a"),
    ).toEqual({
      label: "Configurar recebimento",
      href: "https://panel.test/sites/wedding-a/receiving",
    });
    expect(
      ownerPreviewAction("gifts", "https://panel.test", "wedding-a"),
    ).toEqual({
      label: "Adicionar presentes",
      href: "https://panel.test/sites/wedding-a/gifts",
    });
  });
});
