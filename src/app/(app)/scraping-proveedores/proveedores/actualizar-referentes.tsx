"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Ventana } from "@/components/ui/ventana";
import type { ClaveLector } from "@/lib/dropi-actualizar/partes";
import type { Corrida, UltimaParte } from "../../publicaciones-dropi/actualizar/datos";
import { PanelActualizarDropi } from "../../publicaciones-dropi/actualizar/panel-actualizar";
import { nombrePais } from "../def-scraping";

type Pais = "pa" | "cr" | "mx";
/** El catálogo de Dropi de cada país (la «Competencia» de «Datos»): al guardarse pone al día a los proveedores referentes de ese país. */
const LECTOR: Record<Pais, ClaveLector[]> = { pa: ["competencia"], cr: ["competencia_cr"], mx: ["competencia_mx"] };

/**
 * «Actualizar ahora» (29 dic 2026, pedido de Hernán): lee el catálogo de Dropi del país con la extensión, en una ventana, con el mismo panel de «Datos», y
 * actualiza a todos los referentes a la vez. Reemplaza a «Buscar ahora», que solo dejaba una búsqueda pedida. Un botón por país si se siguen de varios.
 */
export function ActualizarReferentes({ paises, panel }: { paises: Pais[]; panel: { disponible: boolean; corridas: Corrida[]; ultima: Partial<Record<string, UltimaParte>> } }) {
  const router = useRouter();
  const [pais, setPais] = useState<Pais | null>(null);
  const [enMarcha, setEnMarcha] = useState(false);
  const cerrar = () => {
    if (enMarcha && !window.confirm("La actualización sigue en marcha: si cierras la ventana se corta (al volver a abrirla se retoma). ¿Cerrar igual?")) return;
    setPais(null);
    setEnMarcha(false);
    router.refresh();
  };
  return (
    <>
      {paises.map((p) => (
        <Button key={p} type="button" variant="secondary" onClick={() => setPais(p)}>
          {paises.length > 1 ? `Actualizar ${nombrePais(p)}` : "Actualizar ahora"}
        </Button>
      ))}
      <Ventana abierto={pais !== null} alCerrar={cerrar} titulo={pais ? `Actualizar proveedores de ${nombrePais(pais)}` : ""} ancho="lg">
        {pais && (
          <div className="flex flex-col gap-4 p-4">
            <p className="m-0 text-sm text-muted-foreground">
              Lee todo el catálogo de Dropi {nombrePais(pais)} con la cuenta de proveedor abierta en este Chrome y actualiza a todos los proveedores de la lista. Tarda unos minutos. Las órdenes y los
              dropshippers no vienen en esa lectura: se anotan en la ficha de cada uno.
            </p>
            <PanelActualizarDropi {...(panel as Parameters<typeof PanelActualizarDropi>[0])} paises={[pais]} iniciar={LECTOR[pais]} alCambiarEnMarcha={setEnMarcha} />
          </div>
        )}
      </Ventana>
    </>
  );
}
