import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";

/**
 * Better Auth — email/password MVP (pragmatic for Coolify self-host).
 * Magic link can be added later via Better Auth plugins.
 *
 * Lazy init so build without secrets does not crash.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _auth: any = null;

export function getAuth() {
  if (_auth) return _auth as ReturnType<typeof createAuth>;

  _auth = createAuth();
  return _auth as ReturnType<typeof createAuth>;
}

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL =
    process.env.BETTER_AUTH_URL ??
    process.env.APP_URL ??
    "http://localhost:3000";

  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is required at runtime");
  }

  return betterAuth({
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    secret,
    baseURL,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
    },
    trustedOrigins: [baseURL],
  });
}
