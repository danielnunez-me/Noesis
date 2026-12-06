export type ErpModule = {
  slug: string;
  name: string;
  short: string;
  description: string;
  /** Query value for /chat?agent=... */
  agent: string;
  /** Secondary entry (e.g. settings) instead of a chat-first hub */
  href?: string;
};

/**
 * ERP agents/modules shown on the home grid.
 * Placeholders until Phase-2 domain UIs land; each hub can open chat with agent context.
 */
export const ERP_MODULES: ErpModule[] = [
  {
    slug: "inventario",
    name: "Inventario",
    short: "Existencias y movimientos",
    description:
      "Consulta niveles de stock, alertas de bajo inventario y movimientos entre tiendas cuando Loyverse esté conectado.",
    agent: "inventario",
  },
  {
    slug: "contabilidad",
    name: "Contabilidad",
    short: "Libros y cierres",
    description:
      "Resúmenes contables, conciliaciones y vistas de cierre. El agente te guía con lenguaje natural.",
    agent: "contabilidad",
  },
  {
    slug: "empleados",
    name: "Empleados",
    short: "Equipo y turnos",
    description:
      "Personal, turnos y permisos básicos. Ideal para gerentes y dueños que necesitan un vistazo rápido.",
    agent: "empleados",
  },
  {
    slug: "clientes",
    name: "Clientes",
    short: "Cartera y CRM ligero",
    description:
      "Busca clientes, historial de compras y notas. Se alimentará del catálogo Loyverse de clientes.",
    agent: "clientes",
  },
  {
    slug: "ventas",
    name: "Ventas",
    short: "Recibos y rendimiento",
    description:
      "Ventas del día, por tienda o por producto. Pregunta al agente en español y obtén respuestas accionables.",
    agent: "ventas",
  },
  {
    slug: "productos",
    name: "Productos",
    short: "Catálogo e ítems",
    description:
      "Catálogo de productos, variantes y precios. Base para inventario y ventas.",
    agent: "productos",
  },
  {
    slug: "compras",
    name: "Compras",
    short: "Proveedores y pedidos",
    description:
      "Órdenes de compra y proveedores. Placeholder hasta el slice de sync de compras.",
    agent: "compras",
  },
  {
    slug: "gastos",
    name: "Gastos",
    short: "Costos operativos",
    description:
      "Registro y consulta de gastos del negocio. El chat puede ayudar a clasificar y resumir.",
    agent: "gastos",
  },
  {
    slug: "reportes",
    name: "Reportes",
    short: "Indicadores del negocio",
    description:
      "Reportes y KPIs. Combina datos sincronizados con respuestas en lenguaje natural.",
    agent: "reportes",
  },
  {
    slug: "integraciones",
    name: "Integraciones",
    short: "Loyverse y más",
    description:
      "Conecta Loyverse POS (OAuth). Los secretos viven en Coolify / .env — nunca en el código.",
    agent: "integraciones",
    href: "/settings/integraciones",
  },
  {
    slug: "usuarios",
    name: "Usuarios",
    short: "Equipo de la app",
    description:
      "Gestiona quién puede entrar a NOESIS. Solo Owner/Admin crean usuarios (sin registro público).",
    agent: "usuarios",
    href: "/usuarios",
  },
  {
    slug: "datos-manuales",
    name: "Datos manuales",
    short: "Fuera de POS",
    description:
      "Notas y hechos del negocio que no vienen de Loyverse. El chat puede consultarlos.",
    agent: "datos-manuales",
    href: "/datos-manuales",
  },
  {
    slug: "chat",
    name: "Chat",
    short: "Asistente general",
    description:
      "Conversación libre con NOESIS sobre tu negocio: ventas, inventario, sync y más.",
    agent: "general",
    href: "/chat",
  },
];

export function getModuleBySlug(slug: string): ErpModule | undefined {
  return ERP_MODULES.find((m) => m.slug === slug);
}

/**
 * Resolve the ERP module for a chat agent id.
 * Prefer the chat entry for `general`, then slug===agent, then domain hubs
 * (no secondary href) so settings tiles never steal general/module chat.
 */
export function getModuleByAgent(agent: string): ErpModule | undefined {
  const key = agent.trim() || "general";
  if (key === "general") {
    return (
      ERP_MODULES.find((m) => m.slug === "chat") ??
      ERP_MODULES.find((m) => m.agent === "general")
    );
  }
  const bySlug = ERP_MODULES.find((m) => m.slug === key && m.agent === key);
  if (bySlug) return bySlug;
  const matches = ERP_MODULES.filter((m) => m.agent === key);
  return matches.find((m) => !m.href) ?? matches[0];
}
