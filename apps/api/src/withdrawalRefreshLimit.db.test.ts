import {
  createDatabaseConnection,
  verifyDatabaseConnection,
} from "@entrelacos/database";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createFinancialReauthenticationRateLimit } from "./financialReauthenticationRateLimit";

it("holds one provider refresh per withdrawal per minute across API instances", async () => {
  const connection = createDatabaseConnection({ target: "test" });
  try {
    await verifyDatabaseConnection(connection);
    const policy = {
      maxAttempts: 1,
      windowMs: 60_000,
      namespace: "withdrawal-provider-refresh-v1" as const,
    };
    // Two instances share only the database.
    const first = createFinancialReauthenticationRateLimit(
      connection.db,
      policy,
    );
    const second = createFinancialReauthenticationRateLimit(
      connection.db,
      policy,
    );
    const operation = `operation-${crypto.randomUUID()}`;
    try {
      const results = await Promise.all([
        first.consume(operation),
        second.consume(operation),
      ]);
      expect(results.filter(Boolean)).toHaveLength(1);
      await expect(first.consume(operation)).resolves.toBe(false);
      await expect(second.consume(`${operation}-other`)).resolves.toBe(true);
    } finally {
      await connection.db.execute(
        sql`DELETE FROM verification WHERE identifier = 'withdrawal-provider-refresh-v1'`,
      );
    }
  } finally {
    await connection.close();
  }
});
