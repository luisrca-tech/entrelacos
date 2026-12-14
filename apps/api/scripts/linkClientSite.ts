import { fileURLToPath } from "node:url";
import { publicUrlSchema } from "@entrelacos/contracts";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { getSite, type SiteDatabase, updateSite } from "../src/sites";

type Target = "development" | "production";

export interface ClientSiteLinkConfiguration {
  target: Target;
  siteId: string;
  repositorySlug: string;
  publicUrl: string;
  origin: string;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

export function clientSiteLinkConfiguration(
  env: NodeJS.ProcessEnv,
): ClientSiteLinkConfiguration {
  const target = required(env, "ENTRELACOS_DATABASE_TARGET");
  if (target !== "development" && target !== "production")
    throw new Error(
      "ENTRELACOS_DATABASE_TARGET must be development or production",
    );
  if (env.APP_ENV !== target)
    throw new Error("Application and database target must match");
  const railwayEnvironment = env.RAILWAY_ENVIRONMENT_NAME?.trim();
  if (railwayEnvironment && railwayEnvironment !== target)
    throw new Error("Railway environment and database target must match");
  const siteId = required(env, "ENTRELACOS_SITE_ID");
  const repositorySlug = required(env, "ENTRELACOS_SITE_SLUG");
  const publicUrl = required(env, "ENTRELACOS_SITE_PUBLIC_URL");
  const parsed = new URL(publicUrl);
  if (
    parsed.protocol !== "https:" ||
    !publicUrlSchema.safeParse(publicUrl).success
  )
    throw new Error(
      "ENTRELACOS_SITE_PUBLIC_URL must be an https URL without a path",
    );
  if (env.ENTRELACOS_SITE_LINK_CONFIRM !== `LINK ${target} ${repositorySlug}`)
    throw new Error(
      `ENTRELACOS_SITE_LINK_CONFIRM must be exactly "LINK ${target} ${repositorySlug}"`,
    );
  return { target, siteId, repositorySlug, publicUrl, origin: parsed.origin };
}

export interface LinkableSite {
  repositorySlug: string;
  isDemo: boolean;
  publicUrl: string | null;
  trustedOrigins: string[];
}

/** Returns the site update to apply, or null when the site is already linked. */
export function planClientSiteLink(
  current: LinkableSite,
  config: ClientSiteLinkConfiguration,
): { publicUrl: string; trustedOrigins: string[] } | null {
  if (current.repositorySlug !== config.repositorySlug)
    throw new Error("The site's repository slug does not match");
  if (current.isDemo)
    throw new Error("A showcase site is never linked as a client site");
  if (current.publicUrl && current.publicUrl !== config.publicUrl)
    throw new Error(
      "The site already has a different public URL; change it in the panel first",
    );
  const hasOrigin = current.trustedOrigins.includes(config.origin);
  if (current.publicUrl === config.publicUrl && hasOrigin) return null;
  return {
    publicUrl: config.publicUrl,
    trustedOrigins: hasOrigin
      ? [...current.trustedOrigins]
      : [...current.trustedOrigins, config.origin].sort(),
  };
}

export async function linkClientSite(env: NodeJS.ProcessEnv) {
  const config = clientSiteLinkConfiguration(env);
  const connection = createDatabaseConnection({ target: config.target, env });
  try {
    await verifyDatabaseConnection(connection);
    const db: SiteDatabase = connection.db;
    const current = await getSite(db, config.siteId);
    const plan = planClientSiteLink(current, config);
    if (!plan) return { changed: false, site: current };
    const site = await updateSite(db, config.siteId, plan);
    return { changed: true, site };
  } finally {
    await connection.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  linkClientSite(process.env)
    .then(({ changed, site }) => {
      console.log(
        JSON.stringify({
          changed,
          siteId: site.id,
          repositorySlug: site.repositorySlug,
          lifecycle: site.lifecycle,
          publicUrl: site.publicUrl,
          trustedOrigins: site.trustedOrigins,
        }),
      );
    })
    .catch((error: unknown) => {
      console.error(
        error instanceof Error ? error.message : "Site link failed",
      );
      process.exitCode = 1;
    });
}
