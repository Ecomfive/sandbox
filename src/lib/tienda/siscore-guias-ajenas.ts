// Qué guías de una lectura de SISCORE se pueden guardar (auditoría de seguridad, 7 dic 2026). El archivo lo sube el navegador, así que no se le cree
// todo: la guía es la llave de `tienda_guias` para todas las tiendas, y guardar una guía de otra tienda la movía de tienda y cerraba su pedido
// (entregado, devuelto) con lo que dijera el archivo. Lógica pura: la consulta a la base está en `procesar-siscore.ts`.

/** Lo que ya está guardado de una guía: su tienda, su pedido y la unidad de Finanzas de ese pedido (null = sin pedido, el pedido no se encontró o no tiene unidad). */
export interface GuiaGuardada {
  tiendaId: string | null;
  ordenId: string | null;
  unidadOrden: string | null;
}

/**
 * La guía ya es de otra tienda y la lectura no la puede tocar (solo cuando es claro que es de otra):
 *  - su tienda guardada es otra distinta de la de la lectura, o
 *  - no tiene tienda guardada pero está unida a un pedido de una unidad de Finanzas conocida que no es ninguna de las de la tienda de la lectura
 *    (`unidades`: las unidades activas que coinciden con la tienda; puede haber dos).
 * Una guía nueva, una de la misma tienda (aunque no se sepa su unidad) o una sin tienda cuyo pedido no se puede ubicar sí se guarda. Antes, sin unidad
 * conocida (tienda nueva, nombre que no coincide) se rechazaban todas las guías con pedido (revisión de la auditoría de seguridad, 7 dic 2026).
 */
export function guiaDeOtraTienda(guardada: GuiaGuardada | null | undefined, tiendaId: string, unidades: ReadonlySet<string>): boolean {
  if (!guardada) return false;
  if (guardada.tiendaId) return guardada.tiendaId !== tiendaId;
  if (guardada.ordenId && guardada.unidadOrden && unidades.size > 0 && !unidades.has(guardada.unidadOrden)) return true;
  return false;
}

/** «Actualizar este pedido»: de la lectura solo cuentan las guías de ese pedido; lo demás del archivo se ignora. Sin lista (null), todas. */
export function soloLasDelPedido<T extends { guia: string }>(guias: T[], delPedido: ReadonlySet<string> | null | undefined): T[] {
  if (!delPedido) return guias;
  return guias.filter((g) => delPedido.has(g.guia));
}
