import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { PASSWORD_VERIFY_MAX_LENGTH } from "@entrelacos/contracts";
import {
  account,
  session,
  user,
  verification,
} from "@entrelacos/database/schema";
import { type BetterAuthOptions, betterAuth } from "better-auth";
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { trustedAdminOrigins } from "./adminOrigin";

export const AUTH_BASE_PATH = "/v1/auth";
export const ADMIN_SESSION_EXPIRES_IN = 60 * 60 * 24 * 7;

export type AuthDatabase = NodePgDatabase<Record<string, never>>;

export interface AuthFactoryOptions {
  db: AuthDatabase;
  secret: string;
  baseURL: string;
  adminOrigin: string;
}

function requiredSetting(value: string, name: string): string {
  if (!value.trim()) {
    throw new Error(`${name} is required for Better Auth`);
  }
  return value;
}

function authConfiguration(options: AuthFactoryOptions) {
  const secret = requiredSetting(options.secret, "secret");
  const baseURL = requiredSetting(options.baseURL, "baseURL");
  const adminOrigin = requiredSetting(options.adminOrigin, "adminOrigin");
  const db = options.db;

  return {
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: { user, session, account, verification },
      transaction: true,
    }),
    secret,
    baseURL,
    basePath: AUTH_BASE_PATH,
    trustedOrigins: trustedAdminOrigins(adminOrigin),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      autoSignIn: false,
      // Sign-in must keep accepting every password stored so far (up to 200).
      maxPasswordLength: PASSWORD_VERIFY_MAX_LENGTH,
    },
    user: {
      additionalFields: {
        role: {
          type: ["OWNER", "SITE_ADMIN", "SITE_ASSISTANT"],
          required: true,
          defaultValue: "SITE_ADMIN",
          input: false,
        },
        state: {
          type: ["PENDING", "ACTIVE", "DISABLED"],
          required: true,
          defaultValue: "PENDING",
          input: false,
        },
      },
    },
    session: {
      expiresIn: ADMIN_SESSION_EXPIRES_IN,
      disableSessionRefresh: true,
      cookieCache: { enabled: false },
      additionalFields: {
        lastActiveAt: {
          type: "date",
          required: false,
          input: false,
          returned: false,
          defaultValue: () => new Date(),
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (newSession) => {
            const [accountUser] = await db
              .select({ state: user.state })
              .from(user)
              .where(eq(user.id, newSession.userId))
              .limit(1);

            if (accountUser?.state !== "ACTIVE") {
              return false;
            }

            return { data: { lastActiveAt: new Date() } };
          },
        },
      },
    },
  } satisfies BetterAuthOptions;
}

export function createAuth(options: AuthFactoryOptions) {
  return betterAuth(authConfiguration(options));
}

// Internal GET session lookup only; never mount this instance's auth handler.
export function createSessionReadAuth(
  options: AuthFactoryOptions,
): ReturnType<typeof createAuth> {
  const configuration = authConfiguration(options);
  const readConfiguration = {
    ...configuration,
    session: { ...configuration.session, deferSessionRefresh: true },
  };
  return betterAuth<ReturnType<typeof authConfiguration>>(readConfiguration);
}
