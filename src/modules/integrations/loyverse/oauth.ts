import { createHmac, timingSafeEqual } from "node:crypto";
import { env, isLoyverseConfigured } from "@/lib/env";
import type { PosAuthTokens, PosConnector } from "@/modules/integrations/pos-core/types";
import {
  LOYVERSE_API_BASE,
  LOYVERSE_AUTHORIZE_URL,
  LOYVERSE_PATHS,
  LOYVERSE_TOKEN_URL,
  LOYVERSE_WEBHOOK_EVENTS,
} from "./constants";

/**
 * Loyverse OAuth + HTTP client skeleton.
 * Token exchange and signed webhook verify follow official docs.
 * Resource pull methods are stubs until sync Phase 1 jobs land.
 */
export class LoyverseConnector implements PosConnector {
  readonly provider = "loyverse" as const;

  getAuthorizeUrl(params: {
    state: string;
    redirectUri: string;
    scopes: string[];
  }): string {
    assertConfigured();
    const url = new URL(LOYVERSE_AUTHORIZE_URL);
    url.searchParams.set("client_id", env.loyverse.clientId);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("redirect_uri", params.redirectUri);
    url.searchParams.set("scope", params.scopes.join(" "));
    url.searchParams.set("state", params.state);
    return url.toString();
  }

