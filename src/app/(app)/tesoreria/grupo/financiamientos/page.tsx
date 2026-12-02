import { limitadoATiendas, SoloTodaLaEmpresa } from "@/components/finanzas/solo-toda-la-empresa";
import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { Pagina } from "@/components/ui/pagina";
import { hoyPanama } from "@/lib/af4/fecha";
import { dineroKpi } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import { contextoGrupo, financiamientosActuales } from "@/lib/finanzas/financiamientos-servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { AvisoTesoreria } from "../../aviso";
import { VistaFinanciamientos, type FilaFinanciamiento } from "./vista-financiamientos";

export const metadata = { title: "Financiamientos" };

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function FinanciamientosPage() {
  const usuario = await requireModulo("tesoreria");
  if (await limitadoATiendas()) return <SoloTodaLaEmpresa titulo="Tesorería" />;
  const hoy = hoyPanama();
  const supabase = createServiceClient();
  const ctx = await contextoGrupo(supabase);
  const datos = "error" in ctx ? ctx : await financiamientosActuales(supabase, ctx, hoy);
  if ("error" in ctx || "error" in datos) {
    return (
      <Pagina ancho="ancha" className="flex flex-col gap-6">
        <EncabezadoAF4 titulo="Financiamientos" imprimir={false} />
        <AvisoTesoreria>{"error" in ctx ? ctx.error : "error" in datos ? datos.error : ""}</AvisoTesoreria>
      </Pagina>
    );
  }
  const nombreParte = new Map(ctx.partes.map((p) => [p.id, p.nombre]));
  const nombrePais = (p: string | null) => (p ? (ctx.nombres.get(p) ?? p) : null);
  const filas: FilaFinanciamiento[] = datos.fins.map((f) => ({
    clave: f.clave,
    nombre: f.nombre,
    ordenes: f.ordenes,
    financista: nombreParte.get(f.financistaId) ?? "—",
    paisFinanciado: f.paisFinanciado,
    paisFinanciadoNombre: nombrePais(f.paisFinanciado),
    paisPaga: f.paisPaga,
    paisPagaNombre: nombrePais(f.paisPaga),
    fecha: f.fecha,
    vence: f.vence,
    inversion: f.inversion,
    costo: f.costo,
    porcentaje: f.porcentaje,
    retorno: f.retorno,
    pagado: f.pagado,
    pendiente: f.pendiente,
    estado: f.estado,
    cruces: f.cruces,
    origen: f.origen,
    pagos: f.pagos.map((p) => ({ ...p, paisPagaNombre: nombrePais(p.paisPaga) })),
  }));

  const abiertos = datos.fins.filter((f) => f.estado !== "pagado");
  const porPagar = abiertos.filter((f) => f.estado !== "por_confirmar").reduce((a, f) => a + f.pendiente, 0);
  const porConfirmar = datos.fins.filter((f) => f.estado === "por_confirmar");
  const vencidos = datos.fins.filter((f) => f.estado === "vencido");
  const cruces = datos.fins.reduce((a, f) => a + f.cruces, 0);
  const anio = hoy.slice(0, 4);
  const costoAnio = datos.fins.filter((f) => f.fecha.startsWith(anio)).reduce((a, f) => a + f.costo, 0);

  // Países que se pueden elegir: los de Configuración y los de las empresas del grupo.
  const codigos = new Set<string>([...ctx.nombres.keys(), ...ctx.partes.map((p) => p.pais).filter((p): p is string => !!p)]);
  const paises = [...codigos].filter((c) => /^[A-Z]{2}$/.test(c)).map((c) => ({ codigo: c, nombre: ctx.nombres.get(c) ?? c })).sort((a, b) => (a.codigo === "PA" ? -1 : b.codigo === "PA" ? 1 : a.nombre.localeCompare(b.nombre)));
  const financistas = ctx.financistas.map((f) => ({ id: f.id, nombre: f.nombre }));
  const puedeEscribir = !usuario.modulosSoloLectura.includes("tesoreria");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Financiamientos" />
      <FilaKpiAF4>
        <KpiAF4 titulo="Por pagar a financistas" destacado valor={dineroKpi(porPagar)} subtexto={`${abiertos.length - porConfirmar.length} financiamientos abiertos`} />
        <KpiAF4 titulo="Vencidos" tono={vencidos.length ? "destructive" : "neutral"} valor={dineroKpi(vencidos.reduce((a, f) => a + f.pendiente, 0))} subtexto={`${vencidos.length} pasaron su fecha de devolución`} />
        <KpiAF4 titulo="Por confirmar quién pagó" tono={porConfirmar.length ? "warning" : "neutral"} valor={dineroKpi(porConfirmar.reduce((a, f) => a + f.pendiente, 0))} subtexto={`${porConfirmar.length} ya devueltos según ClickUp`} />
        <KpiAF4 titulo="Pagados por otro país" valor={dineroKpi(cruces)} subtexto="Quedan como cuenta entre países" />
        <KpiAF4 titulo={`Costo de financiamiento ${anio}`} valor={dineroKpi(costoAnio)} subtexto="Lo que cobran los financistas" />
      </FilaKpiAF4>
      <VistaFinanciamientos filas={filas} paises={paises} financistas={financistas} hoy={hoy} puedeEscribir={puedeEscribir} />
    </Pagina>
  );
}
