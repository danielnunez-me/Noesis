"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_NAV, isNavActive } from "@/lib/nav";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="hidden min-h-dvh w-60 shrink-0 flex-col border-r border-[var(--border)] bg-[var(--sidebar)] text-[var(--sidebar-foreground)] md:flex">
      <div className="border-b border-[var(--border)] px-5 py-6">
        <Link href="/inicio" className="block">
          <p className="font-[family-name:var(--font-display)] text-2xl tracking-tight text-[var(--brand)]">
            NOESIS
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Inteligencia para tu negocio
          </p>
        </Link>
      </div>
      <nav className="flex flex-1 flex-col gap-1 p-3">
        {APP_NAV.map((item) => {
          const { href, label, icon: Icon } = item;
          const active = isNavActive(pathname, item);
          return (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm transition-colors",
                active
                  ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
        Fase 2 · sync · auth · chat
      </div>
    </aside>
  );
}
