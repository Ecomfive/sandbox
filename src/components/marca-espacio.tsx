"use client";

import { useLayoutEffect } from "react";
import type { Marca } from "@/lib/espacios/marca";

/**
 * El color del espacio en `<html>`. El layout raíz ya lo manda en el primer pintado, pero no se vuelve a pintar al entrar desde el ingreso ni al salir
 * (navegación sin recarga): aquí se pone y se quita con el sistema a la vista.
 */
export function MarcaEspacio({ marca }: { marca: Marca | undefined }) {
  useLayoutEffect(() => {
    const raiz = document.documentElement;
    if (marca) raiz.dataset.marca = marca;
    else delete raiz.dataset.marca;
    return () => {
      delete raiz.dataset.marca;
    };
  }, [marca]);
  return null;
}
