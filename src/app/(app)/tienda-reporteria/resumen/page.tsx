import { contextoReporteria } from "@/lib/reporteria/contexto";
import { cargarMes } from "@/lib/reporteria/datos";
import { facturacion, motivos, porCourier, rentabilidad } from "@/lib/reporteria/resumen";
import { marcaDeCierre, mesesHasta } from "@/lib/reporteria/periodo";
import { MarcoReporteria } from "../marco";
import { CerrarMes } from "./cerrar-mes";
import { ResumenMes } from "./resumen-mes";

export const metadata = { title: "Resumen y cierre" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Resumen y cierre: el cierre del mes, el reparto por courier, la rentabilidad, los motivos y la facturación.
export default async function ResumenPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams);
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  // El cierre toma también lo que quedó pendiente de los meses anteriores.
  const anteriores = ctx.tienda && !ctx.importado ? await Promise.all(mesesHasta(ctx.mes).filter((m) => m !== ctx.mes).map((m) => cargarMes(ctx.supabase, ctx.tienda!, m, ctx.hoy))) : [];
  const candidatos = [...anteriores.flatMap((x) => x.pedidos), ...r.pedidos].filter((p) => !p.cierreMes);
  const listos = candidatos.filter((p) => p.ciclo.grupo === "cerrado" && !p.observacionesAbiertas).length;
  return (
    <MarcoReporteria ctx={ctx} titulo="Resumen y cierre" ruta="/tienda-reporteria/resumen" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      <ResumenMes
        key={`${ctx.tienda?.id}-${ctx.mes}`}
        marca={marcaDeCierre(ctx.mes)}
        listos={listos}
        pendientes={candidatos.length - listos}
        enCierre={r.pedidos.filter((p) => p.cierreMes).length}
        cerrar={ctx.permisos.editar && ctx.tienda && !r.faltaMigracion ? <CerrarMes tienda={ctx.tienda} mes={ctx.mes} marca={marcaDeCierre(ctx.mes)} listos={listos} /> : null}
        courier={porCourier(r.pedidos)}
        rentabilidad={ctx.conCostos ? rentabilidad(r.pedidos) : null}
        motivos={motivos(r.pedidos)}
        facturacion={facturacion(r.pedidos)}
        pedidos={r.pedidos}
        permisos={ctx.permisos}
      />
    </MarcoReporteria>
  );
}
