"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LayoutGrid, Menu, MessageSquare, Plug, Settings, X } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/inicio", label: "Inicio", icon: LayoutGrid },
  { href: "/chat", label: "Chat", icon: MessageSquare },
  { href: "/settings/integraciones", label: "Integraciones", icon: Plug },
  { href: "/settings", label: "Ajustes", icon: Settings },
] as const;

function isActive(pathname: string, href: string) {
  if (href === "/inicio") {
    return pathname === "/inicio" || pathname.startsWith("/modulos");
  }
  if (href === "/settings") {
    return pathname === "/settings";
  }
  return pathname === href || pathname.startsWith(href);
}

export function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--sidebar)_92%,transparent)] px-4 py-3 backdrop-blur-md md:hidden">
        <Link href="/inicio" className="min-w-0">
          <p className="font-[family-name:var(--font-display)] text-xl tracking-tight text-[var(--brand)]">
            NOESIS
          </p>
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex size-10 items-center justify-center rounded-md text-[var(--foreground)] hover:bg-[var(--muted)]"
          aria-label="Abrir menú"
        >
          <Menu className="size-5" aria-hidden />
        </button>
      </header>

      {open ? (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_35%,transparent)]"
            aria-label="Cerrar menú"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 right-0 flex w-[min(18rem,88vw)] flex-col border-l border-[var(--border)] bg-[var(--sidebar)] shadow-lg">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <p className="font-[family-name:var(--font-display)] text-lg text-[var(--brand)]">
                Menú
              </p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex size-10 items-center justify-center rounded-md hover:bg-[var(--muted)]"
                aria-label="Cerrar menú"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <nav className="flex flex-1 flex-col gap-1 p-3">
              {NAV.map(({ href, label, icon: Icon }) => {
                const active = isActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-3 text-sm transition-colors",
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
            <p className="border-t border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
              Fase 1 · agentes ERP
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}
