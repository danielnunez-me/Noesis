import { redirect } from "next/navigation";

/** Legacy path — Usuarios lives under Ajustes. */
export default function UsuariosLegacyRedirect() {
  redirect("/settings/usuarios");
}
