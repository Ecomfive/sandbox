// Cómo se dibuja el organigrama (21 dic 2026, pedido de Alcides: «más visual, más moderno, más intuitivo»). Lógica pura, con prueba.

import type { Nodo, PuestoBase } from "./organigrama";
import { AREAS_PUESTO, PAISES_PUESTO } from "./puesto";

/** El color de cada área: el fondo suave y el texto de su chip y de las iniciales (los tokens de las tarjetas del tablero). */
export const COLOR_AREA: Record<string, string> = {
  Dirección: "bg-muted text-foreground",
  "Administración y Finanzas": "bg-success-soft text-success",
  Operaciones: "bg-warning-soft text-warning",
  Logística: "bg-warning-soft text-warning",
  Ventas: "bg-azul-soft text-azul",
  Marketing: "bg-destructive-soft text-destructive",
  Tecnología: "bg-primario-suave text-primario",
};
export const colorArea = (area: string): string => COLOR_AREA[area] ?? "bg-muted text-foreground";

/** Los puestos que dependen de una raíz, en una columna por área, en el orden de `AREAS_PUESTO` (un área sin puestos no sale). */
export function columnasPorArea<P extends PuestoBase>(hijos: Nodo<P>[]): { area: string; nodos: Nodo<P>[] }[] {
  const orden = [...AREAS_PUESTO, ...new Set(hijos.map((h) => h.puesto.area).filter((a) => !(AREAS_PUESTO as readonly string[]).includes(a)))];
  return orden.map((area) => ({ area, nodos: hijos.filter((h) => h.puesto.area === area) })).filter((c) => c.nodos.length > 0);
}

/** Cuántos puestos hay en una rama, contando el de arriba. */
export const puestosEnRama = <P extends PuestoBase>(n: Nodo<P>): number => 1 + n.hijos.reduce((t, h) => t + puestosEnRama(h), 0);

const normalizar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Si el puesto o alguien que lo ocupa coincide con lo buscado (sin tildes ni mayúsculas). Vacío no coincide. */
export function coincide(p: { nombre: string; area: string; ocupantes: { nombre: string | null; email: string }[] }, busqueda: string): boolean {
  const q = normalizar(busqueda.trim());
  if (!q) return false;
  return normalizar([p.nombre, p.area, ...p.ocupantes.map((o) => `${o.nombre ?? ""} ${o.email}`)].join(" ")).includes(q);
}

/**
 * Lo que cuelga de la raíz, en dos bloques (21 dic 2026): el equipo central (puestos sin país, en columnas por área) y los países (una columna
 * por país con sus puestos locales, en el orden de `PAISES_PUESTO`). Un puesto local que cuelga de uno central se queda con su jefe.
 */
export function bloquesDeRaiz<P extends PuestoBase & { pais: string | null }>(hijos: Nodo<P>[]): { central: Nodo<P>[]; paises: { codigo: string; nombre: string; nodos: Nodo<P>[] }[] } {
  const central = hijos.filter((h) => !h.puesto.pais);
  const codigos = [...PAISES_PUESTO.map((p) => p.codigo), ...new Set(hijos.map((h) => h.puesto.pais).filter((c): c is string => !!c && !PAISES_PUESTO.some((p) => p.codigo === c)))];
  const paises = codigos
    .map((codigo) => ({ codigo, nombre: PAISES_PUESTO.find((p) => p.codigo === codigo)?.nombre ?? codigo, nodos: hijos.filter((h) => h.puesto.pais === codigo) }))
    .filter((p) => p.nodos.length > 0);
  return { central, paises };
}
