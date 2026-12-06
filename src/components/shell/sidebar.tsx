"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { APP_NAV, isNavActive } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { useSidebar } from "./sidebar-context";

export function Sidebar() {
  const pathname = usePathname();
  const { collapsed, toggle } = useSidebar();

  return (
    <aside
      className={cn(
        "hidden min-h-dvh shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar)] text-[var(--sidebar-foreground)] transition-[width] duration-200 md:flex",
        collapsed ? "w-[4.25rem]" : "w-60",
      )}
    >
      <div
        className={cn(
          "flex items-start justify-between gap-2 border-b border-[var(--border)]",
          collapsed ? "px-2 py-4" : "px-5 py-6",
        )}
      >
        <Link href="/inicio" className="min-w-0 block">
          <p
            className={cn(
              "font-[family-name:var(--font-display)] tracking-tight text-[var(--brand)]",
              collapsed ? "text-center text-lg" : "text-2xl",
            )}
          >
            {collapsed ? "N" : "NOESIS"}
          </p>
          {!collapsed ? (
            <p className="mt-1 text-xs text-[var(--muted-foreground)]">
              Inteligencia para tu negocio
            </p>
          ) : null}
        </Link>
        <button
          type="button"
          onClick={toggle}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"
          aria-label={collapsed ? "Expandir menú" : "Colapsar menú"}
          title={collapsed ? "Expandir menú" : "Colapsar menú"}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-4" aria-hidden />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden />
          )}
        </button>
      </div>
      <nav className="flex flex-1 flex-col gap-1 p-2">
        {APP_NAV.map((item) => {
          const { href, label, icon: Icon } = item;
          const active = isNavActive(pathname, item);
          return (
            <Link
              key={href}
              href={href}
              title={label}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors",
                collapsed && "justify-center px-2",
                active
                  ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {!collapsed ? <span>{label}</span> : null}
            </Link>
          );
        })}
      </nav>
      {!collapsed ? (
        <div className="border-t border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
          Fase 2 · sync · auth · chat
        </div>
      ) : (
        <div className="border-t border-[var(--border)] p-2" />
      )}
    </aside>
  );
}
