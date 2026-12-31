import { redirect } from "next/navigation";
import { AccountingForbidden, AccountingPage, ChatSupportButton } from "@/components/accounting/accounting-page";
import { GenerateAccounting } from "@/components/accounting/generate-accounting";
import { getAppSession, sessionHasPermission } from "@/lib/auth/session";
import { canUseAccounting } from "@/modules/accounting/access";
import { dayInZone, loadBusinessProfile } from "@/modules/accounting/load";
import { PERMISSIONS } from "@/modules/rbac/permissions";

export default async function GenerarContabilidadPage() {
  const session = await getAppSession();
  if (!session) redirect("/login?next=/modulos/contabilidad/generar");
  const allowed = canUseAccounting(session);
  const today = allowed ? dayInZone((await loadBusinessProfile(session.tenantId)).timeZone)(new Date()) : "";

  return (
    <AccountingPage
      nested
      title="Generar Contabilidad"
      description="Elige el período y los datos que quieres incluir. Revisa el resultado y expórtalo a PDF."
      action={sessionHasPermission(session, PERMISSIONS.CHAT_USE) ? <ChatSupportButton /> : null}
    >
      {allowed ? <GenerateAccounting today={today} /> : <AccountingForbidden />}
    </AccountingPage>
  );
}
