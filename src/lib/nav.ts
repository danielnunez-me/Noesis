import type { LucideIcon } from "lucide-react";
import {
  ClipboardList,
  LayoutGrid,
  MessageSquare,
  Plug,
  Settings,
  Users,
} from "lucide-react";

export type NavLeaf = {
  href: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
};

export type NavGroup = {
  id: string;
  label: string;
  icon: LucideIcon;
  items: NavLeaf[];
};

export type NavEntry =
  | ({ type: "link" } & NavLeaf)
  | ({ type: "group" } & NavGroup);

/**
 * Top navbar structure (Spanish).
 * Groups use dropdowns, e.g. Ajustes → Usuarios / Integraciones.
 */
export const APP_NAV: NavEntry[] = [
  {
    type: "link",
    href: "/inicio",
    label: "Inicio",
    icon: LayoutGrid,
  },
  {
    type: "link",
    href: "/chat",
    label: "Chat",
    icon: MessageSquare,
  },
  {
    type: "group",
    id: "ajustes",
    label: "Ajustes",
    icon: Settings,
    items: [
      { href: "/settings/usuarios", label: "Usuarios", icon: Users },
      {
        href: "/settings/integraciones",
        label: "Integraciones",
        icon: Plug,
      },
      {
        href: "/settings/datos",
        label: "Gestión de datos",
        icon: ClipboardList,
      },
      {
        href: "/settings/presets",
        label: "Sugerencias chat",
        icon: MessageSquare,
      },
      { href: "/settings", label: "General", icon: Settings, exact: true },
    ],
  },
];

/** Flat list for simple active checks / legacy. */
export function flattenNav(entries: NavEntry[] = APP_NAV): NavLeaf[] {
  const out: NavLeaf[] = [];
  for (const e of entries) {
    if (e.type === "link") out.push(e);
    else out.push(...e.items);
  }
  return out;
}

export function isNavActive(pathname: string, item: NavLeaf): boolean {
  if (item.href === "/inicio") {
    return pathname === "/inicio" || pathname.startsWith("/modulos");
  }
  if (item.exact) {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function isGroupActive(pathname: string, group: NavGroup): boolean {
  return group.items.some((item) => isNavActive(pathname, item));
}
