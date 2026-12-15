/** Resolved appearance applied to `html`. */
export type ResolvedTheme = "light" | "dark";

/** User preference — `system` follows the device. */
export type ThemePreference = ResolvedTheme | "system";

export const THEME_STORAGE_KEY = "noesis-theme";

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

/** @deprecated use ThemePreference — kept for call sites that mean resolved. */
export type ThemeMode = ResolvedTheme;

export function isThemeMode(value: unknown): value is ResolvedTheme {
  return value === "light" || value === "dark";
}

export function readStoredPreference(): ThemePreference | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function systemTheme(): ResolvedTheme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

export function resolveTheme(
  preference: ThemePreference,
): ResolvedTheme {
  return preference === "system" ? systemTheme() : preference;
}

export function resolveInitialPreference(): ThemePreference {
  return readStoredPreference() ?? "system";
}

export function applyTheme(theme: ResolvedTheme) {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.style.colorScheme = theme;
}

export function persistPreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    /* ignore quota / private mode */
  }
  applyTheme(resolveTheme(preference));
}

/** Cycle: system → light → dark → system. */
export function nextThemePreference(
  current: ThemePreference,
): ThemePreference {
  if (current === "system") return "light";
  if (current === "light") return "dark";
  return "system";
}

/**
 * Inline boot script — first paint follows stored preference, or device
 * when unset / `system`.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var k=${JSON.stringify(THEME_STORAGE_KEY)};var p=localStorage.getItem(k);if(p!=="light"&&p!=="dark"&&p!=="system"){p="system";}var t=p==="system"?(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):p;document.documentElement.classList.toggle("dark",t==="dark");document.documentElement.style.colorScheme=t;}catch(e){}})();`;
