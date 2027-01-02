import { requireModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { cargarVentas, paisesProveeduria, veCostosDeCompra } from "./datos-proveeduria";
import { parametro } from "./marco";

export type Busqueda = Promise<{ [k: string]: string | string[] | undefined }>;

/** Lo que toda pestaña de Proveeduría necesita: el permiso, los países que la persona ve y sus ventas. */
export async function prepararProveeduria(searchParams: Busqueda) {
  const usuario = await requireModulo("ventas-dropi");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const verCostos = veCostosDeCompra(usuario);
  const { suyos, mirados, elegido } = await paisesProveeduria(supabase, usuario.paisesPermitidos, parametro(sp, "pais"));
  const { paises, fallaron, sinVentas } = await cargarVentas(supabase, mirados, verCostos);
  return { usuario, sp, supabase, verCostos, paises, marco: { suyos, elegido, paises, fallaron, sinVentas } };
}
