"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type SettingsTabItem = {
  id: string;
  label: string;
};

type Props = {
  items: SettingsTabItem[];
  value: string;
  onChange: (id: string) => void;
  "aria-label": string;
  className?: string;
  /** Extra controls rendered after the tab list (e.g. action buttons). */
  trailing?: ReactNode;
};

/**
 * Settings tab strip: when tabs overflow, edge arrows reveal more.
 * Never leaves a cut-off tab title visible at either edge.
 */
export function SettingsTabStrip({
  items,
  value,
  onChange,
  "aria-label": ariaLabel,
  className,
  trailing,
}: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanLeft(el.scrollLeft > 1);
    setCanRight(el.scrollLeft < max - 1);
  }, []);

  const snapEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const tabs = Array.from(
      el.querySelectorAll<HTMLElement>("[data-settings-tab]"),
    );
    if (!tabs.length) return;

    const leftEdge = el.scrollLeft;
    const rightEdge = el.scrollLeft + el.clientWidth;

    // If a tab is cut on the left, snap so it is fully visible.
    for (const tab of tabs) {
      const l = tab.offsetLeft;
      const r = l + tab.offsetWidth;
      if (l < leftEdge - 0.5 && r > leftEdge + 0.5) {
        el.scrollLeft = l;
        break;
      }
    }

    const left2 = el.scrollLeft;
    const right2 = left2 + el.clientWidth;
    for (let i = tabs.length - 1; i >= 0; i -= 1) {
      const tab = tabs[i]!;
      const l = tab.offsetLeft;
      const r = l + tab.offsetWidth;
      if (l < right2 - 0.5 && r > right2 + 0.5) {
        el.scrollLeft = Math.max(0, r - el.clientWidth);
        break;
      }
    }
    measure();
  }, [measure]);

  useLayoutEffect(() => {
    measure();
    snapEdges();
  }, [items, value, measure, snapEdges]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      measure();
      snapEdges();
    });
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, snapEdges]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !value) return;
    const active = el.querySelector<HTMLElement>(
      `[data-settings-tab][data-tab-id="${CSS.escape(value)}"]`,
    );
    if (!active) return;
    const l = active.offsetLeft;
    const r = l + active.offsetWidth;
    if (l < el.scrollLeft) {
      el.scrollLeft = l;
    } else if (r > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = r - el.clientWidth;
    }
    snapEdges();
  }, [value, snapEdges]);

  function scrollByDirection(dir: -1 | 1) {
    const el = scrollerRef.current;
    if (!el) return;
    const tabs = Array.from(
      el.querySelectorAll<HTMLElement>("[data-settings-tab]"),
    );
    if (!tabs.length) return;

    if (dir > 0) {
      const viewRight = el.scrollLeft + el.clientWidth;
      const next = tabs.find((t) => t.offsetLeft + t.offsetWidth > viewRight + 1);
      if (!next) return;
      el.scrollLeft = Math.min(
        el.scrollWidth - el.clientWidth,
        next.offsetLeft + next.offsetWidth - el.clientWidth,
      );
    } else {
      const viewLeft = el.scrollLeft;
      let prev: HTMLElement | null = null;
      for (const t of tabs) {
        if (t.offsetLeft < viewLeft - 1) prev = t;
        else break;
      }
      if (!prev) {
        el.scrollLeft = 0;
      } else {
        el.scrollLeft = prev.offsetLeft;
      }
    }
    snapEdges();
  }

  const overflow = canLeft || canRight;

  return (
    <div className={cn("mt-3 flex items-center gap-1", className)}>
      {overflow ? (
        <button
          type="button"
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] transition-colors",
            canLeft
              ? "text-[var(--foreground)] hover:bg-[var(--muted)]/60"
              : "pointer-events-none opacity-35",
          )}
          aria-label="Pestañas anteriores"
          disabled={!canLeft}
          onClick={() => scrollByDirection(-1)}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
      ) : null}

      <div
        ref={scrollerRef}
        role="tablist"
        aria-label={ariaLabel}
        className="min-w-0 flex-1 overflow-x-hidden"
      >
        <div className="flex w-max gap-1">
          {items.map((item) => {
            const active = item.id === value;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-settings-tab
                data-tab-id={item.id}
                onClick={() => onChange(item.id)}
                className={cn(
                  "shrink-0 rounded-md px-3 py-1.5 text-sm transition-colors",
                  active
                    ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {overflow ? (
        <button
          type="button"
          className={cn(
            "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] transition-colors",
            canRight
              ? "text-[var(--foreground)] hover:bg-[var(--muted)]/60"
              : "pointer-events-none opacity-35",
          )}
          aria-label="Pestañas siguientes"
          disabled={!canRight}
          onClick={() => scrollByDirection(1)}
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      ) : null}

      {trailing}
    </div>
  );
}
