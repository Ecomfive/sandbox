import { contextoReporteria } from "@/lib/reporteria/contexto";
import { cargarMes, sinCambiosDeCosto, sinCostos } from "@/lib/reporteria/datos";
import { autorizacionesPendientes, cambiosAMano, lecturasYCargas, observacionesAbiertas } from "@/lib/reporteria/datos";
import { numerosFaltantes } from "@/lib/reporteria/resumen";
import { MarcoReporteria } from "../marco";
import { ControlReporteria } from "./control";

export const metadata = { title: "Cargas y control" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Reportería › Cargas y control: los archivos de Servientrega, las observaciones abiertas, las lecturas y los cambios a mano.
export default async function ControlPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await contextoReporteria(await searchParams);
  const r = ctx.tienda && !ctx.importado ? await cargarMes(ctx.supabase, ctx.tienda, ctx.mes, ctx.hoy) : { pedidos: [], faltaMigracion: false, incompleto: false };
  const t = ctx.tienda;
  const [observaciones, autorizaciones, cambios, fuentes] = t
    ? await Promise.all([observacionesAbiertas(ctx.supabase, [t.id]), autorizacionesPendientes(ctx.supabase, t.id), cambiosAMano(ctx.supabase, { unidadId: t.id }), lecturasYCargas(ctx.supabase, t)])
    : [[], [], [], { lecturas: [], cargas: [] }];
  return (
    <MarcoReporteria ctx={ctx} titulo="Cargas y control" ruta="/tienda-reporteria/control" faltaMigracion={r.faltaMigracion} incompleto={r.incompleto}>
      <ControlReporteria
        key={`${ctx.tienda?.id}-${ctx.mes}`}
        observaciones={observaciones}
        autorizaciones={ctx.conCostos ? autorizaciones : sinCambiosDeCosto(autorizaciones)}
        cambios={ctx.conCostos ? cambios : sinCambiosDeCosto(cambios)}
        lecturas={fuentes.lecturas}
        cargas={fuentes.cargas}
        ahora={new Date().toISOString()}
        faltantes={numerosFaltantes(r.pedidos.map((p) => p.numero))}
        pedidos={ctx.conCostos ? r.pedidos : sinCostos(r.pedidos)}
        permisos={ctx.permisos}
        conCostos={ctx.conCostos}
        puedeSubir={ctx.permisos.editar && ctx.conCostos && !r.faltaMigracion}
      />
    </MarcoReporteria>
  );
}
