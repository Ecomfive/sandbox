import "server-only";
/**
 * Lo que se le descuenta a un delivery por un producto que se perdió con él (29 dic 2026, fichas C y E de María José): el COSTO del producto según
 * Costos de producto, en su próximo pago semanal (un ajuste negativo en Control de envíos, con el número del pedido: sale en su app y en su recibo).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsuarioActual } from "@/lib/auth";
import { guardarPerdida } from "@/lib/wms/perdidas-servidor";
import { tiendaDeTexto } from "@/lib/wms/reembolso-sin-retiro";
import type { Tienda } from "@/lib/wms/diferencias";
import { agregarPadres, cargarCatalogoCostos } from "@/lib/finanzas/cargar-hoja-costos";
import { costoEn } from "@/lib/finanzas/hoja-costos";
import { ajustesGuardados, esClickSi, inicioSemanaPago, type Ajuste } from "./control-envios";
import { cargarDeliverys } from "./datos-control";
import { hoyPanama } from "@/lib/af4/fecha";
import { nombreRepartidor, sumarDias } from "./panel-repartidor";
import { sinPrueba } from "./practica";

export interface LineaCosto {
  skuId: string | null;
  cantidad: number;
}

/** El costo de unas líneas hoy (null si alguna no tiene costo en Costos de producto). */
export async function costoDeLineas(supabase: SupabaseClient, lineas: LineaCosto[]): Promise<number | null> {
  const reales = lineas.filter((l) => l.cantidad > 0);
  if (!reales.length || reales.some((l) => !l.skuId)) return null;
  const cat = await cargarCatalogoCostos(supabase);
  await agregarPadres(supabase, cat, reales.map((l) => l.skuId!));
  const hoy = hoyPanama();
  let total = 0;
  for (const l of reales) {
    const c = costoEn(cat, l.skuId, hoy);
    if (c === null) return null;
    total += c * l.cantidad;
  }
  return Math.round(total * 100) / 100;
}

/** El costo de los productos de unos pedidos (sin servicios ni envío). */
export async function costoDePedidos(supabase: SupabaseClient, ordenIds: string[]): Promise<number | null> {
  if (!ordenIds.length) return null;
  const { data, error } = await supabase.from("ven_orden_lineas").select("sku_maestro_id, cantidad, es_servicio").in("orden_id", ordenIds);
  if (error) return null;
  const lineas = ((data ?? []) as { sku_maestro_id: string | null; cantidad: number | null; es_servicio: boolean | null }[])
    .filter((l) => !l.es_servicio)
    .map((l) => ({ skuId: l.sku_maestro_id, cantidad: Math.round(Number(l.cantidad ?? 0)) }));
  return costoDeLineas(supabase, lineas);
}

/** El delivery registrado que lleva ese nombre de Monday (para su pago semanal). */
export async function deliveryDe(supabase: SupabaseClient, courier: string | null): Promise<{ id: string; nombre: string } | null> {
  if (!courier) return null;
  const todos = await cargarDeliverys(supabase);
  const buscado = nombreRepartidor(courier);
  const d = (todos ?? []).find((x) => x.couriers.some((c) => nombreRepartidor(c) === buscado));
  return d ? { id: d.id, nombre: d.nombre } : null;
}

/**
 * El descuento va dentro de la tienda del pedido (31 dic 2026); el de ClickSi queda sin tienda, porque ClickSi no asume pérdidas y lo descuenta Oceans.
 * Anota el descuento en la semana de pago abierta más próxima (la de hoy; si ya se le mandó, la siguiente). Devuelve el jueves en que empieza esa semana.
 */
export async function descontarAlDelivery(supabase: SupabaseClient, deliveryId: string, monto: number, motivo: string, tienda: string | null = null): Promise<{ semana: string } | { error: string }> {
  if (!(monto > 0)) return { error: "No hay monto que descontar." };
  let jueves = inicioSemanaPago(hoyPanama());
  for (let i = 0; i < 4; i++, jueves = sumarDias(jueves, 7)) {
    const { data, error } = await supabase.from("despacho_semanas").select("id, estado, ajustes").eq("delivery_id", deliveryId).eq("semana", jueves).maybeSingle();
    if (error) return { error: "No se pudo leer su pago semanal." };
    if (data && data.estado !== "abierta") continue;
    const ajuste: Ajuste = { tipo: "ajuste", monto: -Math.round(monto * 100) / 100, motivo: motivo.slice(0, 200), ...(tienda && !esClickSi(tienda) ? { tienda: tienda.trim().toUpperCase() } : {}) };
    const ajustes = [...ajustesGuardados(data?.ajustes), ajuste];
    const r = data
      ? await supabase.from("despacho_semanas").update({ ajustes, actualizado_en: new Date().toISOString() }).eq("id", data.id).eq("estado", "abierta")
      : await supabase.from("despacho_semanas").insert({ delivery_id: deliveryId, semana: jueves, ajustes, actualizado_en: new Date().toISOString() });
    if (r.error) return { error: "No se pudo anotar el descuento en su pago semanal." };
    return { semana: jueves };
  }
  return { error: "Sus próximas semanas de pago ya están cerradas." };
}


