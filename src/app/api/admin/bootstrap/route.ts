import { NextRequest, NextResponse } from "next/server";
import { bootstrapOwnerIfEmpty, countUsers } from "@/modules/rbac/bootstrap";

/**
 * One-shot Owner bootstrap when the DB has zero users.
 * Requires BOOTSTRAP_TOKEN env match in header X-Bootstrap-Token.
 * Prefer `npm run bootstrap:owner` in Coolify exec when possible.
 */
export async function POST(req: NextRequest) {
  const expected = process.env.BOOTSTRAP_TOKEN?.trim();
  if (!expected) {
    return NextResponse.json(
      {
        error:
          "BOOTSTRAP_TOKEN no configurado. Usa npm run bootstrap:owner en el servidor.",
      },
      { status: 503 },
    );
  }
  const provided = req.headers.get("x-bootstrap-token")?.trim();
  if (!provided || provided !== expected) {
    return NextResponse.json({ error: "Token inválido" }, { status: 401 });
  }

  const existing = await countUsers();
  if (existing > 0) {
    return NextResponse.json(
      { error: "Ya hay usuarios; bootstrap deshabilitado" },
      { status: 409 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    email?: string;
    name?: string;
    password?: string;
    tenantName?: string;
    tenantSlug?: string;
  } | null;

  if (!body?.email || !body?.password || !body?.name) {
    return NextResponse.json(
      { error: "email, name y password requeridos" },
      { status: 400 },
    );
  }

  const result = await bootstrapOwnerIfEmpty({
    email: body.email,
    name: body.name,
    password: body.password,
    tenantName: body.tenantName,
    tenantSlug: body.tenantSlug,
  });

  return NextResponse.json(result);
}
