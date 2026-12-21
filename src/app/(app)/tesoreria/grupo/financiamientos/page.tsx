import { limitadoATiendas, SoloTodaLaEmpresa } from "@/components/finanzas/solo-toda-la-empresa";
import { EncabezadoAF4 } from "@/components/af4/encabezado-af4";
import { FilaKpiAF4, KpiAF4 } from "@/components/af4/kpi-af4";
import { Pagina } from "@/components/ui/pagina";
import { hoyPanama } from "@/lib/af4/fecha";
import { dineroKpi } from "@/lib/af4/formato";
import { requireModulo } from "@/lib/auth";
import { PREFIJOS_FIJOS } from "@/lib/finanzas/financiamientos";
import { contextoGrupo, financiamientosActuales, pagosLote } from "@/lib/finanzas/financiamientos-servidor";
import { pagosProveedor } from "@/lib/finanzas/pago-proveedor-servidor";
import { createServiceClient } from "@/lib/supabase/server";
import { AvisoTesoreria } from "../../aviso";
import { VistaFinanciamientos, type FilaFinanciamiento, type PagoProveedorFila } from "./vista-financiamientos";

export const metadata = { title: "Financiamientos" };

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export default async function FinanciamientosPage() {
  const usuario = await requireModulo("tesoreria");
  if (await limitadoATiendas()) return <SoloTodaLaEmpresa titulo="Tesorería" />;
  const hoy = hoyPanama();
  const supabase = createServiceClient();
  const ctx = await contextoGrupo(supabase);
  const [datos, pagos, prov] =
    "error" in ctx ? [ctx, [], { pagos: [], sinMigracion: true }] : await Promise.all([financiamientosActuales(supabase, ctx, hoy), pagosLote(supabase), pagosProveedor(supabase)]);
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
  // Cada pago por lote con las órdenes que cubre (para ver desde afuera con qué otras órdenes se pagó).
  const pagoPorId = new Map(pagos.map((p) => [p.id, p]));
  const ordenesDePago = new Map<string, string[]>();
  for (const f of datos.fins) for (const p of f.pagos) if (p.pagoId) ordenesDePago.set(p.pagoId, [...(ordenesDePago.get(p.pagoId) ?? []), f.nombre]);
  // El pago al proveedor (inicial) de cada financiamiento, con todas las órdenes que cubrió esa transferencia (migración 1063).
  const nombreFin = new Map(datos.fins.map((f) => [f.clave, f.nombre]));
  const pagosProv: PagoProveedorFila[] = prov.pagos.map((p) => ({
    id: p.id,
    codigo: p.codigo,
    fecha: p.fecha,
    monto: p.monto,
    nota: p.nota,
    comprobante: p.comprobanteNombre,
    lineas: p.lineas.map((l) => ({ clave: l.clave, nombre: nombreFin.get(l.clave) ?? "(financiamiento quitado)", monto: l.monto })),
  }));
  const provDe = new Map(pagosProv.flatMap((p) => p.lineas.map((l) => [l.clave, p] as const)));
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
    proveedor: provDe.get(f.clave) ?? null,
    pagos: f.pagos.map((p) => {
      const lote = p.pagoId ? pagoPorId.get(p.pagoId) : undefined;
      return {
        ...p,
        paisPagaNombre: nombrePais(p.paisPaga),
        lote: lote
          ? {
              id: lote.id,
              codigo: lote.codigo,
              fecha: lote.fecha,
              monto: lote.monto,
              nota: lote.nota,
              comprobante: lote.comprobanteNombre,
              otras: (ordenesDePago.get(lote.id) ?? []).filter((o) => o !== f.nombre),
            }
          : null,
      };
    }),
  }));

  const abiertos = datos.fins.filter((f) => f.estado !== "pagado");
  const porPagar = abiertos.filter((f) => f.estado !== "por_confirmar").reduce((a, f) => a + f.pendiente, 0);
  const porConfirmar = datos.fins.filter((f) => f.estado === "por_confirmar");
  const sinPagador = abiertos.filter((f) => !f.paisPaga && f.estado !== "por_confirmar");
  const vencidos = datos.fins.filter((f) => f.estado === "vencido");
  const cruces = datos.fins.reduce((a, f) => a + f.cruces, 0);
  const anio = hoy.slice(0, 4);
  const costoAnio = datos.fins.filter((f) => f.fecha.startsWith(anio)).reduce((a, f) => a + f.costo, 0);

  // Países que se pueden elegir: los de Configuración y los de las empresas del grupo.
  const codigos = new Set<string>([...ctx.nombres.keys(), ...ctx.partes.map((p) => p.pais).filter((p): p is string => !!p)]);
  const paises = [...codigos].filter((c) => /^[A-Z]{2}$/.test(c)).map((c) => ({ codigo: c, nombre: ctx.nombres.get(c) ?? c })).sort((a, b) => (a.codigo === "PA" ? -1 : b.codigo === "PA" ? 1 : a.nombre.localeCompare(b.nombre)));
  const financistas = ctx.financistas.map((f) => ({ id: f.id, nombre: f.nombre }));
  // Prefijo de la orden → país (los de Compras mandan sobre la lista fija): llena solo el país al escribir la orden.
  const prefijos: Record<string, string> = { ...PREFIJOS_FIJOS, ...Object.fromEntries(ctx.prefijos) };
  const puedeEscribir = !usuario.modulosSoloLectura.includes("tesoreria");

  return (
    <Pagina ancho="ancha" className="flex flex-col gap-6">
      <EncabezadoAF4 titulo="Financiamientos" />
      <FilaKpiAF4>
        <KpiAF4 titulo="Por pagar a financistas" destacado valor={dineroKpi(porPagar)} subtexto={`${abiertos.length - porConfirmar.length} financiamientos abiertos`} />
        <KpiAF4 titulo="Vencidos" tono={vencidos.length ? "destructive" : "neutral"} valor={dineroKpi(vencidos.reduce((a, f) => a + f.pendiente, 0))} subtexto={`${vencidos.length} pasaron su fecha de devolución`} />
        <KpiAF4 titulo="Por confirmar quién pagó" tono={porConfirmar.length ? "warning" : "neutral"} valor={dineroKpi(porConfirmar.reduce((a, f) => a + f.pendiente, 0))} subtexto={`${porConfirmar.length} ya devueltos según ClickUp · ${sinPagador.length} por pagar sin país que paga`} />
        <KpiAF4 titulo="Pagados por otro país" valor={dineroKpi(cruces)} subtexto="Quedan como cuenta entre países" />
        <KpiAF4 titulo={`Costo de financiamiento ${anio}`} valor={dineroKpi(costoAnio)} subtexto="Lo que cobran los financistas" />
      </FilaKpiAF4>
      <VistaFinanciamientos filas={filas} pagosProveedor={pagosProv} conPagoProveedor={!prov.sinMigracion} paises={paises} financistas={financistas} prefijos={prefijos} hoy={hoy} puedeEscribir={puedeEscribir} />
    </Pagina>
  );
}
