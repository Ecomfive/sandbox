"use server";

import { requireAlgunModulo } from "@/lib/auth";
import { ENTIDAD_BANCOS } from "@/lib/conciliacion/registro-bancos";
import { createServiceClient } from "@/lib/supabase/server";

const FORMATOS = ["Excel", "CSV", "PDF"];

/** Anota una descarga ANTES de armar el archivo: si no se puede anotar, no se descarga. */
export async function anotarDescargaBancos(que: string, formato: string, filas: number): Promise<{ ok: boolean }> {
  const usuario = await requireAlgunModulo(["conciliacion-bancaria", "cobros-tiendas", "bancos-control"]);
  const n = Number.isInteger(filas) && filas >= 0 ? filas : 0;
  const detalle = `${String(que ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "Bancos"}: ${n} ${n === 1 ? "fila" : "filas"} en ${FORMATOS.includes(formato) ? formato : "un archivo"}`;
  const { error } = await createServiceClient().from("historial_auditoria").insert({ usuario_id: usuario.id, usuario_nombre: usuario.nombre ?? usuario.email ?? null, accion: "descargar_bancos", entidad: ENTIDAD_BANCOS, detalle });
  return { ok: !error };
}
