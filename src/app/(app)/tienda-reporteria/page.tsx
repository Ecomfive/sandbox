import { contextoReporteria } from "@/lib/reporteria/contexto";
import { cargarMes, sinCostos } from "@/lib/reporteria/datos";
import { MarcoReporteria } from "./marco";
import { PedidosReporteria } from "./pedidos";

export const metadata = { title: "Reportería de pedidos" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Pedidos (22 dic 2026): los pedidos de una tienda por su punto del ciclo. Salen de Pedidos de tienda (Shopify), desde el 1 de diciembre de 2026.
export default async function ReporteriaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams);
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  return (
    <MarcoReporteria ctx={ctx} titulo="Reportería de pedidos" ruta="/tienda-reporteria" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      <PedidosReporteria key={`${ctx.tienda?.id}-${ctx.mes}`} pedidos={ctx.conCostos ? r.pedidos : sinCostos(r.pedidos)} permisos={ctx.permisos} conCostos={ctx.conCostos} />
    </MarcoReporteria>
  );
}
