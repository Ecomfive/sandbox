import { Suspense } from "react";
import { contextoReporteria, type ContextoRep } from "@/lib/reporteria/contexto";
import { cargarMes, sinCostos } from "@/lib/reporteria/datos";
import type { PedidoRep } from "@/lib/reporteria/tipos";
import { facturacion, filaDeTienda, motivos, porCourier, rentabilidad, totalTiendas } from "@/lib/reporteria/resumen";
import { marcaDeCierre, mesesHasta } from "@/lib/reporteria/periodo";
import { MarcoReporteria } from "../marco";
import { CerrarMes } from "./cerrar-mes";
import { PorTienda } from "./por-tienda";
import { ResumenMes } from "./resumen-mes";

export const metadata = { title: "Resumen y cierre" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Las otras dos tiendas se leen aparte, para no frenar el cierre de la elegida. */
async function TiendasDelMes({ ctx, elegida, incompleto }: { ctx: ContextoRep; elegida: PedidoRep[]; incompleto: boolean }) {
  const leidas = await Promise.all(ctx.tiendas.map(async (t) => (t.id === ctx.tienda?.id ? { t, pedidos: elegida, incompleto } : { t, ...(await cargarMes(ctx.supabase, t, ctx.mes, ctx.hoy)) })));
  const filas = leidas.map((x) => filaDeTienda(x.t.nombre, x.pedidos, ctx.conCostos));
  return <PorTienda filas={filas.length > 1 ? [...filas, totalTiendas(filas)] : filas} conCostos={ctx.conCostos} incompleto={leidas.some((x) => x.incompleto)} />;
}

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
        ciclos={{
          cerrado: candidatos.filter((p) => p.ciclo.grupo === "cerrado").length,
          falta: candidatos.filter((p) => p.ciclo.grupo === "falta").length,
          enCamino: candidatos.filter((p) => p.ciclo.grupo === "en_camino").length,
          revisar: candidatos.filter((p) => p.ciclo.grupo === "revisar").length,
        }}
        porTienda={
          <Suspense fallback={<p role="status" className="m-0 rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">Leyendo las tres tiendas…</p>}>
            <TiendasDelMes ctx={ctx} elegida={r.pedidos} incompleto={r.incompleto} />
          </Suspense>
        }
        enCierre={r.pedidos.filter((p) => p.cierreMes).length}
        cerrar={ctx.permisos.editar && ctx.tienda && !r.faltaMigracion ? <CerrarMes tienda={ctx.tienda} mes={ctx.mes} marca={marcaDeCierre(ctx.mes)} listos={listos} /> : null}
        courier={porCourier(r.pedidos)}
        rentabilidad={ctx.conCostos ? rentabilidad(r.pedidos) : null}
        motivos={motivos(r.pedidos)}
        facturacion={facturacion(r.pedidos)}
        pedidos={ctx.conCostos ? r.pedidos : sinCostos(r.pedidos)}
        permisos={ctx.permisos}
      />
    </MarcoReporteria>
  );
}
