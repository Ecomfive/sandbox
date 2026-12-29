// Salidas por venta del WMS (21 dic 2026): decide, pedido por pedido, qué le toca al inventario. Parte pura (sin base de datos) para poder
// probarla; el que la usa contra la base es `salidas-venta-servidor.ts`.
//
// Reglas:
//  * Un pedido sale cuando el paquete se va (29 dic 2026, María José): lo cargó un delivery (su fila de Envíos Delivery en Recolectado, Entregado,
//    Fallido o Por devolver a bodega), Servientrega lo recogió (botón «Servientrega recogió») o ya figura entregado o devuelto. Imprimir el ticket («preparado» en Shopify,
//    fase «despachada») NO saca nada. Un pedido que salió y no descontó, se descuenta si salió desde el día de corte de su tienda.
//  * Si alguna línea no tiene SKU, o su SKU no está vinculado a un producto, el pedido NO se descuenta a medias: queda «con problema» y
//    sale en la lista hasta que se vincule (así el conteo nunca queda inexacto sin que se vea).
//  * Un pedido cancelado que había reservado, libera su reserva.
//  * Cada producto parte de SU último conteo en la bodega (22 dic 2026, corte retroactivo): de un pedido solo se descuenta lo que salió DESPUÉS
//    del día en que se contó ese producto (lo anterior ya está dentro del conteo), y un producto que nunca se contó no se descuenta hasta
//    que se cuente. Los combos se reparten en sus componentes y cada componente se juzga por su propio conteo.

/** Las fases que por sí solas dicen que el paquete salió. «despachada» no: en Shopify se marca al imprimir el ticket. */
export const FASES_QUE_SALIERON = ["entregada", "devuelta"] as const;

/**
 * Los estados de una fila de reparto que dicen que el delivery ya se llevó el paquete. «POSPUESTO» es como se guarda «Por devolver a bodega»: sigue con él
 * hasta que Despacho lo recibe.
 */
export const ESTADOS_DE_SALIDA = ["RECOLECTADO", "ENTREGADO", "FALLIDO", "POSPUESTO"];

/** Una fila de cambio, retiro o complemento no lleva lo del pedido original: su inventario lo mueve el flujo de cambios. */
export const esViajeDeCambio = (formaPago: string | null | undefined): boolean => /CAMBIO|RETIRO|COMPLEMENTO/i.test(formaPago ?? "");

/**
 * ¿Esta fila de reparto dice que el paquete está fuera? Lo que Despacho ya marcó «Recibido en bodega» volvió, aunque conserve su estado; y una ruta de un día
 * que todavía no llega («Sacar a ruta» para mañana, en Recolectado) solo lo aparta. Con cualquier otro estado el delivery ya lo tuvo, tenga la fecha que tenga.
 * `hoy`: el día en Panamá (AAAA-MM-DD).
 */
export function salioEnReparto(f: { estado: string | null; forma_pago?: string | null; recibido_bodega_en?: string | null; fecha_despacho?: string | null }, hoy?: string | null): boolean {
  const estado = (f.estado ?? "").trim().toUpperCase();
  if (f.recibido_bodega_en || esViajeDeCambio(f.forma_pago) || !ESTADOS_DE_SALIDA.includes(estado)) return false;
  return !(estado === "RECOLECTADO" && hoy && f.fecha_despacho && f.fecha_despacho > hoy);
}

export interface LineaConciliar {
  producto: string | null;
  sku: string | null;
  skuMaestroId: string | null;
  cantidad: number;
}

export interface OrdenConciliar {
  fase: string | null;
  stockReservado: boolean;
  stockDescontado: boolean;
  /** Cuándo salió el paquete (ISO o AAAA-MM-DD); null = no ha salido (`salidaFisica`). */
  salidaEn: string | null;
  lineas: LineaConciliar[];
}

export type PlanSalida = { accion: "nada" } | { accion: "despachar" } | { accion: "liberar" } | { accion: "problema"; detalle: string };

const SOLO_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** El día (AAAA-MM-DD) en Panamá de un momento; una fecha sin hora se toma tal cual. */
export function diaPanama(valor: string | null | undefined): string | null {
  if (!valor) return null;
  if (SOLO_DIA.test(valor)) return valor;
  const t = Date.parse(valor);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
}

