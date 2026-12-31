import "server-only";
// Cobros de tiendas › «Pagos por adelantado de los deliverys» (31 dic 2026): lo que espera respuesta, los del fin de semana por validar y lo respondido hoy.
// Solo servidor. Sin la migración 1276 (o con el interruptor apagado y nada guardado) no sale nada.

import type { SupabaseClient } from "@supabase/supabase-js";
import { REPARTIDOR_PRUEBA, etiquetaLimpia } from "./etiquetas";
import { nombreRepartidor } from "./panel-repartidor";
import { ESPERAN_CONCILIACION, esEstadoAdelanto, type EstadoAdelanto } from "./pago-adelanto";
import { diaEnPanama } from "@/lib/dia-panama";

const BUCKET = "despacho-comprobantes";

export interface PagoDelivery {
  itemId: string;
  numero: string;
  tienda: string | null;
  delivery: string;
  estado: EstadoAdelanto;
  monto: number;
  forma: string | null;
  pedidoEn: string | null;
  finDeSemana: boolean;
  entregado: boolean;
  observacion: string | null;
  resueltoPor: string | null;
  resueltoEn: string | null;
  /** Enlaces firmados (1 hora) al comprobante y, el fin de semana, a la foto del pago en el banco del cliente. */
  foto: string | null;
  fotoBanco: string | null;
  prueba: boolean;
}

/** Inicio del día de hoy en Panamá, en UTC. */
const inicioDeHoy = () => new Date(`${diaEnPanama()}T05:00:00.000Z`).toISOString();

/** Los pagos de los deliverys para Conciliación. Los del usuario de prueba, solo a administradores. */
export async function cargarPagosDeliverys(supabase: SupabaseClient, conPrueba: boolean): Promise<PagoDelivery[] | null> {
  const columnas =
    "item_id, courier, numero_pedido, nombre, tienda_texto, estado, adelanto_estado, adelanto_monto, adelanto_forma, adelanto_foto, adelanto_pedido_en, adelanto_pedido_por, adelanto_de_fin_semana, adelanto_observacion, adelanto_resuelto_por_nombre, adelanto_resuelto_en, adelanto_foto_banco";
  const [esperan, hoy] = await Promise.all([
    supabase.from("mon_despachos").select(columnas).in("adelanto_estado", [...ESPERAN_CONCILIACION]).is("archivado_en", null).order("adelanto_pedido_en", { ascending: true }).limit(200),
    supabase.from("mon_despachos").select(columnas).in("adelanto_estado", ["confirmado", "no_cayo"]).gte("adelanto_resuelto_en", inicioDeHoy()).order("adelanto_resuelto_en", { ascending: false }).limit(100),
  ]);
  if (esperan.error || hoy.error) return null;
  const filas = [...(esperan.data ?? []), ...(hoy.data ?? [])] as Record<string, unknown>[];
  const visibles = filas.filter((f) => esEstadoAdelanto(f.adelanto_estado) && (conPrueba || nombreRepartidor(f.courier as string | null) !== REPARTIDOR_PRUEBA));
  const rutas = [...new Set(visibles.flatMap((f) => [f.adelanto_foto, f.adelanto_foto_banco]).filter((x): x is string => typeof x === "string" && x.startsWith("storage:")))];
  const firmados = new Map<string, string>();
  if (rutas.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(rutas.map((r) => r.slice("storage:".length)), 3600);
    for (const d of data ?? []) if (d.path && d.signedUrl) firmados.set(`storage:${d.path}`, d.signedUrl);
  }
  return visibles.map((f) => ({
    itemId: String(f.item_id),
    numero: String(f.numero_pedido ?? f.nombre ?? "").replace(/^#/, "") || "sin número",
    tienda: etiquetaLimpia("tienda", f.tienda_texto as string | null),
    delivery: String(f.adelanto_pedido_por ?? nombreRepartidor(f.courier as string | null) ?? ""),
    estado: f.adelanto_estado as EstadoAdelanto,
    monto: Number(f.adelanto_monto ?? 0),
    forma: (f.adelanto_forma as string | null) ?? null,
    pedidoEn: (f.adelanto_pedido_en as string | null) ?? null,
    finDeSemana: f.adelanto_de_fin_semana === true,
    entregado: f.estado === "ENTREGADO",
    observacion: (f.adelanto_observacion as string | null) ?? null,
    resueltoPor: (f.adelanto_resuelto_por_nombre as string | null) ?? null,
    resueltoEn: (f.adelanto_resuelto_en as string | null) ?? null,
    foto: firmados.get(String(f.adelanto_foto)) ?? null,
    fotoBanco: firmados.get(String(f.adelanto_foto_banco)) ?? null,
    prueba: nombreRepartidor(f.courier as string | null) === REPARTIDOR_PRUEBA,
  }));
}
