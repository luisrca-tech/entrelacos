import { randomUUID } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createDatabaseConnection,
  type DatabaseConnection,
  isLocalDatabaseUrl,
  verifyDatabaseConnection,
} from "./connection";

// Applies 0000–0034 to a scratch database, seeds a release check as
// production holds it, then applies 0035 and checks the fee columns.
const migrations = fileURLToPath(new URL("../migrations", import.meta.url));
let admin: DatabaseConnection;
let scratch: Pool | undefined;
let scratchName = "";
let folder = "";

function migrationsUpTo(lastTag: string): string {
  const journal = JSON.parse(
    readFileSync(join(migrations, "meta/_journal.json"), "utf8"),
  );
  const index = journal.entries.findIndex(
    (entry: { tag: string }) => entry.tag === lastTag,
  );
  if (index < 0) throw new Error(`Missing migration ${lastTag}`);
  const target = mkdtempSync(join(tmpdir(), "settlement-fee-migrations-"));
  cpSync(migrations, target, { recursive: true });
  writeFileSync(
    join(target, "meta/_journal.json"),
    JSON.stringify({
      ...journal,
      entries: journal.entries.slice(0, index + 1),
    }),
  );
  return target;
}

beforeAll(async () => {
  admin = createDatabaseConnection({ target: "test" });
  await verifyDatabaseConnection(admin);
  if (!isLocalDatabaseUrl(admin.config.url))
    throw new Error("Scratch migration databases are created only locally");
  scratchName = `entrelacos_settlement_fees_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  await admin.pool.query(`CREATE DATABASE "${scratchName}"`);
  const url = new URL(admin.config.url);
  url.pathname = `/${scratchName}`;
  scratch = new Pool({ connectionString: url.toString() });
  folder = migrationsUpTo("0034_card_settlement_checks");
});

afterAll(async () => {
  await scratch?.end();
  if (scratchName)
    await admin?.pool.query(`DROP DATABASE IF EXISTS "${scratchName}"`);
  await admin?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
});

describe("0035 card settlement fees migration", () => {
  it("adds nullable fee columns over 0034 without a backfill and rejects negative values", async () => {
    if (!scratch) throw new Error("Scratch database unavailable");
    const pool = scratch;
    await migrate(drizzle(pool), { migrationsFolder: folder });
    const client = await pool.connect();
    try {
      // The payment chain's foreign keys are not the subject here.
      await client.query("SET session_replication_role = replica");
      await client.query(
        `INSERT INTO gift_card_settlement (id, site_id, account_id, environment, payment_id, charge_reference,
           recipient_reference, captured_at, expected_release_on, state, anticipation_fee_cents, attempts)
         VALUES ('settlement-1', 'site-1', 'account-1', 'live', 'payment-1', 'ch_one', 'rp_one',
           '2026-12-02T01:19:00Z', '2026-12-03', 'ANTICIPATED', 30, 1)`,
      );
      await client.query("SET session_replication_role = origin");
    } finally {
      client.release();
    }

    await migrate(drizzle(pool), { migrationsFolder: migrations });

    const columns = await pool.query(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns
       WHERE table_name = 'gift_card_settlement' AND column_name = ANY($1) ORDER BY column_name`,
      [
        [
          "couple_fee_cents",
          "couple_net_cents",
          "fee_read_attempts",
          "fee_retry_at",
          "fees_observed_at",
          "platform_amount_cents",
          "platform_anticipation_fee_cents",
          "platform_fee_cents",
          "predicted_anticipation_days",
        ],
      ],
    );
    expect(columns.rows).toEqual([
      {
        column_name: "couple_fee_cents",
        data_type: "integer",
        is_nullable: "YES",
      },
      {
        column_name: "couple_net_cents",
        data_type: "integer",
        is_nullable: "YES",
      },
      {
        column_name: "fee_read_attempts",
        data_type: "integer",
        is_nullable: "YES",
      },
      {
        column_name: "fee_retry_at",
        data_type: "timestamp with time zone",
        is_nullable: "YES",
      },
      {
        column_name: "fees_observed_at",
        data_type: "timestamp with time zone",
        is_nullable: "YES",
      },
      {
        column_name: "platform_amount_cents",
        data_type: "integer",
        is_nullable: "YES",
      },
      {
        column_name: "platform_anticipation_fee_cents",
        data_type: "integer",
        is_nullable: "YES",
      },
      {
        column_name: "platform_fee_cents",
        data_type: "integer",
        is_nullable: "YES",
      },
      {
        column_name: "predicted_anticipation_days",
        data_type: "ARRAY",
        is_nullable: "YES",
      },
    ]);
    const existing = await pool.query(
      `SELECT anticipation_fee_cents, couple_fee_cents, couple_net_cents, platform_amount_cents,
         platform_fee_cents, platform_anticipation_fee_cents, predicted_anticipation_days, fees_observed_at
       FROM gift_card_settlement WHERE id = 'settlement-1'`,
    );
    expect(existing.rows).toEqual([
      {
        anticipation_fee_cents: 30,
        couple_fee_cents: null,
        couple_net_cents: null,
        platform_amount_cents: null,
        platform_fee_cents: null,
        platform_anticipation_fee_cents: null,
        predicted_anticipation_days: null,
        fees_observed_at: null,
      },
    ]);

    await pool.query(
      `UPDATE gift_card_settlement SET couple_fee_cents = 0, couple_net_cents = 997,
         platform_amount_cents = 153, platform_fee_cents = 31, platform_anticipation_fee_cents = 4,
         predicted_anticipation_days = '{32}', fees_observed_at = now()
       WHERE id = 'settlement-1'`,
    );
    for (const assignment of [
      "couple_fee_cents = -1",
      "couple_net_cents = -1",
      "platform_amount_cents = -1",
      "platform_fee_cents = -1",
      "platform_anticipation_fee_cents = -1",
      "predicted_anticipation_days = '{32,-1}'",
      "fee_read_attempts = -1",
    ])
      await expect(
        pool.query(
          `UPDATE gift_card_settlement SET ${assignment} WHERE id = 'settlement-1'`,
        ),
        assignment,
      ).rejects.toMatchObject({ code: "23514" });
  });
});
