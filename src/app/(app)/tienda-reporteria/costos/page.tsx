import { contextoReporteria } from "@/lib/reporteria/contexto";
import { cargarMes } from "@/lib/reporteria/datos";
import { costosDelMes } from "@/lib/reporteria/resumen";
import { MarcoReporteria } from "../marco";
import { CostosReporteria } from "./costos";

export const metadata = { title: "Costos del mes" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Costos del mes: el costo de lo entregado, con la última compra de Costos de producto antes del pedido.
export default async function CostosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams);
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  return (
    <MarcoReporteria ctx={ctx} titulo="Costos del mes" ruta="/tienda-reporteria/costos" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      {!ctx.conCostos ? (
        <p className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">Los costos los ve quien tiene todas las tiendas.</p>
      ) : (
        <CostosReporteria key={`${ctx.tienda?.id}-${ctx.mes}`} productos={costosDelMes(r.pedidos)} pedidos={r.pedidos} permisos={ctx.permisos} />
      )}
    </MarcoReporteria>
  );
}
