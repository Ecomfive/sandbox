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
import { MAX_PRUEBAS, carpetaDePruebas, etiquetaOrigen, leerMerma, leerRegistro, motivoDeOrigen, numeroDiferencia, saleDelFisico, soloEnPanama } from "@/lib/wms/diferencias";
import { SIN_MIGRACION_1035, faltaTabla, permisoDeSubida, revisarPruebas } from "@/lib/wms/diferencias-servidor";
import { guardarPerdida, revisarMovimiento, trabajaMermas } from "@/lib/wms/perdidas-servidor";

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

  if (soloEnPanama(d.origen) && pais.codigo !== "PA") return { error: "Ese origen solo está en Panamá." };

  // Un faltante o algo que se sacó sale del físico; lo demás queda como dañado. El movimiento y el registro se guardan juntos.
  const fuera = saleDelFisico(d.origen);
  const mueve = d.marcarEnInventario && !!d.bodegaId;
  let paisId = pais.id;
  if (mueve) {
    const permiso = await revisarMovimiento(supabase, usuario, { skuId: d.skuId, bodegaId: d.bodegaId!, salida: fuera });
    if ("error" in permiso) return { error: `No se pudieron sacar del disponible: ${permiso.error} Corrígelo o desmarca la casilla para guardar solo el registro.` };
    if (soloEnPanama(d.origen) && permiso.bodega.pais !== "PA") return { error: "Ese origen solo está en Panamá." };
    paisId = permiso.bodega.paisId;
  }
  const g = await guardarPerdida(supabase, usuario, {
    skuId: d.skuId,
    bodegaId: d.bodegaId,
    unidades: d.unidades,
    desde: mueve ? "disponible" : "nada",
    hacia: !mueve ? "igual" : fuera ? "fuera" : "danado",
    nota: d.descripcion,
    paisId,
    origen: d.origen,
    motivo: motivoDeOrigen(d.origen),
    tienda: d.tienda,
    asume: d.asume,
    producto: { codigo: maestro.codigo as string, nombre: maestro.nombre as string },
    pruebas,
    pedido: d.pedido,
    guia: d.guia,
    transportista: d.transportista,
    fechaDevolucion: d.fechaDevolucion,
    culpaNuestra: d.tienda === "Clicksi" && d.culpaNuestra,
  });
  if ("error" in g) return { error: mueve ? `${g.error} No se guardó nada: corrígelo o desmarca la casilla para guardar solo el registro.` : g.error };
  await registrarAuditoria({
    accion: "registrar_diferencia_bodega",
    entidad: "wms_diferencias",
    entidadId: g.id ?? undefined,
    detalle: `${numeroDiferencia(Number(g.numero))} · ${etiquetaOrigen(d.origen)} · ${d.tienda} · ${d.unidades} u. de ${maestro.codigo}: ${d.descripcion}${d.marcarEnInventario ? (fuera ? " · descontadas del inventario" : " · sacadas del disponible") : ""} · ${pais.nombre}`,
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
  const { data: f, error } = await supabase.from("wms_diferencias").select("id, numero, origen, creado_por, bodega_id, producto, unidades, reclamo_resultado, merma_aprobada_en, movimiento_id, cobrado_en, anulado_en, sku_maestro_id, en_danado").eq("id", id).maybeSingle();
  if (error) return { error: faltaTabla(error) ? SIN_MIGRACION_1035 : "No se pudo leer el registro." };
  if (!f) return { error: "Ese registro no existe." };
  if (f.anulado_en) return {};
  if (f.origen === "baja_total") return { error: "Una baja de stock no se anula: para devolver las unidades haz una entrada en la ficha del producto." };
  if (f.creado_por !== usuario.id && alcanceInventario(usuario) !== "total") return { error: "Solo lo anula quien lo registró o la persona a cargo del inventario." };
  if (f.bodega_id && !(await puedeVerBodega(supabase, usuario.paisesPermitidos, f.bodega_id as string))) return { error: "No tienes acceso al país de ese registro." };
  if (f.reclamo_resultado || f.merma_aprobada_en || f.movimiento_id || f.cobrado_en) return { error: "Administración ya trabajó este registro: pídeles que lo devuelvan antes de anularlo." };
  const { data: anulada, error: e2 } = await supabase
    .from("wms_diferencias")
    .update({ anulado_en: new Date().toISOString(), anulado_por_nombre: usuario.nombre || usuario.email })
    .eq("id", id)
    .is("anulado_en", null)
    .is("merma_aprobada_en", null)
    .is("reclamo_resultado", null)
    .is("cobrado_en", null)
    .select("id");
  if (e2) return { error: "No se pudo anular." };
  if (!anulada?.length) return { error: "Administración acaba de trabajar este registro: recarga la página." };
  // Sus unidades dañadas vuelven a quedar «por enviar».
  if (Number(f.en_danado) > 0 && f.bodega_id) {
    const { error: e3 } = await supabase.rpc("wms_danado_registrado", { p_sku: f.sku_maestro_id, p_bodega: f.bodega_id, p_unidades: -Number(f.en_danado) });
    if (e3) return { error: "Se anuló, pero sus unidades siguen marcadas como enviadas a Finanzas: avisa a técnica." };
  }
  await registrarAuditoria({ accion: "anular_diferencia_bodega", entidad: "wms_diferencias", entidadId: id, detalle: `${numeroDiferencia(Number(f.numero))} · ${f.unidades} u. de ${f.producto}` });
  revalidatePath("/inventario/defectuosos");
  revalidatePath("/costos-mercancia/mermas");
  return {};
}

/**
 * «Pasar a Finanzas» (22 dic 2026, pedido de María José): las unidades dañadas de antes, sin registro, llegan a Mermas por aprobar. Una o varias filas con el mismo origen, tienda y nota; de cada una
 * van las que falten por enviar. No mueve inventario: siguen dañadas en su bodega. La base no deja enviar dos veces las mismas.
 */
export async function pasarAFinanzas(d: { filas: unknown; origen: unknown; tienda: unknown; nota: unknown }): Promise<{ error?: string; mensaje?: string }> {
  const usuario = await requireModuloEscritura("inventario");
  const m = leerMerma({ origen: d?.origen, tienda: d?.tienda, nota: d?.nota });
  if ("error" in m) return m;
  const filas = (Array.isArray(d.filas) ? d.filas : []).filter((f): f is { skuId: string; bodegaId: string } => ES_UUID(f?.skuId) && ES_UUID(f?.bodegaId));
  const unicas = [...new Map(filas.map((f) => [`${f.skuId}|${f.bodegaId}`, f])).values()];
  if (!unicas.length) return { error: "Elige al menos un producto." };
  if (unicas.length > 100) return { error: "Envía hasta 100 productos a la vez." };
  const supabase = createServiceClient();
  const hechos: string[] = [];
  const fallos: string[] = [];
  let unidades = 0;
  for (const f of unicas) {
    const permiso = await revisarMovimiento(supabase, usuario, { ...f, salida: false, soloEnviar: true });
    if ("error" in permiso) {
      fallos.push(permiso.error);
      continue;
    }
    const { bodega, maestro } = permiso;
    if (bodega.pais !== "PA") {
      fallos.push(`${maestro.codigo}: Finanzas solo trabaja las mermas de Panamá.`);
      continue;
    }
    const g = await guardarPerdida(supabase, usuario, { ...f, unidades: null, desde: "danado", hacia: "igual", nota: m.nota, paisId: bodega.paisId, origen: m.origen, motivo: m.motivo, tienda: m.asume, asume: m.asume, producto: maestro });
    if ("error" in g) {
      fallos.push(`${maestro.codigo}: ${g.error}`);
      continue;
    }
    unidades += g.registradas;
    hechos.push(numeroDiferencia(Number(g.numero)));
    await registrarAuditoria({
      accion: "registrar_diferencia_bodega",
      entidad: "wms_diferencias",
      entidadId: g.id ?? undefined,
      detalle: `${numeroDiferencia(Number(g.numero))} · ${etiquetaOrigen(m.origen)} · ${m.asume} · ${g.registradas} u. de ${maestro.codigo}: ${m.nota} · dañadas de antes enviadas a Finanzas · ${bodega.nombrePais ?? "Panamá"}`,
    });
  }
  if (hechos.length) {
    revalidatePath("/inventario/defectuosos");
    revalidatePath("/costos-mercancia/mermas");
  }
  const mensaje = hechos.length ? `${unidades} ${unidades === 1 ? "unidad enviada" : "unidades enviadas"} a Finanzas (${hechos.length === 1 ? hechos[0] : `${hechos[0]} a ${hechos.at(-1)}`}).` : undefined;
  return { mensaje, ...(fallos.length ? { error: `${hechos.length ? `${fallos.length} no se enviaron. ` : ""}${fallos.slice(0, 3).join(" ")}` } : {}) };
}

/**
 * «Pasar a Finanzas» para las bajas de stock del registro (24 dic 2026, pedido de Jhokser; así lo explicó María José: lo dado de baja queda en Defectuosos para consultarlo y de ahí lo pasan a Finanzas quienes pueden,
 * no es automático). Una baja hecha con «Dar de baja todo» queda con el origen «Baja de stock» y Finanzas no la ve; al pasarla se le pone el origen y la tienda que la asume y desde ahí es una merma por aprobar,
 * con el motivo que ya tenía. No mueve inventario (las unidades ya salieron) y solo vale en Panamá, donde Finanzas trabaja las mermas.
 */
export async function pasarBajaAFinanzas(d: { ids: unknown; origen: unknown; tienda: unknown }): Promise<{ error?: string; mensaje?: string }> {
  const usuario = await requireModuloEscritura("inventario");
  const alcance = alcanceInventario(usuario);
  if (alcance === "lectura" || (alcance !== "total" && !trabajaMermas(usuario))) return { error: "Solo la persona a cargo del inventario o quien trabaja las mermas pasa una baja a Finanzas." };
  // Origen y tienda se revisan con la misma regla de «Dar de baja»; la nota de cada línea es la que ya tiene.
  const m = leerMerma({ origen: d?.origen, tienda: d?.tienda, nota: "Baja de stock" });
  if ("error" in m) return m;
  const ids = [...new Set((Array.isArray(d?.ids) ? d.ids : []).filter(ES_UUID))];
  if (!ids.length) return { error: "Marca al menos una línea." };
  if (ids.length > 200) return { error: "Pasa hasta 200 líneas a la vez." };

  const supabase = createServiceClient();
  const { data: filas, error } = await supabase.from("wms_diferencias").select("id, numero, origen, anulado_en, bodega_id, pais_id, unidades, producto, descripcion").in("id", ids);
  if (error) return { error: faltaTabla(error) ? SIN_MIGRACION_1035 : "No se pudieron leer las líneas." };
  if ((filas ?? []).length !== ids.length) return { error: "Alguna línea ya no existe: recarga la página." };
  const paises = [...new Set((filas ?? []).map((f) => f.pais_id as string | null).filter((p): p is string => !!p))];
  const { data: pa } = paises.length ? await supabase.from("paises").select("id, codigo").in("id", paises) : { data: [] };
  const codigoDe = new Map((pa ?? []).map((p) => [p.id as string, p.codigo as string]));
  for (const f of filas ?? []) {
    if (f.origen !== "baja_total") return { error: `${numeroDiferencia(Number(f.numero))} no es una baja de stock o ya se pasó a Finanzas.` };
    if (f.anulado_en) return { error: `${numeroDiferencia(Number(f.numero))} está anulada.` };
    if (codigoDe.get(f.pais_id as string) !== "PA") return { error: "Finanzas solo trabaja las mermas de Panamá." };
    if (f.bodega_id && !(await puedeVerBodega(supabase, usuario.paisesPermitidos, f.bodega_id as string))) return { error: "No tienes acceso al país de esa bodega." };
  }
  // Un solo cambio para todas: o pasan todas o ninguna. Solo cambia lo que sigue siendo una baja sin pasar.
  const { data: hechas, error: e2 } = await supabase
    .from("wms_diferencias")
    .update({ origen: m.origen, motivo: m.motivo, tienda: m.asume, asume: m.asume })
    .in("id", ids)
    .eq("origen", "baja_total")
    .is("anulado_en", null)
    .select("id, numero, unidades");
  if (e2) return { error: "No se pudo pasar a Finanzas." };
  if ((hechas ?? []).length !== ids.length) return { error: "Alguna línea cambió mientras tanto: recarga la página." };
  const unidades = (hechas ?? []).reduce((s, h) => s + Number(h.unidades), 0);
  const numeros = (hechas ?? []).map((h) => numeroDiferencia(Number(h.numero))).sort();
  await registrarAuditoria({
    accion: "pasar_baja_a_finanzas",
    entidad: "wms_diferencias",
    entidadId: ids[0],
    detalle: `${numeros.length} ${numeros.length === 1 ? "línea" : "líneas"} de baja de stock (${numeros.slice(0, 6).join(", ")}${numeros.length > 6 ? "…" : ""}) · ${etiquetaOrigen(m.origen)} · la asume ${m.asume} · ${unidades} u. pasadas a Finanzas · Panamá`.slice(0, 1000),
  });
  revalidatePath("/inventario/defectuosos");
  revalidatePath("/costos-mercancia/mermas");
  return { mensaje: `${unidades.toLocaleString("es-PA")} ${unidades === 1 ? "unidad pasada" : "unidades pasadas"} a Finanzas (${numeros.length === 1 ? numeros[0] : `${numeros.length} líneas`}).` };
}
