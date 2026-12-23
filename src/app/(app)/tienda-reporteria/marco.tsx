import Link from "next/link";
import type { ReactNode } from "react";
import { EncabezadoPagina } from "@/components/ui/encabezado-pagina";
import { Pagina } from "@/components/ui/pagina";
import { anilloFoco } from "@/components/ui/field";
import type { ContextoRep } from "@/lib/reporteria/contexto";
import { SIN_MIGRACION } from "@/lib/reporteria/datos";
import { nombreMes } from "@/lib/reporteria/periodo";
import { ElegirMes } from "./elegir-mes";

/** Lo que llevan todas las páginas de la Reportería: la tienda (siempre una), el mes y los avisos. */
export function MarcoReporteria({ ctx, titulo, ruta, faltaMigracion = false, incompleto = false, children }: { ctx: ContextoRep; titulo: string; ruta: string; faltaMigracion?: boolean; incompleto?: boolean; children: ReactNode }) {
  return (
    <Pagina ancho="ancha" className="flex flex-col gap-5">
      <EncabezadoPagina titulo={titulo} oculto />
      {!ctx.tienda ? (
        <p className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-muted-foreground">No tienes ninguna de las tiendas de la Reportería (Nuvo, Oferfy y Kenku).</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Tienda" className="flex flex-wrap gap-2">
              {ctx.tiendas.map((t) => {
                const activa = t.id === ctx.tienda?.id;
                return (
                  <Link
                    key={t.id}
                    href={`${ruta}?tienda=${t.id}&mes=${ctx.mes}`}
                    aria-current={activa ? "true" : undefined}
                    className={`inline-flex min-h-10 items-center rounded-md border px-4 text-sm font-medium ${activa ? "border-foreground bg-foreground text-background" : "border-border-control bg-card hover:bg-muted"} ${anilloFoco}`}
                  >
                    {t.nombre}
                  </Link>
                );
              })}
            </nav>
            <ElegirMes ruta={ruta} tienda={ctx.tienda.id} mes={ctx.mes} meses={ctx.meses.map((m) => ({ mes: m, nombre: nombreMes(m) }))} />
          </div>
          {faltaMigracion && (
            <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
              {SIN_MIGRACION}
            </p>
          )}
          {incompleto && (
            <p role="alert" className="m-0 rounded-lg border border-border bg-card px-4 py-3 text-sm text-destructive">
              Una parte no se pudo leer: puede faltar información de algunos pedidos. Vuelve a cargar la página.
            </p>
          )}
          {ctx.importado ? (
            <p className="m-0 flex items-start gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
              <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-warning" />
              {nombreMes(ctx.mes)} se cierra aparte: está pendiente de importar el Excel de administración.
            </p>
          ) : (
            children
          )}
        </>
      )}
    </Pagina>
  );
}
