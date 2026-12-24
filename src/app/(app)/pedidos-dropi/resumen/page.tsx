import { ControlSegmentado } from "@/components/af4/control-segmentado";
import { SelectorEnlace } from "@/components/af4/selector-enlace";
import { MarcoTabla } from "@/components/panel/piezas-panel";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { Pagina } from "@/components/ui/pagina";
import Link from "next/link";
import { requireModulo } from "@/lib/auth";
import { BotonCerrarMes } from "../cierre/boton-cerrar-mes";
import { cargarRevisionDeMes } from "@/lib/dropi/cargar-revision-cierre";
import { cargarResumenDropi } from "@/lib/dropi/cargar-resumen";
import { cargarCierres, etiquetaCierre, mesTerminado } from "@/lib/dropi/cierre-mes";
import { columnaDinero, columnaPedidos, type BloqueColumna, type LineaColumna } from "@/lib/dropi/resumen-columnas";
import { mesCorto, mesesEntre, type ColumnaVista, type FilaResumen, type FormatoFila } from "@/lib/dropi/resumen-mensual";
import { formatearMoneda } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { PAIS_HOJA_COSTOS } from "@/lib/finanzas/sincronizar-costos-compras";
import { createServiceClient } from "@/lib/supabase/server";

export const metadata = { title: "Resumen de Dropi" };

export const dynamic = "force-dynamic";

const RUTA = "/pedidos-dropi/resumen";
const conVista = (ruta: string, anio: string, mes: string) => `${ruta}?${new URLSearchParams({ anio, mes })}`;

/**
 * Pedidos Dropi › Resumen (20 nov 2026, pedido de María José): la pestaña RESUMEN del sheet «ECOMFIVE DROPI 2026» dentro del
 * sistema: pedidos por estado, % de entrega, ganancia, comisión de la bodega B280 y la billetera de Dropi separada en lo que es
 * gasto y lo que no (migración 0340). Desde el 23 nov 2026 se elige qué ver (pedido de María José: «que los meses sean por
 * selección»): el año y, dentro, un mes con el anterior y la diferencia (lo de siempre al cerrar) o todo el año con su total.
 */
