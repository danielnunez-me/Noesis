/**
 * Defensive HTTP client for Loyverse Back Office ownercab endpoints.
 */
import {
  LOYVERSE_BO_DEFAULT_PAGE_LIMIT,
  LOYVERSE_BO_MAX_PAGES,
  LOYVERSE_BO_PAGE_DELAY_MS,
  LOYVERSE_BO_PATHS,
} from "./constants";
import { boFetch, ensureBoSession } from "./session";
import {
  asNumber,
  asRecord,
  asString,
  extractListRows,
  isBoOk,
  type BoJson,
  type BoListResult,
  type BoResourceKind,
} from "./types";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function parseJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(
      `Back Office ${res.url} devolvió no-JSON (HTTP ${res.status}).`,
    );
  }
}

export async function boPost(
  path: string,
  body: Record<string, unknown>,
): Promise<{ status: number; json: unknown }> {
  await ensureBoSession();
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const res = await boFetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : Math.min(60_000, 1000 * 2 ** (attempt - 1));
      await res.text().catch(() => "");
      if (attempt >= maxAttempts) {
        throw new Error(`Back Office 429 en ${path} tras ${maxAttempts} reintentos`);
      }
      await sleep(wait);
      continue;
    }
    const json = await parseJson(res);
    if (res.status === 401 || res.status === 403) {
      // boFetch already retried auth once; surface clearly.
      throw new Error(
        `Back Office sin autorización (HTTP ${res.status}) en ${path}.`,
      );
    }
    if (!res.ok) {
      const root = asRecord(json);
      const msg =
        asString(root?.message) ??
        asString(root?.error) ??
        `HTTP ${res.status}`;
      throw new Error(`Back Office ${path}: ${msg}`);
    }
    return { status: res.status, json };
  }
  throw new Error(`Back Office ${path}: agotados reintentos`);
}

async function paginateList(
  path: string,
  baseBody: Record<string, unknown>,
  opts?: { maxPages?: number; pageDelayMs?: number; limit?: number },
): Promise<BoListResult> {
  const limit = opts?.limit ?? LOYVERSE_BO_DEFAULT_PAGE_LIMIT;
  const maxPages = opts?.maxPages ?? LOYVERSE_BO_MAX_PAGES;
  const delay = opts?.pageDelayMs ?? LOYVERSE_BO_PAGE_DELAY_MS;
  const rows: BoJson[] = [];
  let lastRaw: BoJson = {};
  let page = 0;

  while (page < maxPages) {
    const { json } = await boPost(path, {
      ...baseBody,
      limit,
      offset: page * limit,
    });
    lastRaw = asRecord(json) ?? {};
    const batch = extractListRows(json);
    rows.push(...batch);
    if (batch.length < limit) break;
    page += 1;
    if (delay > 0) await sleep(delay);
  }

  return {
    ok: isBoOk(lastRaw) || rows.length > 0,
    rows,
    raw: lastRaw,
    message: asString(lastRaw.message) ?? undefined,
  };
}

export async function listPurchaseOrders(params?: {
  search?: string;
  status?: string | null;
  outletId?: string | number | null;
  supplier?: string | number | null;
}): Promise<BoListResult> {
  return paginateList(LOYVERSE_BO_PATHS.purchaseList, {
    search: params?.search ?? "",
    status: params?.status ?? null,
    outletId: params?.outletId ?? null,
    supplier: params?.supplier ?? null,
  });
}

export async function getPurchaseOrderDetail(id: string | number) {
  return boPost(LOYVERSE_BO_PATHS.purchaseDetail, { id });
}

export async function listStockAdjustments(params?: {
  search?: string;
  reason?: string | null;
  outletId?: string | number | null;
}): Promise<BoListResult> {
  return paginateList(LOYVERSE_BO_PATHS.adjustmentList, {
    search: params?.search ?? "",
    reason: params?.reason ?? null,
    outletId: params?.outletId ?? null,
  });
}

export async function getStockAdjustmentDetail(id: string | number) {
  return boPost(LOYVERSE_BO_PATHS.adjustmentDetail, { id });
}

export async function listInventoryCounts(params?: {
  search?: string;
  status?: string | null;
  outletId?: string | number | null;
}): Promise<BoListResult> {
  return paginateList(LOYVERSE_BO_PATHS.inventoryCountList, {
    search: params?.search ?? "",
    status: params?.status ?? null,
    outletId: params?.outletId ?? null,
  });
}

export async function getInventoryCountDetail(id: string | number) {
  return boPost(LOYVERSE_BO_PATHS.inventoryCountDetail, { id });
}

