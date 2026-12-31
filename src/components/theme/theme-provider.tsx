"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  applyTheme,
  nextThemePreference,
  persistPreference,
  resolveInitialPreference,
  resolveTheme,
  systemTheme,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme";

type ThemeContextValue = {
  /** Stored preference (`system` follows the device). */
  preference: ThemePreference;
  /** Effective light/dark currently applied. */
  theme: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  /** @deprecated use setPreference */
  setTheme: (theme: ResolvedTheme) => void;
  /** Cycle system → light → dark → system. */
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] =
    useState<ThemePreference>("system");
  const [theme, setThemeState] = useState<ResolvedTheme>("light");

  useEffect(() => {
    const initial = resolveInitialPreference();
    setPreferenceState(initial);
    const resolved = resolveTheme(initial);
    setThemeState(resolved);
    applyTheme(resolved);
  }, []);

  // Keep in sync when preference is `system` and the OS theme changes.
  useEffect(() => {
    if (preference !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const next = systemTheme();
      setThemeState(next);
      applyTheme(next);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    const resolved = resolveTheme(next);
    setThemeState(resolved);
    persistPreference(next);
  }, []);

  const setTheme = useCallback((next: ResolvedTheme) => {
    setPreference(next);
  }, [setPreference]);

  const toggleTheme = useCallback(() => {
    setPreferenceState((prev) => {
      const next = nextThemePreference(prev);
      const resolved = resolveTheme(next);
      setThemeState(resolved);
      persistPreference(next);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ preference, theme, setPreference, setTheme, toggleTheme }),
    [preference, theme, setPreference, setTheme, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error("useTheme debe usarse dentro de ThemeProvider");
  }
  return ctx;
}
