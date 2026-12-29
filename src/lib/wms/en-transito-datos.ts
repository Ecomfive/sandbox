// Qué pedidos de las tiendas con bodega están de verdad en la calle (29 dic 2026). Solo lectura; sin `server-only` para poder correrlo desde un script.

import type { SupabaseClient } from "@supabase/supabase-js";
import { guiasPorOrdenes } from "@/lib/tienda/guias-de-ordenes";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { situacionDeSalida, type FueraDeTransito, type GuiaTransito, type OrdenEnTransito } from "./en-transito";
import { diaPanama, salidaDe } from "./salidas-venta";
import { asignacionesDesde, type TiendaConBodega } from "./salidas-venta-servidor";

interface FilaOrden {
  id: string;
  numero: string;
  unidad_id: string;
  fase: string;
  total: number | string | null;
  transportista: string | null;
  despachada_en: string | null;
  entregada_en: string | null;
  fecha_envio: string | null;
  fecha: string | null;
}

const COLUMNAS = "id, numero, unidad_id, fase, total, transportista, despachada_en, entregada_en, fecha_envio, fecha";
const trozos = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

export interface Transito {
  ordenes: OrdenEnTransito[];
  /** Los marcados «despachados» que no se cuentan, y por qué. */
  fuera: Record<FueraDeTransito, number>;
}

export async function cargarTransito(supabase: SupabaseClient, tiendas: TiendaConBodega[]): Promise<Transito> {
  const r: Transito = { ordenes: [], fuera: { volvio: 0, guia_sin_recoger: 0, sin_registro: 0 } };
  const unidades = tiendas.map((t) => t.unidadId);
  if (!unidades.length) return r;
  const deFases = (fases: string[]) => traerTodasLasFilas<FilaOrden>((a, b) => supabase.from("ven_ordenes").select(COLUMNAS).in("fase", fases).in("unidad_id", unidades).order("id").range(a, b));
  const [despachadas, pendientes] = await Promise.all([deFases(["despachada"]), deFases(["por_confirmar", "confirmada"])]);
  const corte = [...despachadas.map((f) => diaPanama(salidaDe(f))), ...tiendas.map((t) => t.desde)].filter((d): d is string => !!d).sort()[0];
  const senales = await asignacionesDesde(supabase, corte);

  // Lo que ya cargó un delivery o recogió Servientrega aunque el pedido todavía no diga «despachado» (desde que la tienda está en el WMS).
  const desde = new Map(tiendas.map((t) => [t.unidadId, t.desde]));
  const filas = [...despachadas, ...pendientes.filter((f) => (diaPanama(senales.get(f.id)?.salioEn) ?? "") >= desde.get(f.unidad_id)!)];

  // El rastreo de Servientrega y lo pistoleado como devuelto, por tandas y varias a la vez.
  const guias = new Map<string, GuiaTransito[]>();
  const volvio = new Map<string, string>();
  const leer = async (parte: string[]) => {
    const [g, v] = await Promise.all([
      guiasPorOrdenes(supabase, "orden_id, estado, estado_grupo, historial", parte),
      supabase.from("despacho_pistoleo").select("orden_id, leido_en").in("tipo", ["devolucion_servientrega", "devolucion_delivery"]).is("anulado_en", null).in("orden_id", parte).order("leido_en"),
    ]);
    if (g.error || v.error) throw new Error((g.error ?? v.error)!.message);
    for (const x of (g.data ?? []) as unknown as (GuiaTransito & { orden_id: string })[]) guias.set(x.orden_id, [...(guias.get(x.orden_id) ?? []), x]);
    for (const x of (v.data ?? []) as { orden_id: string; leido_en: string }[]) volvio.set(x.orden_id, x.leido_en);
  };
  for (const tandas of trozos(trozos(filas.map((f) => f.id), 100), 6)) await Promise.all(tandas.map(leer));

  for (const f of filas) {
    const s = senales.get(f.id);
    const salioEn = s?.salioEn ?? null;
    const situacion = situacionDeSalida({ salioEn, recibido: !!s?.recibido, volvioEn: volvio.get(f.id) ?? null, guias: guias.get(f.id) ?? [] });
    if (situacion !== "en_calle") r.fuera[situacion]++;
    else r.ordenes.push({ id: f.id, numero: f.numero, unidadId: f.unidad_id, salidaEn: salioEn ?? salidaDe(f), total: f.total === null ? null : Number(f.total), transportista: f.transportista });
  }
  return r;
}
