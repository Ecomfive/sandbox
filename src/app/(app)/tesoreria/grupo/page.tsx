import { limitadoATiendas, SoloTodaLaEmpresa } from "@/components/finanzas/solo-toda-la-empresa";
import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { MarcoAF4 } from "@/components/af4/marco-af4";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Pagina } from "@/components/ui/pagina";
import { diaMes, hoyPanama } from "@/lib/af4/fecha";
import { dinero, dinero2, dineroKpi, fraccion } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import Link from "next/link";
import { cargarComprobantesPagos, cargarPrestamosGrupo, cargarTasasFinancistas, SIN_MIGRACION_GRUPO } from "@/lib/finanzas/cargar-prestamos-grupo";
import { ahorroPrepago, costoFinanciero, deudasNetas, etiquetaTipoGrupo, pendientes, saldosPorPar, type ClaseParte } from "@/lib/finanzas/prestamos-grupo";
import { anilloFoco } from "@/components/ui/field";
import { createServiceClient } from "@/lib/supabase/server";
import { AvisoTesoreria } from "../aviso";
import { TasasFinancistas } from "./tasas-financistas";
import { CrearParteGrupo, TablaMovimientosGrupo } from "./vista-grupo";
import { esEntrePaises, filasMovimientos } from "./filas-movimientos";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";

export const metadata = { title: "Préstamos del grupo" };

export const dynamic = "force-dynamic";

const ESTADO: Record<string, { texto: string; punto: string }> = {
  vencido: { texto: "Vencido", punto: "bg-destructive" },
  por_vencer: { texto: "Por vencer", punto: "bg-warning" },
  al_dia: { texto: "Al día", punto: "bg-success" },
  sin_fecha: { texto: "Sin fecha", punto: "bg-muted-foreground" },
};

