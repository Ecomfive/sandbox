import { contextoReporteria } from "@/lib/reporteria/contexto";
import { cargarMes } from "@/lib/reporteria/datos";
import { MarcoReporteria } from "../marco";
import { EnviosReporteria } from "./envios";

export const metadata = { title: "Envíos" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Envíos: una fila por cada vez que el pedido salió, en el orden del pedido, con lo que costó.
export default async function EnviosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams);
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  return (
    <MarcoReporteria ctx={ctx} titulo="Envíos" ruta="/tienda-reporteria/envios" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      <EnviosReporteria key={`${ctx.tienda?.id}-${ctx.mes}`} pedidos={r.pedidos} permisos={ctx.permisos} conCostos={ctx.conCostos} />
    </MarcoReporteria>
  );
}
