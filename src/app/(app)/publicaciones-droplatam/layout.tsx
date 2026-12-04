import type { ReactNode } from "react";
import { SelectorGestionIds } from "@/components/plataformas/selector-gestion-ids";

/** Arriba de cada pestaña de Gestión de IDs Droplatam: el selector con los logos para pasar a Dropi o Droplatam (solo en México). */
export default function LayoutDroplatam({ children }: { children: ReactNode }) {
  return <SelectorGestionIds actual="droplatam">{children}</SelectorGestionIds>;
}
