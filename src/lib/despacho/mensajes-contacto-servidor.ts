// App del delivery › las plantillas de WhatsApp por tienda, guardadas en `ven_config`. Solo servidor. Si no se pueden leer, sale el mensaje de siempre.

import type { SupabaseClient } from "@supabase/supabase-js";
import { CLAVE_PLANTILLAS, leerPlantillas, type PlantillasContacto } from "./mensajes-contacto";

export async function cargarPlantillasContacto(supabase: SupabaseClient): Promise<PlantillasContacto> {
  const { data } = await supabase.from("ven_config").select("valor").eq("clave", CLAVE_PLANTILLAS).maybeSingle();
  return leerPlantillas(data?.valor);
}
