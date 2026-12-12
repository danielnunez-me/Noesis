"use client";

import {
  useCallback,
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
  trailing?: ReactNode;
};

const GAP_PX = 4; // tailwind gap-1

function countFitting(
  from: number,
  available: number,
  widths: number[],
): number {
  if (!widths.length || available <= 0) return 1;
  let used = 0;
  let count = 0;
  for (let i = from; i < widths.length; i += 1) {
    const w = widths[i] ?? 0;
    const next = count === 0 ? w : used + GAP_PX + w;
    if (next > available + 0.5) break;
    used = next;
    count += 1;
  }
  return Math.max(1, Math.min(count || 1, widths.length - from));
}

function sumRange(widths: number[], from: number, to: number): number {
  let total = 0;
  for (let i = from; i < to; i += 1) {
    total += widths[i] ?? 0;
    if (i > from) total += GAP_PX;
  }
  return total;
}

/**
 * Overflow tab strip with edge arrows. Tabs are rendered once; arrows page
 * a fully-visible window (no cut-off titles, no duplicate labels).
 */
export function SettingsTabStrip({
  items,
  value,
  onChange,
  "aria-label": ariaLabel,
  className,
  trailing,
}: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<number[]>([]);
  const [startIndex, setStartIndex] = useState(0);
  const [visibleCount, setVisibleCount] = useState(items.length);

  const startRef = useRef(0);
  const widthsRef = useRef<number[]>([]);
  const itemsRef = useRef(items);
  startRef.current = startIndex;
  widthsRef.current = widths;
  itemsRef.current = items;

  const refreshWidths = useCallback(() => {
    const track = trackRef.current;
    if (!track) return [] as number[];
    return Array.from(
      track.querySelectorAll<HTMLElement>("[data-settings-tab]"),
    ).map((n) => n.offsetWidth);
  }, []);

  const pageTo = useCallback(
    (from: number, tabWidths: number[], available: number) => {
      if (!tabWidths.length) {
        setStartIndex(0);
        setVisibleCount(itemsRef.current.length);
        return;
      }
      const maxStart = Math.max(0, tabWidths.length - 1);
      let start = Math.max(0, Math.min(from, maxStart));
      let count = countFitting(start, available, tabWidths);

      while (start > 0 && start + count >= tabWidths.length) {
        const trial = start - 1;
        const trialCount = countFitting(trial, available, tabWidths);
        if (trial + trialCount < tabWidths.length) break;
        start = trial;
        count = trialCount;
      }

      setStartIndex(start);
      setVisibleCount(count);
    },
    [],
  );

  const availableWidth = useCallback(() => {
    return viewportRef.current?.clientWidth ?? 0;
  }, []);

  // Remeasure when the tab set actually changes (ids/labels), not on every
  // parent render that passes a fresh items array reference.
  const itemsKey = items.map((i) => `${i.id}:${i.label}`).join("|");

  useLayoutEffect(() => {
    const next = refreshWidths();
    setWidths(next);
    pageTo(0, next, availableWidth());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- itemsKey captures list content
  }, [itemsKey, refreshWidths, pageTo, availableWidth]);

  // Resize: keep the current page start; never jump to the selected tab.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const ro = new ResizeObserver(() => {
      const next = refreshWidths();
      setWidths(next);
      pageTo(startRef.current, next, viewport.clientWidth);
    });
    ro.observe(viewport);
    return () => ro.disconnect();
  }, [refreshWidths, pageTo]);

  // Selection change only — bring active tab into view if it left the window.
  useLayoutEffect(() => {
    const tabWidths = widthsRef.current;
    if (!tabWidths.length) return;
    const list = itemsRef.current;
    const activeIdx = list.findIndex((i) => i.id === value);
    if (activeIdx < 0) return;
    const available = availableWidth();
    const start = startRef.current;
    const count = countFitting(start, available, tabWidths);
    if (activeIdx >= start && activeIdx < start + count) return;
    pageTo(activeIdx, tabWidths, available);
  }, [value, pageTo, availableWidth]);

  const endIndex = Math.min(items.length, startIndex + visibleCount);
  const canLeft = startIndex > 0;
  const canRight = endIndex < items.length;
  const allFit =
    widths.length > 0 &&
    countFitting(0, availableWidth(), widths) >= items.length;
  const showArrows = widths.length > 0 && !allFit;

  const offsetPx = widths.length ? sumRange(widths, 0, startIndex) : 0;
  const windowPx = widths.length
    ? sumRange(widths, startIndex, endIndex)
    : undefined;
  const trackPx = widths.length ? sumRange(widths, 0, widths.length) : undefined;

  function goLeft() {
    if (!canLeft || !widths.length) return;
    const available = availableWidth();
    let used = 0;
    let nextStart = startIndex;
    for (let i = startIndex - 1; i >= 0; i -= 1) {
      const w = widths[i] ?? 0;
      const next = used === 0 ? w : used + GAP_PX + w;
      if (next > available + 0.5) break;
      used = next;
      nextStart = i;
    }
    if (nextStart === startIndex) nextStart = Math.max(0, startIndex - 1);
    pageTo(nextStart, widths, available);
  }

  function goRight() {
    if (!canRight || !widths.length) return;
    pageTo(endIndex, widths, availableWidth());
  }

  return (
    <div className={cn("mt-3 flex items-center gap-1", className)}>
      {showArrows ? (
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
          onClick={goLeft}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </button>
      ) : null}

      <div
        ref={viewportRef}
        className={cn(
          "flex min-w-0 flex-1 overflow-hidden",
          showArrows ? "justify-center" : "justify-start",
        )}
      >
        <div
          className="overflow-hidden"
          style={
            windowPx != null ? { width: windowPx, maxWidth: "100%" } : undefined
          }
        >
          <div
            ref={trackRef}
            role="tablist"
            aria-label={ariaLabel}
            className="flex gap-1"
            style={{
              width: trackPx,
              transform: `translateX(-${offsetPx}px)`,
            }}
          >
            {items.map((item) => {
              const active = item.id === value;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-settings-tab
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
      </div>

      {showArrows ? (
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
          onClick={goRight}
        >
          <ChevronRight className="size-4" aria-hidden />
        </button>
      ) : null}

      {trailing}
    </div>
  );
}
