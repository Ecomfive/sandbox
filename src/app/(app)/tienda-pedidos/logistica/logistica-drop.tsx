import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import type { Tienda } from "@/lib/tienda/datos";
import { pedidosDeTiendas } from "@/lib/tienda/datos-finanzas";
import { aplicarCierres, buscarEnIcomfly, estadoDesdeGuardado, guardarGuiasDeIcomfly, leerEstadosGuardados, indexarEstricto, leerCerradosIcomfly, leerDetallesIcomfly, leerEnLogisticaIcomfly, leerPedidosIcomfly, sincronizarConIcomfly, type PedidoIcomfly } from "@/lib/tienda/drop-icomfly";
import { ListaDrop } from "./lista-drop";
import { NOMBRE_EMPRESA } from "@/lib/tienda/rastreo-cr";
import { rastreosDeOrdenes } from "@/lib/tienda/rastreo-datos";
import type { Periodo } from "@/lib/tienda/rango";
import { armarFilasDrop, contarSituaciones, diasAMirar, enElPeriodo, enriquecerConDetalle, indexarPorNumero, marcarEstancadas, type PedidoSinEntregar } from "@/lib/tienda/logistica-drop";

/** Cada cuánto, como mucho, se pasan a entregado los de iComfly al abrir esta pantalla (la carga programada lo hace cada 30 minutos). */
const ENTRE_SINCRONIZACIONES_MS = 10 * 60_000;
const ULTIMA = new Map<string, number>();

/**
 * Logística de Costa Rica (16 dic 2026, pedido de Jhokser): el despacho es Drop y su estado llega a iComfly, así que aquí no hay Monday ni SISCORE. Lista los pedidos del sistema que todavía
 * no se entregan, con la transportadora, la guía y en qué está según iComfly; lo que pide atención (novedad, devolución) va arriba. Solo lectura. Al abrirla también pasa a «entregado» lo que
 * iComfly ya da por entregado. Desde el 19 dic 2026 se puede elegir el periodo (por la fecha del pedido; arranca en «Todo», para no esconder lo viejo) y la lista trae buscador y filtros (`ListaDrop`).
 */
export async function LogisticaDrop({ miradas, codigoPais, periodo }: { miradas: Tienda[]; codigoPais: string; periodo: Periodo & { hoy: string } }) {
  const supabase = createServiceClient();
  const { pedidos, fuente } = await pedidosDeTiendas(supabase, miradas, codigoPais, { tipo: "atajo", id: "hoy" }, { minDias: diasAMirar(periodo, periodo.hoy), abiertos: ["confirmado", "en_camino"] });
  const abiertos: PedidoSinEntregar[] = pedidos
    .filter((p) => !p.sinHora && (p.estado === "confirmado" || p.estado === "en_camino") && enElPeriodo(p.creado, periodo))
    .map((p) => ({ id: p.id, tiendaId: p.tiendaId, tiendaNombre: miradas.find((t) => t.id === p.tiendaId)?.nombre, guia: p.guia, transportista: p.transportista, numero: p.numero, cliente: p.cliente, creado: p.creado, total: p.total, estado: p.estado }));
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
  // Lo que dice la página de rastreo de la transportadora (19 dic 2026, leído con la extensión): llega antes que a iComfly, así que manda cuando dice algo que iComfly todavía no.
  const [rastreos, { data: cambios }] = await Promise.all([
    rastreosDeOrdenes(supabase, filas.map((f) => f.id)),
    // Los cambios de dirección que faltan pasar a Drop (19 dic 2026, migración 1053): sin la tabla, no se marca nada.
    supabase.from("ven_cambios_drop").select("orden_id, estado").in("orden_id", filas.map((f) => f.id).slice(0, 1000)).in("estado", ["pendiente", "error"]),
  ]);
  const cambioDe = new Map(((cambios ?? []) as { orden_id: string; estado: "pendiente" | "error" }[]).map((c) => [c.orden_id, c.estado]));
  for (const f of filas) f.cambioDrop = cambioDe.get(f.id) ?? null;
  const PESO = { devolucion: { atencion: true, orden: 0 }, novedad: { atencion: true, orden: 1 }, reparto: { atencion: false, orden: 2 }, transito: { atencion: false, orden: 3 } } as const;
  for (const f of filas) {
    const r = rastreos.get(f.id);
    if (!r) continue;
    f.rastreo = { texto: `${NOMBRE_EMPRESA[r.empresa]}: ${r.estado ?? "sin estado"}`, leidoEn: r.leidoEn };
    const peso = r.situacion && r.situacion in PESO ? PESO[r.situacion as keyof typeof PESO] : null;
    if (peso && ["guia", "transito", "reparto", "sin_datos", "estancado"].includes(f.situacion.clave)) f.situacion = { clave: r.situacion as "novedad" | "devolucion" | "reparto" | "transito", texto: f.rastreo.texto, atencion: peso.atencion, orden: peso.orden };
  }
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
  return (
    <>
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
      <ListaDrop filas={filas} conteos={n} codigoPais={codigoPais} />
    </>
  );
}
