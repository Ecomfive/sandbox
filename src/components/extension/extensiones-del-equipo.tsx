import { anilloFoco } from "@/components/ui/field";
import { EXTENSIONES_DEL_EQUIPO } from "@/lib/extension/extensiones-equipo";

/**
 * Las dos extensiones de Chrome del equipo, con para qué sirve cada una y su descarga (2 ene 2027, pedido de Jhokser: las asesoras no sabían que eran dos ni dónde bajarlas). Va plegada
 * arriba de Pedidos de tienda, Confirmación y Logística, que es donde trabajan; la franja roja de «Ecomfive · Uso» sigue saliendo a quien la tiene que instalar. Es de servidor: no lleva JavaScript.
 */
export function ExtensionesDelEquipo() {
  return (
    <details className="max-w-5xl rounded-lg border border-border bg-card p-3 text-xs">
      <summary className={`cursor-pointer rounded font-semibold text-primario ${anilloFoco}`}>Extensiones de Chrome del equipo: para qué sirve cada una y dónde descargarlas</summary>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {EXTENSIONES_DEL_EQUIPO.map((e) => (
          <section key={e.id} aria-label={e.nombre} className="flex flex-col gap-2 rounded-md border border-border p-3">
            <h3 className="m-0 text-sm font-semibold">
              {e.nombre} <span className="font-normal text-muted-foreground">· versión {e.version}</span>
            </h3>
            {e.obligatoria && (
              <p className="m-0 flex items-center gap-2 font-semibold">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-destructive" />
                Obligatoria para todas las asesoras
              </p>
            )}
            <p className="m-0">
              <b>Para qué sirve: </b>
              {e.queHace}
            </p>
            <p className="m-0">
              <b>Quién la necesita: </b>
              {e.quienes}
            </p>
            <a
              href={e.ruta}
              download
              className={`inline-flex min-h-8 w-fit items-center rounded-md bg-foreground px-3 font-semibold text-background hover:opacity-90 ${anilloFoco}`}
            >
              Descargar {e.nombre}
            </a>
            <details>
              <summary className={`cursor-pointer rounded font-semibold ${anilloFoco}`}>Cómo instalarla (una sola vez por Chrome)</summary>
              <ol className="m-0 mt-1 flex flex-col gap-1 pl-5">
                {e.pasos.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ol>
            </details>
          </section>
        ))}
      </div>
    </details>
  );
}
