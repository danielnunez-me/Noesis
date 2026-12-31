/**
 * Loyverse Back Office session (email/password → cookies + XSRF).
 * Never logs credentials or cookie values.
 */
import { env, isLoyverseBackofficeConfigured } from "@/lib/env";
import {
  LOYVERSE_BO_ORIGIN,
  LOYVERSE_BO_PATHS,
} from "./constants";
import type { BoSessionSnapshot } from "./types";
import { asRecord, asString } from "./types";

type CookieMap = Map<string, string>;

type SessionState = {
  cookies: CookieMap;
  xsrfToken: string | null;
  loggedInAt: number;
  emailHint: string;
  /** In-flight login promise so concurrent 401s share one re-auth. */
  loginPromise: Promise<void> | null;
};

const globalKey = "__noesis_loyverse_bo_session__";

function getState(): SessionState {
  const g = globalThis as unknown as Record<string, SessionState | undefined>;
  if (!g[globalKey]) {
    g[globalKey] = {
      cookies: new Map(),
      xsrfToken: null,
      loggedInAt: 0,
      emailHint: "",
      loginPromise: null,
    };
  }
  return g[globalKey]!;
}

function parseSetCookie(headers: Headers, jar: CookieMap): void {
  // Node fetch may expose getSetCookie(); fall back to single header.
  const rawList =
    typeof (headers as Headers & { getSetCookie?: () => string[] })
      .getSetCookie === "function"
      ? (headers as Headers & { getSetCookie: () => string[] }).getSetCookie()
      : [];
  const fallback = headers.get("set-cookie");
  const lines = rawList.length
    ? rawList
    : fallback
      ? [fallback]
      : [];
  for (const line of lines) {
    const part = line.split(";")[0]?.trim();
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (!name) continue;
    jar.set(name, value);
    if (name === "XSRF-TOKEN" || name === "XSRF_TOKEN") {
      // Angular reads XSRF-TOKEN cookie; keep decoded form for header.
      try {
        getState().xsrfToken = decodeURIComponent(value);
      } catch {
        getState().xsrfToken = value;
      }
    }
  }
}

