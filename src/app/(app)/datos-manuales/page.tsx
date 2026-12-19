import { redirect } from "next/navigation";

/** Legacy route — Gestión de datos lives under Ajustes. */
export default function DatosManualesRedirectPage() {
  redirect("/settings/datos");
}
