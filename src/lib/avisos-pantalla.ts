// Avisos personales en pantalla (17 nov 2026, pedido de Hernán): algunos avisos «Para ti» (los de `notificaciones_usuario`) salen además como una tarjeta que aparece en cualquier página,
// como el aviso de «Nuevo pedido», con lo principal y un botón que lleva a donde se gestiona. Lógica pura, con prueba.

import { PREFIJO_RESPONDE } from "./avisos-urgentes";

/**
 * Qué tipos de aviso salen en pantalla. Solo los que alguien tiene que atender (no todos: las menciones, las tareas o los avisos de WhatsApp quedarían en un aviso constante). Para sumar uno,
 * agrega su tipo aquí.
 *  - `llegada`: Llegada a Puerto (para Logística) y En Bodega (para quien paga) de Compras.
 *  - `remision`: remisiones, novedades de plataforma y correcciones de Inventario.
 *  - `adelanto`: un pedido confirmado de una zona de pago por adelantado (Confirmación con IA).
 *  - `novedad`: una novedad de Servientrega en la guía de un pedido de tienda (para las asesoras marcadas; 1 dic 2026).
 *  - `sku_shopify`: lo que el automático de SKU de Shopify une solo o no se atreve a escribir (solo para Jhokser; 22 dic 2026). Migración 1070.
 *  - `ia_icomfly`: la IA de iComfly se quedó sin créditos y el bot dejó de contestar (solo para Jhokser; 30 dic 2026). Migración 1262.
 *  - `banco`: falta un archivo de los bancos o falló una lectura (a quien se marque en Conciliación bancaria › Control; 30 dic 2026). Migración 1265.
 *  - `seguridad`: login frenado por muchas claves equivocadas, cuenta nueva o alguien más con la edición de Usuarios y roles (para quien
 *    administra Usuarios y roles; seguridad · 19 nov 2026). Solo les sale a `RECIBEN_AVISOS_SEGURIDAD` (4 dic 2026); desde el 14 dic 2026 solo
 *    los intentos de ingreso frenados (`MOTIVOS_QUE_AVISAN`).
 */
export const TIPOS_CON_AVISO_EN_PANTALLA: readonly string[] = ["llegada", "remision", "adelanto", "seguridad", "novedad", "sku_shopify", "ia_icomfly", "banco"];

/** «El cliente muestra otro precio» (31 dic 2026, pedido de María José): es de tipo `tarea`, pero el delivery está en la puerta, así que sale en pantalla, en rojo y primero. */
/** Los que esperan respuesta: «otro precio» y, desde el 31 dic 2026, el pago por adelantado de un delivery (los dos empiezan por «Responde ahora:»). */
export const esAvisoDePrecio = (a: { titulo: string }): boolean => a.titulo.startsWith(PREFIJO_RESPONDE);

export const esAvisoDePantalla = (tipo: string): boolean => TIPOS_CON_AVISO_EN_PANTALLA.includes(tipo);

/** Al abrir el sistema se muestran los avisos de este tipo sin leer de las últimas 24 horas (los más viejos quedan solo en «Avisos»). */
export const HORAS_AVISOS_SIN_LEER = 24;

/** Cuántas tarjetas a la vez (el resto espera a que se cierre alguna; todos siguen en «Avisos»). */
export const MAX_TARJETAS = 3;

/** Una dirección interna segura para el botón de la tarjeta: solo rutas del propio sistema («/compras/…»), nunca un enlace a otro sitio. */
export const rutaInterna = (href: string): string => (href.startsWith("/") && !href.startsWith("//") && !href.includes("\\") ? href : "/notificaciones");

export interface AvisoEnPantalla {
  id: string;
  /** Si la tarjeta junta varios avisos, los ids de todos (para marcarlos leídos juntos). */
  ids?: string[];
  tipo: string;
  titulo: string;
  texto: string | null;
  href: string;
  creadoEn: string;
}

/** De la lista que llegó, lo que todavía no se mostró en esta sesión, de los más viejos a los más nuevos. */
export function sinMostrar(lista: AvisoEnPantalla[], vistos: ReadonlySet<string>): AvisoEnPantalla[] {
  return lista.filter((a) => !vistos.has(a.id)).sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
}

