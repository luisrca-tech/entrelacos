import { PAGARME_PUBLIC_KEYS } from "./showcaseBuildEnvironment";

type Environment = "development" | "production";

export interface ClientSite {
  /** App directory under apps/, always weddings/<slug>. */
  directory: string;
  /** Template package the app composes; informational for operators. */
  template: "letters" | "botanical";
  /**
   * The site's repository slug in the panel. It cannot be edited after the
   * wedding is created, so it may differ from the registry key.
   */
  panelSlug: string;
  /** Environment-local site IDs, as created in the panel of each environment. */
  siteIds: Partial<Record<Environment, string>>;
}

// One entry per couple. The key names the app directory, the Worker and the
// public host.
export const clientSites: Record<string, ClientSite> = {
  "luis-e-isabelly": {
    directory: "weddings/luis-e-isabelly",
    template: "letters",
    panelSlug: "isabelly-e-luis",
    siteIds: { production: "6ebc21b6-4d5c-4652-93fb-c1d3df281863" },
  },
};

function assertEnvironment(value: string): asserts value is Environment {
  if (value !== "development" && value !== "production")
    throw new Error(
      "An explicit development or production environment is required",
    );
}

export function clientSiteHost(slug: string, environment: string): string {
  assertEnvironment(environment);
  const suffix = environment === "development" ? "-dev" : "";
  return `${slug}${suffix}.entrelacosbr.site`;
}

export function clientSiteBuildEnvironment(
  slug: string,
  environment: string,
): Record<string, string> {
  const entry = Object.hasOwn(clientSites, slug)
    ? clientSites[slug]
    : undefined;
  if (!entry) throw new Error(`"${slug}" is not a registered client site`);
  assertEnvironment(environment);
  const siteId = entry.siteIds[environment];
  if (!siteId) throw new Error(`"${slug}" is not registered in ${environment}`);
  const suffix = environment === "development" ? "-dev" : "";
  return {
    APP_ENV: environment,
    PUBLIC_SITE_INACTIVE: "false",
    PUBLIC_API_URL: `https://api${suffix}.entrelacosbr.site`,
    PUBLIC_ADMIN_ORIGIN: `https://admin${suffix}.entrelacosbr.site`,
    PUBLIC_SITE_ID: siteId,
    // Client sites never use the showcase live-demo exception.
    PUBLIC_LIVE_DEMO_SITE_ID: "",
    PUBLIC_PAGARME_PUBLIC_KEY: PAGARME_PUBLIC_KEYS[environment],
    PUBLIC_LANDING_URL:
      environment === "production"
        ? "https://entrelacosbr.site/"
        : "https://dev.entrelacosbr.site/",
    PUBLIC_SITE_URL: `https://${clientSiteHost(slug, environment)}/`,
  };
}
