"use client";

import { createContext, useCallback, useContext } from "react";
import { useRefrescarLista } from "@/components/tienda/refresco-lista";

/**
 * Vuelve a pedir los datos del pedido que muestra la ficha (2 dic 2026). La ficha lateral de Pedidos guarda el pedido en su estado: `router.refresh()` no
 * lo vuelve a leer, así que «Actualizar este pedido» seguía mostrando «leído hace 7 h» después de leer. En la página completa del pedido no hay contexto
 * y basta `router.refresh()`.
 */
export const RecargarFichaContexto = createContext<(() => Promise<void>) | null>(null);
export const useRecargarFicha = () => useContext(RecargarFichaContexto);

/**
 * Después de cambiar algo del pedido: relee la ficha y, detrás, la lista (22 dic 2026). Sin releer la ficha, al quitar el «Preparado» el botón seguía igual
 * hasta recargar la página. La ficha va primero: rearmar la lista entera tarda más. La lista de atrás no se rehace en cada cambio (26 dic 2026): se anota y se rehace al
 * cerrar la ficha (`FichaPedido`); en la página completa del pedido, que no tiene ficha, sí al instante.
 */
export function useReleerPedido() {
  const recargar = useContext(RecargarFichaContexto);
  const refrescarLista = useRefrescarLista();
  return useCallback(async () => {
    if (recargar) await recargar();
    refrescarLista();
  }, [recargar, refrescarLista]);
}
