import { contextoReporteria } from "@/lib/reporteria/contexto";
import { cargarMes, guiasCobradasDosVeces, sinCostos, ultimaPrefactura } from "@/lib/reporteria/datos";
import { MarcoReporteria } from "../marco";
import { EnviosReporteria } from "./envios";

export const metadata = { title: "Envíos" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Envíos: una fila por cada vez que el pedido salió, en el orden del pedido, con lo que costó.
export default async function EnviosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams);
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  const [prefactura, dosVeces] = ctx.tienda && ctx.conCostos ? await Promise.all([ultimaPrefactura(ctx.supabase), guiasCobradasDosVeces(ctx.supabase)]) : [null, []];
  return (
    <MarcoReporteria ctx={ctx} titulo="Envíos" ruta="/tienda-reporteria/envios" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      <EnviosReporteria key={`${ctx.tienda?.id}-${ctx.mes}`} pedidos={ctx.conCostos ? r.pedidos : sinCostos(r.pedidos)} permisos={ctx.permisos} conCostos={ctx.conCostos} prefactura={prefactura} dosVeces={dosVeces} />
    </MarcoReporteria>
  );
}
