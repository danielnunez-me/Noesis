/**
 * First Owner bootstrap — run once when the user table is empty.
 *
 *   npm run bootstrap:owner -- --email owner@example.com --password '********' --name "Dueño"
 *
 * Optional: --tenant "Mi negocio" --slug mi-negocio
 * Never commit real passwords. Prefer Coolify env + one-shot exec.
 */
import "dotenv/config";
import { bootstrapOwnerIfEmpty } from "../src/modules/rbac/bootstrap";

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

async function main() {
  const email =
    arg("--email") ?? process.env.BOOTSTRAP_OWNER_EMAIL ?? undefined;
  const password =
    arg("--password") ?? process.env.BOOTSTRAP_OWNER_PASSWORD ?? undefined;
  const name =
    arg("--name") ?? process.env.BOOTSTRAP_OWNER_NAME ?? "Propietario";
  const tenantName = arg("--tenant") ?? process.env.BOOTSTRAP_TENANT_NAME;
  const tenantSlug = arg("--slug") ?? process.env.BOOTSTRAP_TENANT_SLUG;

  if (!email || !password) {
    console.error(
      "Uso: npm run bootstrap:owner -- --email you@biz.com --password '********' [--name Nombre]",
    );
    process.exit(1);
  }
  if (password.length < 8) {
    console.error("La contraseña debe tener al menos 8 caracteres.");
    process.exit(1);
  }

  const result = await bootstrapOwnerIfEmpty({
    email,
    password,
    name,
    tenantName: tenantName ?? undefined,
    tenantSlug: tenantSlug ?? undefined,
  });

  if (!result.created) {
    console.log(
      "Ya existen usuarios. Bootstrap omitido. Usa /settings/usuarios (permiso members.manage) para invitar.",
    );
    process.exit(0);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        message: "Owner creado. Inicia sesión en /login",
        userId: result.userId,
        tenantId: result.tenantId,
        email,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