let cachedBoTzName: string | null = null;

async function resolveBoTzName(): Promise<string> {
  if (cachedBoTzName) return cachedBoTzName;
  try {
    const { json } = await boPost("/data/ownercab/getAccountInfo", {});
    const tz = asString(asRecord(json)?.timeZoneName);
    if (tz) {
      cachedBoTzName = tz;
      return tz;
    }
  } catch {
    /* fall through */
  }
  cachedBoTzName = "America/Caracas";
  return cachedBoTzName;
}

/**
 * Loyverse gettimecards / gettimecardsreport expect epoch-millis dates.
 * YMD strings return a generic 500 from ownercab.
 */
async function defaultTimecardPeriod(days = 90) {
  const end = new Date();
  const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return {
    startDate: start.getTime(),
    endDate: end.getTime(),
    customPeriod: true,
    predefinedPeriod: {
      periodName: null as string | null,
      period: null as string | null,
    },
    tzName: await resolveBoTzName(),
    startWeek: 0,
  };
}

function parseTimecardInstant(raw: string | number | undefined, fallbackMs: number): number {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw > 1e9 ? raw : raw * 1000;
  }
  if (typeof raw === "string" && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && /^\d+(\.\d+)?$/.test(raw.trim())) {
      return asNum > 1e12 ? asNum : asNum > 1e9 ? asNum : asNum * 1000;
    }
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallbackMs;
}

export async function listTimecards(params?: {
  startDate?: string | number;
  endDate?: string | number;
  merchantsIds?: Array<string | number> | null;
  outletsIds?: Array<string | number> | null;
}): Promise<BoListResult> {
  const period = await defaultTimecardPeriod();
  if (params?.startDate != null) {
    period.startDate = parseTimecardInstant(params.startDate, period.startDate);
  }
  if (params?.endDate != null) {
    period.endDate = parseTimecardInstant(params.endDate, period.endDate);
  }
  return paginateList(LOYVERSE_BO_PATHS.timecardsList, {
    ...period,
    merchantsIds: params?.merchantsIds ?? null,
    outletsIds: params?.outletsIds ?? null,
  });
}

export async function getTimecardById(id: string | number) {
  return boPost(LOYVERSE_BO_PATHS.timecardById, { id });
}

export async function listTimeclockReport(params?: {
  startDate?: string | number;
  endDate?: string | number;
  merchantsIds?: Array<string | number> | null;
  outletsIds?: Array<string | number> | null;
}): Promise<BoListResult> {
  const period = await defaultTimecardPeriod();
  if (params?.startDate != null) {
    period.startDate = parseTimecardInstant(params.startDate, period.startDate);
  }
  if (params?.endDate != null) {
    period.endDate = parseTimecardInstant(params.endDate, period.endDate);
  }
  return paginateList(LOYVERSE_BO_PATHS.timeclockReport, {
    ...period,
    merchantsIds: params?.merchantsIds ?? null,
    outletsIds: params?.outletsIds ?? null,
  });
}

export async function writeBoResource(
  kind: BoResourceKind,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; json: unknown; message: string }> {
  // Purchase orders: no Loyverse edit/delete from Datos (local-only mirrors).
  // POS allows create / receive / cancel-if-unreceived via dedicated flows only.
  if (kind === "purchase_orders") {
    return {
      ok: false,
      json: null,
      message:
        "Órdenes de compra: edición/borrado solo local en Noesis (sin escritura a Loyverse).",
    };
  }
  const path =
    kind === "stock_adjustments"
        ? LOYVERSE_BO_PATHS.adjustmentCreate
        : kind === "inventory_counts"
          ? asString(payload.id) || asNumber(payload.id)
            ? LOYVERSE_BO_PATHS.inventoryCountEdit
            : LOYVERSE_BO_PATHS.inventoryCountCreate
          : kind === "timecards"
            ? asString(payload.id) || asNumber(payload.id)
              ? LOYVERSE_BO_PATHS.timecardEdit
              : LOYVERSE_BO_PATHS.timecardCreate
            : null;
  if (!path) {
    return {
      ok: false,
      json: null,
      message: "Recurso Back Office no escribible desde Datos.",
    };
  }
  const { json } = await boPost(path, payload);
  const ok = isBoOk(json);
  const root = asRecord(json);
  return {
    ok,
    json,
    message:
      asString(root?.message) ??
      (ok ? "Guardado en Loyverse Back Office" : "Back Office rechazó el guardado"),
  };
}
