/**
 * Central env access. All secrets stay server-side.
 * Missing optional keys must not break `next build`.
 */

function requiredInRuntime(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  appUrl: process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000",

  get databaseUrl() {
    return requiredInRuntime("DATABASE_URL", process.env.DATABASE_URL);
  },

  get redisUrl() {
    return process.env.REDIS_URL ?? "redis://localhost:6379";
  },

  get betterAuthSecret() {
    return requiredInRuntime("BETTER_AUTH_SECRET", process.env.BETTER_AUTH_SECRET);
  },

  get betterAuthUrl() {
    return process.env.BETTER_AUTH_URL ?? this.appUrl;
  },

  get tokenEncryptionKey() {
    return requiredInRuntime(
      "TOKEN_ENCRYPTION_KEY",
      process.env.TOKEN_ENCRYPTION_KEY,
    );
  },

  googleGenerativeAiApiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? "",

  loyverse: {
    clientId: process.env.LOYVERSE_CLIENT_ID ?? "",
    clientSecret: process.env.LOYVERSE_CLIENT_SECRET ?? "",
    /** Personal Access Token (Ficha de Acceso) for local/dev Bearer smoke only. */
    accessToken: process.env.LOYVERSE_ACCESS_TOKEN ?? "",
    /**
     * Back Office (r.loyverse.com) owner login — server-only.
     * Never log these values.
     */
    email: process.env.LOYVERSE_EMAIL ?? "",
    password: process.env.LOYVERSE_PASSWORD ?? "",
    redirectUri:
      process.env.LOYVERSE_REDIRECT_URI ??
      "http://localhost:3000/api/integrations/loyverse/oauth/callback",
    scopes:
      process.env.LOYVERSE_SCOPES ??
      [
        "CUSTOMERS_READ",
        "CUSTOMERS_WRITE",
        "EMPLOYEES_READ",
        "ITEMS_READ",
        "ITEMS_WRITE",
        "INVENTORY_READ",
        "INVENTORY_WRITE",
        "MERCHANT_READ",
        "PAYMENT_TYPES_READ",
        "POS_DEVICES_READ",
        "POS_DEVICES_WRITE",
        "RECEIPTS_READ",
        "RECEIPTS_WRITE",
        "SHIFTS_READ",
        "STORES_READ",
        "SUPPLIERS_READ",
        "SUPPLIERS_WRITE",
        "TAXES_READ",
        "TAXES_WRITE",
      ].join(" "),
  },
};

export function isGeminiConfigured(): boolean {
  return Boolean(env.googleGenerativeAiApiKey);
}

/** OAuth app credentials (production multi-merchant path). */
export function isLoyverseConfigured(): boolean {
  return Boolean(env.loyverse.clientId && env.loyverse.clientSecret);
}

/** Local/dev Personal Access Token (Bearer) — not a substitute for OAuth in production. */
export function isLoyversePatConfigured(): boolean {
  return Boolean(env.loyverse.accessToken);
}

/** Back Office email/password for undocumented r.loyverse.com ownercab sync. */
export function isLoyverseBackofficeConfigured(): boolean {
  return Boolean(env.loyverse.email && env.loyverse.password);
}

/** Prefer OAuth when both are set; PAT is for local smoke tests. */
export function getLoyverseAccessTokenForLocal(): string | null {
  if (env.loyverse.accessToken) return env.loyverse.accessToken;
  return null;
}
