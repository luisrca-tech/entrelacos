// Publishable Pagar.me keys. They only tokenize cards and ship in the browser
// bundle anyway, so they are checked in; secret keys (sk_) never belong here.
export const PAGARME_PUBLIC_KEYS = {
  development: "pk_test_2z6JBOXt1izpDX7l",
  production: "pk_V3br2mHMMhDBlE5Z",
} as const;

// Search engine ownership codes of the production landing. They are public:
// the home page prints them. Paste only the `content` value of each meta tag.
export const LANDING_SITE_VERIFICATION = {
  PUBLIC_GOOGLE_SITE_VERIFICATION:
    "vaIlEB2WYUa0G1yd4iJoxbaQm_Jxp_E_1uG0PVdQs7Q",
  PUBLIC_BING_SITE_VERIFICATION: "",
};

type Environment = Record<string, string | undefined>;

/** Committed values that are filled in and not already set by the environment. */
export function committedVerification(
  committed: Record<string, string>,
  current: Environment,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(committed).filter(
      ([key, value]) => value && !current[key]?.trim(),
    ),
  );
}

export function showcaseBuildEnvironment(
  app: string,
  environment: string,
  current: Environment = process.env,
): Record<string, string> {
  if (
    !["botanical", "letters", "exclusive", "landing"].includes(app) ||
    !["development", "production"].includes(environment)
  ) {
    throw new Error("An explicit supported app and environment are required");
  }
  const suffix = environment === "development" ? "-dev" : "";
  const botanical = `https://demo-botanico${suffix}.entrelacosbr.site/`;
  const letters = `https://demo-cartas${suffix}.entrelacosbr.site/`;
  const exclusive = `https://demo-exclusivo${suffix}.entrelacosbr.site/`;
  const landing =
    environment === "production"
      ? "https://entrelacosbr.site/"
      : "https://dev.entrelacosbr.site/";
  // The exclusive showcase has no tenant yet: its guest features run as an
  // in-browser preview. Set demo-wedding-exclusivo here once it is provisioned.
  const siteId =
    app === "letters"
      ? "demo-wedding-cartas"
      : app === "exclusive"
        ? ""
        : "demo-wedding";
  return {
    ...(app === "landing" && environment === "production"
      ? committedVerification(LANDING_SITE_VERIFICATION, current)
      : {}),
    APP_ENV: environment,
    PUBLIC_SITE_INACTIVE: "false",
    PUBLIC_API_URL: `https://api${suffix}.entrelacosbr.site`,
    PUBLIC_ADMIN_ORIGIN: `https://admin${suffix}.entrelacosbr.site`,
    PUBLIC_SITE_ID: siteId,
    // Each production showcase opts in only its own tenant. The backend list in
    // PAGARME_LIVE_DEMO_SITE_ID, receiving readiness and checkout guards stay authoritative.
    PUBLIC_LIVE_DEMO_SITE_ID:
      app !== "landing" && siteId && environment === "production" ? siteId : "",
    // Only the couple sites bundle the card checkout; the landing never does.
    PUBLIC_PAGARME_PUBLIC_KEY:
      app === "landing"
        ? ""
        : PAGARME_PUBLIC_KEYS[environment as keyof typeof PAGARME_PUBLIC_KEYS],
    PUBLIC_LANDING_URL: landing,
    PUBLIC_SITE_URL:
      { landing, letters, exclusive, botanical }[app] ?? botanical,
    PUBLIC_BOTANICAL_DEMO_URL: botanical,
    PUBLIC_LETTERS_DEMO_URL: letters,
    // Production only: no development Worker exists, and the preview sends nothing.
    PUBLIC_EXCLUSIVE_DEMO_URL: "https://demo-exclusivo.entrelacosbr.site/",
  };
}
