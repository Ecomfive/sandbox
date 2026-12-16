import Link from "next/link";
import { after } from "next/server";
import { Badge } from "@/components/ui/badge";
import { formatearMoneda } from "@/lib/formato";
import { createServiceClient } from "@/lib/supabase/server";
import type { Tienda } from "@/lib/tienda/datos";
import { pedidosDeTiendas } from "@/lib/tienda/datos-finanzas";
import { leerEnLogisticaIcomfly, leerPedidosIcomfly, sincronizarEntregadosDeIcomfly, type PedidoIcomfly } from "@/lib/tienda/drop-icomfly";
import { armarFilasDrop, contarSituaciones, indexarPorNumero, type PedidoSinEntregar } from "@/lib/tienda/logistica-drop";

/** Cada cuánto, como mucho, se pasan a entregado los de iComfly al abrir esta pantalla (la carga programada lo hace cada 30 minutos). */
const ENTRE_SINCRONIZACIONES_MS = 10 * 60_000;
const ULTIMA = new Map<string, number>();

const TONO: Record<string, "destructive" | "warning" | "info" | "success" | "neutral"> = { devolucion: "destructive", novedad: "destructive", reparto: "info", transito: "info", guia: "neutral", sin_guia: "warning" };

/**
 * Logística de Costa Rica (16 dic 2026, pedido de Jhokser): el despacho es Drop y su estado llega a iComfly, así que aquí no hay Monday ni SISCORE. Lista los pedidos del sistema que todavía
 * no se entregan, con la transportadora, la guía y en qué está según iComfly; lo que pide atención (novedad, devolución) va arriba. Solo lectura. Al abrirla también pasa a «entregado» lo que
 * iComfly ya da por entregado.
 */
export async function LogisticaDrop({ miradas, codigoPais }: { miradas: Tienda[]; codigoPais: string }) {
  const supabase = createServiceClient();
  const { pedidos, fuente } = await pedidosDeTiendas(supabase, miradas, codigoPais, { tipo: "atajo", id: "hoy" }, { minDias: 60, abiertos: ["confirmado", "en_camino"] });
  const sinEntregar: PedidoSinEntregar[] = pedidos
    .filter((p) => !p.sinHora && (p.estado === "confirmado" || p.estado === "en_camino"))
    .map((p) => ({ id: p.id, numero: p.numero, cliente: p.cliente, creado: p.creado, total: p.total, estado: p.estado }));
  // Lo que iComfly sabe de esos pedidos: los que van en camino con guía (`pedidos_en_logistica`) y los confirmados o con la dirección por corregir que todavía no salen. Lo que va en camino manda.
  const lista: PedidoIcomfly[] = [];
  const avisos: string[] = [];
  await Promise.all(
    miradas.map(async (t) => {
      const [enLogistica, confirmados, porCorregir] = await Promise.all([leerEnLogisticaIcomfly(supabase, t.id, 6), leerPedidosIcomfly(supabase, t.id, "Confirmada", 3), leerPedidosIcomfly(supabase, t.id, "Modificar Dirección", 2)]);
      for (const r of [porCorregir, confirmados, enLogistica]) {
        if ("error" in r) avisos.push(`${t.nombre}: ${r.error}`);
        else lista.push(...r.pedidos);
      }
      const unidad = fuente.unidadDe.get(t.id);
      if (unidad && Date.now() - (ULTIMA.get(t.id) ?? 0) > ENTRE_SINCRONIZACIONES_MS) {
        ULTIMA.set(t.id, Date.now());
        after(() => sincronizarEntregadosDeIcomfly(createServiceClient(), t.id, unidad).catch(() => undefined));
      }
    }),
  );
  const { filas, sinDatos } = armarFilasDrop(sinEntregar, indexarPorNumero(lista.reverse()), Date.now());
  const n = contarSituaciones(filas);
  const tarjeta = (titulo: string, valor: number, nota: string, rojo = false) => (
    <div className="flex flex-col gap-0.5 rounded-lg border border-border bg-card px-4 py-3">
      <span className="text-xs text-muted-foreground">{titulo}</span>
      <span className={`text-2xl font-semibold tabular-nums ${rojo && valor > 0 ? "text-destructive" : "text-foreground"}`}>{valor.toLocaleString("es-PA")}</span>
      <span className="text-xs text-muted-foreground">{nota}</span>
    </div>
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tarjeta("En Drop sin entregar", n.total, "pedidos del sistema")}
        {tarjeta("Piden atención", n.atencion, "novedad o devolución", true)}
        {tarjeta("En camino", n.enCamino, "guía generada, en tránsito o en reparto")}
        {tarjeta("Sin guía de Drop", n.sinGuia, "confirmados que todavía no salen")}
      </div>
      {avisos.map((a) => (
        <p key={a} role="alert" className="m-0 rounded-lg border border-border bg-card px-3 py-2 text-xs text-destructive">
          {a}
        </p>
      ))}
      <p className="m-0 text-xs text-muted-foreground">
        El estado de cada envío sale de iComfly (Drop). Lo que iComfly da por entregado pasa solo a «entregado» en el sistema.
        {sinDatos > 0 && ` ${sinDatos.toLocaleString("es-PA")} pedidos del sistema no salen como pendientes en iComfly (ya cerrados, cancelados o viejos) y no se listan aquí.`}
      </p>
      {filas.length ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted text-left text-xs font-semibold uppercase text-muted-foreground">
                <th className="px-3 py-2">Pedido</th>
                <th className="px-3 py-2">Cliente</th>
                <th className="px-3 py-2">Días</th>
                <th className="px-3 py-2">Transportadora</th>
                <th className="px-3 py-2">Guía</th>
                <th className="px-3 py-2">Estado de la entrega</th>
                <th className="px-3 py-2 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} className="border-b border-border last:border-b-0">
                  <td className="px-3 py-2">
                    <Link href={`/tienda-pedidos?pedido=${f.id}`} className="font-semibold text-primario underline-offset-2 hover:underline">
                      {f.numero}
                    </Link>
                  </td>
                  <td className="max-w-[14rem] truncate px-3 py-2">{f.cliente ?? "—"}</td>
                  <td className="px-3 py-2 tabular-nums">{f.dias}</td>
                  <td className="px-3 py-2">{f.transportadora ?? "—"}</td>
                  <td className="px-3 py-2 tabular-nums">{f.guia ?? "—"}</td>
                  <td className="px-3 py-2">
                    <Badge tone={TONO[f.situacion.clave] ?? "neutral"}>{f.situacion.texto}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatearMoneda(f.total, codigoPais)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">No hay pedidos en Drop sin entregar.</p>
      )}
    </>
  );
}
