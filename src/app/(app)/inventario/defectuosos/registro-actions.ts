"use server";

// Registro de defectuosos y diferencias de bodega (migración 1035; regla del 16 dic 2026). Lo usa despacho (Yiletsi) para
// lo que se daña al empacar, las devoluciones que vuelven dañadas y las muestras abiertas, y Recepción para subir sus fotos.
// Aquí no se lee ni se devuelve ningún costo: eso es de Finanzas (Costos de producto › Mermas y reclamos).

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { alcanceInventario } from "@/lib/permisos/inventario";
import { puedeVerBodega } from "@/lib/seguridad/pais-acceso";
import { nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { createServiceClient } from "@/lib/supabase/server";
import { MAX_PRUEBAS, carpetaDePruebas, etiquetaOrigen, leerRegistro, numeroDiferencia } from "@/lib/wms/diferencias";
import { SIN_MIGRACION_1035, faltaTabla, permisoDeSubida, revisarPruebas } from "@/lib/wms/diferencias-servidor";
import { marcarDefectuoso } from "../stock-actions";

const ES_UUID = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Permisos para subir las pruebas (fotos o videos) directo al almacén, a la carpeta de quien las sube. */
export async function prepararPruebasDiferencia(nombres: string[]): Promise<{ permisos: { ruta: string; token: string }[] } | { error: string }> {
  const usuario = await requireModuloEscritura("inventario");
  if (!Array.isArray(nombres) || nombres.length === 0) return { error: "Elige al menos un archivo." };
  if (nombres.length > MAX_PRUEBAS) return { error: `Sube hasta ${MAX_PRUEBAS} archivos por registro.` };
  const supabase = createServiceClient();
  const permisos: { ruta: string; token: string }[] = [];
  for (const nombre of nombres) {
    const ruta = `${carpetaDePruebas(usuario.id)}${crypto.randomUUID()}-${nombreArchivoSeguro(typeof nombre === "string" ? nombre : "", "prueba")}`.slice(0, 300);
    const p = await permisoDeSubida(supabase, ruta);
    if (!p) return { error: "No se pudo preparar la subida." };
    permisos.push(p);
  }
  return { permisos };
}

function rutasDelFormulario(formData: FormData): unknown {
  try {
    return JSON.parse(String(formData.get("pruebas") ?? "[]"));
  } catch {
    return [];
  }
}

/**
 * Registra unidades dañadas: en despacho (mal empaquetado), una devolución que volvió dañada, una muestra abierta para
 * marketing o un daño de una llegada que se notó después, al abrir las cajas (origen Recepción). Si la tienda es Clicksi exige las pruebas (se le cobra en su factura). Con «sacarlas del
 * disponible» además las marca como dañadas en la bodega elegida, con las mismas reglas de «Defectuoso» del inventario.
 */
export async function registrarDefectuoso(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("inventario");
  const supabase = createServiceClient();
  const pruebas = await revisarPruebas(supabase, rutasDelFormulario(formData), usuario.id);
  const d = leerRegistro((k) => formData.get(k), pruebas.length);
  if ("error" in d) return d;
  const [pais, { data: maestro }] = await Promise.all([getPaisActual(supabase), supabase.from("skus_maestros").select("codigo, nombre").eq("id", d.skuId).maybeSingle()]);
  if (!maestro) return { error: "Ese producto no existe." };
  if (d.bodegaId && !(await puedeVerBodega(supabase, usuario.paisesPermitidos, d.bodegaId))) return { error: "No tienes acceso al país de esa bodega." };

  if (d.marcarEnInventario && d.bodegaId) {
    const r = await marcarDefectuoso({ skuId: d.skuId, bodegaId: d.bodegaId, accion: "marcar", cantidad: d.unidades, motivo: `${etiquetaOrigen(d.origen)} · ${d.tienda}: ${d.descripcion}`.slice(0, 200) });
    if (r.error) return { error: `No se pudieron sacar del disponible: ${r.error} Corrígelo o desmarca la casilla para guardar solo el registro.` };
  }
  const { data, error } = await supabase
    .from("wms_diferencias")
    .insert({
      pais_id: pais.id,
      origen: d.origen,
      motivo: "danado",
      tienda: d.tienda,
      sku_maestro_id: d.skuId,
      producto: `${maestro.codigo} · ${maestro.nombre}`.slice(0, 300),
      unidades: d.unidades,
      descripcion: d.descripcion,
      pruebas,
      pedido: d.pedido,
      guia: d.guia,
      transportista: d.transportista,
      fecha_devolucion: d.fechaDevolucion,
      culpa_nuestra: d.tienda === "Clicksi" && d.culpaNuestra,
      bodega_id: d.bodegaId,
      creado_por: usuario.id,
      creado_por_nombre: usuario.nombre || usuario.email,
    })
    .select("id, numero")
    .maybeSingle();
  if (error || !data) return { error: faltaTabla(error) ? SIN_MIGRACION_1035 : "No se pudo guardar el registro." };
  await registrarAuditoria({
    accion: "registrar_diferencia_bodega",
    entidad: "wms_diferencias",
    entidadId: data.id as string,
    detalle: `${numeroDiferencia(Number(data.numero))} · ${etiquetaOrigen(d.origen)} · ${d.tienda} · ${d.unidades} u. de ${maestro.codigo}: ${d.descripcion}${d.marcarEnInventario ? " · sacadas del disponible" : ""} · ${pais.nombre}`,
  });
  revalidatePath("/inventario/defectuosos");
  revalidatePath("/costos-mercancia/mermas");
  return {};
}

/**
 * Anula un registro hecho por error. Lo hace quien lo creó o la persona a cargo del inventario, y solo mientras Finanzas
 * no lo haya trabajado (sin reclamo anotado, sin aprobar y sin pasar al libro). No devuelve unidades al inventario.
 */
export async function anularDiferencia(id: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("inventario");
  if (!ES_UUID(id)) return { error: "Registro no válido." };
  const supabase = createServiceClient();
  const { data: f, error } = await supabase.from("wms_diferencias").select("id, numero, creado_por, bodega_id, producto, unidades, reclamo_resultado, merma_aprobada_en, movimiento_id, cobrado_en, anulado_en, pruebas").eq("id", id).maybeSingle();
  if (error) return { error: faltaTabla(error) ? SIN_MIGRACION_1035 : "No se pudo leer el registro." };
  if (!f) return { error: "Ese registro no existe." };
  if (f.anulado_en) return {};
  if (f.creado_por !== usuario.id && alcanceInventario(usuario) !== "total") return { error: "Solo lo anula quien lo registró o la persona a cargo del inventario." };
  if (f.bodega_id && !(await puedeVerBodega(supabase, usuario.paisesPermitidos, f.bodega_id as string))) return { error: "No tienes acceso al país de ese registro." };
  if (f.reclamo_resultado || f.merma_aprobada_en || f.movimiento_id || f.cobrado_en) return { error: "Administración ya trabajó este registro: pídeles que lo devuelvan antes de anularlo." };
  const { error: e2 } = await supabase.from("wms_diferencias").update({ anulado_en: new Date().toISOString(), anulado_por_nombre: usuario.nombre || usuario.email }).eq("id", id).is("anulado_en", null);
  if (e2) return { error: "No se pudo anular." };
  await registrarAuditoria({ accion: "anular_diferencia_bodega", entidad: "wms_diferencias", entidadId: id, detalle: `${numeroDiferencia(Number(f.numero))} · ${f.unidades} u. de ${f.producto}` });
  revalidatePath("/inventario/defectuosos");
  revalidatePath("/costos-mercancia/mermas");
  return {};
}
