import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getDb } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";

/**
 * Better Auth — email/password MVP (Coolify self-host).
 * Public sign-up disabled: only bootstrap owner + admins with members.manage
 * can create users via /api/admin/users (or npm run bootstrap:owner).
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

  const isDev = (process.env.NODE_ENV ?? "development") !== "production";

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
      disableSignUp: true,
    },
    /**
     * Try Live / local browsers often hit localhost while APP_URL is 127.0.0.1
     * (or a Coolify/proxy host). Accept static locals + env list + request Origin
     * in development / when BETTER_AUTH_TRUST_REQUEST_ORIGIN=1.
     */
    trustedOrigins: async (request) => {
      const origins = new Set<string>([
        baseURL,
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://0.0.0.0:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
      ]);

      const appUrl = process.env.APP_URL?.trim();
      if (appUrl) origins.add(appUrl);

      for (const part of (
        process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? ""
      ).split(",")) {
        const o = part.trim();
        if (o) origins.add(o);
      }

      const trustRequest =
        isDev || process.env.BETTER_AUTH_TRUST_REQUEST_ORIGIN === "1";
      if (trustRequest && request) {
        const origin = request.headers.get("origin");
        if (origin) origins.add(origin);

        const xfHost = request.headers.get("x-forwarded-host");
        const xfProto =
          request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
          "https";
        if (xfHost) {
          const host = xfHost.split(",")[0]?.trim();
          if (host) origins.add(`${xfProto}://${host}`);
        }

        const host = request.headers.get("host");
        if (host) {
          const proto =
            request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
            (host.includes("localhost") || host.startsWith("127.")
              ? "http"
              : "https");
          origins.add(`${proto}://${host}`);
        }
      }

      return [...origins];
    },
  });
}
