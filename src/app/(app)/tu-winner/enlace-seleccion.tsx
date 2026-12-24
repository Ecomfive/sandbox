"use client";

import { useTransition } from "react";
import { setPaisActual } from "@/lib/pais-actions";
import { NOMBRE_PAIS } from "./formato";
import type { PaisTuWinner } from "@/lib/tuwinner/tuwinner";

/**
 * «En Selección · TW-0001 · Guatemala»: abre Selección en el país donde quedó (24 dic 2026, Hernán: mandó cuatro ganadores de Guatemala y
 * no los veía, porque Selección muestra solo el país de la barra de arriba).
 */
export function EnlaceSeleccion({ codigo, pais }: { codigo: string; pais: PaisTuWinner }) {
  const [abriendo, empezar] = useTransition();
  return (
    <button
      type="button"
      className="et canal"
      style={{ cursor: "pointer", border: 0, font: "inherit", fontSize: 11.5, fontWeight: 600 }}
      title={`Abrir Selección de productos en ${NOMBRE_PAIS[pais]}`}
      disabled={abriendo}
      onClick={() =>
        empezar(async () => {
          await setPaisActual(pais, false);
          window.location.assign("/seleccion-productos");
        })
      }
    >
      {abriendo ? "Abriendo…" : `En Selección · ${codigo} · ${NOMBRE_PAIS[pais]} →`}
    </button>
  );
}
