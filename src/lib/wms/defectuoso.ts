// Productos defectuosos en el inventario (19 nov 2026, pedido de Dinora vía Jhokser: «¿hay una sección para agregar a defectuoso, en vez de solo restar?»). Un producto defectuoso sigue
// físicamente en la bodega pero no se puede vender: es la cubeta «dañado» (`wms_stock.danado`), que ya resta del disponible y sale en «Fuera de venta». Tres acciones, todas sobre una bodega
// propia y con el motivo escrito (queda en el historial del producto):
//   * marcar:   pasa unidades del disponible a defectuoso (el físico no cambia, el disponible baja);
//   * devolver: las unidades defectuosas vuelven a disponible (se revisaron y estaban bien, o se repararon);
//   * baja:     las unidades defectuosas salen del inventario (físico y defectuoso bajan): se botaron, se devolvieron al proveedor… Es una salida, así que donde la salida a mano está
//               restringida (Costa Rica) solo la hace quien puede.
// Desde el 22 dic 2026 (migración 1072, pedido de María José), solo en Panamá: tres acciones sobre lo «retenido» (la cubeta `wms_stock.retenido`): unidades que siguen en la bodega pero no se
// venden mientras se reclaman o se investigan.
//   * retener: del disponible a retenido;  * liberar: vuelven a disponible;  * merma: se dan por perdidas y llegan a Finanzas.
// La baja y la merma piden además el origen y la tienda que la asume, y dejan su registro en Mermas y reclamos.
// Lógica pura, con su prueba; la base lo vuelve a comprobar (`wms_marcar_danado`).

export type AccionDefectuoso = "marcar" | "devolver" | "baja" | "retener" | "liberar" | "merma";

export const ACCIONES_DEFECTUOSO: AccionDefectuoso[] = ["marcar", "devolver", "baja", "retener", "liberar", "merma"];
/** Las que trabajan con lo retenido (solo Panamá). */
export const ACCIONES_RETENIDO: AccionDefectuoso[] = ["retener", "liberar", "merma"];
/** Las que en Panamá llegan a Finanzas y piden origen y tienda. */
export const llegaAFinanzas = (a: AccionDefectuoso) => a === "baja" || a === "merma";

export const ETIQUETA_ACCION_DEFECTUOSO: Record<AccionDefectuoso, string> = {
  marcar: "Marcar como defectuoso",
  devolver: "Volver a disponible",
  baja: "Dar de baja",
  retener: "Retener",
  liberar: "Soltar las retenidas",
  merma: "Pasar a merma las retenidas",
};

/** Qué pasa con las unidades, dicho en una frase para mostrar antes de guardar. */
export const EFECTO_ACCION_DEFECTUOSO: Record<AccionDefectuoso, string> = {
  marcar: "Dejan de estar disponibles para vender. Siguen en la bodega.",
  devolver: "Vuelven a estar disponibles para vender.",
  baja: "Salen del inventario (se botan, se devuelven al proveedor…).",
  retener: "Dejan de estar disponibles mientras se reclaman o se investigan. Siguen en la bodega.",
  liberar: "Vuelven a estar disponibles para vender.",
  merma: "Se dan por perdidas y llegan a Finanzas. Si es un faltante, salen del inventario; si no, quedan como dañadas.",
};

/** De qué cubeta salen las unidades en cada acción. */
export const cubetaDe = (a: AccionDefectuoso): "disponible" | "danado" | "retenido" => (a === "marcar" || a === "retener" ? "disponible" : a === "liberar" || a === "merma" ? "retenido" : "danado");

export const MAX_MOTIVO_DEFECTUOSO = 300;
const MAX_CANTIDAD = 1_000_000;

export interface EntradaDefectuoso {
  accion: unknown;
  cantidad: unknown;
  motivo: unknown;
  /** Lo que hay disponible y lo que hay marcado como defectuoso en esa bodega ahora. */
  disponible: number;
  danado: number;
  retenido?: number;
}

/** Revisa lo que se va a hacer y devuelve los datos limpios, o el primer error en palabras. */
export function revisarDefectuoso(e: EntradaDefectuoso): { accion: AccionDefectuoso; cantidad: number; motivo: string } | { error: string } {
  if (!ACCIONES_DEFECTUOSO.includes(e.accion as AccionDefectuoso)) return { error: "Elige qué vas a hacer con las unidades." };
  const accion = e.accion as AccionDefectuoso;
  const texto = typeof e.cantidad === "string" ? e.cantidad.trim() : e.cantidad;
  const cantidad = texto === "" || texto === null || texto === undefined ? NaN : Number(texto);
  if (!Number.isInteger(cantidad) || cantidad <= 0 || cantidad > MAX_CANTIDAD) return { error: "Escribe cuántas unidades: un número entero mayor que cero." };
  const motivo = typeof e.motivo === "string" ? e.motivo.trim().slice(0, MAX_MOTIVO_DEFECTUOSO) : "";
  if (motivo.length < 3) return { error: accion === "marcar" ? "Escribe qué tiene de defectuoso." : "Escribe el motivo." };
  const cubeta = cubetaDe(accion);
  if (cubeta === "retenido") {
    const hay = Math.max(e.retenido ?? 0, 0);
    if (cantidad > hay) return { error: hay > 0 ? `Solo hay ${hay.toLocaleString("es-PA")} ${hay === 1 ? "unidad retenida" : "unidades retenidas"} en esa bodega.` : "No hay unidades retenidas en esa bodega." };
  } else if (cubeta === "disponible") {
    if (cantidad > Math.max(e.disponible, 0)) return { error: e.disponible > 0 ? `Solo hay ${e.disponible.toLocaleString("es-PA")} ${e.disponible === 1 ? "unidad disponible" : "unidades disponibles"} en esa bodega.` : "No hay unidades disponibles en esa bodega." };
  } else if (cantidad > Math.max(e.danado, 0)) {
    return { error: e.danado > 0 ? `Solo hay ${e.danado.toLocaleString("es-PA")} ${e.danado === 1 ? "unidad defectuosa" : "unidades defectuosas"} en esa bodega.` : "No hay unidades defectuosas en esa bodega: primero márcalas como defectuosas." };
  }
  return { accion, cantidad, motivo };
}
