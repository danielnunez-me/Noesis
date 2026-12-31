/** Loyverse Back Office (r.loyverse.com) — undocumented ownercab endpoints. */

export const LOYVERSE_BO_ORIGIN = "https://r.loyverse.com";

export const LOYVERSE_BO_PATHS = {
  login: "/data/cabinetlogin",
  isLogged: "/data/iscabinetlogged",
  logout: "/data/ownercab/logout",
  purchaseList: "/data/ownercab/getPurchaseOrderList",
  purchaseDetail: "/data/ownercab/getPurchaseOrderDetail",
  purchaseCreate: "/data/ownercab/createPurchaseOrder",
  purchaseEdit: "/data/ownercab/editPurchaseOrder",
  adjustmentList: "/data/ownercab/getAdjustmentOrdersList",
  adjustmentDetail: "/data/ownercab/getAdjustmentOrderDetails",
  adjustmentCreate: "/data/ownercab/createAdjustmentOrder",
  inventoryCountList: "/data/ownercab/getInventoryCountOrders",
  inventoryCountDetail: "/data/ownercab/getInventoryCountOrderById",
  inventoryCountCreate: "/data/ownercab/createInventoryCountOrder",
  inventoryCountEdit: "/data/ownercab/editInventoryCountOrder",
  timecardsList: "/data/ownercab/gettimecards",
  timecardById: "/data/ownercab/gettimecardbyid",
  timecardCreate: "/data/ownercab/createtimecard",
  timecardEdit: "/data/ownercab/edittimecard",
  timeclockReport: "/data/ownercab/gettimecardsreport",
} as const;

/** Soft rate limit for undocumented BO traffic (pause between pages). */
export const LOYVERSE_BO_PAGE_DELAY_MS = 350;
export const LOYVERSE_BO_DEFAULT_PAGE_LIMIT = 50;
export const LOYVERSE_BO_MAX_PAGES = 200;

/** Start of the timecard history and of the per-employee hours total. */
export const LOYVERSE_BO_DEFAULT_SINCE = "2026-01-01T00:00:00.000Z";
