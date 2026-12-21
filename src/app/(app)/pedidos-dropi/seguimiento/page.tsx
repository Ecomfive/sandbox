import Link from "next/link";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { EstadoVacio } from "@/components/ui/estado-vacio";
import { Pagina } from "@/components/ui/pagina";
import { requirePanel } from "@/lib/auth";
import { periodoDePedidos } from "@/lib/dropi/periodo-pedidos";
import { mesCorto, mesesEntre } from "@/lib/dropi/resumen-mensual";
import { ALERTAS, cargarSeguimientoGuias, diasDesde, type CodigoAlerta } from "@/lib/dropi/seguimiento-guias";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { FiltroPeriodo } from "../filtro-periodo";
import { TablaGuias, type FilaGuia } from "./tabla-guias";
import { TablaSiniestros, type FilaSiniestro } from "./tabla-siniestros";

export const metadata = { title: "Seguimiento de guías y dinero" };

export const dynamic = "force-dynamic";

const RUTA = "/pedidos-dropi/seguimiento";
const hoyEnPanama = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });

/**
 * Pedidos Dropi › Seguimiento de guías y dinero (19 dic 2026, pedido de Hernán): cada guía debe cerrarse —entregada y pagada, devuelta y
 * recibida, o pagada por Dropi—. Aquí se ve lo que NO está limpio: con cada guía todos los movimientos de su billetera (de cualquier mes) y su
 * neto, las alertas (sin pago, pagada y cobrada de vuelta, devolución que no llegó…), los movimientos que no llegan a ninguna orden y los
 * siniestros, que Hernán decide uno por uno. Lo calcula la base (`dropi_seguimiento_guias`, migración 1051).
 */
