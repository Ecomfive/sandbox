import Link from "next/link";
import { limitadoATiendas, SoloTodaLaEmpresa } from "@/components/finanzas/solo-toda-la-empresa";
import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { MarcoAF4 } from "@/components/af4/marco-af4";
import { claseCifra } from "@/components/af4/estilos-af4";
import { Pagina } from "@/components/ui/pagina";
import { anilloFoco } from "@/components/ui/field";
import { diaMes, hoyPanama } from "@/lib/af4/fecha";
import { dinero2, dineroKpi } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import { cargarComprobantesPagos, cargarExtrasGrupo, cargarPrestamosGrupo, SIN_MIGRACION_GRUPO } from "@/lib/finanzas/cargar-prestamos-grupo";
import { conciliarConfirmaciones, deudasNetas, neteosPosibles, saldosPorPar, type ClaseParte } from "@/lib/finanzas/prestamos-grupo";
import { createServiceClient } from "@/lib/supabase/server";
import { AvisoTesoreria } from "../../aviso";
import { BotonNetear, NuevaConfirmacion } from "../acciones-grupo";
import { esEntrePaises, filasMovimientos } from "../filas-movimientos";
import { TablaMovimientosGrupo } from "../vista-grupo";
import { esEspacioPrincipal } from "@/lib/espacios/listas-servidor";

export const metadata = { title: "Entre países" };

export const dynamic = "force-dynamic";

/**
 * Préstamos y cuentas entre los países del grupo (pedido de María José, 4 dic 2026): un país le presta liquidez a otro o le
 * paga a Ortoped un financiamiento de otro país. No llevan interés: si se prestan 20.000, se devuelven 20.000. Va aparte de
 * los financiamientos de Ortoped (que sí cobran y van al costo del producto) y de Cuentas por cobrar y por pagar (las
 * finanzas de Panamá).
 */
