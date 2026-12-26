"use server";

// Comprobantes de los movimientos entre países y de los préstamos del grupo (migración 1226, pedido de Francis, 26 dic 2026):
// subir, descartar y abrir. Guardarlos en su movimiento lo hacen `crearMovimientoGrupo` y `editarMovimientoGrupo`.

import { randomUUID } from "node:crypto";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { CARPETA_GRUPO, leerComprobantes, rutaDeGrupo } from "@/lib/finanzas/comprobantes-grupo";
import { borrarComprobantesSueltos } from "@/lib/finanzas/comprobantes-grupo-servidor";
import { BUCKET_COMPROBANTES } from "@/lib/finanzas/comprobantes-servidor";
import { nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const acceso = (escritura: boolean) => exigirAcceso({ modulo: "tesoreria", escritura, todaLaEmpresa: true });

/** Permiso para subir un comprobante directo al bucket (las acciones no admiten archivos grandes). */
export async function prepararSubidaComprobanteGrupo(nombre: unknown): Promise<{ ruta: string; token: string } | { error: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    const ruta = `${CARPETA_GRUPO}${randomUUID()}-${nombreArchivoSeguro(typeof nombre === "string" ? nombre : "", "comprobante")}`;
    const { data, error } = await createServiceClient().storage.from(BUCKET_COMPROBANTES).createSignedUploadUrl(ruta);
    if (error || !data) return { error: "No se pudo preparar la subida del comprobante." };
    return { ruta, token: data.token };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo preparar la subida." };
  }
}

/** Borra comprobantes subidos que no quedaron en ningún movimiento. */
export async function descartarComprobantesGrupo(rutas: unknown): Promise<void> {
  try {
    const a = await acceso(true);
    if (!a.usuario || !Array.isArray(rutas) || rutas.length > 20) return;
    await borrarComprobantesSueltos(createServiceClient(), rutas.filter(rutaDeGrupo));
  } catch {
    // nada
  }
}

/** Enlace firmado de una hora a un comprobante del movimiento (lectura: basta poder abrir Tesorería). */
export async function verComprobanteGrupo(id: unknown, ruta: unknown): Promise<{ error?: string; url?: string }> {
  try {
    const a = await acceso(false);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof id !== "string" || !UUID.test(id) || !rutaDeGrupo(ruta)) return { error: "Comprobante inválido." };
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("fin_grupo_movimientos").select("comprobantes").eq("id", id).maybeSingle();
    if (error || !leerComprobantes(data?.comprobantes).some((c) => c.ruta === ruta)) return { error: "Este movimiento ya no tiene ese comprobante." };
    const { data: f, error: e2 } = await supabase.storage.from(BUCKET_COMPROBANTES).createSignedUrl(ruta, 3600);
    if (e2 || !f) return { error: "No se pudo abrir el comprobante." };
    return { url: f.signedUrl };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo abrir el comprobante." };
  }
}