export default async function SeguimientoGuiasPage({ searchParams }: { searchParams: Promise<{ [k: string]: string | string[] | undefined }> }) {
  const usuario = await requirePanel(RUTA, "pedidos-dropi");
  const sp = await searchParams;
  const texto = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const hoy = hoyEnPanama();
  const periodo = periodoDePedidos({ mes: texto("mes"), preset: texto("preset"), desde: texto("desde"), hasta: texto("hasta") }, hoy);
  const alertaElegida = ALERTAS.find((a) => a.codigo === texto("alerta"))?.codigo ?? null;

  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const { data: primera } = await supabase.from("ordenes").select("fecha").eq("pais_id", pais.id).order("fecha").limit(1).maybeSingle();
  const mesEnCurso = `${hoy.slice(0, 7)}-01`;
  const primerMes = primera ? `${String(primera.fecha).slice(0, 7)}-01` : mesEnCurso;
  const todosLosMeses = mesesEntre(primerMes, mesEnCurso);
  const opcionesMes = [...todosLosMeses].reverse().map((m) => ({ valor: m, etiqueta: `${mesCorto(m)}${m === mesEnCurso ? " · en curso" : ""}` }));

  const r = await cargarSeguimientoGuias(supabase, pais.id, periodo.desde, periodo.hasta);
  if ("error" in r) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-4">
        <EncabezadoPagina titulo="Seguimiento de guías y dinero" oculto />
        <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
          {r.error}
        </p>
      </Pagina>
    );
  }

  const dinero = (v: number) => formatearMoneda(v, pais.codigo);
  const href = (alerta: CodigoAlerta | null) => {
    const p = new URLSearchParams();
    for (const k of ["mes", "preset", "desde", "hasta"]) if (texto(k)) p.set(k, texto(k)!);
    if (alerta) p.set("alerta", alerta);
    const q = p.toString();
    return q ? `${RUTA}?${q}` : RUTA;
  };

  const totalAlertas = ALERTAS.reduce((s, a) => s + r.porAlerta[a.codigo], 0);
  const guias: FilaGuia[] = r.guias
    .filter((g) => !alertaElegida || g.alerta === alertaElegida)
    .map((g) => ({
      referencia: g.referencia,
      guia: g.guia,
      estado: g.estado,
      fecha: g.fecha,
      dias: diasDesde(g.fecha, hoy),
      alerta: g.alerta,
      pagado: g.pagado,
      gananciaEsperada: g.gananciaEsperada,
      nPagos: g.nPagos,
      fechaPago: g.fechaPago,
      correcciones: g.correcciones,
      salidas: g.salidas,
      neto: g.neto,
      movimientos: g.movimientos,
    }));
  const hayRecorte = r.guias.length < totalAlertas;
  const siniestros: FilaSiniestro[] = r.siniestros.map((s) => ({ referencia: s.referencia, guia: s.guia, estado: s.estado, fecha: s.fecha, monto: s.monto, pagado: s.pagado, reclamo: s.reclamo, cierreMes: s.cierreMes }));
  const sinDecidir = r.siniestros.filter((s) => !s.reclamo).length;
  const puedeEscribir = !usuario.modulosSoloLectura.includes("pedidos-dropi");
  const cardBase = "flex flex-col gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors hover:bg-muted";

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-4">
      <EncabezadoPagina titulo="Seguimiento de guías y dinero" oculto>
        {pais.nombre} — cada guía debe cerrarse: entregada y pagada, devuelta y recibida, o pagada por Dropi.
      </EncabezadoPagina>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-card p-3">
        <FiltroPeriodo meses={opcionesMes} mes={periodo.mes} desde={periodo.desde} hasta={periodo.hasta} />
        <p className="m-0 text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{r.terminadasLimpias.toLocaleString("es")}</strong> guías cerradas ·{" "}
          <strong className="font-semibold text-foreground">{totalAlertas.toLocaleString("es")}</strong> por revisar ·{" "}
          {r.enCamino.toLocaleString("es")} en camino · {r.noCuentan.toLocaleString("es")} no cuentan
        </p>
      </div>

      <section aria-label="Alertas" className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        {ALERTAS.map((a) => {
          const n = r.porAlerta[a.codigo];
          const activa = alertaElegida === a.codigo;
          return (
            <Link
              key={a.codigo}
              href={href(activa ? null : a.codigo)}
              scroll={false}
              aria-current={activa ? "true" : undefined}
              title={a.ayuda}
              className={`${cardBase} ${activa ? "border-foreground bg-accent text-accent-foreground hover:bg-accent" : "border-border bg-card"}`}
            >
              <span className="text-xs">{a.titulo}</span>
              <span className={`text-xl font-semibold tabular-nums ${!activa && n > 0 && a.gravedad === "destructive" ? "text-destructive" : ""}`}>{n.toLocaleString("es")}</span>
            </Link>
          );
        })}
      </section>

      {alertaElegida && (
        <p className="m-0 text-sm text-muted-foreground">
          <strong className="font-semibold text-foreground">{ALERTAS.find((a) => a.codigo === alertaElegida)?.titulo}:</strong> {ALERTAS.find((a) => a.codigo === alertaElegida)?.ayuda}{" "}
          <Link href={href(null)} scroll={false} className="underline">
            Ver todas
          </Link>
        </p>
      )}
      {hayRecorte && !alertaElegida && (
        <p className="m-0 text-sm text-warning">
          Hay {totalAlertas.toLocaleString("es")} guías por revisar y se muestran las {r.guias.length.toLocaleString("es")} más antiguas. Achica el período para ver el resto.
        </p>
      )}

      {totalAlertas === 0 ? (
        <EstadoVacio mensaje="No hay guías por revisar en este período: todas las terminadas están cerradas." />
      ) : (
        <TablaGuias guias={guias} codigoPais={pais.codigo} />
      )}

      <section aria-labelledby="titulo-siniestros" className="flex flex-col gap-2">
        <h2 id="titulo-siniestros" className="m-0 text-base font-semibold">
          Guías sin cerrar: siniestros
          <span className="ml-2 text-sm font-normal text-muted-foreground">
            {r.siniestros.length === 0 ? "ninguno" : `${r.siniestros.length} en total · ${sinDecidir} sin decidir`}
          </span>
        </h2>
        <p className="m-0 text-sm text-muted-foreground">No se cierran solos (de cualquier fecha): tú decides uno por uno cómo va el reclamo y en qué cierre de mes se cuenta.</p>
        {r.siniestros.length > 0 && (
          <TablaSiniestros
            siniestros={siniestros}
            codigoPais={pais.codigo}
            paisId={pais.id}
            meses={opcionesMes.map((m) => ({ valor: m.valor, etiqueta: m.etiqueta.replace(" · en curso", "") }))}
            puedeEscribir={puedeEscribir}
          />
        )}
      </section>

      <section aria-labelledby="titulo-sin-orden" className="flex flex-col gap-2">
        <h2 id="titulo-sin-orden" className="m-0 text-base font-semibold">
          Movimientos de billetera sin orden
          <span className="ml-2 text-sm font-normal text-muted-foreground">{r.sinOrdenTotal === 0 ? "ninguno" : `${r.sinOrdenTotal.toLocaleString("es")} en este período`}</span>
        </h2>
        <p className="m-0 text-sm text-muted-foreground">
          Movimientos de este período (por la fecha del movimiento) con una guía que no está en Pedidos Dropi, o cobros que no llevan guía (almacenamiento, stand…). Los retiros y las transferencias no cuentan aquí.
        </p>
        {r.sinOrden.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="tabla-datos w-full min-w-[40rem] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-medium">Fecha</th>
                  <th scope="col" className="px-3 py-2 font-medium">Orden</th>
                  <th scope="col" className="px-3 py-2 font-medium">Guía</th>
                  <th scope="col" className="px-3 py-2 font-medium">Descripción</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Monto</th>
                </tr>
              </thead>
              <tbody>
                {r.sinOrden.map((m) => (
                  <tr key={m.id} className="border-b border-border/60">
                    <td className="px-3 py-2">{formatearFecha(m.fecha)}</td>
                    <td className="px-3 py-2">{m.referencia ?? <span className="text-muted-foreground">sin guía</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground">{m.guia ?? "—"}</td>
                    <td className="max-w-[28rem] truncate px-3 py-2" title={m.descripcion ?? ""}>{m.descripcion ?? "—"}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${m.tipo === "SALIDA" ? "text-destructive" : ""}`}>
                      {m.tipo === "SALIDA" ? "−" : "+"}
                      {dinero(m.monto)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.sinOrdenTotal > r.sinOrden.length && <p className="m-0 border-t border-border px-4 py-2 text-xs text-muted-foreground">Se muestran los primeros {r.sinOrden.length}; achica el período para ver el resto.</p>}
          </div>
        )}
      </section>
    </Pagina>
  );
}
