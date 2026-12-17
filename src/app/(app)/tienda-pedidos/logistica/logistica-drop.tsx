import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import type { Tienda } from "@/lib/tienda/datos";
import { pedidosDeTiendas } from "@/lib/tienda/datos-finanzas";
import { aplicarCierres, buscarEnIcomfly, estadoDesdeGuardado, guardarGuiasDeIcomfly, leerEstadosGuardados, indexarEstricto, leerCerradosIcomfly, leerDetallesIcomfly, leerEnLogisticaIcomfly, leerPedidosIcomfly, sincronizarConIcomfly, type PedidoIcomfly } from "@/lib/tienda/drop-icomfly";
import { TablaDrop } from "./tabla-drop";
import { armarFilasDrop, contarSituaciones, enriquecerConDetalle, indexarPorNumero, marcarEstancadas, type PedidoSinEntregar } from "@/lib/tienda/logistica-drop";

/** Cada cuánto, como mucho, se pasan a entregado los de iComfly al abrir esta pantalla (la carga programada lo hace cada 30 minutos). */
const ENTRE_SINCRONIZACIONES_MS = 10 * 60_000;
const ULTIMA = new Map<string, number>();

/**
 * Logística de Costa Rica (16 dic 2026, pedido de Jhokser): el despacho es Drop y su estado llega a iComfly, así que aquí no hay Monday ni SISCORE. Lista los pedidos del sistema que todavía
 * no se entregan, con la transportadora, la guía y en qué está según iComfly; lo que pide atención (novedad, devolución) va arriba. Solo lectura. Al abrirla también pasa a «entregado» lo que
 * iComfly ya da por entregado.
 */