/** El primer momento conocido en que el pedido salió. */
export function salidaDe(o: { despachada_en?: string | null; entregada_en?: string | null; fecha_envio?: string | null; fecha?: string | null }): string | null {
  return o.despachada_en || o.entregada_en || o.fecha_envio || o.fecha || null;
}

/**
 * Cuándo salió el paquete de bodega, para el inventario. `salioEn` es lo que dicen el reparto y Servientrega (la carga del delivery o la recogida); sin eso,
 * solo un pedido entregado cuenta como salido. null = sigue en bodega, aunque su ticket ya esté impreso. Un devuelto sin esa señal tampoco salió, o ya volvió:
 * se armó y el cliente ya no lo quiso (29 dic 2026, «desarmado»).
 *
 * De un entregado sin carga ni recogida (los envíos de antes del botón) vale la fecha de su ticket y no la de entrega: salió ese día, y con la de entrega se
 * restaría otra vez lo que un conteo posterior ya no encontró en el estante.
 */
export function salidaFisica(o: { fase: string | null; despachada_en?: string | null; entregada_en?: string | null; fecha_envio?: string | null; fecha?: string | null }, salioEn: string | null): string | null {
  if (salioEn) return salioEn;
  return o.fase === "entregada" ? salidaDe(o) : null;
}

/**
 * Cuántas unidades de un producto suben al físico cuando su paquete vuelve y se recibe (29 dic 2026): solo las que el sistema ya no tenía adentro.
 * `restadas`: las que el WMS bajó por este pedido. Si no bajó ninguna pero salió antes del último conteo, ese conteo no las encontró en el estante.
 * Un conteo del mismo día de la vuelta o posterior ya las incluye. `pedidas`: las del pedido.
 */
export function cuantoVuelve(u: { pedidas: number; restadas: number; conteoDia?: string | null; vueltaDia: string; salidaDia: string | null }): number {
  if (u.conteoDia && u.conteoDia >= u.vueltaDia) return 0;
  if (u.restadas > 0) return u.restadas;
  return u.conteoDia && u.salidaDia && u.salidaDia <= u.conteoDia ? u.pedidas : 0;
}

/** Texto corto de las líneas que impiden descontar; null si todas tienen producto. */
export function problemaDeLineas(lineas: LineaConciliar[]): string | null {
  const sinSku = lineas.filter((l) => !l.sku);
  const sinProducto = lineas.filter((l) => l.sku && !l.skuMaestroId);
  const partes: string[] = [];
  if (sinSku.length) partes.push(`${sinSku.length === 1 ? "1 línea sin SKU" : `${sinSku.length} líneas sin SKU`}: ${sinSku.map((l) => l.producto ?? "sin nombre").slice(0, 2).join(", ")}`);
  if (sinProducto.length) partes.push(`SKU sin producto en el sistema: ${[...new Set(sinProducto.map((l) => l.sku))].slice(0, 3).join(", ")}`);
  return partes.length ? partes.join(" · ") : null;
}

export function planificarOrden(o: OrdenConciliar, desde: string): PlanSalida {
  if (o.fase === "cancelada") return o.stockReservado && !o.stockDescontado ? { accion: "liberar" } : { accion: "nada" };
  if (o.stockDescontado) return { accion: "nada" };
  const dia = diaPanama(o.salidaEn);
  if (!dia || dia < desde) return { accion: "nada" };
  if (!o.lineas.length) return { accion: "nada" };
  const problema = problemaDeLineas(o.lineas);
  return problema ? { accion: "problema", detalle: problema } : { accion: "despachar" };
}

// Reserva al asignar (28 dic 2026, flujo confirmado por María José): un pedido aparta su unidad cuando Despacho le pone delivery (Monday) o pistolea la asignación de
// Servientrega, no cuando atención al cliente lo confirma. El físico baja después, cuando el delivery lo carga o Servientrega lo recoge (29 dic).

export interface AsignacionOrden {
  /** Días (AAAA-MM-DD) de las filas de Monday que siguen abiertas y tienen delivery. */
  deliveryDias: string[];
  /** Último pistoleo de asignación de Servientrega (ISO). */
  guiaEn: string | null;
  /** Último «No salió (ticket anulado)» (ISO). */
  noSalioEn: string | null;
  /** La última vez que el paquete salió: el día en que lo cargó un delivery o el momento en que Servientrega lo recogió. */
  salioEn?: string | null;
  /** Alguna fila de reparto del pedido ya se marcó «Recibido en bodega». */
  recibido?: boolean;
}

