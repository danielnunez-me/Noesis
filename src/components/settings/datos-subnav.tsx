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
}: {
  items: readonly DatosSubnavItem[];
  value: string;
  onChange: (id: string) => void;
  "aria-label": string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="mt-2 flex flex-wrap items-center gap-1"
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
              "rounded-md px-3 py-1.5 text-sm transition-colors",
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
