import Link from "next/link";
import { SelectorEnlace } from "@/components/af4/selector-enlace";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { Pagina } from "@/components/ui/pagina";
import { requireModulo } from "@/lib/auth";
import { cargarCierres, cargarPrevioCierre, etiquetaCierre, leerTardios, mesTerminado, revisionesDeCierre, nombreMes, type Revision } from "@/lib/dropi/cierre-mes";
import { cargarContextoCostos, cargarCostosPorMes } from "@/lib/dropi/costos-pedidos";
import { ETIQUETA_CATEGORIA, categoriaDeMovimiento } from "@/lib/dropi/pedidos-dinero";
import { COMISION_B280, leerMeses, mesCorto, mesesEntre } from "@/lib/dropi/resumen-mensual";
import { cargarSeguimientoGuias } from "@/lib/dropi/seguimiento-guias";
import { PAIS_HOJA_COSTOS } from "@/lib/finanzas/sincronizar-costos-compras";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { BotonCerrarMes } from "./boton-cerrar-mes";

export const metadata = { title: "Cierre de mes de Dropi" };

export const dynamic = "force-dynamic";

const RUTA = "/pedidos-dropi/cierre";
const hoyEnPanama = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });

/**
 * Pedidos Dropi › Cierre de mes (19 dic 2026, pedido de Hernán): «Cerrar mes» marca cada orden terminada (entregada, devuelta) con su
 * cierre —CIERRE SEP-2026— y esa marca no cambia nunca; lo que sigue en camino queda «Pendiente» y entra al cierre del mes en que termine;
 * los siniestros se anotan uno por uno en el Seguimiento. Se guarda la foto de las cifras del mes: un pago que llegue después no cambia el
 * cierre, entra en el mes del movimiento y aquí sale como movimiento tardío.
 */
