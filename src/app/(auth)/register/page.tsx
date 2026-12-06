import { redirect } from "next/navigation";

/** Public registration removed — invite/create only via Usuarios (admin). */
export default function RegisterPage() {
  redirect("/login");
}
