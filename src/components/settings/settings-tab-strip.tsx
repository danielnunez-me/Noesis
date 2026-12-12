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
  return Math.max(1, Math.min(count, widths.length - from));
}

/**
 * Settings tab strip with edge arrows when items overflow.
 * Only fully visible tab titles are shown — never cut off mid-label.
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
  const measureRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<number[]>([]);
  const [startIndex, setStartIndex] = useState(0);
  const [visibleCount, setVisibleCount] = useState(items.length);

  const measureWidths = useCallback(() => {
    const row = measureRef.current;
    if (!row) return [] as number[];
    const nodes = Array.from(
      row.querySelectorAll<HTMLElement>("[data-measure-tab]"),
    );
    return nodes.map((n) => n.offsetWidth);
  }, []);

  const applyWindow = useCallback(
    (from: number, tabWidths: number[]) => {
      const viewport = viewportRef.current;
      const available = viewport?.clientWidth ?? 0;
      if (!tabWidths.length) {
        setStartIndex(0);
        setVisibleCount(items.length);
        return;
      }

      let start = Math.max(0, Math.min(from, tabWidths.length - 1));
      let count = countFitting(start, available, tabWidths);

      const activeIdx = items.findIndex((i) => i.id === value);
      if (activeIdx >= 0 && (activeIdx < start || activeIdx >= start + count)) {
        start = activeIdx;
        count = countFitting(start, available, tabWidths);
        if (activeIdx >= start + count) {
          start = Math.max(0, activeIdx - count + 1);
          count = countFitting(start, available, tabWidths);
        }
      }

      // Prefer filling from the end when near the last tabs.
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
    [items, value],
  );

  useLayoutEffect(() => {
    const next = measureWidths();
    setWidths(next);
    applyWindow(0, next);
  }, [items, measureWidths, applyWindow]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const ro = new ResizeObserver(() => {
      const next = measureWidths();
      setWidths(next);
      applyWindow(startIndex, next);
    });
    ro.observe(viewport);
    return () => ro.disconnect();
  }, [measureWidths, applyWindow, startIndex]);

  useLayoutEffect(() => {
    if (!widths.length) return;
    applyWindow(startIndex, widths);
    // Re-run when the selected tab changes so it stays in view.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- startIndex intentionally omitted
  }, [value, widths, applyWindow]);

  const endIndex = Math.min(items.length, startIndex + visibleCount);
  const canLeft = startIndex > 0;
  const canRight = endIndex < items.length;
  const allFit =
    widths.length > 0 &&
    countFitting(0, viewportRef.current?.clientWidth ?? 0, widths) >=
      items.length;
  const showArrows = widths.length > 0 && !allFit;

  function goLeft() {
    if (!canLeft) return;
    const available = viewportRef.current?.clientWidth ?? 0;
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
    applyWindow(nextStart, widths);
  }

  function goRight() {
    if (!canRight) return;
    applyWindow(endIndex, widths);
  }

  const visibleItems = items.slice(startIndex, endIndex);

  return (
    <div className={cn("relative mt-3 flex items-center gap-1", className)}>
      <div
        ref={measureRef}
        aria-hidden
        className="pointer-events-none absolute flex gap-1 opacity-0"
        style={{ left: -9999, top: 0 }}
      >
        {items.map((item) => (
          <span
            key={item.id}
            data-measure-tab
            className="shrink-0 rounded-md px-3 py-1.5 text-sm"
          >
            {item.label}
          </span>
        ))}
      </div>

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
        role="tablist"
        aria-label={ariaLabel}
        className="min-w-0 flex-1 overflow-hidden"
      >
        <div className="flex gap-1">
          {visibleItems.map((item) => {
            const active = item.id === value;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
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
