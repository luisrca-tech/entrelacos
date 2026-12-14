import { fileURLToPath } from "node:url";
import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";

// Proves a client site and the API work together on the guest mural, then
// returns the wedding to its exact previous state:
//   snapshot (read only) -> enable -> post through the public API and capture
//   the site -> reset.
// enable refuses unless the mural is off and empty, so reset can remove every
// row created since enable without touching guest content.

type Target = "development" | "production";
type Step = "snapshot" | "enable" | "reset";

export type MuralCheckConfiguration =
  | { target: Target; siteId: string; step: "snapshot" | "enable" }
  | {
      target: Target;
      siteId: string;
      step: "reset";
      since: Date;
      updatedAt: Date;
    };

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
}

function instant(env: NodeJS.ProcessEnv, name: string): Date {
  const value = new Date(required(env, name));
  if (Number.isNaN(value.getTime()))
    throw new Error(`${name} must be an ISO instant`);
  return value;
}

export function muralCheckConfiguration(
  env: NodeJS.ProcessEnv,
): MuralCheckConfiguration {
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
  const step = required(env, "ENTRELACOS_MURAL_CHECK_STEP") as Step;
  if (!["snapshot", "enable", "reset"].includes(step))
    throw new Error(
      "ENTRELACOS_MURAL_CHECK_STEP must be snapshot, enable or reset",
    );
  if (step === "snapshot") return { target, siteId, step };
  if (env.ENTRELACOS_MURAL_CHECK_CONFIRM !== `MURAL CHECK ${target} ${siteId}`)
    throw new Error(
      `ENTRELACOS_MURAL_CHECK_CONFIRM must be exactly "MURAL CHECK ${target} ${siteId}"`,
    );
  if (step === "enable") return { target, siteId, step };
  return {
    target,
    siteId,
    step,
    since: instant(env, "ENTRELACOS_MURAL_CHECK_SINCE"),
    updatedAt: instant(env, "ENTRELACOS_SITE_UPDATED_AT"),
  };
}

export function assertCanEnable(state: {
  isDemo: boolean;
  muralEnabled: boolean;
  messages: number;
}): void {
  if (state.isDemo) throw new Error("A showcase site is never checked here");
  if (state.muralEnabled)
    throw new Error("The mural is already enabled; the couple may be using it");
  if (state.messages > 0)
    throw new Error(
      "The site already has messages; reset could not tell them apart",
    );
}

const muralTables = [
  ["mural_message", "created_at"],
  ["mural_message_request_receipt", "accepted_at"],
  ["mural_message_rate_limit_event", "occurred_at"],
] as const;

export async function runMuralCheck(env: NodeJS.ProcessEnv) {
  const config = muralCheckConfiguration(env);
  const connection = createDatabaseConnection({ target: config.target, env });
  const client = await connection.pool.connect();
  try {
    await verifyDatabaseConnection(connection);
    await client.query("BEGIN");
    const site = (
      await client.query(
        "SELECT is_demo, mural_enabled, updated_at FROM site WHERE id=$1 FOR UPDATE",
        [config.siteId],
      )
    ).rows[0] as
      | { is_demo: boolean; mural_enabled: boolean; updated_at: Date }
      | undefined;
    if (!site) throw new Error("Site not found");
    const counts: Record<string, number> = {};
    for (const [table] of muralTables)
      counts[table] = Number(
        (
          await client.query(`SELECT count(*) FROM ${table} WHERE site_id=$1`, [
            config.siteId,
          ])
        ).rows[0].count,
      );
    const before = {
      muralEnabled: site.mural_enabled,
      updatedAt: site.updated_at.toISOString(),
      counts,
    };
    if (config.step === "snapshot") {
      await client.query("ROLLBACK");
      return before;
    }
    if (config.step === "enable") {
      assertCanEnable({
        isDemo: site.is_demo,
        muralEnabled: site.mural_enabled,
        messages: counts.mural_message,
      });
      const since = (
        await client.query(
          "UPDATE site SET mural_enabled=true, updated_at=now() WHERE id=$1 RETURNING updated_at",
          [config.siteId],
        )
      ).rows[0].updated_at as Date;
      await client.query("COMMIT");
      // Keep both values: reset needs them to restore the exact state.
      return { ...before, since: since.toISOString() };
    }
    if (site.is_demo) throw new Error("A showcase site is never checked here");
    const removed: Record<string, number> = {};
    for (const [table, column] of muralTables)
      removed[table] =
        (
          await client.query(
            `DELETE FROM ${table} WHERE site_id=$1 AND ${column} >= $2`,
            [config.siteId, config.since],
          )
        ).rowCount ?? 0;
    await client.query(
      "UPDATE site SET mural_enabled=false, updated_at=$2 WHERE id=$1",
      [config.siteId, config.updatedAt],
    );
    await client.query("COMMIT");
    return { removed };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
    await connection.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runMuralCheck(process.env)
    .then((result) => console.log(JSON.stringify(result)))
    .catch((error: unknown) => {
      console.error(
        error instanceof Error ? error.message : "Mural check failed",
      );
      process.exitCode = 1;
    });
}
