import type { ErpModule } from "./catalog";

/** Suggested prompts per module agent (Spanish). */
export const MODULE_PROMPTS: Record<string, string[]> = {
  general: [
    "¿Cuál es el estado de la sincronización POS?",
    "Resume las ventas de los últimos 7 días",
    "¿Qué productos tienen bajo inventario?",
  ],
  inventario: [
    "Lista los productos con stock bajo",
    "¿Cuántas unidades hay por tienda?",
    "Busca un producto por nombre o SKU",
  ],
  ventas: [
    "¿Cuánto vendimos hoy?",
    "Top recibos de la última semana",
    "Compara ventas por tienda",
  ],
  productos: [
    "Lista categorías y cuántos ítems tienen",
    "Busca un producto por nombre",
    "¿Qué variantes tienen precio definido?",
  ],
  clientes: [
    "Lista los clientes con más visitas",
    "Busca un cliente por nombre o email",
    "¿Quiénes gastaron más recientemente?",
  ],
  empleados: [
    "Lista los empleados sincronizados",
    "¿Quién es el dueño en Loyverse?",
    "Resume turnos recientes",
  ],
  compras: [
    "Lista proveedores sincronizados",
    "¿Qué proveedores tienen contacto/email?",
  ],
  contabilidad: [
    "¿Cómo uso Generar Contabilidad?",
    "¿Qué diferencia hay entre utilidad bruta y neta?",
    "¿Conviene calcular el costo con compras o con lo vendido?",
    "¿Cuánto vendimos hoy?",
  ],
  gastos: [
    "¿Hay datos manuales de gastos registrados?",
    "Ayúdame a clasificar un gasto operativo",
  ],
  reportes: [
    "Dame un resumen ejecutivo del negocio",
    "KPIs: ventas, stock y clientes",
  ],
  usuarios: [
    "¿Quiénes pueden crear usuarios en NOESIS?",
    "¿Cómo invito a un colaborador?",
    "Resume el modelo de roles Owner/Admin",
  ],
  "datos-manuales": [
    "¿Qué datos manuales tengo registrados?",
    "Ayúdame a anotar un hecho fuera del POS",
    "¿Cómo se relacionan los datos manuales con el chat?",
  ],
};

export function promptsForAgent(agent: string, mod?: ErpModule | null): string[] {
  const fromMap = MODULE_PROMPTS[agent];
  if (fromMap?.length) return fromMap;
  if (mod) {
    return [
      `¿Qué datos tengo en ${mod.name}?`,
      "¿Cuál es el estado de sync?",
      `Ayúdame con ${mod.short.toLowerCase()}`,
    ];
  }
  return MODULE_PROMPTS.general;
}
