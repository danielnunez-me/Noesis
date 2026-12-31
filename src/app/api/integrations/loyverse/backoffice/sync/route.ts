import { legacySyncHandlers } from "@/modules/sync/legacy-routes/backoffice";

export const dynamic = "force-dynamic";

const handlers = legacySyncHandlers();

export const GET = handlers.GET;
export const POST = handlers.POST;
