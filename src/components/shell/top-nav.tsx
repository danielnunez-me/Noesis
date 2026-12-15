"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
  Bell,
  ChevronDown,
  Menu,
  Monitor,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "@/components/theme/theme-provider";
import {
  APP_NAV,
  isGroupActive,
  isNavActive,
  type NavEntry,
  type NavGroup,
  type NavLeaf,
} from "@/lib/nav";
import { cn } from "@/lib/utils";

function userInitials(name: string | null | undefined, email?: string | null) {
  const source = (name ?? "").trim() || (email ?? "").trim();
  if (!source) return "?";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function NavLink({
  item,
  onNavigate,
  className,
}: {
  item: NavLeaf;
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = usePathname();
  const active = isNavActive(pathname, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn(
        "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors",
        active
          ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
          : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
        className,
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {item.label}
    </Link>
  );
}

function DesktopDropdown({ group }: { group: NavGroup }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = isGroupActive(pathname, group);
  const Icon = group.icon;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onDoc);
        document.removeEventListener("keydown", onKey);
      };
    }
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm transition-colors",
          active || open
            ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
            : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
        )}
      >
        <Icon className="size-4 shrink-0" aria-hidden />
        {group.label}
        <ChevronDown
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute left-0 top-full z-50 mt-1 min-w-[12rem] rounded-md border border-[var(--border)] bg-[var(--background)] p-1 shadow-lg"
        >
          {group.items.map((item) => {
            const ItemIcon = item.icon;
            const itemActive = isNavActive(pathname, item);
            return (
              <Link
                key={item.href}
                href={item.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors",
                  itemActive
                    ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
                )}
              >
                <ItemIcon className="size-4 shrink-0" aria-hidden />
                {item.label}
              </Link>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function MobileGroup({
  group,
  onNavigate,
}: {
  group: NavGroup;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(() => isGroupActive(pathname, group));
  const Icon = group.icon;

  return (
    <div className="rounded-md border border-[var(--border)]/60">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 px-3 py-3 text-sm text-[var(--foreground)]"
        aria-expanded={open}
      >
        <span className="inline-flex items-center gap-2">
          <Icon className="size-4" aria-hidden />
          {group.label}
        </span>
        <ChevronDown
          className={cn("size-4 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open ? (
        <div className="space-y-0.5 border-t border-[var(--border)]/60 p-1">
          {group.items.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              onNavigate={onNavigate}
              className="w-full"
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function renderDesktopEntry(entry: NavEntry) {
  if (entry.type === "link") return <NavLink key={entry.href} item={entry} />;
  return <DesktopDropdown key={entry.id} group={entry} />;
}

type MeCan = {
  membersManage?: boolean;
  settingsManage?: boolean;
  dataManage?: boolean;
};

type MeUser = {
  name?: string | null;
  email?: string | null;
};

const iconBtnClass =
  "inline-flex size-9 items-center justify-center rounded-md text-[var(--foreground)] hover:bg-[var(--muted)]";

function filterNav(entries: NavEntry[], can: MeCan | null): NavEntry[] {
  if (!can) return entries;
  return entries
    .map((entry) => {
      if (entry.type === "link") return entry;
      const items = entry.items.filter((item) => {
        if (item.href === "/settings/usuarios") return Boolean(can.membersManage);
        if (item.href === "/settings/datos") return Boolean(can.dataManage || can.settingsManage);
        if (item.href === "/settings/presets") {
          return Boolean(can.settingsManage || can.membersManage);
        }
        return true;
      });
      return { ...entry, items };
    })
    .filter((entry) => entry.type === "link" || entry.items.length > 0);
}

function NotificationsButton({
  className,
  align = "right",
}: {
  className?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    if (open) {
      document.addEventListener("mousedown", onDoc);
      document.addEventListener("keydown", onKey);
      return () => {
        document.removeEventListener("mousedown", onDoc);
        document.removeEventListener("keydown", onKey);
      };
    }
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className={cn(iconBtnClass, className)}
        aria-label="Notificaciones"
        aria-expanded={open}
        aria-controls={panelId}
        title="Notificaciones"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell className="size-4" aria-hidden />
      </button>
      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="Notificaciones"
          className={cn(
            "absolute top-full z-50 mt-1 w-64 rounded-md border border-[var(--border)] bg-[var(--background)] p-3 shadow-lg",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <p className="text-sm font-medium text-[var(--foreground)]">
            Notificaciones
          </p>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            No hay notificaciones por ahora.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function ThemeToggleButton({ className }: { className?: string }) {
  const { preference, theme, toggleTheme } = useTheme();
  const themeLabel =
    preference === "system"
      ? `Tema del sistema (${theme === "dark" ? "oscuro" : "claro"}) — clic para modo claro`
      : preference === "light"
        ? "Modo claro — clic para modo oscuro"
        : "Modo oscuro — clic para seguir el sistema";
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={cn(iconBtnClass, className)}
      aria-label={themeLabel}
      title={themeLabel}
    >
      {preference === "system" ? (
        <Monitor className="size-4" aria-hidden />
      ) : theme === "dark" ? (
        <Sun className="size-4" aria-hidden />
      ) : (
        <Moon className="size-4" aria-hidden />
      )}
    </button>
  );
}

function AvatarLink({
  initials,
  label,
  onNavigate,
  className,
}: {
  initials: string;
  label: string;
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = usePathname();
  const active = pathname.startsWith("/perfil");
  return (
    <Link
      href="/perfil"
      onClick={onNavigate}
      className={cn(
        iconBtnClass,
        active && "bg-[var(--sidebar-active)]",
        className,
      )}
      aria-label={`Mi perfil: ${label}`}
      title="Mi perfil"
    >
      <span className="inline-flex size-6 items-center justify-center rounded-full bg-[var(--primary)] text-[10px] font-semibold leading-none text-[var(--primary-foreground)]">
        {initials}
      </span>
    </Link>
  );
}

export function TopNav() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [can, setCan] = useState<MeCan | null>(null);
  const [me, setMe] = useState<MeUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/me")
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as MeUser & { can?: MeCan };
      })
      .then((data) => {
        if (cancelled || !data) return;
        setCan(data.can ?? null);
        setMe({ name: data.name ?? null, email: data.email ?? null });
      })
      .catch(() => {
        if (!cancelled) {
          setCan(null);
          setMe(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const nav = filterNav(APP_NAV, can);
  const initials = userInitials(me?.name, me?.email);
  const userLabel = me?.name || me?.email || "Usuario";

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  return (
    <>
      <header className="sticky top-0 z-40 shrink-0 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--sidebar)_92%,transparent)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-3 px-4 sm:px-6">
          <Link href="/inicio" className="min-w-0 shrink-0">
            <p className="font-[family-name:var(--font-display)] text-xl tracking-tight text-[var(--brand)] sm:text-2xl">
              NOESIS
            </p>
          </Link>

          <nav className="ml-2 hidden items-center gap-0.5 md:flex">
            {nav.map(renderDesktopEntry)}
          </nav>

          <div className="ml-auto flex items-center gap-1">
            <div className="hidden items-center gap-1 md:flex">
              <ThemeToggleButton />
              <NotificationsButton />
              <AvatarLink initials={initials} label={userLabel} />
            </div>
            <button
              type="button"
              className={cn(iconBtnClass, "md:hidden")}
              aria-label="Abrir menú"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="size-5" aria-hidden />
            </button>
          </div>
        </div>
      </header>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_35%,transparent)]"
            aria-label="Cerrar menú"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 right-0 flex w-[min(20rem,90vw)] flex-col border-l border-[var(--border)] bg-[var(--sidebar)] shadow-lg">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <p className="font-[family-name:var(--font-display)] text-lg text-[var(--brand)]">
                Menú
              </p>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className={iconBtnClass}
                aria-label="Cerrar menú"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <nav className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
              {nav.map((entry) =>
                entry.type === "link" ? (
                  <NavLink
                    key={entry.href}
                    item={entry}
                    onNavigate={() => setMobileOpen(false)}
                    className="w-full"
                  />
                ) : (
                  <MobileGroup
                    key={entry.id}
                    group={entry}
                    onNavigate={() => setMobileOpen(false)}
                  />
                ),
              )}
            </nav>
            <div className="mt-auto border-t border-[var(--border)] px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-xs text-[var(--muted-foreground)]">
                  {userLabel}
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <ThemeToggleButton />
                  <NotificationsButton align="left" />
                  <AvatarLink
                    initials={initials}
                    label={userLabel}
                    onNavigate={() => setMobileOpen(false)}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
