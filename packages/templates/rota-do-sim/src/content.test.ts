import { describe, expect, it } from "vitest";
import {
  type ChecklistContent,
  type RouteLayoutProps,
  validateChecklistContent,
  validateRouteLayoutProps,
  validateWeekendContent,
  type WeekendContent,
} from "./content";

const layout: RouteLayoutProps = {
  locale: "pt-BR",
  site: { name: "Marina & Caio", href: "/" },
  seo: {
    title: "t",
    description: "d",
    canonical: "https://example.test/",
    robots: "noindex, nofollow",
    socialImage: { url: "https://example.test/a.webp", alt: "a" },
  },
  pages: [
    { label: "Convite", href: "/" },
    { label: "Guia", href: "/guia/" },
  ],
  currentPage: "/",
  dock: [{ label: "Roteiro", href: "#weekend", icon: "calendar" }],
};

const weekend: WeekendContent = {
  id: "weekend",
  eyebrow: "Fim de semana",
  title: "O fim de semana",
  timeZone: "Europe/Lisbon",
  days: [
    {
      id: "saturday",
      weekday: "Sábado",
      dateLabel: "18 set",
      title: "O casamento",
      events: [
        {
          id: "ceremony",
          time: "16:00",
          title: "Cerimônia",
          place: "Sintra",
          start: "2027-09-18T16:00",
          end: "2027-09-18T17:00",
        },
      ],
    },
  ],
  calendar: {
    label: "Salvar na agenda",
    fileName: "fim-de-semana.ics",
    calendarName: "Marina & Caio",
    uidDomain: "example.test",
  },
};

describe("route content", () => {
  it("accepts a layout whose current page is one of its pages", () => {
    expect(() => validateRouteLayoutProps(layout)).not.toThrow();
    expect(() =>
      validateRouteLayoutProps({ ...layout, currentPage: "/outra/" }),
    ).toThrow(/currentPage/);
  });

  it("requires dock links to be in-page anchors or pages", () => {
    expect(() =>
      validateRouteLayoutProps({
        ...layout,
        dock: [{ label: "x", href: "javascript:alert(1)", icon: "map" }],
      }),
    ).toThrow(/href/);
  });

  it("rejects a weekend with repeated event ids or a bad time zone", () => {
    expect(() => validateWeekendContent(weekend)).not.toThrow();
    const repeated = structuredClone(weekend);
    repeated.days[0].events.push({ ...repeated.days[0].events[0] });
    expect(() => validateWeekendContent(repeated)).toThrow(/ceremony/);
    expect(() =>
      validateWeekendContent({ ...weekend, timeZone: "Mars/Olympus" }),
    ).toThrow(/time zone/);
  });

  it("rejects a weekend event that ends before it starts", () => {
    const backwards = structuredClone(weekend);
    backwards.days[0].events[0].end = "2027-09-18T15:00";
    expect(() => validateWeekendContent(backwards)).toThrow(/ceremony/);
  });

  it("needs checklist items with unique ids and a storage key", () => {
    const checklist: ChecklistContent = {
      id: "documents",
      eyebrow: "Documentos",
      title: "Documentos",
      storageKey: "route-docs",
      progressLabel: "prontos",
      items: [
        { id: "passport", label: "Passaporte" },
        { id: "passport", label: "Outro" },
      ],
    };
    expect(() => validateChecklistContent(checklist)).toThrow(/passport/);
    expect(() =>
      validateChecklistContent({
        ...checklist,
        items: [checklist.items[0]],
        storageKey: "",
      }),
    ).toThrow(/storageKey/);
  });
});
