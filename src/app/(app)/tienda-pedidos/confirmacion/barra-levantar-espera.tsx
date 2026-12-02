"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { Tooltip } from "@/components/ui/tooltip";
import { CerrarIcon } from "@/lib/nav-icons";
import { zonaAtc } from "@/lib/tienda/gestion-atc";
import type { PedidoFila } from "@/lib/tienda/datos";
import { levantarEsperaVarios } from "../gestion-actions";

/** De a cuántos se manda a levantar: cada pedido son 3 o 4 llamadas a Shopify y la pantalla va mostrando el avance. */
const DE_A = 5;

export type ResultadoLevantar = { id: string; numero: string; ok: boolean; texto: string };
/** Lo que pasó en la última vez que se levantó la espera de varios (se muestra aparte: al salir de la lista, la barra desaparece). */
export type InformeLevantar = { resultados: ResultadoLevantar[]; error: string | null };

/**
 * La barra de los pedidos marcados en Confirmación (2 dic 2026, pedido de Jhokser): «Levantar la espera» de varios a la vez. Es el visto bueno de la asesora a la
 * etiqueta de zona que puso la IA: despacho no prepara un pedido «En espera» hasta que se levanta. Solo manda los que ya tienen etiqueta de zona (los demás
 * se confirman uno por uno, eligiendo la zona) y dice qué pasó con cada uno; los que fallan no frenan a los otros.
 */
export function BarraLevantarEspera({ filas, alQuitar, alTerminar }: { filas: PedidoFila[]; alQuitar: () => void; alTerminar: (informe: InformeLevantar) => void }) {
  const router = useRouter();
  const [avance, setAvance] = useState<{ hechos: number; total: number } | null>(null);
  const ocupado = useRef(false);

  const conZona = filas.filter((p) => !!zonaAtc(p.etiquetas ?? []));
  const sinZona = filas.length - conZona.length;
  const cantidad = `${filas.length} ${filas.length === 1 ? "seleccionado" : "seleccionados"}`;

  async function levantar() {
    if (ocupado.current || !conZona.length) return;
    ocupado.current = true;
    let error: string | null = null;
    const ids = conZona.map((p) => p.id);
    const todos: ResultadoLevantar[] = [];
    setAvance({ hechos: 0, total: ids.length });
    try {
      for (let i = 0; i < ids.length; i += DE_A) {
        const trozo = ids.slice(i, i + DE_A);
        const r = await levantarEsperaVarios(trozo).catch(() => ({ error: "No se pudo comunicar con el servidor." }));
        if ("error" in r) {
          error = r.error;
          break;
        }
        todos.push(...r.resultados);
        setAvance({ hechos: Math.min(i + DE_A, ids.length), total: ids.length });
      }
    } finally {
      ocupado.current = false;
      setAvance(null);
      alTerminar({ resultados: todos, error });
      // Los que se levantaron salen de «por confirmar»: se vuelve a leer la lista.
      if (todos.some((x) => x.ok)) router.refresh();
    }
  }

  return (
    <div
      role="region"
      aria-label="Pedidos seleccionados"
      className="sticky bottom-4 z-30 mx-auto my-3 flex w-fit max-w-[calc(100%-1.5rem)] flex-col gap-2 rounded-xl border border-border-control bg-card px-3 py-2 text-sm shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p role="status" className="m-0 font-medium tabular-nums">
          {cantidad}
        </p>
        <Tooltip texto="Revisaste que la etiqueta de zona es correcta: despacho ya puede imprimir el ticket y prepararlo">
          <button
            type="button"
            onClick={() => void levantar()}
            disabled={!!avance || !conZona.length}
            aria-busy={!!avance}
            className={`inline-flex min-h-8 cursor-pointer items-center rounded-md bg-foreground px-3 text-xs font-semibold text-background disabled:cursor-default disabled:opacity-50 ${anilloFoco}`}
          >
            {avance ? `Levantando… ${avance.hechos} de ${avance.total}` : `Levantar la espera${conZona.length ? ` (${conZona.length})` : ""}`}
          </button>
        </Tooltip>
        <Tooltip texto="Quitar selección">
          <button type="button" onClick={alQuitar} disabled={!!avance} aria-label="Quitar la selección" className={`flex min-h-8 min-w-8 items-center justify-center !rounded-md text-muted-foreground hover:bg-muted disabled:opacity-50 ${anilloFoco}`}>
            <CerrarIcon className="h-4 w-4" />
          </button>
        </Tooltip>
      </div>
      {sinZona > 0 && (
        <p className="m-0 text-xs text-muted-foreground">
          {sinZona} {sinZona === 1 ? "no tiene" : "no tienen"} etiqueta de zona y no se {sinZona === 1 ? "levanta" : "levantan"}: confírmalos uno por uno y elige la zona.
        </p>
      )}
    </div>
  );
}

/** El resultado de levantar la espera de varios: cuántos quedaron y, de los que no, por qué. Se cierra con la X. */
export function ResumenLevantar({ informe, alCerrar }: { informe: InformeLevantar; alCerrar: () => void }) {
  const buenos = informe.resultados.filter((r) => r.ok).length;
  const malos = informe.resultados.filter((r) => !r.ok);
  return (
    <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm">
      <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${malos.length || informe.error ? "bg-warning" : "bg-success"}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="m-0 font-medium">
          {buenos ? `${buenos} ${buenos === 1 ? "pedido con la espera levantada" : "pedidos con la espera levantada"}` : "No se levantó ninguna espera"}
          {malos.length ? ` · ${malos.length} no ${malos.length === 1 ? "se pudo" : "se pudieron"}` : ""}
        </p>
        {informe.error && <p className="m-0 text-xs text-destructive">{informe.error}</p>}
        {malos.length > 0 && (
          <ul className="m-0 list-none p-0 text-xs text-destructive">
            {malos.map((m) => (
              <li key={m.id}>
                <b>{m.numero || "Pedido"}</b>: {m.texto}
              </li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" onClick={alCerrar} aria-label="Cerrar el resultado" className={`flex min-h-8 min-w-8 items-center justify-center !rounded-md text-muted-foreground hover:bg-muted ${anilloFoco}`}>
        <CerrarIcon className="h-4 w-4" />
      </button>
    </div>
  );
}
