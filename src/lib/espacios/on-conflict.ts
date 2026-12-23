// `upsert(filas, { onConflict: "clave" })` tiene que apuntar a una llave que exista. Desde la migración 1207 las llaves «naturales» son únicas POR ESPACIO
// (`workspace_id, clave`): aquí se completa el `onConflict` de quien todavía escribe el de antes, sin tocar las 250 llamadas.
import { UNICAS_POR_ESPACIO } from "@/lib/espacios/unicas-por-espacio";

export function ajustarOnConflict(
  tabla: string,
  columnas: readonly string[],
  mapa: Readonly<Record<string, readonly (readonly string[])[]>> = UNICAS_POR_ESPACIO,
): string[] {
  if (columnas.includes("workspace_id")) return [...columnas];
  const iguales = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((c) => b.includes(c));
  return (mapa[tabla] ?? []).some((llave) => iguales(llave, columnas)) ? ["workspace_id", ...columnas] : [...columnas];
}
