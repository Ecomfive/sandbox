import { notFound, redirect } from "next/navigation";
import { requireModulo } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { baseVista, repartidoresParaVista } from "./[repartidor]/cuenta";

export const dynamic = "force-dynamic";

/** Vista de demostración (4 dic 2026): abre al repartidor con más pedidos esta semana. */
export default async function PaginaVistaInicio() {
  const usuario = await requireModulo("despacho-ciudad");
  if (!esAdministrador(usuario)) notFound();
  const [primero] = await repartidoresParaVista();
  if (!primero) notFound();
  redirect(baseVista(primero.nombre));
}
