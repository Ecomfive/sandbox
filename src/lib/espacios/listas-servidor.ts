import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/server";
import { esEspacioPrincipal } from "@/lib/espacios/registro";
import { LISTAS_PRINCIPAL, listaDeNombres, type ListasEspacio } from "@/lib/espacios/listas";

export { esEspacioPrincipal };

/** Las tiendas y los repartidores de este espacio (en el Espacio 1 no consulta nada: usa las listas de siempre). */
export const listasDelEspacio = cache(async (): Promise<ListasEspacio> => {
  if (await esEspacioPrincipal()) return LISTAS_PRINCIPAL;
  const supabase = createServiceClient();
  const [tiendas, deliverys, cuentas] = await Promise.all([
    supabase.from("tiendas").select("nombre").limit(200),
    supabase.from("despacho_deliverys").select("couriers").limit(500),
    supabase.from("despacho_repartidores").select("courier").limit(500),
  ]);
  return {
    principal: false,
    tiendas: listaDeNombres((tiendas.data ?? []).map((t) => t.nombre)),
    repartidores: listaDeNombres([...(deliverys.data ?? []).flatMap((d) => (d.couriers as string[] | null) ?? []), ...(cuentas.data ?? []).map((c) => c.courier)]),
  };
});
