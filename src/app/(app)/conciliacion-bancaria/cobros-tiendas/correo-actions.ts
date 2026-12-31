"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { MODULO_COBROS, tiendasYCuentas } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { ALMACEN_CORREO } from "@/lib/conciliacion/correo-bancos-servidor";
import { ENTIDAD_BANCOS } from "@/lib/conciliacion/registro-bancos";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";

// Los archivos que llegaron por correo y falta cargar (30 dic 2026). Se cargan con el mismo lector y las mismas revisiones que los que se eligen a mano.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ArchivoDelCorreo {
  id: string;
  nombre: string;
  de: string;
  recibidoEn: string | null;
}

/** El mismo permiso que para subir un archivo: edición y las tres tiendas a la vista. */
async function entrar() {
  const supabase = createServiceClient();
  const { tiendas } = await tiendasYCuentas(supabase);
  const a = await exigirAcceso({ modulo: MODULO_COBROS, escritura: true, unidades: tiendas.length ? tiendas.map((t) => t.id) : [null] });
  if (a.error !== undefined) return { error: a.error };
  if (!puedeVerPais(a.usuario.paisesPermitidos, "PA")) return { error: SIN_ACCESO_PAIS };
  return { usuario: a.usuario, supabase };
}

/** Lo que falta cargar. Sin la migración 1265 o sin correo conectado, ninguno. */
export async function archivosDelCorreo(): Promise<ArchivoDelCorreo[]> {
  const c = await entrar();
  if ("error" in c) return [];
  const { data } = await c.supabase.from("conc_correo_archivos").select("id, nombre, de, recibido_en").eq("estado", "nuevo").order("recibido_en").limit(60);
  return (data ?? []).map((x) => ({ id: x.id as string, nombre: x.nombre as string, de: x.de as string, recibidoEn: (x.recibido_en as string | null) ?? null }));
}

/** Un enlace de un minuto para que el navegador lo lea. */
export async function abrirArchivoDelCorreo(id: string): Promise<{ error: string } | { url: string }> {
  const c = await entrar();
  if ("error" in c) return { error: c.error! };
  const { data } = UUID.test(String(id)) ? await c.supabase.from("conc_correo_archivos").select("ruta, nombre").eq("id", id).maybeSingle() : { data: null };
  if (!data?.ruta) return { error: "Ese archivo ya no está." };
  const { data: f } = await c.supabase.storage.from(ALMACEN_CORREO).createSignedUrl(data.ruta as string, 60);
  if (!f?.signedUrl) return { error: "No se pudo abrir el archivo." };
  await registrarAuditoria({ accion: "descargar_bancos", entidad: ENTIDAD_BANCOS, entidadId: id, detalle: `Archivo del correo: ${data.nombre}` });
  return { url: f.signedUrl };
}

/** Saca de la lista lo que ya se cargó o no sirve. */
export async function resolverArchivosDelCorreo(ids: string[], estado: "cargado" | "descartado"): Promise<{ error?: string }> {
  const c = await entrar();
  if ("error" in c) return { error: c.error };
  const buenos = (Array.isArray(ids) ? ids : []).filter((x) => UUID.test(String(x))).slice(0, 60);
  if (!buenos.length || !["cargado", "descartado"].includes(estado)) return {};
  const { data, error } = await c.supabase
    .from("conc_correo_archivos")
    .update({ estado, resuelto_por: c.usuario.id, resuelto_por_nombre: c.usuario.nombre ?? c.usuario.email ?? null, resuelto_en: new Date().toISOString() })
    .in("id", buenos)
    .eq("estado", "nuevo")
    .select("nombre");
  if (error) return { error: "No se pudo guardar." };
  if (data?.length) await registrarAuditoria({ accion: estado === "cargado" ? "cargar_archivo_correo" : "descartar_archivo_correo", entidad: ENTIDAD_BANCOS, detalle: data.map((x) => x.nombre).join(", ").slice(0, 400) });
  return {};
}
