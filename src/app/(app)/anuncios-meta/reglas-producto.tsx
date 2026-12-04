"use client";

import { createContext, useContext, type ReactNode } from "react";
import { claveDeProducto } from "@/lib/meta-ads/nombre";

/** Las reglas de producto que no cumple cada producto, para avisarlo en cualquier pantalla que hable de él (3 dic 2026). */
const Reglas = createContext<Readonly<Record<string, string[] | undefined>>>({});

export function ProveedorReglas({ porProducto, children }: { porProducto: Readonly<Record<string, string[] | undefined>>; children: ReactNode }) {
  return <Reglas.Provider value={porProducto}>{children}</Reglas.Provider>;
}

/** Las reglas que no cumple ese producto (por su nombre o su llave); vacío si las cumple o no se sabe. */
export function useReglasDe(producto: string | null): string[] {
  const reglas = useContext(Reglas);
  return producto ? (reglas[claveDeProducto(producto)] ?? []) : [];
}
