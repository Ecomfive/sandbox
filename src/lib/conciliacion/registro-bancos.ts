// El registro de los bancos (30 dic 2026): quién abre las pantallas y quién descarga. Se guarda en la auditoría de siempre, con la entidad «bancos»; los cambios ya quedaban.

import type { UsuarioActual } from "@/lib/auth";
import { diaEnPanama } from "@/lib/dia-panama";
import { createServiceClient } from "@/lib/supabase/server";

export const ENTIDAD_BANCOS = "bancos";

/** Una línea por persona, pantalla y día: volver a abrirla no llena el registro. Nunca frena la página. */
export async function anotarEntradaBancos(usuario: Pick<UsuarioActual, "id" | "nombre" | "email">, pantalla: string): Promise<void> {
  try {
    const supabase = createServiceClient();
    const desde = `${diaEnPanama()}T05:00:00Z`;
    const { data, error } = await supabase.from("historial_auditoria").select("id").eq("entidad", ENTIDAD_BANCOS).eq("accion", "abrir_bancos").eq("usuario_id", usuario.id).eq("detalle", pantalla).gte("creado_en", desde).limit(1);
    if (error) throw new Error(error.message);
    if (data?.length) return;
    const { error: e } = await supabase.from("historial_auditoria").insert({ usuario_id: usuario.id, usuario_nombre: usuario.nombre ?? usuario.email ?? null, accion: "abrir_bancos", entidad: ENTIDAD_BANCOS, detalle: pantalla });
    if (e) throw new Error(e.message);
  } catch (e) {
    console.error("[registro-bancos]", e instanceof Error ? e.message : "no se pudo anotar");
  }
}
