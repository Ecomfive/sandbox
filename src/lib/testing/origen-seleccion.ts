// Un solo panel (24 dic 2026, Hernán): todo lo que se elige en una fuente (Tu Winner, competencia, scraping, sugerencias) cae en la misma
// Selección y se trabaja para Panamá, aunque el producto venga de Guatemala. El país de la fila es donde se va a testear (lo heredan la
// oferta, la landing y el test); de qué país y proveedor vino se saca de su fuente y se muestra aparte. Lógica pura, con prueba.

import { DESTINO_TEST } from "@/lib/productos-test/crear-meta";

/** El país donde se testea todo lo elegido: el mismo donde se crean las campañas de test. */
export const PAIS_DEL_PANEL: string = DESTINO_TEST.pais;

/** Los países de donde puede venir un producto: también los que no operamos (Guatemala, Colombia, Ecuador…), que no están en el menú. */
const NOMBRES: Record<string, string> = {
  PA: "Panamá", CR: "Costa Rica", MX: "México", GT: "Guatemala", CO: "Colombia", EC: "Ecuador", HN: "Honduras", VE: "Venezuela",
  NI: "Nicaragua", SV: "El Salvador", PE: "Perú", CL: "Chile", PY: "Paraguay", AR: "Argentina", BO: "Bolivia", UY: "Uruguay",
  DO: "República Dominicana", ES: "España", US: "Estados Unidos",
};
export const nombreDePais = (codigo: string | null): string | null => (codigo ? (NOMBRES[codigo] ?? codigo) : null);

export interface OrigenSeleccion {
  /** El código del país de donde vino («GT»), o null si se creó a mano. */
  pais: string | null;
  proveedor: string | null;
}

export interface FilaConOrigen {
  id: string;
  fuente: string;
  notas: string | null;
  tuwinner_clave: string | null;
  competencia_clave: string | null;
  scraping_producto_id: string | null;
  sugerencia_id: string | null;
}

const limpio = (v: string | null | undefined): string | null => {
  const t = (v ?? "").trim();
  return t && t !== "—" ? t : null;
};

/** Lo que dice la propia fila, sin ir a la fuente: la clave de Tu Winner trae el país, y las notas con las que llegó, el proveedor. Sirve si el producto ya no está en su fuente. */
export function origenDeLaFila(f: FilaConOrigen): OrigenSeleccion {
  const notas = f.notas ?? "";
  const deTuWinner = /^([A-Z]{2})\|/.exec(f.tuwinner_clave ?? "")?.[1] ?? null;
  const deCompetencia = f.fuente === "competencia" ? (/^Competencia en \S+ ([A-Z]{2}):/.exec(notas)?.[1] ?? null) : null;
  return { pais: deTuWinner ?? deCompetencia, proveedor: limpio(/(?:^|· |: )proveedor (.+?)(?= · |$)/im.exec(notas)?.[1]) };
}

/** Lo de la fuente manda; lo que no traiga, lo de la fila. */
export function unirOrigen(deFuente: Partial<OrigenSeleccion> | undefined, deFila: OrigenSeleccion): OrigenSeleccion {
  return { pais: limpio(deFuente?.pais)?.toUpperCase() ?? deFila.pais, proveedor: limpio(deFuente?.proveedor) ?? deFila.proveedor };
}

/** El país con que se guarda una fila de Selección: el del panel si la persona lo ve; si no, el de origen, y solo si también es suyo (null = no se guarda). */
export const dondeSeGuarda = (panelId: string | null, origenId: string | null, veOrigen: boolean): string | null => panelId ?? (origenId && veOrigen ? origenId : null);