  async exchangeCode(params: {
    code: string;
    redirectUri: string;
  }): Promise<PosAuthTokens> {
    assertConfigured();
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: params.code,
      redirect_uri: params.redirectUri,
      client_id: env.loyverse.clientId,
      client_secret: env.loyverse.clientSecret,
    });
    return this.tokenRequest(body);
  }

  async refreshAuth(refreshToken: string): Promise<PosAuthTokens> {
    assertConfigured();
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: env.loyverse.clientId,
      client_secret: env.loyverse.clientSecret,
    });
    return this.tokenRequest(body);
  }

  /** Official GET /merchant/ */
  async pullMerchant(accessToken: string): Promise<unknown> {
    return this.apiGet(LOYVERSE_PATHS.merchant, accessToken);
  }

  async pullStores(accessToken: string, cursor?: string): Promise<unknown> {
    return this.apiGet(LOYVERSE_PATHS.stores, accessToken, { cursor });
  }

  async pullItems(accessToken: string, cursor?: string): Promise<unknown> {
    return this.apiGet(LOYVERSE_PATHS.items, accessToken, { cursor });
  }

  async pullInventory(accessToken: string, cursor?: string): Promise<unknown> {
    return this.apiGet(LOYVERSE_PATHS.inventory, accessToken, { cursor });
  }

  async pullReceipts(accessToken: string, cursor?: string): Promise<unknown> {
    return this.apiGet(LOYVERSE_PATHS.receipts, accessToken, { cursor });
  }

  /**
   * Official cursor pagination helper (limit ≤ 250).
   * Calls only documented paths; does not invent endpoints.
   * `maxPages` caps work for large histories (default 400).
   * Prefer `forEachPage` for large histories to avoid holding all rows in RAM.
   */
  async listAllPages(
    accessToken: string,
    path: string,
    collectionKey: string,
    query?: Record<string, string | undefined>,
    opts?: { maxPages?: number },
  ): Promise<{
    rows: Record<string, unknown>[];
    nextCursor: string | null;
    pages: number;
  }> {
    const items: Record<string, unknown>[] = [];
    let nextCursor: string | null = null;
    let pages = 0;
    await this.forEachPage(
      accessToken,
      path,
      collectionKey,
      query,
      {
        maxPages: opts?.maxPages ?? 400,
        strict: true,
        onPage: async (batch, meta) => {
          items.push(...batch);
          nextCursor = meta.nextCursor;
          pages = meta.page;
        },
      },
    );
    return { rows: items, nextCursor, pages };
  }

  /**
   * Stream official cursor pages (limit=250) without buffering the full history.
   * Invokes `onPage` after each GET so callers can upsert and discard.
   */
  async forEachPage(
    accessToken: string,
    path: string,
    collectionKey: string,
    query: Record<string, string | undefined> | undefined,
    opts: {
      maxPages?: number;
      /** Pause between pages to stay under official 300 req / 300s. */
      pageDelayMs?: number;
      /** Fail when the response lacks the collection instead of reading it as empty. */
      strict?: boolean;
      onPage: (
        rows: Record<string, unknown>[],
        meta: { page: number; nextCursor: string | null },
      ) => Promise<void> | void;
    },
  ): Promise<{ pages: number; nextCursor: string | null }> {
    let cursor: string | undefined;
    const maxPages = opts.maxPages ?? 500;
    const pageDelayMs = opts.pageDelayMs ?? 250;
    let pageCount = 0;
    let nextCursor: string | null = null;
    do {
      pageCount += 1;
      const page = (await this.apiGet(path, accessToken, {
        ...query,
        limit: "250",
        cursor,
      })) as Record<string, unknown>;
      const batchRaw = page?.[collectionKey];
      if (opts.strict && !Array.isArray(batchRaw)) {
        throw new Error(
          `Loyverse API ${path}: respuesta inesperada sin la lista "${collectionKey}".`,
        );
      }
      const batch: Record<string, unknown>[] = [];
      if (Array.isArray(batchRaw)) {
        for (const row of batchRaw) {
          if (row && typeof row === "object") {
            batch.push(row as Record<string, unknown>);
          }
        }
      }
      cursor =
        typeof page.cursor === "string" && page.cursor.length > 0
          ? page.cursor
          : undefined;
      nextCursor = cursor ?? null;
      await opts.onPage(batch, { page: pageCount, nextCursor });
      if (cursor && pageCount < maxPages && pageDelayMs > 0) {
        await sleep(pageDelayMs);
      }
    } while (cursor && pageCount < maxPages);
    return { pages: pageCount, nextCursor };
  }

  /**
   * Register webhooks via POST /webhooks/ (official).
   * Stub returns empty until connection flow is completed.
   */
  async registerWebhooks(params: {
    accessToken: string;
    url: string;
    events: (typeof LOYVERSE_WEBHOOK_EVENTS)[number][];
  }): Promise<string[]> {
    // Implementation: POST each event to LOYVERSE_PATHS.webhooks with HTTPS callback URL.
    void params;
    return [];
  }

  /**
   * Official: X-Loyverse-Signature = lowercase hex HMAC-SHA1(rawBody, clientSecret)
   * Only present for webhooks created with OAuth2 app tokens.
   */
  verifyWebhook(params: {
    rawBody: string | Buffer;
    signatureHeader: string | null;
  }): boolean {
    if (!params.signatureHeader || !env.loyverse.clientSecret) {
      return false;
    }
    const expected = createHmac("sha1", env.loyverse.clientSecret)
      .update(params.rawBody)
      .digest("hex");
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(params.signatureHeader, "utf8");
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  private async tokenRequest(body: URLSearchParams): Promise<PosAuthTokens> {
    const res = await fetch(LOYVERSE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Loyverse token error ${res.status}: ${text}`);
    }
    const json = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: json.expires_in
        ? new Date(Date.now() + json.expires_in * 1000)
        : undefined,
      scopes: json.scope?.split(/\s+/).filter(Boolean),
    };
  }

  /**
   * Official write: POST to collection path creates or updates when `id` is set.
   * Never invent bodies — callers must send documented fields only.
   */
  async apiPost(
    path: string,
    accessToken: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    return this.apiWrite("POST", path, accessToken, body);
  }

  /** Official soft-delete: DELETE /{resource}/{id}. */
  async apiDelete(path: string, accessToken: string): Promise<unknown> {
    return this.apiWrite("DELETE", path, accessToken);
  }

  private async apiGet(
    path: string,
    accessToken: string,
    query?: Record<string, string | undefined>,
  ): Promise<unknown> {
    const url = new URL(`${LOYVERSE_API_BASE}${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v) url.searchParams.set(k, v);
      }
    }
    const maxAttempts = 6;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45_000);
      try {
        let res: Response;
        try {
          res = await fetch(url, {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: controller.signal,
          });
        } catch (err) {
          if (attempt >= 3) throw err;
          await sleep(1000 * 2 ** (attempt - 1));
          continue;
        }
        if (res.status >= 500 && attempt < 3) {
          await res.text().catch(() => "");
          await sleep(1000 * 2 ** (attempt - 1));
          continue;
        }
        if (res.status === 429) {
          const retryAfterHeader = res.headers.get("retry-after");
          const retryAfterSec = Number(retryAfterHeader);
          const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? retryAfterSec * 1000
            : Math.min(60_000, 1000 * 2 ** (attempt - 1));
          await res.text().catch(() => "");
          if (attempt >= maxAttempts) {
            throw new Error(
              `Loyverse API ${path} 429: rate limit after ${maxAttempts} retries`,
            );
          }
          await sleep(waitMs);
          continue;
        }
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`Loyverse API ${path} ${res.status}: ${text}`);
        }
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error(`Loyverse API ${path}: exhausted retries`);
  }

  private async apiWrite(
    method: "POST" | "DELETE",
    path: string,
    accessToken: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> {
    const url = `${LOYVERSE_API_BASE}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Loyverse API ${method} ${path} ${res.status}: ${text}`);
      }
      if (res.status === 204) return { ok: true };
      const text = await res.text();
      if (!text) return { ok: true };
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return { ok: true, raw: text };
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

export const loyverseConnector = new LoyverseConnector();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assertConfigured() {
  if (!isLoyverseConfigured()) {
    throw new Error(
      "Loyverse OAuth is not configured. Set LOYVERSE_CLIENT_ID and LOYVERSE_CLIENT_SECRET.",
    );
  }
}
