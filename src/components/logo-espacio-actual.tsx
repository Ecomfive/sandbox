"use client";

import type { ComponentProps } from "react";
import { useListasEspacio } from "@/components/espacio-contexto";
import { LogoEspacio } from "@/components/logo-espacio";

/** `LogoEspacio` dentro del sistema, donde el espacio ya viene del layout. Fuera de él (404, lo que se imprime) se pasa `principal` desde el servidor. */
export function LogoEspacioActual(props: Omit<ComponentProps<typeof LogoEspacio>, "principal">) {
  return <LogoEspacio principal={useListasEspacio().principal} {...props} />;
}