function cookieHeader(jar: CookieMap): string {
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function emailHint(email: string): string {
  const at = email.indexOf("@");
  if (at <= 1) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

async function rawFetch(
  path: string,
  init: RequestInit & { jar?: CookieMap } = {},
): Promise<Response> {
  const jar = init.jar ?? getState().cookies;
  const headers = new Headers(init.headers);
  headers.set("Origin", LOYVERSE_BO_ORIGIN);
  headers.set("Referer", `${LOYVERSE_BO_ORIGIN}/`);
  headers.set(
    "User-Agent",
    "NOESIS-BackOfficeSync/1.0 (+https://r.loyverse.com)",
  );
  const cookie = cookieHeader(jar);
  if (cookie) headers.set("Cookie", cookie);
  const xsrf = getState().xsrfToken;
  if (xsrf && !headers.has("X-XSRF-TOKEN")) {
    headers.set("X-XSRF-TOKEN", xsrf);
  }
  const { jar: _j, ...rest } = init;
  const res = await fetch(`${LOYVERSE_BO_ORIGIN}${path}`, {
    ...rest,
    headers,
    redirect: "manual",
    signal: rest.signal ?? AbortSignal.timeout(45_000),
  });
  parseSetCookie(res.headers, jar);
  return res;
}

async function warmSession(): Promise<void> {
  const jar = getState().cookies;
  await rawFetch(LOYVERSE_BO_PATHS.isLogged, {
    method: "GET",
    jar,
  });
}

async function doLogin(): Promise<void> {
  if (!isLoyverseBackofficeConfigured()) {
    throw new Error(
      "Back Office sin configurar: faltan LOYVERSE_EMAIL / LOYVERSE_PASSWORD.",
    );
  }
  const email = env.loyverse.email;
  const password = env.loyverse.password;
  // Never log email/password values.
  getState().emailHint = emailHint(email);

  await warmSession();

  const body = {
    email,
    password,
    type: "pos",
    rememberMe: true,
    lang: "eng",
    recaptchaResponse: "",
  };

  const res = await rawFetch(LOYVERSE_BO_PATHS.login, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(
      `Back Office login falló (HTTP ${res.status}): respuesta no JSON.`,
    );
  }
  const root = asRecord(json);
  const result = asString(root?.result)?.toLowerCase();
  const loginResult = asString(root?.loginResult)?.toLowerCase();

  if (!res.ok || result !== "ok" || (loginResult && loginResult !== "ok")) {
    const code = loginResult ?? result ?? `http_${res.status}`;
    // Do not echo server bodies that might contain PII.
    throw new Error(
      `Back Office login rechazado (${code}). Revisa LOYVERSE_EMAIL / LOYVERSE_PASSWORD.`,
    );
  }

  // Confirm session.
  const check = await rawFetch(LOYVERSE_BO_PATHS.isLogged, { method: "GET" });
  const checkJson = (await check.json().catch(() => null)) as unknown;
  const status = asRecord(checkJson)?.status;
  if (status !== true) {
    throw new Error(
      "Back Office login OK pero la sesión no quedó activa (iscabinetlogged).",
    );
  }

  getState().loggedInAt = Date.now();
}

/**
 * Ensure a live BO session. Concurrent callers share one login.
 * Safe to call before every request batch.
 */
export async function ensureBoSession(opts?: {
  force?: boolean;
}): Promise<BoSessionSnapshot> {
  const state = getState();
  const fresh =
    !opts?.force &&
    state.loggedInAt > 0 &&
    Date.now() - state.loggedInAt < 90 * 60 * 1000 &&
    state.cookies.size > 0;

  if (!fresh) {
    if (!state.loginPromise) {
      state.loginPromise = doLogin().finally(() => {
        state.loginPromise = null;
      });
    }
    await state.loginPromise;
  }

  return {
    cookies: cookieHeader(state.cookies),
    xsrfToken: state.xsrfToken,
    loggedInAt: new Date(state.loggedInAt).toISOString(),
    emailHint: state.emailHint || emailHint(env.loyverse.email || "x@y.z"),
  };
}

async function sessionAlive(): Promise<boolean> {
  const check = await rawFetch(LOYVERSE_BO_PATHS.isLogged, { method: "GET" });
  const json = (await check.json().catch(() => null)) as unknown;
  return asRecord(json)?.status === true;
}

export async function boFetch(
  path: string,
  init: RequestInit = {},
  opts?: { retryAuth?: boolean },
): Promise<Response> {
  await ensureBoSession();
  const res = await rawFetch(path, init);
  // 403 also means "this document is not accessible"; only re-login when the
  // session itself is gone, so one bad id cannot trigger a login storm.
  const expired =
    res.status === 401 ||
    (res.status === 403 && opts?.retryAuth !== false && !(await sessionAlive()));
  if (expired && opts?.retryAuth !== false) {
    await ensureBoSession({ force: true });
    return rawFetch(path, init);
  }
  return res;
}

export function getBoSessionInfo(): {
  configured: boolean;
  loggedIn: boolean;
  emailHint: string;
  loggedInAt: string | null;
} {
  const state = getState();
  return {
    configured: isLoyverseBackofficeConfigured(),
    loggedIn: state.loggedInAt > 0 && state.cookies.size > 0,
    emailHint: state.emailHint,
    loggedInAt: state.loggedInAt
      ? new Date(state.loggedInAt).toISOString()
      : null,
  };
}

export function clearBoSession(): void {
  const state = getState();
  state.cookies.clear();
  state.xsrfToken = null;
  state.loggedInAt = 0;
  state.emailHint = "";
  state.loginPromise = null;
}