/** ¿Es el aviso «Llega a puerto» (uno por cambio de etapa de Compras)? Se reconoce por su título, como en `esAvisoDePuerto`. */
const esDePuerto = (a: Pick<AvisoEnPantalla, "titulo">) => a.titulo.startsWith("Llega a puerto");

/**
 * Varios avisos «Llega a puerto» que caen juntos salen en **una sola tarjeta** (24 nov 2026, pedido de Logística: una tarjeta por producto llenaba la pantalla): «Llegan a puerto: N avisos nuevos», que
 * lleva a la lista completa y se marca leída entera. Con uno solo, queda como estaba; los demás avisos no se tocan.
 */
export function juntarAvisosDePuerto(lista: AvisoEnPantalla[]): AvisoEnPantalla[] {
  const puerto = lista.filter(esDePuerto);
  if (puerto.length < 2) return lista;
  const junta: AvisoEnPantalla = {
    id: puerto[0].id,
    ids: puerto.map((a) => a.id),
    tipo: puerto[0].tipo,
    titulo: `Llegan a puerto: ${puerto.length} avisos nuevos`,
    texto: "Abre la lista completa, ordenada, con producto, unidades y cajas; ahí la puedes descargar en PDF.",
    href: puerto[0].href,
    creadoEn: puerto[puerto.length - 1].creadoEn,
  };
  const primero = lista.findIndex(esDePuerto);
  return [...lista.slice(0, primero).filter((a) => !esDePuerto(a)), junta, ...lista.slice(primero).filter((a) => !esDePuerto(a))];
}

/** Dónde se recuerdan, en este navegador, los avisos que la persona cerró con la X (21 dic 2026, pedido de María José: «En bodega … por pagar» volvía en cada página). */
export const CLAVE_AVISOS_CERRADOS = "avisos-pantalla-cerrados";
/** Cuántos se recuerdan (los más recientes); más allá, el aviso ya salió de las últimas 24 horas. */
export const MAX_AVISOS_CERRADOS = 200;

/** Lo guardado en el navegador a la lista de ids cerrados; cualquier cosa rara se toma como «ninguno». */
export function leerAvisosCerrados(guardado: string | null): string[] {
  if (!guardado) return [];
  try {
    const lista: unknown = JSON.parse(guardado);
    return Array.isArray(lista) ? lista.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Suma ids a los ya cerrados, sin repetir y con un tope (se quedan los más nuevos). */
export function sumarAvisosCerrados(actuales: string[], nuevos: string[]): string[] {
  return [...new Set([...actuales, ...nuevos])].slice(-MAX_AVISOS_CERRADOS);
}

/**
 * Las tarjetas que se ven después de una consulta: los precios ya respondidos se van solos, los nuevos entran siempre y primero, y lo demás ocupa los lugares
 * que quedan (lo que no cabe, en `esperan`).
 */
export function acomodarTarjetas(actuales: AvisoEnPantalla[], cola: AvisoEnPantalla[], preciosVivos: ReadonlySet<string>): { tarjetas: AvisoEnPantalla[]; esperan: AvisoEnPantalla[] } {
  const vivo = (a: AvisoEnPantalla) => !esAvisoDePrecio(a) || preciosVivos.has(a.id);
  const todas = [...actuales, ...cola].filter(vivo);
  const precios = todas.filter(esAvisoDePrecio);
  const resto = todas.filter((a) => !esAvisoDePrecio(a));
  const lugar = Math.max(0, MAX_TARJETAS - precios.length, actuales.filter((a) => !esAvisoDePrecio(a)).length);
  return { tarjetas: [...precios, ...resto.slice(0, lugar)], esperan: resto.slice(lugar) };
}

/** De la lista, lo que no se cerró a mano. */
export function sinCerrados<T extends { id: string; ids?: string[] }>(lista: T[], cerrados: ReadonlySet<string>): T[] {
  return lista.filter((a) => !(a.ids ?? [a.id]).every((id) => cerrados.has(id)));
}
