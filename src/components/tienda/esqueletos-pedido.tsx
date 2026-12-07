import { Skeleton } from "@/components/ui/skeleton";

// Lo que se ve mientras llegan el chat y la ficha de un pedido (7 dic 2026, pedido de Jhokser: que no se sienta detenido). Tiene la forma de lo que
// va a salir, para que al llegar no salte.

const QUIETO = "motion-reduce:animate-none";

/** Las burbujas de la conversación: las del cliente a la izquierda y las de la tienda a la derecha. */
const BURBUJAS = [
  { mia: false, tamano: "h-10 w-40" },
  { mia: true, tamano: "h-16 w-52" },
  { mia: false, tamano: "h-10 w-28" },
  { mia: false, tamano: "h-14 w-48" },
  { mia: true, tamano: "h-10 w-36" },
];

export function EsqueletoMensajes() {
  return (
    <div role="status" className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-hidden bg-muted/30 p-3">
      <span className="sr-only">Cargando el chat…</span>
      {BURBUJAS.map((b, i) => (
        <Skeleton key={i} className={`shrink-0 rounded-2xl border border-border ${b.mia ? "self-end" : "self-start !bg-card"} ${b.tamano} ${QUIETO}`} />
      ))}
    </div>
  );
}

/** El lugar del cuadro de escribir. */
export function EsqueletoEscribir() {
  return (
    <div aria-hidden="true" className="flex items-center gap-1.5 border-t border-border p-2">
      <Skeleton className={`h-11 flex-1 !rounded-2xl ${QUIETO}`} />
      <Skeleton className={`h-10 w-10 shrink-0 !rounded-full ${QUIETO}`} />
    </div>
  );
}

export function EsqueletoChat() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div aria-hidden="true" className="flex flex-col gap-2 border-b border-border px-3 py-2.5">
        <Skeleton className={`h-4 w-40 ${QUIETO}`} />
        <Skeleton className={`h-6 w-28 ${QUIETO}`} />
      </div>
      <EsqueletoMensajes />
      <EsqueletoEscribir />
    </div>
  );
}

/** La columna de la ficha: pestañas, un par de bloques con sus datos y los botones de abajo. */
export function EsqueletoDatosPedido() {
  return (
    <div role="status" className="flex min-h-0 flex-col gap-4 overflow-hidden p-4">
      <span className="sr-only">Cargando el pedido…</span>
      <div className="flex gap-2">
        {["w-20", "w-24", "w-16", "w-20"].map((w, i) => (
          <Skeleton key={i} className={`h-7 ${w} ${QUIETO}`} />
        ))}
      </div>
      {[3, 4, 3].map((filas, i) => (
        <div key={i} className="flex flex-col gap-2.5 rounded-lg border border-border p-3">
          <Skeleton className={`h-4 w-32 ${QUIETO}`} />
          {Array.from({ length: filas }).map((_, j) => (
            <div key={j} className="flex gap-4">
              <Skeleton className={`h-3 w-24 ${QUIETO}`} />
              <Skeleton className={`h-3 flex-1 ${QUIETO}`} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
