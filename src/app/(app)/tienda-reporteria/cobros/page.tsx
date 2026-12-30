import { contextoReporteria } from "@/lib/reporteria/contexto";
import { autorizacionesPendientes, cargarMes, sinCambiosDeCosto, sinCostos } from "@/lib/reporteria/datos";
import { MarcoReporteria } from "../marco";
import { CobrosReporteria } from "./cobros";

export const metadata = { title: "Cobros y acreditación" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Cobros y acreditación: seguimiento del dinero de cada pedido. Es la única pestaña de quien solo concilia.
export default async function CobrosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams, "cobros");
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  const autorizaciones = ctx.tienda && ctx.permisos.autorizar ? await autorizacionesPendientes(ctx.supabase, ctx.tienda.id) : [];
  return (
    <MarcoReporteria ctx={ctx} titulo="Cobros y acreditación" ruta="/tienda-reporteria/cobros" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      <CobrosReporteria key={`${ctx.tienda?.id}-${ctx.mes}`} pedidos={ctx.conCostos ? r.pedidos : sinCostos(r.pedidos)} permisos={ctx.permisos} conCostos={ctx.conCostos} autorizaciones={ctx.conCostos ? autorizaciones : sinCambiosDeCosto(autorizaciones)} />
    </MarcoReporteria>
  );
}
