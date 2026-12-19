"use client";

import { cn } from "@/lib/utils";

export type DatosSubnavItem = {
  id: string;
  label: string;
};

/**
 * Segmented submenu under a Datos top tab (same control as Egresos).
 * Reusable for later groups; each group supplies its own items.
 */
export function DatosSubnav({
  items,
  value,
  onChange,
  "aria-label": ariaLabel,
  compact = false,
  scroll = false,
}: {
  items: readonly DatosSubnavItem[];
  value: string;
  onChange: (id: string) => void;
  "aria-label": string;
  /** Smaller pills for a nested level such as Egresos. */
  compact?: boolean;
  /** Keep one row and scroll sideways instead of wrapping. */
  scroll?: boolean;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "mt-2 flex items-center gap-1",
        scroll ? "flex-nowrap overflow-x-auto" : "flex-wrap",
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={cn(
              "shrink-0 rounded-md transition-colors",
              compact ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm",
              active
                ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60",
            )}
            onClick={() => onChange(item.id)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
