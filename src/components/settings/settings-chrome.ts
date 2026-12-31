/** Shared Settings page chrome — keep spacing equal across all /settings routes. */

/** Page header block (title / subtitle / tabs). Scrolls with content — not sticky. */
export const SETTINGS_PAGE_HEADER =
  "-mx-4 border-b border-[var(--border)] bg-[var(--background)] px-4 py-3 sm:-mx-6 sm:px-6";

/** @deprecated Prefer SETTINGS_PAGE_HEADER. Kept as alias so older imports keep working. */
export const SETTINGS_STICKY_HEADER = SETTINGS_PAGE_HEADER;

/** Space from page header bottom border to first content block. */
export const SETTINGS_CONTENT_TOP = "mt-5";

export const SETTINGS_SUBTITLE =
  "mt-1 text-sm text-[var(--muted-foreground)]";
