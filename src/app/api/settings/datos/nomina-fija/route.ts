import {
  deleteFixedPayroll,
  saveFixedPayroll,
} from "@/modules/datos/payroll-plan-store";

/** Solo Local Nómina Fija. Rows are listed by /api/settings/datos. */
export const POST = saveFixedPayroll;
export const DELETE = deleteFixedPayroll;