export async function LogisticaDrop({ miradas, codigoPais }: { miradas: Tienda[]; codigoPais: string }) {
  const supabase = createServiceClient();
  const { pedidos, fuente } = await pedidosDeTiendas(supabase, miradas, codigoPais, { tipo: "atajo", id: "hoy" }, { minDias: 60, abiertos: ["confirmado", "en_camino"] });
  const abiertos: PedidoSinEntregar[] = pedidos
    .filter((p) => !p.sinHora && (p.estado === "confirmado" || p.estado === "en_camino"))
    .map((p) => ({ id: p.id, tiendaId: p.tiendaId, guia: p.guia, transportista: p.transportista, numero: p.numero, cliente: p.cliente, creado: p.creado, total: p.total, estado: p.estado }));
  // Lo que iComfly sabe de esos pedidos: los que van en camino con guía (`pedidos_en_logistica`) y los confirmados o con la dirección por corregir que todavía no salen. Lo que va en camino manda.
  const lista: PedidoIcomfly[] = [];
  const cerrados: PedidoIcomfly[] = [];
  const avisos: string[] = [];
  await Promise.all(
    miradas.map(async (t) => {
      const [enLogistica, confirmados, porCorregir, pendientes, cerradosDeLaTienda] = await Promise.all([
        leerEnLogisticaIcomfly(supabase, t.id, 6),
        leerPedidosIcomfly(supabase, t.id, "Confirmada", 3),
        leerPedidosIcomfly(supabase, t.id, "Modificar Dirección", 2),
        leerPedidosIcomfly(supabase, t.id, "Pendiente", 3),
        leerCerradosIcomfly(supabase, t.id),
      ]);
      for (const r of [pendientes, porCorregir, confirmados, enLogistica]) {
        if ("error" in r) avisos.push(`${t.nombre}: ${r.error}`);
        else lista.push(...r.pedidos);
      }
      if (cerradosDeLaTienda.error) avisos.push(`${t.nombre}: ${cerradosDeLaTienda.error}`);
      else cerrados.push(...cerradosDeLaTienda.entregados, ...cerradosDeLaTienda.cancelados);
      const unidad = fuente.unidadDe.get(t.id);
      if (unidad && Date.now() - (ULTIMA.get(t.id) ?? 0) > ENTRE_SINCRONIZACIONES_MS) {
        ULTIMA.set(t.id, Date.now());
        after(() => sincronizarConIcomfly(createServiceClient(), t.id, unidad).catch(() => undefined));
      }
    }),
  );
  // Lo que iComfly ya cerró (entregado o cancelado) no es de Logística: sale de la lista y el sistema se pone al día solo (`sincronizarConIcomfly`).
  const indiceCerrados = indexarEstricto(cerrados);
  const sinEntregar = abiertos.filter((p) => !buscarEnIcomfly(indiceCerrados, p.numero));
  const yaCerrados = abiertos.length - sinEntregar.length;
  const indice = indexarPorNumero(lista.reverse());
  const preliminares = armarFilasDrop(sinEntregar, indice, Date.now());
  // Los que las listas no traen con guía (no listados o sin guía): se pregunta el detalle de cada uno a iComfly para ver su guía, su transportadora y qué le pasó. Lo que el detalle da por entregado
  // o cancelado sale de la lista y el sistema se pone al día.
  const detalles = new Map<string, Awaited<ReturnType<typeof leerDetallesIcomfly>> extends Map<string, infer V> ? V : never>();
  const tiendaDe = new Map(preliminares.map((f) => [f.numero, f.tiendaId]));
  await Promise.all(
    miradas.map(async (t) => {
      // Los que las listas de iComfly no traen: primero lo que la carga programada dejó guardado (estado y último movimiento) y, solo de lo que nunca se guardó, se pregunta a iComfly.
      const sinLista = preliminares.filter((f) => f.tiendaId === t.id && !f.estadoIcomfly).map((f) => f.numero);
      if (!sinLista.length) return;
      const guardados = await leerEstadosGuardados(supabase, t.id);
      for (const n of sinLista) {
        const g = guardados.get(n);
        if (g) detalles.set(n, estadoDesdeGuardado(g));
      }
      const numeros = sinLista.filter((n) => !guardados.has(n));
      if (!numeros.length) return;
      for (const [n, d] of await leerDetallesIcomfly(supabase, t.id, numeros, { max: 120, hasta: Date.now() + 35_000, concurrencia: 8 })) detalles.set(n, d);
    }),
  );
  const { filas: conDetalle, entregados: porEntregar, cancelados: porCancelar } = enriquecerConDetalle(preliminares, detalles);
  const filas = marcarEstancadas(conDetalle, Date.now());
  for (const t of miradas) {
    const unidad = fuente.unidadDe.get(t.id);
    const pseudo = (numeros: string[]): PedidoIcomfly[] => numeros.filter((n) => tiendaDe.get(n) === t.id).map((numero) => ({ numero: numero.toUpperCase(), numeros: [numero.toUpperCase()], estado: null, guiaEstado: null, guia: null, transportadora: null }));
    const e = pseudo(porEntregar);
    const c = pseudo(porCancelar);
    if (unidad && (e.length || c.length)) after(() => aplicarCierres(createServiceClient(), unidad, e, c).catch(() => undefined));
    // La guía y la transportadora que el detalle trajo se guardan en el pedido: Pedidos y Confirmación muestran lo mismo que esta pantalla.
    const conGuia: PedidoIcomfly[] = filas
      .filter((f) => f.tiendaId === t.id && (f.guia || f.transportadora) && detalles.get(f.numero))
      .map((f) => ({ numero: f.numero.toUpperCase(), numeros: [f.numero.toUpperCase()], estado: f.estadoIcomfly, guiaEstado: null, guia: f.guia, transportadora: f.transportadora }));
    if (unidad && conGuia.length) after(() => guardarGuiasDeIcomfly(createServiceClient(), unidad, conGuia).catch(() => undefined));
  }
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {tarjeta("En Drop sin entregar", n.total, "pedidos del sistema")}
        {tarjeta("Piden atención", n.atencion, "novedad, devolución o guía sin moverse 10+ días", true)}
        {tarjeta("En camino", n.enCamino, "guía generada, en tránsito o en reparto")}
        {tarjeta("Sin guía de Drop", n.sinGuia, "confirmados que todavía no salen")}
        {tarjeta("iComfly no los lista", n.sinDatos, "el sistema los tiene en camino")}
      </div>
      {yaCerrados > 0 && (
        <p className="m-0 text-xs text-muted-foreground">
          {yaCerrados.toLocaleString("es-PA")} pedidos que el sistema tenía abiertos ya están entregados o cancelados en iComfly: no se listan aquí y el sistema los pone al día solo.
        </p>
      )}
      {n.sinDatos > 0 && (
        <p className="m-0 text-xs text-muted-foreground">
          Para comprobar el cruce — de iComfly: {[...new Set(lista.map((p) => p.numero))].slice(0, 4).join(", ") || "ninguno"} · del sistema: {sinEntregar.slice(0, 4).map((p) => p.numero).join(", ") || "ninguno"}.
        </p>
      )}
      {avisos.map((a) => (
        <p key={a} role="alert" className="m-0 rounded-lg border border-border bg-card px-3 py-2 text-xs text-destructive">
          {a}
        </p>
      ))}
      <p className="m-0 text-xs text-muted-foreground">
        El estado de cada envío sale de iComfly (Drop). Lo que iComfly da por entregado pasa solo a «entregado» en el sistema.
        {n.sinDatos > 0 && ` «iComfly no lo lista» son pedidos que el sistema tiene en camino y que iComfly ya no trae como pendientes (cerrados o cancelados allá, o un número que no calza).`}
      </p>
      {filas.length ? <TablaDrop filas={filas} codigoPais={codigoPais} /> : <p className="m-0 rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">No hay pedidos en Drop sin entregar.</p>}
    </>
  );
}
