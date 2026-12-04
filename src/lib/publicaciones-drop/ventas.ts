/**
 * Las ventas de Drop para el cuadro de Inventario (7 nov 2026, pedido de Hernán: «el botón de actualizar así como en Panamá» para Costa Rica). La pestaña de
 * Drop, con la cuenta de proveedor, manda todos los pedidos con su estado, sus fechas y sus productos (extension/ecomfive-dropi/lectores/drop.js); aquí se
 * pasan a unidades por producto de Drop y día en `plataforma_ventas_diarias` (migración 0244, plataforma «drop»), lo mismo que Effi:
 * - **salidas**: lo de cada pedido despachado, el día en que se despachó (salió de la bodega de Drop). Un pedido cancelado o rechazado nunca se despachó.
 * - **devueltas**: lo de cada pedido «No entregado» (estado 8 de la paquetera), el día en que quedó así: vuelve a la bodega.
 * Los días son de Costa Rica. La lectura viene de una página de internet: nada se da por bueno sin revisarlo.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export interface PedidoLeidoDrop {
  id: string;
  numero: string | null;
  estado: string | null;
  creado: string | null;
  despachado: string | null;
  linea: { estado: string; en: string | null }[];
  productos: { id: string; variante: string | null; nombre: string; cantidad: number }[];
  /** El cliente de Drop que lo vendió (su tienda); null en lecturas de la extensión anterior a la 0.8.6. */
  vendedor: { id: string; nombre: string } | null;
}

export interface LecturaVentasDrop {
  tipo: "drop-pedidos";
  pais: string;
  inicio: string;
  pedidos: unknown[];
}

export interface VentaDiaDrop {
  producto_id: string;
  dia: string;
  salidas: number;
  devueltas: number;
}

/** Estado de la paquetera para un paquete que no se entregó y vuelve. */
export const ESTADO_NO_ENTREGADO = "8";

const ID_DROP = /^[0-9a-f]{24}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}T/;

/** El día en Costa Rica (UTC−6, sin horario de verano) de una fecha ISO. */
export const diaCostaRica = (iso: string) => new Date(Date.parse(iso) - 6 * 3600_000).toISOString().slice(0, 10);

const fecha = (v: unknown): string | null => (typeof v === "string" && FECHA.test(v) && Number.isFinite(Date.parse(v)) ? v : null);

/** Revisa lo que mandó la pestaña: los pedidos con id y productos válidos (cantidades enteras de 1 a 1.000). */
export function pedidosDeLectura(crudos: unknown[]): PedidoLeidoDrop[] {
  const vistos = new Set<string>();
  const salida: PedidoLeidoDrop[] = [];
  for (const c of Array.isArray(crudos) ? crudos : []) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const id = typeof o.id === "string" ? o.id : "";
    if (!ID_DROP.test(id) || vistos.has(id)) continue;
    vistos.add(id);
    const productos = (Array.isArray(o.productos) ? o.productos : []).flatMap((p) => {
      const x = (p ?? {}) as Record<string, unknown>;
      const cantidad = Number(x.cantidad);
      return typeof x.id === "string" && ID_DROP.test(x.id) && Number.isInteger(cantidad) && cantidad > 0 && cantidad <= 1000
        ? [{ id: x.id, variante: typeof x.variante === "string" && ID_DROP.test(x.variante) ? x.variante : null, nombre: String(x.nombre ?? "").slice(0, 200), cantidad }]
        : [];
    });
    const linea = (Array.isArray(o.linea) ? o.linea : []).flatMap((s) => {
      const x = (s ?? {}) as Record<string, unknown>;
      return typeof x.estado === "string" ? [{ estado: x.estado.slice(0, 40), en: fecha(x.en) }] : [];
    });
    salida.push({
      id,
      numero: typeof o.numero === "string" ? o.numero.slice(0, 40) : null,
      estado: typeof o.estado === "string" ? o.estado.slice(0, 40) : null,
      creado: fecha(o.creado),
      despachado: fecha(o.despachado),
      linea,
      productos,
      vendedor: vendedorDe(o.vendedor),
    });
  }
  return salida;
}

/** El vendedor de un pedido, revisado: id y nombre de su tienda (texto corto, sin saltos); null si no vino o vino vacío. */
function vendedorDe(v: unknown): { id: string; nombre: string } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const limpio = (x: unknown, max: number) => (typeof x === "string" || typeof x === "number" ? String(x).replace(/\s+/g, " ").trim().slice(0, max) : "");
  const id = limpio(o.id, 60);
  const nombre = limpio(o.nombre, 120);
  return id || nombre ? { id, nombre } : null;
}