export default async function CierreMesPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requireModulo("pedidos-dropi-resumen");
  const sp = await searchParams;
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const hoy = hoyEnPanama();
  const dinero = (v: number) => formatearMoneda(v, pais.codigo);

  const { data: primera } = await supabase.from("ordenes").select("fecha").eq("pais_id", pais.id).order("fecha").limit(1).maybeSingle();
  const mesEnCurso = `${hoy.slice(0, 7)}-01`;
  const meses = primera ? mesesEntre(`${String(primera.fecha).slice(0, 7)}-01`, mesEnCurso).filter((m) => mesTerminado(m, hoy)) : [];
  if (meses.length === 0) {
    return (
      <Pagina ancho="ancha">
        <EncabezadoPagina titulo="Cierre de mes de Dropi" oculto />
        <EstadoVacio mensaje={`Todavía no hay un mes terminado con pedidos de Dropi de ${pais.nombre}.`} />
      </Pagina>
    );
  }

  const cierres = await cargarCierres(supabase, pais.id);
  const cerrados = new Set(cierres.map((c) => c.mes));
  const pedido = typeof sp.mes === "string" ? sp.mes : "";
  // Sin elegir: el mes más viejo que falta cerrar (si todos están cerrados, el último).
  const mes = meses.includes(pedido) ? pedido : (meses.find((m) => !cerrados.has(m)) ?? meses.at(-1)!);
  const cierre = cierres.find((c) => c.mes === mes) ?? null;
  const etiqueta = etiquetaCierre(mes);
  const opcionesMes = [...meses].reverse().map((m) => ({ valor: m, etiqueta: `${mesCorto(m)}${cerrados.has(m) ? " · cerrado" : ""}`, href: `${RUTA}?mes=${m}` }));

  const selector = (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-3">
      <SelectorEnlace etiqueta="Elegir mes" opciones={opcionesMes} elegido={mes} />
      <p className="m-0 text-sm text-muted-foreground">
        {nombreMes(mes)} · {cierre ? <strong className="font-semibold text-foreground">{etiqueta} · cerrado</strong> : "abierto"}
      </p>
    </div>
  );

  if (cierre) {
    const m = leerMeses([cierre.resumen])[0];
    const tardios = leerTardios((await supabase.rpc("dropi_cierre_tardios", { p_pais: pais.id, p_mes: mes })).data);
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-4">
        <EncabezadoPagina titulo="Cierre de mes de Dropi" oculto>
          {pais.nombre} — {etiqueta}.
        </EncabezadoPagina>
        {selector}
        <p className="m-0 text-sm text-muted-foreground">
          Cerrado el {formatearFecha(cierre.cerradoEn.slice(0, 10))}. La marca de cada orden y estas cifras no cambian: un pago que llegue después entra en el mes del movimiento.{" "}
          <Link href={`/pedidos-dropi/resumen?mes=${mes}`} className="underline">
            Ver el Resumen
          </Link>
        </p>
        <KpiGrid>
          <KpiCard titulo="Órdenes marcadas" valor={cierre.ordenesMarcadas} />
          <KpiCard titulo="Entregadas" valor={cierre.entregadas} />
          <KpiCard titulo="Devueltas" valor={cierre.devueltas} />
          <KpiCard titulo="Siniestros" valor={cierre.siniestros} />
          {m && <KpiCard titulo="Ganancia de entregadas" valor={dinero(m.ganancia_entregados)} />}
          {m && <KpiCard titulo="Comisión B280" valor={dinero(m.ordenes_b280 * COMISION_B280)} />}
          {cierre.costeProductos !== null && <KpiCard titulo="Coste de productos" valor={dinero(cierre.costeProductos)} />}
        </KpiGrid>
        <section aria-labelledby="titulo-tardios" className="flex flex-col gap-2">
          <h2 id="titulo-tardios" className="m-0 text-base font-semibold">
            Movimientos que llegaron después del cierre
            <span className="ml-2 text-sm font-normal text-muted-foreground">{tardios.total === 0 ? "ninguno" : tardios.total.toLocaleString("es")}</span>
          </h2>
          <p className="m-0 text-sm text-muted-foreground">Pagos o cobros de órdenes de este cierre con fecha posterior al día en que se cerró. No cambian el cierre: se cuentan en el mes de cada movimiento.</p>
          {tardios.filas.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-border bg-card">
              <table className="tabla-datos w-full min-w-[40rem] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-3 py-2 font-medium">Fecha</th>
                    <th scope="col" className="px-3 py-2 font-medium">Orden</th>
                    <th scope="col" className="px-3 py-2 font-medium">Estado</th>
                    <th scope="col" className="px-3 py-2 font-medium">Movimiento</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Monto</th>
                  </tr>
                </thead>
                <tbody>
                  {tardios.filas.map((f) => (
                    <tr key={f.id} className="border-b border-border/60">
                      <td className="px-3 py-2">{formatearFecha(f.fecha)}</td>
                      <td className="px-3 py-2 font-medium">{f.referencia}</td>
                      <td className="px-3 py-2">{f.estado}</td>
                      <td className="px-3 py-2">{ETIQUETA_CATEGORIA[categoriaDeMovimiento(f)]}</td>
                      <td className={`px-3 py-2 text-right tabular-nums ${f.tipo === "SALIDA" ? "text-destructive" : ""}`}>
                        {f.tipo === "SALIDA" ? "−" : "+"}
                        {dinero(f.monto)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </Pagina>
    );
  }

  // Mes abierto: lo que entraría y lo que conviene revisar antes de cerrar.
  const previo = await cargarPrevioCierre(supabase, pais.id, mes);
  if ("error" in previo) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-4">
        <EncabezadoPagina titulo="Cierre de mes de Dropi" oculto />
        {selector}
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          {previo.error}
        </p>
      </Pagina>
    );
  }
  const finMes = new Date(`${mes}T12:00:00Z`);
  finMes.setUTCMonth(finMes.getUTCMonth() + 1);
  finMes.setUTCDate(0);
  const seguimiento = await cargarSeguimientoGuias(supabase, pais.id, mes, finMes.toISOString().slice(0, 10));
  let costos: { unidadesSinCosto: number; ordenesSinDetalle: number } | null = null;
  if (pais.codigo === PAIS_HOJA_COSTOS && usuario.modulos.includes("costos-mercancia")) {
    const c = await cargarCostosPorMes(supabase, pais.id, mes, mes, await cargarContextoCostos(supabase, pais.id));
    if (Array.isArray(c)) {
      const delMes = c.find((x) => x.periodo === mes);
      costos = { unidadesSinCosto: delMes?.unidadesSinCosto ?? 0, ordenesSinDetalle: delMes?.ordenesSinDetalle ?? 0 };
    }
  }
  const revisiones: Revision[] = revisionesDeCierre({
    previo,
    alertas: "error" in seguimiento ? {} : seguimiento.porAlerta,
    costos,
    mesesAnterioresAbiertos: meses.filter((m) => m < mes && !cerrados.has(m)),
    mes,
  });
  if ("error" in seguimiento) revisiones.push({ id: "seguimiento", nivel: "info", texto: seguimiento.error });
  const avisos = revisiones.filter((r) => r.nivel === "aviso").length;
  const entran = previo.entregadas + previo.devueltas + previo.siniestrosDelMes;
  const puedeCerrar = !usuario.modulosSoloLectura.includes("pedidos-dropi-resumen");
  const punto = { ok: "bg-success", info: "bg-muted-foreground", aviso: "bg-warning" } as const;

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Cierre de mes de Dropi" oculto>
        {pais.nombre} — «Cerrar mes» marca cada orden terminada con su cierre; esa marca no cambia nunca.
      </EncabezadoPagina>
      {selector}
      <section aria-labelledby="titulo-antes" className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
        <h2 id="titulo-antes" className="m-0 text-base font-semibold">
          Antes de cerrar {nombreMes(mes)}
        </h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {revisiones.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${punto[r.nivel]}`} />
              <span>{r.texto}</span>
              {r.href && (
                <Link href={r.href} className="underline">
                  {r.etiquetaHref}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
      {puedeCerrar ? (
        <BotonCerrarMes paisId={pais.id} mes={mes} etiqueta={etiqueta} entran={entran} avisos={avisos} />
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Solo puedes verlo: tu acceso al Resumen de Dropi es de lectura.</p>
      )}
    </Pagina>
  );
}
