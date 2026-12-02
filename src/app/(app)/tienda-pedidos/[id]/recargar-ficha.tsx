"use client";

import { createContext, useContext } from "react";

/**
 * Vuelve a pedir los datos del pedido que muestra la ficha (2 dic 2026). La ficha lateral de Pedidos guarda el pedido en su estado: `router.refresh()` no
 * lo vuelve a leer, así que «Actualizar este pedido» seguía mostrando «leído hace 7 h» después de leer. En la página completa del pedido no hay contexto
 * y basta `router.refresh()`.
 */
export const RecargarFichaContexto = createContext<(() => Promise<void>) | null>(null);
export const useRecargarFicha = () => useContext(RecargarFichaContexto);
