import Link from "next/link";
import { cargarContextoCostos, cargarLineasDeOrdenes, costearOrden, costearProducto, type CostoOrden, type LineaCosto } from "@/lib/dropi/costos-pedidos";
import { etiquetaCierre } from "@/lib/dropi/cierre-mes";
import { grupoDeEstado } from "@/lib/dropi/estados-grupos";
import { periodoDePedidos } from "@/lib/dropi/periodo-pedidos";
import { cargarMovimientosDeOrdenes, comisionDeBodega, dineroDeOrden, nombreBodega } from "@/lib/dropi/pedidos-dinero";
import { mesCorto, mesesEntre } from "@/lib/dropi/resumen-mensual";
import { PAIS_HOJA_COSTOS } from "@/lib/finanzas/sincronizar-costos-compras";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { createServiceClient } from "@/lib/supabase/server";
import { getPaisActual } from "@/lib/pais";
import { obtenerPlataformaDropiId } from "@/lib/plataforma-dropi";
import { requirePanel } from "@/lib/auth";
import { contarFiltrado, obtenerResumenPedidos, totalesPedidos } from "@/lib/pedidos/resumen";
import { cargarResumenDropi } from "@/lib/dropi/cargar-resumen";
import { ALERTAS, cargarSeguimientoGuias, INFO_ALERTA, type CodigoAlerta } from "@/lib/dropi/seguimiento-guias";
import { alertaPorReferencia, itemsDeRevision, referenciasDeAlerta } from "@/lib/dropi/revision-pedidos";
import { cargarCostosPorMes } from "@/lib/dropi/costos-pedidos";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { formatearMoneda } from "@/lib/formato";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { OrdenSelect } from "./orden-select";
import { FiltroPeriodo } from "./filtro-periodo";
import { PanelEstados } from "./panel-estados";
import { TablaPedidos, type FilaPedido } from "./tabla-pedidos";
import { linkClass } from "@/components/ui/link";
import { alternarEstado, descripcionFiltro, estadosDeParametro, hrefPedidos } from "@/lib/pedidos/filtro-url";

export const metadata = { title: "Reportería Dropi" };

export const dynamic = "force-dynamic";

const OPCIONES_ORDEN = {
  fecha_desc: { columna: "fecha", ascending: false },
  fecha_asc: { columna: "fecha", ascending: true },
  monto_desc: { columna: "monto", ascending: false },
  monto_asc: { columna: "monto", ascending: true },
} as const;

/** Cuántas órdenes trae la tabla por vez; con más, se pasa de página (antes el resto no se podía ver). */
const POR_PAGINA_SERVIDOR = 500;

const hoyEnPanama = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });

