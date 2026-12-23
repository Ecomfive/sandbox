/**
 * Corregir lo recibido (22 dic 2026, pedido de Dinora vía Jhokser; migración 1073): reglas de la corrección y el texto del aviso para María José y Francis. Lógica pura, con prueba.
 */
import { MOTIVO_CORTO, esMotivo, motivosPara, type Motivo } from "./diferencias";

export const MAX_CANTIDAD_CORRECCION = 1_000_000;
export const MIN_MOTIVO = 3;
export const MAX_MOTIVO = 300;

/** Los avisos de una corrección empiezan así: de ahí se reconocen para ponerlos en rojo en el menú. */
export const PREFIJO_CORRECCION = "Recepción corregida";
export const esAvisoDeCorreccion = (titulo: string): boolean => titulo.startsWith(PREFIJO_CORRECCION);

/** Cuántos días hacia atrás se listan las recepciones en «Recibidas». */
export const DIAS_RECIBIDAS = 90;

const entero = (n: number) => n.toLocaleString("es-PA");
const limpiar = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

export interface CorreccionRevisada {
  cantidad: number;
  /** Lo que llegó menos lo pedido, con la cantidad nueva. */
  diferencia: number;
  /** Lo que cambia en el inventario: la cantidad nueva menos la que estaba recibida. */
  delta: number;
  /** Por qué se corrige. */
  motivo: string;
  /** Si lo nuevo no cuadra con lo pedido: por qué. Va a Mermas y reclamos. */
  motivoDif: Motivo | null;
  nota: string | null;
}

/**
 * Revisa lo que manda la pantalla. `danadas` = las dañadas que ya quedaron registradas de esa línea (no se pueden dejar por debajo). Si la cantidad nueva sigue sin cuadrar con lo
 * pedido, hace falta decir por qué (como al recibir), salvo en una línea «ya contada» (`exigirMotivoDif: false`), que nunca anotó diferencias. Devuelve el error como texto para mostrarlo.
 */
export function revisarCorreccion(d: { pedida: number; recibida: number; nueva: unknown; danadas: number; motivo: unknown; motivoDif?: unknown; nota?: unknown; exigirMotivoDif?: boolean }): CorreccionRevisada | { error: string } {
  const cantidad = typeof d.nueva === "number" ? d.nueva : typeof d.nueva === "string" && d.nueva.trim() !== "" ? Number(d.nueva) : NaN;
  if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > MAX_CANTIDAD_CORRECCION) return { error: "La cantidad no es válida." };
  if (cantidad === d.recibida) return { error: "Esa ya es la cantidad recibida." };
  if (cantidad < d.danadas) return { error: `De este producto hay ${entero(d.danadas)} dañadas registradas: «Llegaron» no puede ser menos. Si las dañadas están mal, anúlalas primero en Defectuosos.` };
  const motivo = limpiar(d.motivo, MAX_MOTIVO);
  if (motivo.length < MIN_MOTIVO) return { error: "Escribe por qué se corrige lo recibido." };
  const diferencia = cantidad - d.pedida;
  let motivoDif: Motivo | null = null;
  const nota = limpiar(d.nota, 300) || null;
  if (diferencia !== 0 && d.exigirMotivoDif !== false) {
    if (!esMotivo(d.motivoDif) || !motivosPara(diferencia).includes(d.motivoDif)) {
      return { error: `Elige por qué no cuadra con lo pedido: ${motivosPara(diferencia).map((m) => MOTIVO_CORTO[m].toLowerCase()).join(", ")}.` };
    }
    motivoDif = d.motivoDif;
    if (motivoDif === "cambiado" && !nota) return { error: "En un producto cambiado, anota qué llegó en su lugar." };
  }
  return { cantidad, diferencia, delta: cantidad - d.recibida, motivo, motivoDif, nota: diferencia !== 0 ? nota : null };
}

export interface DatosAviso {
  quien: string;
  compra: string;
  /** «CODIGO · Nombre» del producto. */
  producto: string;
  antes: number;
  despues: number;
  bodega: string | null;
  motivo: string;
  /** La línea ya estaba contada a mano y solo cambió el número. */
  sinInventario: boolean;
}

/** El aviso para quien trabaja con esos números: qué se corrigió, quién y por qué. */
export function avisoDeCorreccion(d: DatosAviso): { titulo: string; texto: string } {
  const codigo = d.producto.split(" · ")[0] || d.producto;
  const delta = d.despues - d.antes;
  const efecto = d.sinInventario ? "No se tocó el inventario (ya estaba contado)." : `El inventario ${d.bodega ? `de ${d.bodega} ` : ""}${delta > 0 ? "sube" : "baja"} ${entero(Math.abs(delta))} u.`;
  return {
    titulo: `${PREFIJO_CORRECCION} · ${d.compra} · ${codigo}`.slice(0, 200),
    texto: `${d.quien} cambió lo recibido de ${d.producto} de ${entero(d.antes)} a ${entero(d.despues)} u. ${efecto} Motivo: ${d.motivo}`.slice(0, 500),
  };
}
