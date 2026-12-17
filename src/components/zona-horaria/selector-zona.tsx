"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Segmentado } from "@/components/panel/piezas-panel";
import { useToast } from "@/components/ui/toast";
import { esZona, NOMBRE_ZONA, type ZonaHorarios } from "@/lib/jornada/zona";
import { cambiarZonaHorarios } from "@/lib/zona-horaria-actions";

/**
 * El interruptor «Hora de Venezuela / Hora de Panamá» de Rendimiento y de Jornada de asesores: cambia todas las horas de la pantalla (entradas, salidas, ratos, horarios) sin tocar lo
 * guardado. Se recuerda por persona.
 */
export function SelectorZona({ zona }: { zona: ZonaHorarios }) {
  const router = useRouter();
  const { mostrarToast } = useToast();
  const [pendiente, empezar] = useTransition();
  const [elegida, setElegida] = useState<ZonaHorarios>(zona);
  // La zona que viene del servidor manda cuando cambia (p. ej. al volver a cargar la página).
  const [vista, setVista] = useState(zona);
  if (vista !== zona) {
    setVista(zona);
    setElegida(zona);
  }

  return (
    <div className="flex items-center gap-2" aria-busy={pendiente}>
      <Segmentado<ZonaHorarios>
        etiqueta="Hora en que se ven las horas"
        opciones={(["America/Caracas", "America/Panama"] as const).map((z) => ({ valor: z, etiqueta: `Hora de ${NOMBRE_ZONA[z]}` }))}
        valor={elegida}
        alCambiar={(z) => {
          if (!esZona(z) || z === elegida) return;
          setElegida(z);
          empezar(async () => {
            const r = await cambiarZonaHorarios(z);
            if ("error" in r) {
              setElegida(zona);
              mostrarToast(r.error, "destructive");
              return;
            }
            router.refresh();
          });
        }}
      />
    </div>
  );
}