/** La tienda que asume la merma (Clicksi no puede asumir: ahí ECOMFIVE) y el país del pedido. */
async function tiendaYPais(supabase: SupabaseClient, ordenId: string | null, tiendaTexto: string | null): Promise<{ tienda: Tienda; paisId: string | null; codigo: string | null }> {
  let nombre: string | null = null;
  let paisId: string | null = null;
  let codigo: string | null = null;
  if (ordenId) {
    const { data: orden } = await supabase.from("ven_ordenes").select("unidad_id").eq("id", ordenId).maybeSingle();
    if (orden?.unidad_id) {
      const { data: u } = await supabase.from("fin_unidades").select("nombre, pais_id, paises(codigo)").eq("id", orden.unidad_id as string).maybeSingle();
      const pais = (Array.isArray(u?.paises) ? u?.paises[0] : u?.paises) as { codigo?: string } | null | undefined;
      nombre = (u?.nombre as string | null) ?? null;
      paisId = (u?.pais_id as string | null) ?? null;
      codigo = pais?.codigo ?? null;
    }
  }
  const t = tiendaDeTexto(nombre, tiendaTexto);
  return { tienda: !t || t === "Clicksi" ? "ECOMFIVE" : t, paisId, codigo };
}

/** Los productos con stock de unas líneas (los combos, por sus componentes). */
async function productosDe(supabase: SupabaseClient, lineas: LineaCosto[]): Promise<{ skuId: string; unidades: number; codigo: string; nombre: string }[]> {
  const res: { skuId: string; unidades: number; codigo: string; nombre: string }[] = [];
  for (const l of lineas) {
    if (!l.skuId || l.cantidad <= 0) continue;
    const { data: m } = await supabase.from("skus_maestros").select("id, codigo, nombre, tipo").eq("id", l.skuId).maybeSingle();
    if (!m) continue;
    if (m.tipo === "combo") {
      const { data: comps } = await supabase.from("sku_maestro_componentes").select("componente_id, cantidad").eq("combo_id", l.skuId);
      const lista = (comps ?? []) as { componente_id: string; cantidad: number | null }[];
      const { data: datos } = lista.length ? await supabase.from("skus_maestros").select("id, codigo, nombre").in("id", lista.map((c) => c.componente_id)) : { data: [] };
      const porId = new Map(((datos ?? []) as { id: string; codigo: string; nombre: string }[]).map((x) => [String(x.id), x]));
      for (const c of lista) {
        const sm = porId.get(String(c.componente_id));
        res.push({ skuId: String(c.componente_id), unidades: l.cantidad * (Number(c.cantidad) || 1), codigo: sm?.codigo ?? "", nombre: sm?.nombre ?? "" });
      }
    } else res.push({ skuId: String(m.id), unidades: l.cantidad, codigo: String(m.codigo ?? ""), nombre: String(m.nombre ?? "") });
  }
  return res;
}

/** Las líneas con producto de unos pedidos (sin servicios). */
export async function lineasDePedidos(supabase: SupabaseClient, ordenIds: string[]): Promise<LineaCosto[]> {
  if (!ordenIds.length) return [];
  const { data } = await supabase.from("ven_orden_lineas").select("sku_maestro_id, cantidad, es_servicio").in("orden_id", ordenIds);
  return ((data ?? []) as { sku_maestro_id: string | null; cantidad: number | null; es_servicio: boolean | null }[])
    .filter((l) => !l.es_servicio)
    .map((l) => ({ skuId: l.sku_maestro_id, cantidad: Math.round(Number(l.cantidad ?? 0)) }));
}