export default async function EntrePaisesPage() {
  const usuario = await requireModulo("tesoreria");
  if (await limitadoATiendas()) return <SoloTodaLaEmpresa titulo="Tesorería" />;
  const hoy = hoyPanama();
  const supabase = createServiceClient();
  const [datos, extras, pagos] = await Promise.all([cargarPrestamosGrupo(supabase), cargarExtrasGrupo(supabase), cargarComprobantesPagos(supabase)]);
  if (!datos) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Entre países" imprimir={false} />
        <AvisoTesoreria>{SIN_MIGRACION_GRUPO}</AvisoTesoreria>
      </Pagina>
    );
  }
  const nombre = new Map(datos.partes.map((p) => [p.id, p.nombre]));
  const clase = new Map<string, ClaseParte>(datos.partes.map((p) => [p.id, p.clase]));
  const n = (id: string) => nombre.get(id) ?? "—";
  const movs = datos.movs.filter((m) => esEntrePaises(m, clase));
  const saldos = saldosPorPar(movs);
  const netas = deudasNetas(saldos);
  const neteos = neteosPosibles(saldos);
  const total = netas.reduce((a, d) => a + d.monto, 0);
  const deFinanciamientos = movs.filter((m) => m.vinculoDe);
  const pagadosPorOtro = deFinanciamientos.reduce((a, m) => a + m.monto, 0);
  const prestamos = movs.filter((m) => m.tipo === "prestamo" && !m.vinculoDe).reduce((a, m) => a + m.monto, 0);
  const abonos = movs.filter((m) => m.tipo === "abono").reduce((a, m) => a + m.monto, 0);
  const conciliaciones = extras ? conciliarConfirmaciones(movs, extras.confirmaciones) : null;
  const empresas = datos.partes.filter((p) => p.activo && p.clase === "empresa").map((p) => ({ id: p.id, nombre: p.nombre }));
  const filas = filasMovimientos(datos.movs, movs, nombre, clase, pagos);
  const puedeEscribir = !usuario.modulosSoloLectura.includes("tesoreria");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Entre países" />
      <FilaKpiAF4>
        <KpiAF4 titulo="Saldo entre países" destacado valor={dineroKpi(total)} subtexto="Neto de cada par · sin interés" />
        <KpiAF4 titulo="Financiamientos pagados por otro país" valor={dineroKpi(pagadosPorOtro)} subtexto={`${deFinanciamientos.length} pagos ${(await esEspacioPrincipal()) ? "a Ortoped " : ""}hechos por otro país`} />
        <KpiAF4 titulo="Préstamos de liquidez" valor={dineroKpi(prestamos)} subtexto="Lo que un país le prestó a otro" />
        <KpiAF4 titulo="Abonado" valor={dineroKpi(abonos)} subtexto="Lo que ya se devolvieron" />
      </FilaKpiAF4>

      <div className="grid gap-6 lg:grid-cols-2">
        <MarcoAF4 id="titulo-netas-paises" titulo="Quién le debe a quién" detalle="USD · neto por par de países" sinRelleno>
          {netas.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Los países no se deben nada.</p>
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
                        className={`whitespace-nowrap rounded text-xs font-medium underline-offset-2 hover:underline ${anilloFoco}`}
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

        <MarcoAF4
          id="titulo-confirmaciones-paises"
          titulo="Conciliación entre países"
          detalle="Lo que dice cada país contra el saldo del portal"
          accion={puedeEscribir && extras ? <NuevaConfirmacion empresas={empresas} hoy={hoy} /> : undefined}
          sinRelleno
        >
          {!conciliaciones ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Falta correr la migración 0989 en Supabase.</p>
          ) : conciliaciones.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">Todavía no se registraron saldos confirmados.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {conciliaciones.slice(0, 12).map((c) => (
                <li key={c.id} className="flex items-center gap-2 px-4 py-2">
                  <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${c.cuadra ? "bg-success" : "bg-warning"}`} />
                  <span className="min-w-0 flex-1 truncate">
                    {n(c.deudorId)} → {n(c.acreedorId)} · al {diaMes(c.fechaCorte)}
                  </span>
                  <span className="sr-only">{c.cuadra ? "Cuadra" : "No cuadra"}</span>
                  <span className={claseCifra}>portal {dinero2(c.sistema)}</span>
                </li>
              ))}
            </ul>
          )}
        </MarcoAF4>
      </div>

      {neteos.length > 0 && (
        <MarcoAF4 id="titulo-neteos-paises" titulo="Se pueden netear" detalle="Se deben en las dos direcciones: un abono en cada lado por el menor saldo" sinRelleno>
          <ul className="divide-y divide-border text-sm">
            {neteos.map((x) => (
              <li key={`${x.a}|${x.b}`} className="flex flex-wrap items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  {n(x.a)} y {n(x.b)}
                </span>
                <span className={claseCifra}>{dinero2(x.monto)} en cada dirección</span>
                {puedeEscribir && <BotonNetear a={x.a} b={x.b} nombre={`${n(x.a)} y ${n(x.b)}`} monto={x.monto} />}
              </li>
            ))}
          </ul>
        </MarcoAF4>
      )}

      <section aria-labelledby="titulo-movimientos-paises" className="flex flex-col gap-2">
        <h2 id="titulo-movimientos-paises" className="text-sm font-semibold">
          Movimientos entre países
        </h2>
        <p className="text-xs text-muted-foreground">
          Los que nacen de un pago de financiamiento se crean solos al registrar el pago en{" "}
          <Link href="/tesoreria/grupo/financiamientos" className={`rounded font-medium underline underline-offset-2 ${anilloFoco}`}>
            Financiamientos
          </Link>{" "}
          y se quitan con él.
        </p>
        <TablaMovimientosGrupo filas={filas} partes={empresas} hoy={hoy} puedeEscribir={puedeEscribir} conComprobantes={datos.conComprobantes} />
      </section>
    </Pagina>
  );
}
