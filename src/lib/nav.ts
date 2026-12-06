import type { LucideIcon } from "lucide-react";
import {
  ClipboardList,
  LayoutGrid,
  MessageSquare,
  Plug,
  Settings,
  Users,
} from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Match only exact path (e.g. Ajustes vs Integraciones). */
  exact?: boolean;
};

/** Shared Spanish sidebar / mobile navigation. */
export const APP_NAV: NavItem[] = [
  { href: "/inicio", label: "Inicio", icon: LayoutGrid },
  { href: "/chat", label: "Chat", icon: MessageSquare },
  { href: "/usuarios", label: "Usuarios", icon: Users },
  { href: "/datos-manuales", label: "Datos manuales", icon: ClipboardList },
  { href: "/settings/integraciones", label: "Integraciones", icon: Plug },
  { href: "/settings", label: "Ajustes", icon: Settings, exact: true },
];

export function isNavActive(pathname: string, item: NavItem): boolean {
  if (item.href === "/inicio") {
    return pathname === "/inicio" || pathname.startsWith("/modulos");
  }
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
