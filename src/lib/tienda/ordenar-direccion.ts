// «Ordenar la dirección con IA» (1 dic 2026, pedido de Jhokser, como en la app de Jorge): el cliente escribe la dirección como puede («casa azul frente al super, bella vista cerca de la iglesia»)
// y la IA la ordena para la guía: dice qué le falta y propone el corregimiento y la dirección en el orden que pide despacho. No inventa: solo reordena y limpia lo que está escrito. La asesora
// decide con «Usar dirección». Lógica pura (el pedido a la IA y la lectura de su respuesta), con prueba; la llamada vive en `gestion-actions.ts`.

import { CORREGIMIENTOS_DISTRITO_PANAMA } from "@/lib/confirmacion-ia/geografia";
import type { EntradaTexto } from "@/lib/publicaciones/ia/openai";

export interface DireccionOrdenada {
  /** La dirección tiene lo que despacho necesita (corregimiento, calle o sector, casa o edificio y una referencia). */
  completa: boolean;
  /** Lo que falta, en palabras cortas («número de casa o edificio»). Vacío si está completa. */
  falta: string[];
  /** El corregimiento (o ciudad) que se deduce; vacío si no se puede saber. */
  corregimiento: string;
  /** La dirección exacta ordenada para la guía. */
  direccion: string;
  /** Una frase de lo que se cambió o se dedujo. */
  nota: string;
}

const MAX_DIRECCION = 255;
const MAX_CORREGIMIENTO = 120;

/** Los corregimientos que la IA puede usar como referencia en el país; sin lista, solo lo que escribió el cliente. */
function referencias(codigoPais: string): string {
  if (codigoPais.toUpperCase() === "PA") return `Corregimientos del distrito de Panamá (referencia, para escribir bien el nombre si el cliente lo escribió mal): ${CORREGIMIENTOS_DISTRITO_PANAMA.join(", ")}. Fuera de ahí puede ser San Miguelito, Panamá Oeste (Arraiján, La Chorrera…), Colón u otra provincia.`;
  return "";
}

/** El pedido a la IA. Va solo la dirección, el corregimiento y la nota del cliente: nunca su nombre, teléfono ni correo. */
export function pedidoOrdenarDireccion(d: { paisNombre: string; codigoPais: string; corregimiento: string | null; direccion: string | null; notaCliente: string | null }): EntradaTexto {
  const instrucciones = [
    `Eres una asesora de despacho de ${d.paisNombre}. El cliente escribió su dirección de entrega como pudo y tienes que dejarla ordenada para la guía de la transportadora.`,
    "Reglas:",
    "- Usa SOLO lo que está escrito (dirección, corregimiento y nota del cliente). No inventes calles, números, edificios ni referencias. Si algo no está, queda en «falta».",
    "- Corrige ortografía y mayúsculas, quita relleno («por favor», emojis, saludos) y repeticiones. Conserva todas las referencias útiles (color de la casa, «frente a…», «al lado de…»).",
    "- Orden de la dirección ordenada: calle, avenida, sector o urbanización; casa, edificio y apartamento; referencias para llegar. Todo en una sola línea separada por comas.",
    "- El corregimiento va aparte. Si el campo de corregimiento está vacío pero la dirección lo dice, sácalo de ahí. Si dicen un barrio que sabes a qué corregimiento pertenece, puedes proponerlo, pero solo si estás seguro.",
    "- «completa» es true solo si hay corregimiento o ciudad, calle o sector, casa o edificio, y al menos una referencia o una descripción con la que el repartidor pueda llegar. Si no, false y «falta» dice qué (por ejemplo: «corregimiento», «calle o sector», «número de casa o edificio», «una referencia para llegar»).",
    "- Si el cliente puso un teléfono o un correo dentro de la dirección, no lo repitas.",
    `La dirección ordenada tiene como máximo ${MAX_DIRECCION} caracteres y el corregimiento ${MAX_CORREGIMIENTO}.`,
    "Responde SOLO un JSON, sin texto antes ni después: {\"completa\": true|false, \"falta\": [\"…\"], \"corregimiento\": \"…\", \"direccion\": \"…\", \"nota\": \"una frase corta de lo que cambiaste\"}",
    referencias(d.codigoPais),
  ]
    .filter(Boolean)
    .join("\n");
  const texto = [`Corregimiento o ciudad escrito: ${d.corregimiento?.trim() || "(vacío)"}`, `Dirección escrita: ${d.direccion?.trim() || "(vacía)"}`, `Nota del cliente: ${d.notaCliente?.trim() || "(sin nota)"}`].join("\n");
  return { instrucciones, texto, imagenes: [] };
}

const limpiar = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Lee y valida la respuesta de la IA; null si no sirve. Todo lo que llega se vuelve a limpiar. */
export function leerOrdenarDireccion(texto: string): DireccionOrdenada | null {
  const t = String(texto ?? "");
  const ini = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (ini < 0 || fin <= ini) return null;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(t.slice(ini, fin + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof j.completa !== "boolean") return null;
  const direccion = limpiar(j.direccion, MAX_DIRECCION);
  if (direccion.length < 5) return null;
  const falta = (Array.isArray(j.falta) ? j.falta : []).map((x) => limpiar(x, 80)).filter(Boolean).slice(0, 6);
  // Una dirección sin lo que falta no puede estar «completa» y al revés.
  const completa = j.completa && falta.length === 0;
  return { completa, falta: completa ? [] : falta.length ? falta : ["más datos para llegar"], corregimiento: limpiar(j.corregimiento, MAX_CORREGIMIENTO), direccion, nota: limpiar(j.nota, 200) };
}

/** ¿Lo propuesto cambia algo de lo que ya tiene el pedido? Sin cambios no hay nada que usar. */
export function cambiaDireccion(actual: { direccion: string | null; corregimiento: string | null }, p: Pick<DireccionOrdenada, "direccion" | "corregimiento">): boolean {
  const n = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLocaleLowerCase("es");
  return n(actual.direccion) !== n(p.direccion) || (n(p.corregimiento) !== "" && n(actual.corregimiento) !== n(p.corregimiento));
}