export default async function PedidosDropiPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // Con solo la pestaña Resumen (Finanzas), la lleva ahí en vez de sacarla.
  const usuario = await requirePanel("/pedidos-dropi", "pedidos-dropi");
  const sp = await searchParams;
  const texto = (clave: string) => (typeof sp[clave] === "string" ? (sp[clave] as string) : undefined);
  const hoy = hoyEnPanama();
  const periodo = periodoDePedidos({ mes: texto("mes"), preset: texto("preset"), desde: texto("desde"), hasta: texto("hasta") }, hoy);
  const { desde, hasta } = periodo;
  const ordenClave = typeof sp.orden === "string" && sp.orden in OPCIONES_ORDEN ? sp.orden : "fecha_desc";
  const orden = OPCIONES_ORDEN[ordenClave as keyof typeof OPCIONES_ORDEN];
  const pagina = Math.max(1, Math.min(200, Number.parseInt(texto("pagina") ?? "1", 10) || 1));

  // Filtros de la lista de estados (van en la dirección, para que la tabla traiga todas las órdenes de esos estados): uno o varios
  // estados (uno u otro), y/o una alerta del Seguimiento de guías (que se combina con los estados: deben cumplirse las dos cosas).
  const estados = estadosDeParametro(sp.estado);
  const alertaElegida: CodigoAlerta | null = ALERTAS.find((a) => a.codigo === texto("alerta"))?.codigo ?? null;

  const supabase = createServiceClient();
  const [pais, plataformaDropiId] = await Promise.all([getPaisActual(supabase), obtenerPlataformaDropiId(supabase)]);
  const plataformaId = plataformaDropiId ?? "";

  /** Las órdenes de la tabla (una página de hasta 500): las del período, más el filtro de estados o solo las referencias dadas. */
  const consultarOrdenes = (referencias?: string[], columnasNuevas = ", transportadora, cierre_mes, devolucion_confirmada, devolucion_confirmada_en") => {
    let consulta = supabase
      .from("ordenes")
      .select(`referencia_externa, cantidad, monto, estado, fecha, fecha_hora, bodega_id, guia${columnasNuevas}, productos(sku, nombre)`)
      .eq("pais_id", pais.id)
      .eq("plataforma_id", plataformaId)
      .gte("fecha", desde)
      .lte("fecha", hasta);
    if (estados.length > 0) consulta = consulta.in("estado", estados);
    if (referencias) consulta = consulta.in("referencia_externa", referencias);
    return consulta
      .order(orden.columna, { ascending: orden.ascending })
      .order("referencia_externa", { ascending: orden.ascending })
      .range((pagina - 1) * POR_PAGINA_SERVIDOR, pagina * POR_PAGINA_SERVIDOR - 1);
  };
  // Sin la migración 1049 (transportadora), la 1052 (cierre) o la 1212 (devolución confirmada) esas columnas no existen: se pide otra vez sin ellas.
  const leerOrdenes = async (referencias?: string[]) => {
    for (const columnas of [", transportadora, cierre_mes, devolucion_confirmada, devolucion_confirmada_en", ", transportadora, cierre_mes", ", transportadora", ""]) {
      const r = await consultarOrdenes(referencias, columnas);
      if (!r.error) return r.data as unknown as Record<string, unknown>[] | null;
    }
    return null;
  };

  // El resumen (cuántas órdenes, cuánto suman, por estado y cuáles están en alerta) lo calcula la base: un renglón
  // por estado en vez de traer todas las órdenes del período para contarlas aquí (ver `obtenerResumenPedidos`).
  // Las alertas son las del Seguimiento de guías (la misma función de la base): así las dos pantallas dicen lo mismo.
  const verCostos = pais.codigo === PAIS_HOJA_COSTOS && usuario.modulos.includes("costos-mercancia");
  const [resumen, ordenesGenerales, primera, seguimiento, contextoCostos, mesResumen] = await Promise.all([
    obtenerResumenPedidos(supabase, { paisId: pais.id, plataformaId, desde, hasta }),
    alertaElegida ? Promise.resolve(null) : leerOrdenes(),
    supabase.from("ordenes").select("fecha").eq("pais_id", pais.id).eq("plataforma_id", plataformaId).order("fecha").limit(1).maybeSingle(),
    cargarSeguimientoGuias(supabase, pais.id, desde, hasta),
    verCostos ? cargarContextoCostos(supabase, pais.id) : Promise.resolve(null),
    // Ganancia y coste del mes (las tarjetas de arriba): solo con un mes completo elegido.
    periodo.mes ? cargarResumenDropi(supabase, pais.id, { mes: periodo.mes }, { conCostos: verCostos }).catch(() => null) : Promise.resolve(null),
  ]);

  const { ordenes: totalOrdenes, monto: totalMonto } = totalesPedidos(resumen.grupos);
  const guiasEnAlerta = "error" in seguimiento ? [] : seguimiento.guias;
  const alertaDe = alertaPorReferencia(guiasEnAlerta);
  const referenciasElegidas = alertaElegida ? referenciasDeAlerta(guiasEnAlerta, alertaElegida, estados) : [];

  // Con una alerta elegida, las órdenes de la tabla son las de esas referencias.
  let ordenes = ordenesGenerales;
  if (alertaElegida) ordenes = referenciasElegidas.length > 0 ? await leerOrdenes(referenciasElegidas.slice(0, 500)) : [];
  const todas = ordenes ?? [];
  const referencias = todas.map((o) => String(o.referencia_externa));
  // Cuántas órdenes tiene el filtro puesto (la tabla trae una página de ellas).
  const totalFiltrado = alertaElegida ? referenciasElegidas.length : contarFiltrado(resumen.grupos, estados, false);
  const hayMasPaginas = !alertaElegida && totalFiltrado > pagina * POR_PAGINA_SERVIDOR;

  // El costo de cada orden ENTREGADA (Pedidos Dropi › Costos, 19 dic 2026): sus líneas llegan por el ID de Dropi a Gestión de IDs, de ahí
  // a su producto y a la hoja de Costos de producto (última compra llegada en el mes de la orden o antes). Solo Panamá, y es dinero de
  // Finanzas: solo lo ve quien puede abrir Costos de producto.
  const esEntregada = (estado: string) => estado.trim().toUpperCase() === "ENTREGADO";
  const [lineasPorOrden, movimientosPorOrden, ctx, seguimientos] = await Promise.all([
    cargarLineasDeOrdenes(supabase, pais.id, referencias),
    cargarMovimientosDeOrdenes(supabase, pais.id, plataformaId, referencias),
    Promise.resolve(contextoCostos),
    cargarSeguimientos(supabase, pais.id, referencias),
  ]);

  const filasPedido: FilaPedido[] = todas.map((o) => {
    const referencia = String(o.referencia_externa);
    const estado = String(o.estado);
    const fecha = String(o.fecha);
    const entregada = esEntregada(estado);
    const lineas: LineaCosto[] = lineasPorOrden.get(referencia) ?? [];
    const costoOrden: CostoOrden | null = ctx && entregada ? costearOrden(ctx, lineas, fecha.slice(0, 10)) : null;
    const dinero = dineroDeOrden(movimientosPorOrden.get(referencia) ?? [], entregada);
    const bodega = typeof o.bodega_id === "number" ? o.bodega_id : null;
    const comision = comisionDeBodega(bodega);
    const costeReal = costoOrden && costoOrden.costo === null ? null : (costoOrden?.costo ?? 0) + comision + dinero.flete + dinero.recoleccion + dinero.devolucion + dinero.otrosCobros;
    const seguimiento = seguimientos.get(referencia);
    return {
      referencia,
      fecha,
      fechaHora: (o.fecha_hora as string | null) ?? null,
      producto: nombreDeProductos(lineas, (o.productos as unknown as { sku: string; nombre: string } | null)?.nombre ?? null),
      idsDropi: [...new Set(lineas.map((l) => l.dropiProductoId).filter((id): id is number => id !== null))].join(", "),
      unidades: lineas.length ? lineas.reduce((s, l) => s + l.cantidad, 0) : Number(o.cantidad ?? 1),
      monto: Number(o.monto),
      estado,
      guia: (o.guia as string | null) ?? null,
      transportadora: (o.transportadora as string | null | undefined) ?? null,
      // Solo de Panamá se lee la etiqueta; en los demás países (o sin la migración 1212) queda undefined y manda el estado.
      devolucionConfirmada: pais.codigo === "PA" ? (o.devolucion_confirmada as boolean | null | undefined) : undefined,
      devolucionConfirmadaDia: typeof o.devolucion_confirmada_en === "string" ? new Date(o.devolucion_confirmada_en).toLocaleDateString("en-CA", { timeZone: "America/Panama" }) : null,
      cierre: typeof o.cierre_mes === "string" ? etiquetaCierre(o.cierre_mes) : grupoDeEstado(estado) === "no_cuentan" ? "—" : "Pendiente",
      bodega,
      bodegaTexto: nombreBodega(bodega),
      comision,
      alerta: alertaDe.get(referencia) ?? null,
      costo: costoOrden?.costo ?? null,
      costoEstado: costoOrden?.estado ?? null,
      costoMotivo: costoOrden?.motivo ?? null,
      costeReal: verCostos ? costeReal : null,
      pagado: dinero.pagado,
      nPagos: dinero.nPagos,
      fechaPago: dinero.fechaPago,
      flete: dinero.flete,
      recoleccion: dinero.recoleccion,
      devolucion: dinero.devolucion,
      cobros: dinero.cobros,
      neto: dinero.neto,
      estadoPago: dinero.estadoPago,
      observacion: seguimiento?.observacion ?? null,
      lineas: lineas.map((l) => {
        const c = ctx && entregada ? costearProducto(ctx, l.dropiProductoId, l.nombre, fecha.slice(0, 10), l.precio) : null;
        return {
          nombre: l.nombre,
          dropiId: l.dropiProductoId,
          cantidad: l.cantidad,
          costo: c && c.costoUnitario !== null ? Math.round(c.costoUnitario * l.cantidad * 100) / 100 : null,
          estadoCosto: c?.estado ?? null,
        };
      }),
      movimientos: dinero.movimientos,
    };
  });

  // La lista de estados son enlaces a esta misma página con el filtro puesto; conservan el período y el orden. Cada uno suma su
  // estado a los elegidos o, si ya estaba, lo quita (pulsar otra vez un estado lo apaga).
  const conservar: Record<string, string> = {};
  for (const clave of ["mes", "preset", "desde", "hasta", "orden"]) {
    const valor = sp[clave];
    if (typeof valor === "string") conservar[clave] = valor;
  }
  const hrefSinFiltro = hrefPedidos(conservar, [], null);
  const hrefDeEstado = Object.fromEntries(resumen.grupos.map((g) => [g.estado, hrefPedidos(conservar, alternarEstado(estados, g.estado), alertaElegida)]));
  const hrefDeAlerta = Object.fromEntries(ALERTAS.map((a) => [a.codigo, hrefPedidos(conservar, estados, alertaElegida === a.codigo ? null : a.codigo)]));
  const hayFiltro = alertaElegida !== null || estados.length > 0;
  const nombreFiltro = descripcionFiltro(estados, alertaElegida ? (INFO_ALERTA.get(alertaElegida)?.titulo ?? null) : null);

  // «Producto sin costo»: las unidades entregadas del período sin costo de compra (solo Panamá y con Costos de producto).
  let unidadesSinCosto: number | null = null;
  if (contextoCostos) {
    const costos = await cargarCostosPorMes(supabase, pais.id, desde, hasta, contextoCostos).catch(() => null);
    if (costos && Array.isArray(costos)) unidadesSinCosto = costos.reduce((s, m) => s + m.unidadesSinCosto, 0);
  }
  const itemsRevision = itemsDeRevision("error" in seguimiento ? {} : seguimiento.porAlerta, unidadesSinCosto, `/pedidos-dropi/costos${periodo.mes ? `?mes=${periodo.mes}` : ""}`);
  const etiquetaDescargaCompleta =
    estados.length > 1 ? "Todas las de estos estados" : estados.length === 1 ? "Todas las de este estado" : "Todo el período";
  const hrefPagina = (n: number) => {
    const base = new URLSearchParams(hrefPedidos(conservar, estados, alertaElegida).split("?")[1] ?? "");
    base.set("pagina", String(n));
    return `/pedidos-dropi?${base.toString()}`;
  };

  // Los meses de la lista: del primero con pedidos hasta el mes en curso, el más reciente arriba.
  const mesEnCurso = `${hoy.slice(0, 7)}-01`;
  const primerMes = primera.data ? `${String(primera.data.fecha).slice(0, 7)}-01` : mesEnCurso;
  const opcionesMes = [...mesesEntre(primerMes, mesEnCurso)].reverse().map((m) => ({ valor: m, etiqueta: `${mesCorto(m)}${m === mesEnCurso ? " · en curso" : ""}` }));
  const estadosParaPanel = resumen.grupos.map((g) => ({ estado: g.estado, cantidad: g.cantidad }));

  // Las cinco tarjetas de arriba: pedidos, % de entrega y en camino salen de los estados del período; ganancia y coste, del mes.
  const pedidosDelPeriodo = resumen.grupos.filter((g) => grupoDeEstado(g.estado) !== "no_cuentan").reduce((s, g) => s + g.cantidad, 0);
  const entregadosDelPeriodo = resumen.grupos.filter((g) => g.estado.trim().toUpperCase() === "ENTREGADO").reduce((s, g) => s + g.cantidad, 0);
  const enCaminoDelPeriodo = resumen.grupos.filter((g) => grupoDeEstado(g.estado) === "en_camino").reduce((s, g) => s + g.cantidad, 0);
  const delMes = mesResumen && !("error" in mesResumen) ? mesResumen.meses.find((m) => m.periodo === periodo.mes) : undefined;
  const pais$ = (v: number) => formatearMoneda(v, pais.codigo);

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Reportería Dropi" oculto>
        {pais.nombre} — órdenes reales extraídas del panel de proveedor de Dropi.
      </EncabezadoPagina>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-end gap-3">
          <FiltroPeriodo meses={opcionesMes} mes={periodo.mes} desde={desde} hasta={hasta} />
          <OrdenSelect actual={ordenClave} />
        </div>
        <p className="m-0 text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{totalOrdenes.toLocaleString("es")}</strong> órdenes ·{" "}
          <strong className="font-semibold text-foreground">{formatearMoneda(totalMonto, pais.codigo)}</strong> en el período
        </p>
      </div>

      {totalOrdenes > 0 && (
        <KpiGrid compacta>
          <KpiCard compacta titulo="Pedidos del mes" valor={pedidosDelPeriodo.toLocaleString("es")} subtexto="Sin cancelados ni rechazados" />
          <KpiCard compacta titulo="% de entrega" valor={pedidosDelPeriodo ? `${((entregadosDelPeriodo / pedidosDelPeriodo) * 100).toFixed(1)} %` : "—"} subtexto={`${entregadosDelPeriodo.toLocaleString("es")} entregados`} />
          <KpiCard compacta titulo="Ganancia de entregados" valor={delMes ? pais$(delMes.ganancia_entregados) : "—"} subtexto={delMes ? "Lo que Dropi pagó" : "Elige un mes completo"} />
          {verCostos && <KpiCard compacta titulo="Coste de productos" valor={delMes?.coste_productos !== undefined ? pais$(delMes.coste_productos) : "—"} subtexto={delMes?.coste_productos !== undefined ? "De los entregados" : "Elige un mes completo"} />}
          <KpiCard compacta titulo="En camino" valor={enCaminoDelPeriodo.toLocaleString("es")} subtexto="Aún sin terminar" />
        </KpiGrid>
      )}

      {totalOrdenes === 0 ? (
        <EstadoVacio mensaje={`No hay órdenes de Dropi para ${pais.nombre} entre ${desde} y ${hasta}.`} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
          <PanelEstados
            estados={estadosParaPanel}
            elegidos={estados}
            total={totalOrdenes}
            hrefTodos={hrefSinFiltro}
            hrefDe={hrefDeEstado}
            revision={{ items: itemsRevision, elegida: alertaElegida, hrefDe: hrefDeAlerta }}
          />
          <div className="flex min-w-0 flex-col gap-3">
            {hayFiltro && (
              <p className="m-0 flex items-center gap-2 text-sm">
                Tabla filtrada por {nombreFiltro}
                <Link href={hrefSinFiltro} scroll={false} className={linkClass}>
                  {estados.length + (alertaElegida ? 1 : 0) > 1 ? "Quitar filtros" : "Quitar filtro"}
                </Link>
              </p>
            )}
            {(todas.length < totalFiltrado || pagina > 1) && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-card px-3 py-2 text-sm">
                <span>
                  <span aria-hidden="true" className="mr-2 inline-block h-2 w-2 rounded-full bg-warning align-middle" />
                  <strong className="font-semibold">
                    Órdenes {((pagina - 1) * POR_PAGINA_SERVIDOR + 1).toLocaleString("es")} a {((pagina - 1) * POR_PAGINA_SERVIDOR + todas.length).toLocaleString("es")} de {totalFiltrado.toLocaleString("es")}
                  </strong>
                </span>
                {pagina > 1 && (
                  <Link href={hrefPagina(pagina - 1)} scroll={false} className={linkClass}>
                    ← Anteriores
                  </Link>
                )}
                {hayMasPaginas && (
                  <Link href={hrefPagina(pagina + 1)} scroll={false} className={linkClass}>
                    Siguientes →
                  </Link>
                )}
              </div>
            )}
            <TablaPedidos
              pedidos={filasPedido}
              codigoPais={pais.codigo}
              paisId={pais.id}
              puedeEscribir={!usuario.modulosSoloLectura.includes("pedidos-dropi")}
              verCostos={verCostos}
              // Con el filtro de alertas no hay descarga completa: caben todas en la tabla y salen con «Lo que se ve».
              descargaCompleta={
                alertaElegida
                  ? undefined
                  : {
                      href: `/api/exportar-pedidos-dropi?desde=${desde}&hasta=${hasta}${estados.map((e) => `&estado=${encodeURIComponent(e)}`).join("")}`,
                      etiqueta: etiquetaDescargaCompleta,
                      detalle: `${totalFiltrado.toLocaleString("es")} órdenes`,
                    }
              }
            />
          </div>
        </div>
      )}
    </Pagina>
  );
}


