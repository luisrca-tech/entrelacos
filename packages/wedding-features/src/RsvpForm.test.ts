import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RsvpForm } from "./RsvpForm";

describe("invitation RSVP form", () => {
  it("shows each guest type and no representative role", () => {
    const html = renderToStaticMarkup(
      createElement(RsvpForm, {
        open: true,
        guests: [
          { guestId: "guest-a", fullName: "Ana", guestType: "ADULT" },
          { guestId: "guest-b", fullName: "Bia", guestType: "CHILD" },
        ],
        draft: {
          "guest-a": {
            state: "PENDING",
            persistedState: "PENDING",
            revision: 0,
          },
          "guest-b": {
            state: "CONFIRMED",
            persistedState: "CONFIRMED",
            revision: 1,
          },
        },
        canEdit: true,
        busy: false,
        onChange: vi.fn(),
        onConfirmAll: vi.fn(),
        onSave: vi.fn(),
        onReload: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(html).toContain("Adulto");
    expect(html).toContain("Criança");
    expect(html).toContain("m-auto");
    expect(html).toContain("[@media(max-width:560px)]:m-0");
    expect(html).not.toContain("Responsável pelo convite");
  });

  it("splits each guest row 60/40 between name and status select", () => {
    const html = renderToStaticMarkup(
      createElement(RsvpForm, {
        open: true,
        guests: [{ guestId: "guest-a", fullName: "Ana", guestType: "ADULT" }],
        draft: {
          "guest-a": {
            state: "PENDING",
            persistedState: "PENDING",
            revision: 0,
          },
        },
        canEdit: true,
        busy: false,
        onChange: vi.fn(),
        onConfirmAll: vi.fn(),
        onSave: vi.fn(),
        onReload: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(html).toContain("grid-cols-[minmax(0,3fr)_minmax(0,2fr)]");
    expect(html).not.toContain("w-auto");
    expect(html).toContain(">Confirmar</button>");
    expect(html).not.toContain("Confirmar todos");
  });

  it("labels the bulk action for invitations with several guests", () => {
    const html = renderToStaticMarkup(
      createElement(RsvpForm, {
        open: true,
        guests: [
          { guestId: "guest-a", fullName: "Ana", guestType: "ADULT" },
          { guestId: "guest-b", fullName: "Bia", guestType: "CHILD" },
        ],
        draft: {},
        canEdit: true,
        busy: false,
        onChange: vi.fn(),
        onConfirmAll: vi.fn(),
        onSave: vi.fn(),
        onReload: vi.fn(),
        onClose: vi.fn(),
      }),
    );
    expect(html).toContain("Confirmar todos");
  });
});
