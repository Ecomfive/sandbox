"use client";

import { createContext, useContext, type ReactNode } from "react";
import { LISTAS_PRINCIPAL, type ListasEspacio } from "@/lib/espacios/listas";

/** Las tiendas y los repartidores del espacio que se está viendo (lo proveen los layouts de `(app)` y del repartidor). Sin proveedor, las listas de siempre. */
const EspacioContext = createContext<ListasEspacio>(LISTAS_PRINCIPAL);

export function ProveedorEspacio({ listas, children }: { listas: ListasEspacio; children: ReactNode }) {
  return <EspacioContext.Provider value={listas}>{children}</EspacioContext.Provider>;
}

export const useListasEspacio = (): ListasEspacio => useContext(EspacioContext);
