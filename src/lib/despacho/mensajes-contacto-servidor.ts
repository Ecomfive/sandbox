// App del delivery › las plantillas de WhatsApp por tienda, guardadas en `ven_config`. Solo servidor. Si no se pueden leer, sale el mensaje de siempre.

import type { SupabaseClient } from "@supabase/supabase-js";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { CLAVE_PLANTILLAS, TIENDAS_MENSAJE, leerPlantillas, type PlantillasContacto } from "./mensajes-contacto";

/** Las tiendas que tienen su mensaje: las cuatro del Espacio 1 o las que otro espacio tenga creadas. */
export async function tiendasDeMensaje(): Promise<readonly string[]> {
  const listas = await listasDelEspacio();
  return listas.principal ? TIENDAS_MENSAJE : listas.tiendas;
}

export async function cargarPlantillasContacto(supabase: SupabaseClient): Promise<PlantillasContacto> {
  const [tiendas, { data }] = await Promise.all([tiendasDeMensaje(), supabase.from("ven_config").select("valor").eq("clave", CLAVE_PLANTILLAS).maybeSingle()]);
  return leerPlantillas(data?.valor, tiendas);
}