/** El nombre de lo que lleva la orden: el de sus productos de Dropi («Multi Collagen… + 1 más») o, sin líneas guardadas, el del producto vinculado. */
function nombreDeProductos(lineas: LineaCosto[], respaldo: string | null): string | null {
  const nombres = [...new Set(lineas.map((l) => l.nombre).filter((n): n is string => !!n))];
  if (nombres.length === 0) return respaldo;
  return nombres.length === 1 ? nombres[0] : `${nombres[0]} + ${nombres.length - 1} más`;
}

/** La observación anotada a mano de cada orden. Sin la migración 1049, nada. */
async function cargarSeguimientos(
  supabase: ReturnType<typeof createServiceClient>,
  paisId: string,
  referencias: string[],
): Promise<Map<string, { observacion: string | null }>> {
  const por = new Map<string, { observacion: string | null }>();
  for (let i = 0; i < referencias.length; i += 300) {
    const { data, error } = await supabase
      .from("dropi_orden_seguimiento")
      .select("orden_referencia, observacion")
      .eq("pais_id", paisId)
      .in("orden_referencia", referencias.slice(i, i + 300));
    if (error) return por;
    for (const r of data ?? []) por.set(String(r.orden_referencia), { observacion: (r.observacion as string | null) ?? null });
  }
  return por;
}
