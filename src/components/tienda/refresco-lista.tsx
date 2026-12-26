"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo } from "react";
import { crearRefrescoDiferido, type RefrescoDiferido } from "@/lib/refresco-diferido";

/**
 * Lo que dan las ventanas que cambian pedidos delante de una lista (la ficha de un pedido, el editor de etiquetas de la lista): en vez de rehacer la lista después
 * de cada cambio, la anotan y la rehacen al cerrarse (26 dic 2026, velocidad: cada acción en un día de mucho trabajo volvía a armar la lista entera en el servidor).
 */
export const RefrescoListaContexto = createContext<RefrescoDiferido | null>(null);

/** El refresco diferido de esta ventana. Si la pantalla se va, se descarta (no tiene sentido rehacer la página a la que ya no se mira). */
export function useRefrescoDiferido(): RefrescoDiferido {
  const router = useRouter();
  const refresco = useMemo(() => crearRefrescoDiferido(() => router.refresh()), [router]);
  useEffect(() => () => refresco.cancelar(), [refresco]);
  return refresco;
}

/**
 * «Rehaz la lista»: dentro de la ficha o del editor de la lista, solo se anota y se hace al cerrar; fuera de ellas (la página completa de un pedido, Logística) se
 * rehace al instante, como siempre.
 */
export function useRefrescarLista(): () => void {
  const refresco = useContext(RefrescoListaContexto);
  const router = useRouter();
  return useCallback(() => (refresco ? refresco.marcar() : router.refresh()), [refresco, router]);
}