/** Las unidades por producto, cliente y día (4 dic 2026, migración 0389): lo mismo que `ventasPorDiaDrop`, separado por el cliente que vendió. */
export interface VentaClienteDrop extends VentaDiaDrop {
  cliente_id: string;
  cliente: string;
}

export function ventasPorClienteDrop(pedidos: readonly PedidoLeidoDrop[]): VentaClienteDrop[] {
  const filas = new Map<string, VentaClienteDrop>();
  const sumar = (producto: string, v: { id: string; nombre: string }, dia: string, campo: "salidas" | "devueltas", n: number) => {
    const k = `${producto}|${v.id}|${v.nombre}|${dia}`;
    const f = filas.get(k) ?? { producto_id: producto, cliente_id: v.id, cliente: v.nombre, dia, salidas: 0, devueltas: 0 };
    f[campo] += n;
    filas.set(k, f);
  };
  for (const p of pedidos) {
    if (!p.vendedor || !p.despachado || p.estado === "cancelled" || p.estado === "rejected") continue;
    const diaSalida = diaCostaRica(p.despachado);
    const noEntregado = p.estado === ESTADO_NO_ENTREGADO ? [...p.linea].reverse().find((s) => s.estado === ESTADO_NO_ENTREGADO && s.en)?.en ?? null : null;
    for (const x of p.productos) {
      sumar(x.id, p.vendedor, diaSalida, "salidas", x.cantidad);
      if (noEntregado) sumar(x.id, p.vendedor, diaCostaRica(noEntregado), "devueltas", x.cantidad);
    }
  }
  return [...filas.values()].sort((a, b) => a.dia.localeCompare(b.dia) || a.producto_id.localeCompare(b.producto_id) || a.cliente.localeCompare(b.cliente));
}

/** Para unir el nombre del cliente de un pedido con el de un exclusivo: sin mayúsculas, tildes ni espacios de más. */
export const claveCliente = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Ventas netas de los últimos 30 días por producto de Drop y cliente (`hoy` = día de Costa Rica), del que más vendió al que menos. */
export function ventas30PorCliente(filas: { producto_id: string; cliente: string; dia: string; salidas: number; devueltas: number }[], hoy: string): Map<string, { cliente: string; netas30: number }[]> {
  const desde = restarDias(hoy, 29);
  const por = new Map<string, Map<string, { cliente: string; netas30: number }>>();
  for (const f of filas) {
    if (f.dia > hoy || f.dia < desde) continue;
    const m = por.get(f.producto_id) ?? new Map();
    const k = claveCliente(f.cliente) || "(sin nombre)";
    const v = m.get(k) ?? { cliente: f.cliente || "(sin nombre)", netas30: 0 };
    v.netas30 += (Number(f.salidas) || 0) - (Number(f.devueltas) || 0);
    m.set(k, v);
    por.set(f.producto_id, m);
  }
  return new Map([...por].map(([k, m]) => [k, [...m.values()].sort((a, b) => b.netas30 - a.netas30 || a.cliente.localeCompare(b.cliente, "es"))]));
}

/** Las unidades por producto de Drop y día: salidas el día del despacho, devueltas el día en que quedó «No entregado». */
export function ventasPorDiaDrop(pedidos: readonly PedidoLeidoDrop[]): VentaDiaDrop[] {
  const filas = new Map<string, VentaDiaDrop>();
  const sumar = (producto: string, dia: string, campo: "salidas" | "devueltas", n: number) => {
    const k = `${producto}|${dia}`;
    const f = filas.get(k) ?? { producto_id: producto, dia, salidas: 0, devueltas: 0 };
    f[campo] += n;
    filas.set(k, f);
  };
  for (const p of pedidos) {
    if (!p.despachado || p.estado === "cancelled" || p.estado === "rejected") continue;
    const diaSalida = diaCostaRica(p.despachado);
    // El último «No entregado» de la línea de tiempo (si el pedido sigue en ese estado).
    const noEntregado = p.estado === ESTADO_NO_ENTREGADO ? [...p.linea].reverse().find((s) => s.estado === ESTADO_NO_ENTREGADO && s.en)?.en ?? null : null;
    for (const x of p.productos) {
      sumar(x.id, diaSalida, "salidas", x.cantidad);
      if (noEntregado) sumar(x.id, diaCostaRica(noEntregado), "devueltas", x.cantidad);
    }
  }
  return [...filas.values()].sort((a, b) => a.dia.localeCompare(b.dia) || a.producto_id.localeCompare(b.producto_id));
}

