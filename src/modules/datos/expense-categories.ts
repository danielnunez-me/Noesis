import { PERMISSIONS, type PermissionKey } from "@/modules/rbac/permissions";

/** Categories offered for Solo Local expenses. */
export const EXPENSE_CATEGORIES: { value: string; label: string }[] = [
  { value: "general", label: "General" },
  { value: "alquiler", label: "Alquiler" },
  { value: "servicios", label: "Servicios" },
  { value: "insumos", label: "Insumos" },
  { value: "limpieza", label: "Limpieza" },
  { value: "propinas", label: "Propinas" },
  { value: "nomina", label: "Nómina" },
  { value: "proveedores", label: "Proveedores" },
  { value: "transporte", label: "Transporte" },
  { value: "marketing", label: "Marketing" },
  { value: "impuestos", label: "Impuestos" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "otros", label: "Otros" },
];

export function isExpenseCategory(value: unknown): value is string {
  return EXPENSE_CATEGORIES.some((c) => c.value === value);
}

/** Who may create, edit and import expenses. */
export function canManageExpenses(session: { permissions: PermissionKey[] }): boolean {
  return (
    session.permissions.includes(PERMISSIONS.DATA_MANAGE) ||
    session.permissions.includes(PERMISSIONS.SETTINGS_MANAGE)
  );
}
