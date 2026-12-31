// Con qué entrada del banco (y con qué transacción de Yappy o MiPOS) se concilió un pedido. Lo usan la Reportería y Pedidos de tienda.
// Solo servidor: quien llama ya revisó el permiso.
import type { SupabaseClient } from "@supabase/supabase-js";

export interface ConciliadoCon {
  lineaId: string;
  cobroId: string | null;
  fecha: string;
  banco: string;
  metodo: string | null;
  a: string;
}

/** La fila de Cobros de tiendas donde se concilió: su transacción de Yappy o MiPOS o, si no, su línea del banco. */
export const enlaceDeConciliado = (c: Pick<ConciliadoCon, "lineaId" | "cobroId">): string => `/conciliacion-bancaria/cobros-tiendas?${c.cobroId ? `cobro=${c.cobroId}` : `linea=${c.lineaId}`}`;

const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Con varios pagos, el último. Sin la migración 1230, o sin conciliar, null. */
export async function conciliadoCon(supabase: SupabaseClient, ordenId: string): Promise<ConciliadoCon | null> {
  const { data } = await supabase.from("cob_pedidos").select("linea_id, cobro_id, conc_lineas!linea_id(fecha, referencia, descripcion, fin_cuentas(nombre), cob_lineas(metodo))").eq("orden_id", ordenId).order("creado_en", { ascending: false }).limit(1).maybeSingle();
  type Linea = { fecha: string; referencia: string | null; descripcion: string | null; fin_cuentas: { nombre: string } | { nombre: string }[] | null; cob_lineas: { metodo: string | null } | { metodo: string | null }[] | null };
  const l = uno(data?.conc_lineas as unknown as Linea | Linea[] | null);
  if (!data || !l) return null;
  return { lineaId: data.linea_id as string, cobroId: (data.cobro_id as string | null) ?? null, fecha: String(l.fecha).slice(0, 10), banco: uno(l.fin_cuentas)?.nombre ?? "Banco", metodo: uno(l.cob_lineas)?.metodo ?? null, a: l.referencia ?? l.descripcion ?? "" };
}
