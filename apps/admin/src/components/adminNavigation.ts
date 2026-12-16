import {
  type PaymentsAvailability,
  paymentsAreaOpen,
  paymentsAreaPending,
  paymentsAvailabilityStore,
} from "../lib/paymentsAvailability";
import { helpAvailable } from "./panelTutorials";

export type AdminRole = "OWNER" | "SITE_ADMIN" | "SITE_ASSISTANT";

export const siteAreas = [
  "home",
  "invitations",
  "messages",
  "gifts",
  "receiving",
  "receiving-guide",
  "team",
  "settings",
  "help",
] as const;

export type SiteArea = (typeof siteAreas)[number];

export type SiteNavigationItem = {
  area: SiteArea;
  label: string;
  href: string;
  ownerOnly?: boolean;
};

const labels: Record<SiteArea, string> = {
  home: "Início",
  invitations: "Convites",
  messages: "Mensagens",
  gifts: "Presentes",
  receiving: "Recebimentos",
  "receiving-guide": "Guia do recebedor",
  team: "Equipe",
  settings: "Configurações",
  help: "Ajuda",
};

export function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1)
    return Array.from(words[0]).slice(0, 1).join("").toUpperCase();
  return `${Array.from(words[0])[0] ?? ""}${Array.from(words.at(-1) ?? "")[0] ?? ""}`.toUpperCase();
}

export function getSiteNavigation(
  role: AdminRole,
  siteId: string,
  paymentsOpen: boolean = paymentsAreaOpen(),
  helpOpen: boolean = helpAvailable(paymentsOpen),
): SiteNavigationItem[] {
  const encodedSiteId = encodeURIComponent(siteId);
  const areas: SiteArea[] = ["home", "invitations", "messages", "gifts"];
  if ((role === "SITE_ADMIN" || role === "OWNER") && paymentsOpen)
    areas.push("receiving");
  if (role !== "SITE_ASSISTANT") areas.push("team");
  if (role === "OWNER") areas.push("settings");
  if (helpOpen) areas.push("help");
  return areas.map((area) => ({
    area,
    label: labels[area],
    href: `/sites/${encodedSiteId}/${area}`,
    ...(area === "settings" ? { ownerOnly: true } : {}),
  }));
}

export function resolveSiteArea(
  role: AdminRole,
  requestedArea: string | undefined,
  payments: PaymentsAvailability = paymentsAvailabilityStore.get(),
  // While the API has not answered, keep a deep link that payment clips may fill.
  helpOpen: boolean = helpAvailable(
    paymentsAreaOpen(payments) || paymentsAreaPending(payments),
  ),
): SiteArea {
  if (!requestedArea || !siteAreas.includes(requestedArea as SiteArea)) {
    return "home";
  }
  if (requestedArea === "settings" && role !== "OWNER") return "home";
  if (
    (requestedArea === "receiving" || requestedArea === "receiving-guide") &&
    (role === "SITE_ASSISTANT" ||
      !(paymentsAreaOpen(payments) || paymentsAreaPending(payments)))
  )
    return "home";
  if (requestedArea === "team" && role === "SITE_ASSISTANT") return "home";
  if (requestedArea === "help" && !helpOpen) return "home";
  return requestedArea as SiteArea;
}

export function getMobileNavigation(items: SiteNavigationItem[]) {
  // The dock always ends with "Mais", so four destinations fill it.
  if (items.length <= 4) return { primary: items, more: [] };
  // The first four present areas, by priority, stay in the dock.
  const priority: SiteArea[] = [
    "home",
    "invitations",
    "gifts",
    "receiving",
    "messages",
  ];
  const primaryAreas = new Set(
    priority
      .filter((area) => items.some((item) => item.area === area))
      .slice(0, 4),
  );
  return {
    primary: items.filter((item) => primaryAreas.has(item.area)),
    more: items.filter((item) => !primaryAreas.has(item.area)),
  };
}

export const initialsFromName = getInitials;
export const siteNavigationFor = getSiteNavigation;
export const safeSiteArea = resolveSiteArea;
