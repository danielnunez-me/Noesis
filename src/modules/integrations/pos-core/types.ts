/**
 * Pluggable POS connector contract.
 * Loyverse is the first implementation — do not invent provider endpoints.
 */

export type PosProvider = "loyverse";

export type PosWebhookEvent =
  | "inventory_levels.update"
  | "items.update"
  | "customers.update"
  | "receipts.update"
  | "shifts.create";

export type PosAuthTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scopes?: string[];
};

export interface PosConnector {
  readonly provider: PosProvider;

  getAuthorizeUrl(params: {
    state: string;
    redirectUri: string;
    scopes: string[];
  }): string;

  exchangeCode(params: {
    code: string;
    redirectUri: string;
  }): Promise<PosAuthTokens>;

  refreshAuth(refreshToken: string): Promise<PosAuthTokens>;

  /** Pull stubs — implemented per resource against official APIs only. */
  pullMerchant?(accessToken: string): Promise<unknown>;
  pullStores?(accessToken: string, cursor?: string): Promise<unknown>;
  pullItems?(accessToken: string, cursor?: string): Promise<unknown>;
  pullInventory?(accessToken: string, cursor?: string): Promise<unknown>;
  pullReceipts?(accessToken: string, cursor?: string): Promise<unknown>;

  registerWebhooks?(params: {
    accessToken: string;
    url: string;
    events: PosWebhookEvent[];
  }): Promise<string[]>;

  verifyWebhook?(params: {
    rawBody: string | Buffer;
    signatureHeader: string | null;
  }): boolean;
}