export default async function PrestamosGrupoPage() {
  const usuario = await requireModulo("tesoreria");
  if (await limitadoATiendas()) return <SoloTodaLaEmpresa titulo="Tesorería" />;
  const hoy = hoyPanama();
  const supabase = createServiceClient();
  const [datos, tasas, pagos] = await Promise.all([cargarPrestamosGrupo(supabase), cargarTasasFinancistas(supabase), cargarComprobantesPagos(supabase)]);
  if (!datos) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Préstamos del grupo" imprimir={false} />
        <AvisoTesoreria>{SIN_MIGRACION_GRUPO}</AvisoTesoreria>
      </Pagina>
    );
  }
  const nombre = new Map(datos.partes.map((p) => [p.id, p.nombre]));
  const clase = new Map<string, ClaseParte>(datos.partes.map((p) => [p.id, p.clase]));
  const n = (id: string) => nombre.get(id) ?? "—";
  const saldos = saldosPorPar(datos.movs);
  const netasTodas = deudasNetas(saldos);
  // Entre países (dos empresas del grupo) se ve en su propia pestaña, sin interés.
  const entrePaises = (d: { acreedorId: string; deudorId: string }) => esEntrePaises(d, clase);
  const netas = netasTodas.filter((d) => !entrePaises(d));
  const aportes = datos.movs.filter((m) => m.naturaleza === "aporte").reduce((a, m) => a + m.monto, 0);
  const tasaDe = new Map((tasas ?? []).map((t) => [t.id, t.tasaCiclo]));
  const sumaPor = (c: ClaseParte) => netas.filter((d) => clase.get(d.acreedorId) === c).reduce((a, d) => a + d.monto, 0);
  const entreEmpresas = netasTodas.filter(entrePaises).reduce((a, d) => a + d.monto, 0);
  const aSocios = sumaPor("socio");
  const aFinancistas = sumaPor("financista");

  const pend = pendientes(datos.movs, hoy).filter((p) => !entrePaises(p));
  const vencido = pend.filter((p) => p.estado === "vencido");
  const porVencer = pend.filter((p) => p.estado === "por_vencer");
  const proximos = pend.filter((p) => p.vence).slice(0, 12);

  const anio = hoy.slice(0, 4);
  const costos = costoFinanciero(
    datos.movs.filter((m) => !entrePaises(m)),
    `${anio}-01-01`,
    `${anio}-12-31`,
  );
  const costoAnio = costos.reduce((a, c) => a + c.costo, 0);
  const tasa = costos.find((c) => c.tasaAnual !== null);

  // Aquí van los préstamos de socios y otros: los financiamientos de Ortoped (uno por orden) y lo de entre países tienen su
  // propia pestaña.
  const propios = datos.movs.filter((m) => !m.financiamiento && !entrePaises(m));
  const filas = filasMovimientos(datos.movs, propios, nombre, clase, pagos);
  const ocultos = { financiamientos: datos.movs.filter((m) => m.financiamiento && !entrePaises(m)).length, entrePaises: datos.movs.filter(entrePaises).length };
  const partesActivas = datos.partes.filter((p) => p.activo).map((p) => ({ id: p.id, nombre: p.nombre }));
  const puedeEscribir = !usuario.modulosSoloLectura.includes("tesoreria");

  const principal = await esEspacioPrincipal();

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Préstamos del grupo" />
      <FilaKpiAF4>
        <KpiAF4 titulo="Entre países" destacado valor={dineroKpi(entreEmpresas)} subtexto="Saldo neto entre empresas del grupo · sin interés" />
        <KpiAF4 titulo="Se le debe a socios" valor={dineroKpi(aSocios)} subtexto={aportes > 0 ? `Aparte, ${dinero(aportes)} aportados como capital` : principal ? "Alcides y otros" : "Lo que han prestado"} />
        <KpiAF4 titulo="Se le debe a financistas" valor={dineroKpi(aFinancistas)} subtexto={principal ? "Ortoped&Co y otros" : "Lo que falta devolver"} />
        <KpiAF4
          titulo="Vencido"
          tono={vencido.length ? "destructive" : porVencer.length ? "warning" : "neutral"}
          valor={dineroKpi(vencido.reduce((a, p) => a + p.pendiente, 0))}
          subtexto={`${vencido.length} vencidos · ${porVencer.length} vencen en 7 días`}
        />
        <KpiAF4
          titulo={`Costo financiero ${anio}`}
          tono={tasa && (tasa.tasaAnual ?? 0) > 0.3 ? "warning" : "neutral"}
          valor={dineroKpi(costoAnio)}
          subtexto={tasa?.tasaAnual != null ? `${fraccion(tasa.tasaAnual, { decimales: 0 })} anual efectivo · ${n(tasa.acreedorId)}` : "Comisiones e intereses del año"}
        />
      </FilaKpiAF4>

      <div className="grid gap-6 lg:grid-cols-2">
        <MarcoAF4 id="titulo-netas" titulo="Quién le debe a quién" detalle="USD · neto por par · los saldos entre países están en «Entre países»" sinRelleno>
          {netas.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Sin saldos pendientes.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2 font-medium">Debe</th>
                  <th className="px-4 py-2 font-medium">Le debe a</th>
                  <th className="px-4 py-2 text-right font-medium">Saldo</th>
                  <th className="px-4 py-2 font-medium">
                    <span className="sr-only">Estado de cuenta</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {netas.map((d) => (
                  <tr key={`${d.acreedorId}|${d.deudorId}`} className="border-t border-border">
                    <td className="px-4 py-2">{n(d.deudorId)}</td>
                    <td className="px-4 py-2">{n(d.acreedorId)}</td>
                    <td className={`px-4 py-2 text-right ${claseCifra}`}>{dinero2(d.monto)}</td>
                    <td className="px-4 py-2 text-right">
                      <Link
                        href={`/api/tesoreria/estado-cuenta?a=${d.acreedorId}&b=${d.deudorId}`}
                        prefetch={false}
                        aria-label={`Descargar el estado de cuenta entre ${n(d.deudorId)} y ${n(d.acreedorId)}`}
                        className={`whitespace-nowrap text-xs font-medium underline-offset-2 hover:underline ${anilloFoco} rounded`}
                      >
                        Estado de cuenta
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </MarcoAF4>

        <MarcoAF4 id="titulo-vencimientos" titulo="Próximos vencimientos" detalle="Lo pendiente, después de aplicar los abonos" sinRelleno>
          {proximos.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Nada con fecha de vencimiento pendiente.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {proximos.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-4 py-2">
                  <span className={`size-2 shrink-0 rounded-full ${ESTADO[p.estado].punto}`} aria-hidden />
                  <span className="w-16 shrink-0 tabular-nums">{p.vence ? diaMes(p.vence) : "—"}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {n(p.deudorId)} → {n(p.acreedorId)} · {etiquetaTipoGrupo(p.tipo)}
                    {p.ordenes.length ? ` · ${p.ordenes.join(", ")}` : ""}
                  </span>
                  <span className="sr-only">{ESTADO[p.estado].texto}</span>
                  {(() => {
                    // Mejora 66: lo que se ahorraría prepagando hoy, si el financista cobra por días.
                    const ahorro = clase.get(p.acreedorId) === "financista" ? ahorroPrepago(p, tasaDe.get(p.acreedorId) ?? null, hoy) : null;
                    return ahorro ? <span className={`shrink-0 text-xs text-muted-foreground ${claseCifra}`}>prepagar ahorra ~{dinero(ahorro)}</span> : null;
                  })()}
                  <span className={`shrink-0 ${claseCifra}`}>{dinero(p.pendiente)}</span>
                </li>
              ))}
            </ul>
          )}
        </MarcoAF4>
      </div>

      <MarcoAF4 id="titulo-tasas" titulo="Tasa de los financistas" detalle="Con ella Compras y costos estima el financiamiento de cada OC" sinRelleno>
        {tasas ? <TasasFinancistas tasas={tasas} puedeEscribir={puedeEscribir} /> : <p className="px-4 py-6 text-sm text-muted-foreground">Falta correr la migración 0985 en Supabase.</p>}
      </MarcoAF4>

      <section aria-labelledby="titulo-movimientos" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="titulo-movimientos" className="text-sm font-semibold">
            Movimientos
          </h2>
          <p className="ml-auto text-xs text-muted-foreground">
            Sin los {ocultos.financiamientos} movimientos de los{" "}
            <Link href="/tesoreria/grupo/financiamientos" className={`font-medium underline underline-offset-2 ${anilloFoco} rounded`}>
              {principal ? "financiamientos de Ortoped" : "financiamientos"}
            </Link>{" "}
            ni los {ocultos.entrePaises} de{" "}
            <Link href="/tesoreria/grupo/entre-paises" className={`font-medium underline underline-offset-2 ${anilloFoco} rounded`}>
              entre países
            </Link>
          </p>
          {puedeEscribir && <CrearParteGrupo />}
        </div>
        <TablaMovimientosGrupo filas={filas} partes={partesActivas} hoy={hoy} puedeEscribir={puedeEscribir} conComprobantes={datos.conComprobantes} />
      </section>
    </Pagina>
  );
}
