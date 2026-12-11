// Lo que lee el servidor para «En Servientrega sin entregar» (reglas en en-servientrega.ts). No depende del periodo elegido.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { colaTelefono } from "./chat-tienda";
import { diasEnServientrega, guiasSinEntregar, ordenarPorTiempo, type FilaServientrega, type GuiaDePedido } from "./en-servientrega";
import { estadoDesdeFinanzas } from "./ordenes-finanzas";

/** Las guías más viejas que esto ya no se vuelven a leer en SISCORE: lo que digan no vale. */
const DIAS_ATRAS = 90;
const COLUMNAS = "orden_id, guia, estado, estado_grupo, fecha_estado, fecha_emision, ultimo_motivo, visitas_sin_entregar, leida_en";

type Guia = GuiaDePedido & { tienda_id: string };
type Orden = { id: string; numero: string | null; total: number | null; etiquetas: string | null; estado_entrega: string | null };
type Linea = { orden_id: string; producto: string | null; cantidad: number | null; es_servicio: boolean | null };
type Nota = { orden_id: string; texto: string; autor: string | null; creado_en: string };

const tandas = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, (i + 1) * 150));
const dePorTandas = async <T,>(ids: string[], consulta: (tanda: string[], de: number, a: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> =>
  (await Promise.all(tandas(ids).map((t) => traerTodasConError<T>((de, a) => consulta(t, de, a) as PromiseLike<{ data: T[] | null; error: unknown }>)))).flatMap((r) => r.data ?? []);

/** Los pedidos de esas tiendas (`tiendas.id`) con guía de Servientrega sin entregar, del que lleva más tiempo al que menos. Sin las tablas, ninguno. */
export async function pedidosEnServientrega(supabase: SupabaseClient, tiendaIds: string[], hoy: string): Promise<FilaServientrega[]> {
  if (!tiendaIds.length) return [];
  const desde = new Date(Date.parse(`${hoy}T00:00:00Z`) - DIAS_ATRAS * 86_400_000).toISOString().slice(0, 10);
  const abiertas = await traerTodasConError<Guia>((de, a) =>
    supabase.from("tienda_guias").select(`${COLUMNAS}, tienda_id`).in("tienda_id", tiendaIds).in("estado_grupo", ["en_ruta", "novedad"]).not("orden_id", "is", null).gte("fecha_emision", desde).order("guia").range(de, a),
  );
  if (!abiertas.data?.length) return [];
  const candidatos = [...new Set(abiertas.data.map((g) => g.orden_id))];
  // Un pedido con otra guía más nueva ya entregada o devuelta no está pendiente.
  const cerradas = await dePorTandas<Guia>(candidatos, (t, de, a) => supabase.from("tienda_guias").select(`${COLUMNAS}, tienda_id`).in("orden_id", t).in("estado_grupo", ["entregado", "devuelto"]).order("guia").range(de, a));
  const pendientes = guiasSinEntregar([...abiertas.data, ...cerradas]);
  const ids = [...pendientes.keys()];
  if (!ids.length) return [];

  const [ordenes, clientes, lineas, notas] = await Promise.all([
    dePorTandas<Orden>(ids, (t, de, a) => supabase.from("ven_ordenes").select("id, numero, total, etiquetas, estado_entrega").in("id", t).order("id").range(de, a)),
    dePorTandas<{ orden_id: string; nombre: string | null; telefono: string | null }>(ids, (t, de, a) => supabase.from("ven_ordenes_clientes").select("orden_id, nombre, telefono").in("orden_id", t).order("orden_id").range(de, a)),
    dePorTandas<Linea>(ids, (t, de, a) => supabase.from("ven_orden_lineas").select("orden_id, producto, cantidad, es_servicio, linea").in("orden_id", t).order("orden_id").order("linea").range(de, a)),
    dePorTandas<Nota>(ids, (t, de, a) => supabase.from("ven_orden_notas").select("orden_id, texto, autor, creado_en").in("orden_id", t).order("creado_en", { ascending: false }).order("id").range(de, a)),
  ]);
  const clienteDe = new Map(clientes.map((c) => [c.orden_id, c]));
  const notaDe = new Map<string, Nota>();
  for (const n of notas) {
    const previa = notaDe.get(n.orden_id);
    if (!previa || n.creado_en > previa.creado_en) notaDe.set(n.orden_id, n);
  }
  const productosDe = new Map<string, string[]>();
  for (const l of lineas) {
    if (l.es_servicio || !l.producto) continue;
    productosDe.set(l.orden_id, [...(productosDe.get(l.orden_id) ?? []), `${l.producto}${Number(l.cantidad) > 1 ? ` x${l.cantidad}` : ""}`]);
  }

  const filas: FilaServientrega[] = [];
  for (const o of ordenes) {
    // Lo que el sistema ya da por entregado, devuelto o cancelado sale, aunque la guía siga abierta.
    if (["entregado", "devuelto", "cancelado"].includes(estadoDesdeFinanzas(o.estado_entrega, o.etiquetas))) continue;
    const g = pendientes.get(o.id) as Guia;
    const c = clienteDe.get(o.id);
    const productos = productosDe.get(o.id) ?? [];
    const nota = notaDe.get(o.id);
    const emitida = g.fecha_emision ? String(g.fecha_emision).slice(0, 10) : null;
    filas.push({
      id: o.id,
      tiendaId: g.tienda_id,
      numero: o.numero ?? "—",
      cliente: c?.nombre ?? null,
      colaTel: colaTelefono(c?.telefono),
      producto: productos.length ? `${productos[0]}${productos.length > 1 ? ` +${productos.length - 1}` : ""}` : null,
      total: o.total === null ? null : Number(o.total),
      guia: g.guia,
      desde: emitida,
      dias: diasEnServientrega(emitida, hoy),
      estado: g.estado,
      fechaEstado: g.fecha_estado ? String(g.fecha_estado).slice(0, 10) : null,
      motivo: g.ultimo_motivo,
      visitas: Number(g.visitas_sin_entregar ?? 0),
      novedad: g.estado_grupo === "novedad",
      nota: nota ? { texto: nota.texto, autor: nota.autor, en: nota.creado_en } : null,
      leidaEn: g.leida_en,
    });
  }
  return ordenarPorTiempo(filas);
}