/**
 * Lo perdido o dañado llega a Finanzas › Mermas por aprobar (acuerdo con el WMS, 29 dic 2026), con `guardarPerdida`:
 *  perdido con el delivery: sin bodega, `desde: nada`, `hacia: igual` (no mueve inventario: la unidad ya salió con la ruta), origen pérdida / faltante;
 *  retiro dañado: la bodega del cambio, `desde: danado`, `hacia: igual` (ya está en Defectuosos; es lo mismo que «Pasar a Finanzas»), origen devolución.
 * Solo Panamá. Un registro por producto. Devuelve los números DIF y lo que no se pudo (para avisar, sin deshacer lo demás).
 */
export async function mermaAFinanzas(
  supabase: SupabaseClient,
  usuario: UsuarioActual,
  d: { tipo: "perdido" | "danado"; lineas: LineaCosto[]; ordenId: string | null; tiendaTexto: string | null; numero: string; nota: string; bodegaId?: string | null },
): Promise<{ difs: number[]; pendiente: string | null }> {
  const { tienda, paisId, codigo } = await tiendaYPais(supabase, d.ordenId, d.tiendaTexto);
  if (codigo !== "PA" || !paisId) return { difs: [], pendiente: codigo ? "Finanzas solo trabaja las mermas de Panamá" : "no se supo el país del pedido" };
  if (d.tipo === "danado" && !d.bodegaId) return { difs: [], pendiente: "el cambio no tiene bodega" };
  const productos = await productosDe(supabase, d.lineas);
  if (!productos.length) return { difs: [], pendiente: "el pedido no tiene productos vinculados" };
  const difs: number[] = [];
  let pendiente: string | null = null;
  for (const p of productos) {
    const g = await guardarPerdida(supabase as Parameters<typeof guardarPerdida>[0], usuario, {
      skuId: p.skuId,
      bodegaId: d.tipo === "danado" ? d.bodegaId! : null,
      unidades: p.unidades,
      desde: d.tipo === "danado" ? "danado" : "nada",
      hacia: "igual",
      nota: d.nota.slice(0, 600),
      paisId,
      origen: d.tipo === "danado" ? "devolucion" : "perdida",
      motivo: d.tipo === "danado" ? "danado" : "faltante",
      tienda,
      asume: tienda,
      producto: { codigo: p.codigo, nombre: p.nombre },
      pedido: d.numero.slice(0, 60),
    });
    if ("error" in g) pendiente = g.error;
    else if (g.numero !== null) difs.push(g.numero);
  }
  return { difs, pendiente };
}

/**
 * Quién puede descontarle al delivery y ver el costo (29 dic 2026, acuerdo con el chat de Despacho): el pago semanal es de `despacho-ciudad-control`
 * (permiso nuevo; la Auxiliar de Despacho no lo tiene) o de Administración. Sin eso, el perdido se marca igual y el descuento queda pendiente en Control de envíos.
 */
export const puedeDescontar = (u: { modulos: readonly string[]; modulosSoloLectura: readonly string[] }) =>
  (u.modulos.includes("despacho-ciudad-control") && !u.modulosSoloLectura.includes("despacho-ciudad-control")) ||
  (u.modulos.includes("usuarios") && !u.modulosSoloLectura.includes("usuarios"));

export interface PerdidaPorDescontar {
  itemId: string;
  numero: string;
  courier: string | null;
  tienda: string | null;
  dia: string | null;
  tipo: "paquete" | "cambio";
}

/** Los perdidos marcados sin descuento todavía (los marcó alguien sin el permiso del pago semanal). */
export async function perdidasPorDescontar(supabase: SupabaseClient): Promise<PerdidaPorDescontar[] | null> {
  const { data, error } = await supabase
    .from("mon_despachos")
    .select("item_id, numero_pedido, nombre, courier, tienda_texto, fecha_despacho, falta_paquete, falta_costo, retiro_motivo, retiro_costo")
    .eq("clase", "ciudad")
    .is("archivado_en", null)
    .or("and(falta_paquete.eq.perdido,falta_costo.is.null),and(retiro_motivo.eq.perdido,retiro_costo.is.null)")
    .order("fecha_despacho", { ascending: false })
    .limit(100);
  if (error) return null;
  return sinPrueba((data ?? []) as Record<string, unknown>[]).map((f) => ({
    itemId: String(f.item_id),
    numero: String(f.numero_pedido ?? f.nombre ?? "").replace(/^#/, "") || "sin número",
    courier: (f.courier as string | null) ?? null,
    tienda: (f.tienda_texto as string | null) ?? null,
    dia: (f.fecha_despacho as string | null) ?? null,
    tipo: f.falta_paquete === "perdido" ? "paquete" : "cambio",
  }));
}
