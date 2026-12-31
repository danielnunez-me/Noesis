import { legacySyncHandlers } from "@/modules/sync/legacy-routes/official";

export const dynamic = "force-dynamic";

const handlers = legacySyncHandlers();

export const GET = handlers.GET;
export const POST = handlers.POST;