/** ¿Sigue asignado? Cuenta lo asignado desde `corte`; un «No salió» anula lo de su día y lo anterior. */
export function estaAsignado(a: AsignacionOrden, corte: string): boolean {
  const diaNoSalio = diaPanama(a.noSalioEn);
  const porDelivery = a.deliveryDias.some((d) => d >= corte && (!diaNoSalio || d > diaNoSalio));
  const diaGuia = diaPanama(a.guiaEn);
  const porGuia = !!a.guiaEn && !!diaGuia && diaGuia >= corte && (!a.noSalioEn || Date.parse(a.guiaEn) > Date.parse(a.noSalioEn));
  return porDelivery || porGuia;
}

/** Qué hacer con la reserva de un pedido que todavía no salió. La cancelación la resuelve `planificarOrden`. */
export function planificarReserva(o: Pick<OrdenConciliar, "fase" | "stockReservado" | "stockDescontado">, a: AsignacionOrden, corte: string): "reservar" | "liberar" | "nada" {
  if (o.stockDescontado || a.salioEn) return "nada";
  // Un rechazado sigue apartado hasta que Despacho confirme que lo desarmó («No salió»).
  if (o.fase === "devuelta") return o.stockReservado && a.noSalioEn && !estaAsignado(a, corte) ? "liberar" : "nada";
  if (o.fase !== "por_confirmar" && o.fase !== "confirmada" && o.fase !== "despachada") return "nada";
  const asignado = estaAsignado(a, corte);
  if (asignado) return o.stockReservado ? "nada" : "reservar";
  return o.stockReservado && a.noSalioEn ? "liberar" : "nada";
}

export interface ProductoMaestro {
  id: string;
  codigo: string;
  nombre: string;
  tipo: string;
}

export interface Componente {
  componenteId: string;
  cantidad: number;
}

export interface UnidadProducto {
  productoId: string;
  cantidad: number;
}

/** Las líneas de un pedido hechas unidades de producto: un combo se reparte en sus componentes y un mismo producto se suma. */
export function repartirEnProductos(lineas: LineaConciliar[], maestros: Map<string, ProductoMaestro>, componentes: Map<string, Componente[]>): UnidadProducto[] {
  const suma = new Map<string, number>();
  const sumar = (id: string, n: number) => suma.set(id, (suma.get(id) ?? 0) + n);
  for (const l of lineas) {
    if (!l.skuMaestroId) continue;
    const m = maestros.get(l.skuMaestroId);
    if (m?.tipo === "combo") for (const c of componentes.get(m.id) ?? []) sumar(c.componenteId, l.cantidad * c.cantidad);
    else sumar(l.skuMaestroId, l.cantidad);
  }
  return [...suma].map(([productoId, cantidad]) => ({ productoId, cantidad }));
}

/** Los combos de las líneas que no tienen componentes: no hay con qué descontarlos (el pedido queda «con problema»). */
export function combosSinComponentes(lineas: LineaConciliar[], maestros: Map<string, ProductoMaestro>, componentes: Map<string, Componente[]>): string[] {
  const nombres = new Set<string>();
  for (const l of lineas) {
    const m = l.skuMaestroId ? maestros.get(l.skuMaestroId) : undefined;
    if (m?.tipo === "combo" && !(componentes.get(m.id)?.length)) nombres.add(m.codigo);
  }
  return [...nombres];
}

export interface ReparticionPorConteo {
  /** Salió después de su último conteo: se descuenta. */
  aplicar: UnidadProducto[];
  /** Salió el mismo día del conteo o antes: ya está dentro de lo contado. */
  yaContadas: UnidadProducto[];
  /** El producto nunca se contó en la bodega: no hay de dónde partir. */
  sinConteo: UnidadProducto[];
}

/** Lo que hace falta saber de un movimiento para decidir si cuenta como conteo. */
export interface MovimientoDeConteo {
  sku_maestro_id: string;
  creado_en: string;
  origen: string;
  tipo: string;
  referencia: string | null;
}

