import {
  deleteStaffExpense,
  saveStaffExpense,
} from "@/modules/datos/payroll-plan-store";

/** Solo Local Gastos de Personal. Rows are listed by /api/settings/datos. */
export const POST = saveStaffExpense;
export const DELETE = deleteStaffExpense;
