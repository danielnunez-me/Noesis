import { redirect } from "next/navigation";
import { AccountingForbidden, AccountingPage, ChatSupportButton } from "@/components/accounting/accounting-page";
import { FunctionGrid } from "@/components/accounting/function-grid";
import { getAppSession, sessionHasPermission } from "@/lib/auth/session";
import { getModuleBySlug } from "@/lib/modules/catalog";
import { canUseAccounting } from "@/modules/accounting/access";
import { ACCOUNTING_FUNCTIONS } from "@/modules/accounting/functions";
import { PERMISSIONS } from "@/modules/rbac/permissions";

export default async function ContabilidadPage() {
  const session = await getAppSession();
  if (!session) redirect("/login?next=/modulos/contabilidad");
  const mod = getModuleBySlug("contabilidad")!;

  return (
    <AccountingPage title={mod.name} description={mod.description}>
      {canUseAccounting(session) ? (
        <section aria-labelledby="funciones" className="mt-10">
          <h2 id="funciones" className="font-[family-name:var(--font-display)] text-xl">
            Funciones
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Calculan directamente con los datos de tu negocio, sin usar el agente de IA.
          </p>
          <FunctionGrid functions={ACCOUNTING_FUNCTIONS} />
        </section>
      ) : (
        <AccountingForbidden />
      )}

      {sessionHasPermission(session, PERMISSIONS.CHAT_USE) ? (
        <section
          aria-labelledby="ayuda"
          className="mt-12 flex flex-col gap-4 border-t border-[var(--border)] pt-6 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <h2 id="ayuda" className="font-[family-name:var(--font-display)] text-lg">
              ¿Necesitas ayuda?
            </h2>
            <p className="mt-1 max-w-xl text-sm text-[var(--muted-foreground)]">
              Pregunta al asistente cómo usar estas herramientas o resuelve dudas rápidas de tu negocio.
            </p>
          </div>
          <ChatSupportButton className="self-start sm:self-auto" />
        </section>
      ) : null}
    </AccountingPage>
  );
}