/** Las referencias de los ajustes a mano que dejan el stock en la cantidad contada. */
export const REFERENCIAS_DE_CONTEO = ["Corrección", "¿Cuánto hay?"];

/**
 * ¿Este movimiento deja al producto «contado» en su bodega? Sí si viene del Levantamiento (origen «conteo») o si es una corrección del físico
 * escrita a mano en Inventario › Corregir stock (23 dic 2026: Yiletsi puso en Despacho Plaza 100 la cantidad que contó con esa pantalla y no con el
 * Levantamiento) o la respuesta de despacho en «¿Cuánto hay?», que deja el stock en lo contado. Una devolución con corrección no es un conteo.
 * Ojo: un conteo que da el mismo número que el sistema no deja movimiento por ninguna de las tres vías, así que aquí no se ve.
 */
export function esConteo(m: Pick<MovimientoDeConteo, "origen" | "tipo" | "referencia">): boolean {
  if (m.origen === "conteo") return true;
  return m.origen === "manual" && m.tipo === "ajuste" && REFERENCIAS_DE_CONTEO.includes((m.referencia ?? "").trim());
}

/** El día (AAAA-MM-DD, hora de Panamá) del último conteo de cada producto, de lo que se pase (en cualquier orden). */
export function ultimoConteoPorProducto(movimientos: MovimientoDeConteo[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const m of movimientos) {
    if (!esConteo(m)) continue;
    const dia = diaPanama(m.creado_en);
    if (!dia) continue;
    const antes = mapa.get(m.sku_maestro_id);
    if (!antes || dia > antes) mapa.set(m.sku_maestro_id, dia);
  }
  return mapa;
}

/** Separa las unidades de un pedido según el último conteo (AAAA-MM-DD, hora de Panamá) de cada producto en la bodega. */
export function separarPorConteo(unidades: UnidadProducto[], salidaDia: string, baseConteo: Map<string, string>): ReparticionPorConteo {
  const r: ReparticionPorConteo = { aplicar: [], yaContadas: [], sinConteo: [] };
  for (const u of unidades) {
    const base = baseConteo.get(u.productoId);
    if (!base) r.sinConteo.push(u);
    else if (salidaDia > base) r.aplicar.push(u);
    else r.yaContadas.push(u);
  }
  return r;
}

const listar = (ids: string[], nombre: (id: string) => string) => (ids.length > 3 ? `${ids.slice(0, 3).map(nombre).join(", ")} y ${ids.length - 3} más` : ids.map(nombre).join(", "));

/** Lo que no se descuenta de un pedido y por qué; null si se descuenta todo. */
export function detalleDeReparticion(r: ReparticionPorConteo, nombre: (id: string) => string): string | null {
  const partes: string[] = [];
  if (r.yaContadas.length) partes.push(`Ya estaba en el conteo, no se descuenta: ${listar(r.yaContadas.map((u) => u.productoId), nombre)}`);
  if (r.sinConteo.length) partes.push(`Sin conteo en la bodega, no se descuenta (hay que contarlo): ${listar(r.sinConteo.map((u) => u.productoId), nombre)}`);
  return partes.length ? partes.join(" · ") : null;
}

/**
 * Las dos bases de conteo a partir del último conteo de cada producto en la bodega (26 dic 2026):
 *  * `descontar`: con qué se descuenta de verdad. Solo conteos desde la fecha del interruptor (`encendidoDesde`); apagado (null) = ninguno.
 *  * `anotar`: con qué se escribe el detalle de cada pedido. Apagado el interruptor, compara desde el corte de la tienda (`desde`), para que
 *    la «sombra» siga diciendo qué se descontaría; encendido, es la misma base con la que se descuenta.
 */
export function basesDeConteo(ultimos: Map<string, string>, desde: string, encendidoDesde: string | null): { descontar: Map<string, string>; anotar: Map<string, string> } {
  const desdeDia = (minimo: string) => new Map([...ultimos].filter(([, dia]) => dia >= minimo));
  const descontar = encendidoDesde === null ? new Map<string, string>() : desdeDia(encendidoDesde);
  return { descontar, anotar: encendidoDesde === null ? desdeDia(desde) : descontar };
}