export default async function ResumenDropiPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("pedidos-dropi-resumen");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  // El coste de productos es dinero de Finanzas: solo Panamá (la hoja de Costos de producto) y quien puede abrir Costos de producto.
  const conCostos = pais.codigo === PAIS_HOJA_COSTOS && usuario.modulos.includes("costos-mercancia");
  const r = await cargarResumenDropi(supabase, pais.id, { anio: sp.anio, mes: sp.mes }, { conCostos });

  if (r && "error" in r) {
    return (
      <Pagina ancho="ancha">
        <EncabezadoPagina titulo="Resumen de Dropi" oculto />
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          {r.error}
        </p>
      </Pagina>
    );
  }
  if (!r || !r.columnas.length) {
    return (
      <Pagina ancho="ancha">
        <EncabezadoPagina titulo="Resumen de Dropi" oculto />
        <EstadoVacio mensaje={`Todavía no hay pedidos de Dropi de ${pais.nombre} guardados en el sistema.`} />
      </Pagina>
    );
  }

  const { vista, enCurso, columnas, filas, meses, primerMes } = r;
  // El mes elegido en dos columnas (solo con un mes, no con todo el año): pedidos a la izquierda, dinero y revisión a la derecha.
  const mesElegido = vista.mes ? meses.find((m) => m.periodo === vista.mes) : undefined;
  let izquierda: BloqueColumna[] = [];
  let derecha: BloqueColumna[] = [];
  let revision: { revisiones: { id: string; nivel: "ok" | "info" | "aviso"; texto: string; href?: string; etiquetaHref?: string }[]; estado: "abierto" | "cerrado" | "en_curso" } | null = null;
  // La caja del cierre de arriba: lo que entra, lo que queda por decidir y lo que sigue en camino (solo con el mes terminado y sin cerrar).
  let cajaCierre: { terminados: number; siniestrosSinDecidir: number; enCamino: number; entran: number; avisos: number } | null = null;
  const puedeCerrar = !usuario.modulosSoloLectura.includes("pedidos-dropi-resumen");
  if (mesElegido && vista.mes) {
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });
    const cierres = await cargarCierres(supabase, pais.id);
    const cerrados = new Set(cierres.map((c) => c.mes));
    const terminado = mesTerminado(vista.mes, hoy);
    const estado = cerrados.has(vista.mes) ? "cerrado" : terminado ? "abierto" : "en_curso";
    const rev = await cargarRevisionDeMes(supabase, {
      paisId: pais.id,
      paisCodigo: pais.codigo,
      mes: vista.mes,
      puedeVerCostos: conCostos,
      mesesAnterioresAbiertos: mesesEntre(primerMes, vista.mes).filter((m) => m < vista.mes! && mesTerminado(m, hoy) && !cerrados.has(m)),
      conRevision: estado === "abierto",
    });
    const sinLlegada = "error" in rev.seguimiento ? null : rev.seguimiento.porAlerta.devolucion_sin_llegada;
    // La etiqueta de la bodega solo se lee en Panamá.
    const llegadas = pais.codigo === "PA" && !("error" in rev.seguimiento) ? rev.seguimiento.devoluciones : null;
    const hrefAlerta = (codigo: string) => `/pedidos-dropi/seguimiento?mes=${vista.mes}&alerta=${codigo}`;
    izquierda = columnaPedidos(mesElegido, sinLlegada, hrefAlerta("devolucion_sin_llegada"), llegadas, hrefAlerta("devolucion_por_confirmar"));
    derecha = columnaDinero(mesElegido);
    revision = { revisiones: rev.revisiones, estado };
    if (estado === "abierto" && rev.previo && !("error" in rev.previo)) {
      cajaCierre = { terminados: rev.previo.entregadas + rev.previo.devueltas, siniestrosSinDecidir: rev.previo.siniestrosSinDecidir, enCamino: rev.previo.enCamino, entran: rev.entran, avisos: rev.avisos };
    }
  }
  const mesParam = vista.mes ?? "todo";
  const opcionesMes = [
    { valor: "todo", etiqueta: `Todo ${vista.anio}`, href: conVista(RUTA, vista.anio, "todo") },
    ...[...vista.mesesAnio].reverse().map((m) => ({ valor: m, etiqueta: `${mesCorto(m)}${m === enCurso ? " · en curso" : ""}`, href: conVista(RUTA, vista.anio, m) })),
  ];
  const opcionesAnio = vista.anios.map((a) => ({ valor: a, etiqueta: a, href: conVista(RUTA, a, "") }));

  const formato = (f: FilaResumen, v: number, conSigno: boolean) => {
    const signo = conSigno ? (v > 0 ? "+" : v < 0 ? "−" : "") : "";
    const n = conSigno ? Math.abs(v) : v;
    if (f.formato === "dinero") return `${signo}${formatearMoneda(n, pais.codigo)}`;
    if (f.formato === "porcentaje") return `${signo}${(n * 100).toLocaleString("es-PA", { maximumFractionDigits: 1 })} ${conSigno ? "pp" : "%"}`;
    return `${signo}${n.toLocaleString("es-PA")}`;
  };
  const valorLinea = (l: LineaColumna) => {
    if (l.valor === null) return "—";
    const f: FormatoFila = l.formato;
    if (f === "dinero") return formatearMoneda(l.valor, pais.codigo);
    if (f === "porcentaje") return `${(l.valor * 100).toLocaleString("es-PA", { maximumFractionDigits: 1 })} %`;
    return l.valor.toLocaleString("es-PA");
  };
  const bloque = (b: BloqueColumna) => (
    <section key={b.titulo} aria-label={b.titulo} className="rounded-xl border border-border bg-card p-4">
      <h3 className="m-0 text-xs font-semibold tracking-wide text-primario uppercase">{b.titulo}</h3>
      {b.nota ? <p className="m-0 mt-0.5 text-xs text-muted-foreground">{b.nota}</p> : null}
      <dl className="m-0 mt-2 flex flex-col text-[13px]">
        {b.lineas.map((l, i) => (
          <div key={i} title={l.nota} className={`flex items-baseline justify-between gap-3 border-b border-border/45 py-1 last:border-b-0 ${l.tipo === "detalle" || l.tipo === "aviso" ? "pl-4" : ""} ${l.tipo === "total" ? "font-semibold" : ""}`}>
            <dt className={`${l.tipo === "aviso" ? "text-primario" : l.tipo === "detalle" ? "text-muted-foreground" : ""}`}>
              {l.href ? (
                <Link href={l.href} className="underline">
                  {l.etiqueta}
                </Link>
              ) : (
                l.etiqueta
              )}
            </dt>
            <dd className={`m-0 whitespace-nowrap tabular-nums ${l.valor === null || l.valor === 0 ? "text-muted-foreground" : ""}`}>{valorLinea(l)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
  const celda = (f: FilaResumen, v: number | null, c: ColumnaVista) => (v === null ? (f.tipo === "pendiente" && c.tipo !== "diferencia" ? "Pendiente" : "—") : formato(f, v, c.tipo === "diferencia"));
  const fondo = (c: ColumnaVista) => (c.tipo === "mes" ? "" : "bg-primario-suave/60");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-3">
      <EncabezadoPagina titulo="Resumen de Dropi" oculto>
        Lo de {pais.nombre} en Dropi, como la pestaña RESUMEN del sheet «ECOMFIVE DROPI 2026»: los pedidos por la fecha del pedido y la billetera
        por la fecha del movimiento. Elige un mes (pedidos a la izquierda, dinero y lo que hay que revisar a la derecha, y debajo la tabla contra el mes anterior) o todo el año. Se actualiza solo con la lectura diaria de Dropi.
      </EncabezadoPagina>
      <div className="flex flex-wrap items-center gap-2">
        <ControlSegmentado etiqueta="Elegir año" opciones={opcionesAnio} elegido={vista.anio} />
        <SelectorEnlace etiqueta="Elegir mes" opciones={opcionesMes} elegido={mesParam} />
        <span className="text-xs text-muted-foreground">
          {vista.mes === enCurso ? "El mes en curso va a medias: su ganancia crece cuando Dropi paga lo entregado." : null}
        </span>
        <a
          href={conVista(`${RUTA}/excel`, vista.anio, mesParam)}
          className="ml-auto rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primario"
        >
          Descargar Excel
        </a>
      </div>
      {vista.mes && revision?.estado === "cerrado" ? (
        <section aria-label="Cierre del mes" className="rounded-xl border border-border bg-card p-4 text-[13px]">
          Este mes ya está cerrado: <strong className="font-semibold">{etiquetaCierre(vista.mes)}</strong>. Sus cifras no cambian.{" "}
          <Link href={`/pedidos-dropi/cierre?mes=${vista.mes}`} className="underline">
            Ver el cierre
          </Link>
        </section>
      ) : null}
      {vista.mes && cajaCierre ? (
        <section aria-label="Cierre del mes" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-border bg-card p-4">
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-xs font-semibold tracking-wide text-primario uppercase">{etiquetaCierre(vista.mes)}</h3>
            <p className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
              <span>
                <strong className="font-semibold tabular-nums">{cajaCierre.terminados.toLocaleString("es")}</strong> terminados
              </span>
              <span className={cajaCierre.siniestrosSinDecidir > 0 ? "text-primario" : ""}>
                <strong className="font-semibold tabular-nums">{cajaCierre.siniestrosSinDecidir.toLocaleString("es")}</strong> siniestros por decidir
                {cajaCierre.siniestrosSinDecidir > 0 ? (
                  <>
                    {" "}
                    <Link href="/pedidos-dropi/seguimiento" className="underline">
                      Decidirlos
                    </Link>
                  </>
                ) : null}
              </span>
              <span>
                <strong className="font-semibold tabular-nums">{cajaCierre.enCamino.toLocaleString("es")}</strong> en camino
              </span>
            </p>
          </div>
          {puedeCerrar ? (
            <BotonCerrarMes paisId={pais.id} mes={vista.mes} etiqueta={etiquetaCierre(vista.mes)} entran={cajaCierre.entran} avisos={cajaCierre.avisos} />
          ) : (
            <span className="text-xs text-muted-foreground">Solo quien edita el Resumen puede cerrar el mes.</span>
          )}
        </section>
      ) : null}
      {mesElegido && vista.mes && revision ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="flex flex-col gap-3">{izquierda.map(bloque)}</div>
          <div className="flex flex-col gap-3">
            {derecha.map(bloque)}
            <section aria-label="Por revisar antes de cerrar" className="rounded-xl border border-border bg-card p-4">
              <h3 className="m-0 text-xs font-semibold tracking-wide text-primario uppercase">Por revisar antes de cerrar</h3>
              {revision.estado === "cerrado" ? (
                <p className="m-0 mt-1 text-[13px] text-muted-foreground">Nada por revisar: el mes está cerrado.</p>
              ) : revision.estado === "en_curso" ? (
                <p className="m-0 mt-1 text-[13px] text-muted-foreground">El mes en curso todavía no se puede cerrar.</p>
              ) : (
                <>
                  <ul className="m-0 mt-1 flex list-none flex-col gap-1.5 p-0 text-[13px]">
                    {revision.revisiones.map((x) => (
                      <li key={x.id} className="flex flex-wrap items-baseline gap-x-2">
                        <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${x.nivel === "aviso" ? "bg-primario" : "bg-muted-foreground"}`} />
                        <span>{x.texto}</span>
                        {x.href ? (
                          <Link href={x.href} className="underline">
                            {x.etiquetaHref}
                          </Link>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                  <Link href={`/pedidos-dropi/cierre?mes=${vista.mes}`} className="mt-2 inline-block text-[13px] font-medium underline">
                    Ver el detalle del cierre
                  </Link>
                </>
              )}
            </section>
          </div>
        </div>
      ) : null}
      <MarcoTabla ariaLabel="Resumen de Dropi">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-[1] border-b border-border bg-card px-3 py-2 text-left text-xs font-medium text-muted-foreground">
                Concepto
              </th>
              {columnas.map((c, j) => (
                <th key={j} scope="col" className={`border-b border-border px-3 py-2 text-right text-xs font-medium whitespace-nowrap text-muted-foreground ${fondo(c)}`}>
                  {c.titulo}
                  {c.nota ? <span className="block font-normal">{c.nota}</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, i) =>
              f.tipo === "seccion" ? (
                <tr key={i} className="bg-primario-suave">
                  <th scope="rowgroup" colSpan={columnas.length + 1} className="sticky left-0 px-3 pt-3 pb-1.5 text-left text-xs font-semibold tracking-wide text-primario uppercase">
                    {f.etiqueta}
                    {f.nota ? <span className="ml-2 font-normal tracking-normal text-muted-foreground normal-case">{f.nota}</span> : null}
                  </th>
                </tr>
              ) : (
                <tr key={i} className={f.tipo === "total" ? "font-semibold" : ""}>
                  <th
                    scope="row"
                    title={f.nota}
                    className={`sticky left-0 z-[1] border-b border-border/45 bg-card py-1.5 pr-3 text-left font-normal whitespace-nowrap ${f.tipo === "detalle" ? "pl-6" : "pl-3"} ${f.tipo === "total" ? "font-semibold" : ""} ${f.tipo === "pendiente" ? "text-muted-foreground" : ""}`}
                  >
                    {f.etiqueta}
                    {f.nota && f.tipo === "pendiente" ? <span className="block text-xs">{f.nota}</span> : null}
                  </th>
                  {f.valores.map((v, j) => (
                    <td
                      key={j}
                      className={`border-b border-border/45 px-3 py-1.5 text-right whitespace-nowrap tabular-nums ${fondo(columnas[j])} ${v === null || v === 0 ? "text-muted-foreground" : ""}`}
                    >
                      {celda(f, v, columnas[j])}
                    </td>
                  ))}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </MarcoTabla>
    </Pagina>
  );
}