function revisar<T>(r: { data: T; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data;
}

/**
 * Guarda las ventas de Drop de Costa Rica: reemplaza las filas de Drop desde el primer día que trajo la lectura (la lectura trae todos los pedidos, así que
 * cada vez queda igual a lo que dice Drop). Una lectura sin pedidos no borra nada.
 */
export async function guardarVentasDrop(
  supabase: SupabaseClient,
  l: LecturaVentasDrop,
  log: (t: string) => void = () => {},
): Promise<{ pedidos: number; desde: string; hasta: string; filas: number; sinProducto: number }> {
  const pais = revisar(await supabase.from("paises").select("id").eq("codigo", "CR").maybeSingle(), "País");
  if (!pais) throw new Error("Falta Costa Rica en Configuración › Países.");
  const pedidos = pedidosDeLectura(l?.pedidos ?? []);
  if (!pedidos.length) throw new Error("La lectura de Drop no trajo ningún pedido: no se tocó nada.");
  const filas = ventasPorDiaDrop(pedidos);
  if (!filas.length) throw new Error("Ningún pedido de Drop está despachado: no se tocó nada.");
  const desde = filas[0].dia;
  const hasta = filas.reduce((a, f) => (f.dia > a ? f.dia : a), desde);

  revisar(await supabase.from("plataforma_ventas_diarias").delete().eq("pais_id", pais.id).eq("plataforma", "drop").gte("dia", desde), "Borrar las ventas de Drop");
  const ahora = new Date().toISOString();
  const aGuardar = filas.map((f) => ({ pais_id: pais.id, plataforma: "drop", producto_id: f.producto_id, dia: f.dia, salidas: f.salidas, devueltas: f.devueltas, actualizado_en: ahora }));
  for (let i = 0; i < aGuardar.length; i += 500) revisar(await supabase.from("plataforma_ventas_diarias").insert(aGuardar.slice(i, i + 500)), "Guardar las ventas de Drop");

  // Por cliente (migración 0389): solo si la lectura trajo vendedores (extensión 0.8.6). Sin la tabla, se avisa y lo demás queda guardado.
  const porCliente = ventasPorClienteDrop(pedidos);
  if (porCliente.length) {
    const borrado = await supabase.from("drop_ventas_clientes").delete().eq("pais_id", pais.id).gte("dia", desde);
    if (borrado.error) log(/drop_ventas_clientes|schema cache|does not exist/i.test(borrado.error.message) ? "Falta correr la migración 0389: las ventas por cliente de Drop no se guardaron." : `Ventas por cliente: ${borrado.error.message}`);
    else {
      const filasCliente = porCliente.filter((f) => f.dia >= desde).map((f) => ({ pais_id: pais.id, producto_id: f.producto_id, cliente_id: f.cliente_id, cliente: f.cliente, dia: f.dia, salidas: f.salidas, devueltas: f.devueltas, actualizado_en: ahora }));
      for (let i = 0; i < filasCliente.length; i += 500) revisar(await supabase.from("drop_ventas_clientes").insert(filasCliente.slice(i, i + 500)), "Guardar las ventas por cliente de Drop");
    }
  } else log("La lectura no trajo el cliente de cada pedido: actualiza la extensión «Ecomfive · Dropi» a la 0.8.6 para ver las ventas por cliente.");

  // Los productos de Drop que no están en Gestión de IDs Drop no se pueden pasar a un producto en el cuadro: se avisa.
  const { data: pubs } = await supabase.from("drop_publicaciones").select("drop_id, sku_maestro_id").eq("pais_id", pais.id).limit(5000);
  const conProducto = new Set((pubs ?? []).filter((p) => p.sku_maestro_id).map((p) => p.drop_id as string));
  const sinProducto = new Set(filas.filter((f) => !conProducto.has(f.producto_id)).map((f) => f.producto_id));
  if (sinProducto.size) log(`${sinProducto.size} productos de Drop con ventas no están vinculados a un producto en Gestión de IDs Drop: el cuadro no los cuenta.`);
  return { pedidos: pedidos.length, desde, hasta, filas: filas.length, sinProducto: sinProducto.size };
}

/** Las ventas netas (salidas − devueltas) de una publicación en los últimos 30 días y en los 30 anteriores. */
export interface Ventas30Drop {
  netas30: number;
  netasAntes: number;
}

const restarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * Las ventas de cada publicación de Drop (por su id de Drop) para las tarjetas de Gestión de IDs Drop (24 nov 2026, pedido de Hernán): los últimos 30 días
 * hasta `hoy` (día de Costa Rica) y los 30 anteriores. Una publicación sin filas no está: quien llama la toma como 0 si la lectura de ventas existe.
 */
export function ventas30PorPublicacion(filas: VentaDiaDrop[], hoy: string): Map<string, Ventas30Drop> {
  const desde = restarDias(hoy, 29);
  const desdeAntes = restarDias(hoy, 59);
  const fuera = new Map<string, Ventas30Drop>();
  for (const f of filas) {
    if (f.dia > hoy || f.dia < desdeAntes) continue;
    const v = fuera.get(f.producto_id) ?? { netas30: 0, netasAntes: 0 };
    const netas = (Number(f.salidas) || 0) - (Number(f.devueltas) || 0);
    if (f.dia >= desde) v.netas30 += netas;
    else v.netasAntes += netas;
    fuera.set(f.producto_id, v);
  }
  return fuera;
}

/** «Ventas en caída» (la misma regla de Dropi): vendió al menos `min_ventas_antes` en los 30 anteriores y en estos 30 menos que `caida_ventas` de aquello. */
export function ventasEnCaidaDrop(v: Ventas30Drop | null, reglas: { caida_ventas: number; min_ventas_antes: number }): boolean {
  return !!v && v.netasAntes >= reglas.min_ventas_antes && v.netas30 < v.netasAntes * reglas.caida_ventas;
}

/**
 * «Verificar dropshipper» (la misma regla de Dropi, «privatizado a un dropshipper y sin ventas en 30 días»): en Drop, un producto con exclusivo activo para
 * algún cliente, que no es nuevo (creado hace `dias_nuevo` días o más) y sin ventas netas en 30 días. Sin lectura de ventas, no se juzga.
 */
export function verificarDropshipperDrop(
  p: { clientesExclusivos: string[]; creadoEnDrop: string | null; ventas: Ventas30Drop | null },
  hoy: string,
  reglas: { dias_nuevo: number },
): boolean {
  if (!p.clientesExclusivos.length || !p.ventas) return false;
  if (p.creadoEnDrop) {
    const dias = (Date.parse(`${hoy}T12:00:00Z`) - Date.parse(p.creadoEnDrop)) / 86_400_000;
    if (Number.isFinite(dias) && dias < reglas.dias_nuevo) return false;
  }
  return p.ventas.netas30 <= 0;
}

// ── Exclusivo por agotarse (4 dic 2026, pedido de Hernán: «que cuando una privatización se esté quedando sin stock sea más fácil identificarla») ──

/** Con menos de estos días de stock (al ritmo de lo que vende ese cliente) el exclusivo está por agotarse. */
export const DIAS_EXCLUSIVO_POR_AGOTARSE = 7;
/** Un cliente que no vende: su exclusivo está por agotarse si le quedan estas unidades o menos. */
export const UNIDADES_EXCLUSIVO_SIN_VENTAS = 10;

/**
 * Si el exclusivo de un cliente se está quedando sin stock y cuántos días le quedan: activo y, si el cliente vendió en 30 días, menos de 7 días de stock
 * a su ritmo (unidades ÷ lo que vende por día); si no vendió (o no hay lectura de ventas), 10 unidades o menos. `dias` es null cuando no vende.
 */
export function exclusivoPorAgotarse(x: { cantidad: number; activo: boolean; ventas30: number | null }): { dias: number | null } | null {
  if (!x.activo) return null;
  const porDia = x.ventas30 && x.ventas30 > 0 ? x.ventas30 / 30 : 0;
  if (porDia > 0) {
    const dias = Math.round((x.cantidad / porDia) * 10) / 10;
    return dias < DIAS_EXCLUSIVO_POR_AGOTARSE ? { dias } : null;
  }
  return x.cantidad <= UNIDADES_EXCLUSIVO_SIN_VENTAS ? { dias: null } : null;
}
