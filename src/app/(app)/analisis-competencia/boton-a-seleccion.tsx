"use client";

import { useState } from "react";
import { anilloFoco } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { enviarCompetenciaASeleccion } from "./actions";

/** «A Selección» (15 dic 2026): manda a Selección un producto de la competencia que no tenemos; si ya lo tenemos, dice dónde está. */
export function BotonASeleccion({ productoId }: { productoId: string }) {
  const { mostrarToast } = useToast();
  const [estado, setEstado] = useState<"listo" | "enviando" | { codigo: string } | { tenemos: string }>("listo");
  if (typeof estado === "object" && "codigo" in estado) return <span className="text-xs font-semibold text-privado">En Selección · {estado.codigo}</span>;
  if (typeof estado === "object") return <span className="text-xs text-muted-foreground">{estado.tenemos}</span>;
  return (
    <button
      type="button"
      disabled={estado === "enviando"}
      onClick={async () => {
        setEstado("enviando");
        const r = await enviarCompetenciaASeleccion(productoId).catch(() => ({ error: "No se pudo. Inténtalo de nuevo." }));
        if ("codigo" in r) {
          setEstado({ codigo: r.codigo });
          mostrarToast(`${r.codigo} quedó en Selección de productos.`);
        } else if (/^Ya |es nuestro/.test(r.error)) setEstado({ tenemos: r.error });
        else {
          setEstado("listo");
          mostrarToast(r.error, "destructive");
        }
      }}
      className={`min-h-8 rounded-md border border-privado/40 px-2 text-xs font-semibold text-privado hover:bg-privado/10 disabled:opacity-60 ${anilloFoco}`}
    >
      {estado === "enviando" ? "Revisando…" : "A Selección"}
    </button>
  );
}
