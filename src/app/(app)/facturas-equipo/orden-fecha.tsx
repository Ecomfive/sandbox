"use client";

// Facturas del equipo › el orden por fecha de las listas (más recientes primero por omisión), como en Retiros de bodega: la
// flecha junto a «Fecha» lo invierte y cada persona lo deja a su gusto en su navegador (Mis facturas y la Bandeja comparten
// la elección).

import { useSyncExternalStore } from "react";
import { anilloFoco } from "@/components/ui/field";
import { Tooltip } from "@/components/ui/tooltip";
import { FlechaArribaIcon } from "@/lib/nav-icons";

export type OrdenFecha = "desc" | "asc";

const CLAVE_ORDEN = "facturas-equipo-orden-fecha-v1";
const oyentes = new Set<() => void>();
/** Si el navegador no deja guardar, el orden elegido dura lo que la página siga abierta. */
let memoria: OrdenFecha | null = null;

const leerOrden = (): OrdenFecha => {
  try {
    return localStorage.getItem(CLAVE_ORDEN) === "asc" ? "asc" : "desc";
  } catch {
    return "desc";
  }
};

function cambiarOrden(o: OrdenFecha) {
  try {
    localStorage.setItem(CLAVE_ORDEN, o);
  } catch {
    memoria = o;
  }
  oyentes.forEach((f) => f());
}

const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
const ordenActual = (): OrdenFecha => memoria ?? leerOrden();

export function useOrdenFecha(): OrdenFecha {
  return useSyncExternalStore(suscribir, ordenActual, () => "desc");
}

/** Ordena por fecha (las que no tienen fecha, siempre al final); a igual fecha, por servicio. */
export function ordenarPorFecha<T extends { fecha: string | null; servicio: string | null }>(filas: T[], orden: OrdenFecha): T[] {
  const signo = orden === "asc" ? 1 : -1;
  return [...filas].sort((a, b) => {
    if (!a.fecha || !b.fecha) return a.fecha === b.fecha ? 0 : a.fecha ? -1 : 1;
    return signo * a.fecha.localeCompare(b.fecha) || (a.servicio ?? "").localeCompare(b.servicio ?? "");
  });
}

/** «Fecha» con su flecha: hacia abajo es de lo más reciente a lo más antiguo; al pulsarla se invierte. */
export function EncabezadoFecha() {
  const orden = useOrdenFecha();
  const reciente = orden === "desc";
  return (
    <Tooltip texto={reciente ? "Más recientes primero" : "Más antiguos primero"}>
      <button
        type="button"
        onClick={() => cambiarOrden(reciente ? "asc" : "desc")}
        aria-label={`Fecha: ${reciente ? "más recientes primero" : "más antiguos primero"}. Pulsa para invertir el orden`}
        className={`-mx-1 inline-flex min-h-8 items-center gap-1 rounded px-1 font-medium hover:bg-background ${anilloFoco}`}
      >
        Fecha
        <FlechaArribaIcon aria-hidden="true" className={`h-3.5 w-3.5 shrink-0 ${reciente ? "rotate-180" : ""}`} />
      </button>
    </Tooltip>
  );
}
