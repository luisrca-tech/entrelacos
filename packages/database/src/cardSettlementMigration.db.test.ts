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

// Applies 0000–0033 to a scratch database, seeds the rows production holds
// before 0034, then applies 0034 and checks its live-only backfill.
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
  const target = mkdtempSync(join(tmpdir(), "settlement-migrations-"));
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
  scratchName = `entrelacos_settlement_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  await admin.pool.query(`CREATE DATABASE "${scratchName}"`);
  const url = new URL(admin.config.url);
  url.pathname = `/${scratchName}`;
  scratch = new Pool({ connectionString: url.toString() });
  folder = migrationsUpTo("0033_legacy_data_and_alerts");
});

afterAll(async () => {
  await scratch?.end();
  if (scratchName)
    await admin?.pool.query(`DROP DATABASE IF EXISTS "${scratchName}"`);
  await admin?.close();
  if (folder) rmSync(folder, { recursive: true, force: true });
});

describe("0034 card settlement checks migration", () => {
  it("applies on top of 0033 and backfills due checks for live card credits and accounts only", async () => {
    if (!scratch) throw new Error("Scratch database unavailable");
    const pool = scratch;
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder: folder });
    const client = await pool.connect();
    const q = (text: string, values: unknown[] = []) =>
      client.query(text, values);
    try {
      // Seed only the rows the backfill reads; the quote/order chain's other
      // foreign keys are not the subject here, so their triggers are off
      // while seeding (the new tables' keys are checked by the migration).
      await q("SET session_replication_role = replica");
      async function account(
        id: string,
        environment: string,
        state = "APPROVED",
      ) {
        await q(
          `INSERT INTO site (id, repository_slug, provisioning_key, display_name, partner_one_name, partner_two_name,
             event_date)
           VALUES ($1, $1, $1, 'Settlement fixture', 'A', 'B', '2027-05-22')`,
          [`site-${id}`],
        );
        await q(
          `INSERT INTO receiving_account (id, site_id, environment, provider, account_reference, recipient_reference,
             provider_account_state, is_current)
           VALUES ($1, $2, $3, 'PAGARME', $4, $4, $5, true)`,
          [
            id,
            `site-${id}`,
            environment,
            `rp_${id.replaceAll("-", "")}`,
            state,
          ],
        );
      }
      async function payment(input: {
        id: string;
        account: string;
        environment: string;
        method: "PIX" | "CREDIT_CARD";
        credited?: boolean;
        observedAt?: string;
      }) {
        const site = `site-${input.account}`;
        await q(
          `INSERT INTO gift_quote_record (id, site_id, account_id, environment, gift_id, destination_version, method,
             nominal_cents, commission_cents, processing_cents, total_cents, policy_version, snapshot, expires_at)
           VALUES ($1, $2, $3, $4, 'gift', 1, $5, 1000, 20, 160, 1180, 'policy', $6, now() + interval '1 hour')`,
          [
            `quote-${input.id}`,
            site,
            input.account,
            input.environment,
            input.method,
            JSON.stringify({
              quote: {},
              gift: {},
              receiving: {},
              pricing: {},
              createdAt: "2026-12-01T00:00:00Z",
              expiresAt: "2026-12-01T00:05:00Z",
            }),
          ],
        );
        await q(
          `INSERT INTO gift_order (id, site_id, account_id, environment, quote_id, request_id, request_hash,
             recovery_token_hash)
           VALUES ($1, $2, $3, $4, $5, $1, $6, $6)`,
          [
            `order-${input.id}`,
            site,
            input.account,
            input.environment,
            `quote-${input.id}`,
            "a".repeat(64),
          ],
        );
        await q(
          `INSERT INTO gift_payment_record (id, site_id, account_id, environment, order_id, attempt_id,
             provider_payment_reference, provider_status, verification_status, observed_at, gross_cents,
             processing_cents, commission_cents, recipient_net_cents, split_provider_reference, split_fixed_cents,
             anticipation_cents, platform_net_cents)
           VALUES ($1, $2, $3, $4, $5, 'attempt', $6, 'RECEIVED', 'VERIFIED', $7, 1180, 160, 20, 1000, $8, 1027,
             27, 153)`,
          [
            input.id,
            site,
            input.account,
            input.environment,
            `order-${input.id}`,
            `ch_${input.id.replaceAll("-", "")}`,
            input.observedAt ?? "2026-12-02T01:19:00Z",
            `rp_${input.account.replaceAll("-", "")}`,
          ],
        );
        if (input.credited ?? true)
          await q(
            `INSERT INTO financial_ledger_entry (id, site_id, account_id, environment, effect_key, kind, direction,
               currency, amount_cents, payment_id)
             VALUES ($1, $2, $3, $4, $5, 'GIFT_RECEIVED', 'CREDIT', 'BRL', 1000, $6)`,
            [
              `ledger-${input.id}`,
              site,
              input.account,
              input.environment,
              `effect-${input.id}`,
              input.id,
            ],
          );
      }
      await account("live-a", "live");
      await account("live-pending", "live", "UNDER_REVIEW");
      await account("sandbox-a", "sandbox");
      // Captured Tuesday 2026-12-01 at 22:19 in Brasília.
      await payment({
        id: "live-card",
        account: "live-a",
        environment: "live",
        method: "CREDIT_CARD",
      });
      // Captured Friday: released the next Tuesday.
      await payment({
        id: "live-card-friday",
        account: "live-a",
        environment: "live",
        method: "CREDIT_CARD",
        observedAt: "2026-12-04T15:00:00Z",
      });
      await payment({
        id: "live-pix",
        account: "live-a",
        environment: "live",
        method: "PIX",
      });
      await payment({
        id: "live-card-uncredited",
        account: "live-a",
        environment: "live",
        method: "CREDIT_CARD",
        credited: false,
      });
      await payment({
        id: "sandbox-card",
        account: "sandbox-a",
        environment: "sandbox",
        method: "CREDIT_CARD",
      });
      await q("SET session_replication_role = origin");
    } finally {
      client.release();
    }

    await migrate(db, { migrationsFolder: migrations });

    const settlements = await pool.query(
      `SELECT payment_id, charge_reference, recipient_reference, environment, state, captured_at,
         expected_release_on::text AS expected, attempts, installments, next_check_at <= now() AS due
       FROM gift_card_settlement ORDER BY payment_id`,
    );
    expect(settlements.rows).toEqual([
      {
        payment_id: "live-card",
        charge_reference: "ch_livecard",
        recipient_reference: "rp_livea",
        environment: "live",
        state: "SCHEDULED",
        captured_at: new Date("2026-12-02T01:19:00Z"),
        expected: "2026-12-03",
        attempts: 0,
        installments: [],
        due: true,
      },
      expect.objectContaining({
        payment_id: "live-card-friday",
        expected: "2026-12-08",
        due: true,
      }),
    ]);
    const checks = await pool.query(
      `SELECT account_id, recipient_reference, state, reapply_allowed, next_check_at <= now() AS due
       FROM receiving_anticipation_check ORDER BY account_id`,
    );
    expect(checks.rows).toEqual([
      {
        account_id: "live-a",
        recipient_reference: "rp_livea",
        state: "UNVERIFIED",
        reapply_allowed: false,
        due: true,
      },
    ]);
    // Re-running the backfill statements adds nothing.
    const sql = readFileSync(
      join(migrations, "0034_card_settlement_checks.sql"),
      "utf8",
    ).split("--> statement-breakpoint");
    for (const statement of sql.filter((text) => text.includes("INSERT INTO")))
      await pool.query(statement);
    expect(
      (await pool.query("SELECT count(*)::int AS n FROM gift_card_settlement"))
        .rows[0].n,
    ).toBe(2);
  });
});
