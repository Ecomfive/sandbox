// Las tareas que la IA crea sola al leer un chat (3 dic 2026, pedido de Jhokser: «que el sistema detecte las tareas y él mismo las cree»). Los tipos salen de lo
// que el equipo ya anota a mano (avisar cuando llegue un producto, mandar la ficha o un video, una cotización). Aquí, sin base ni red: lo que se le pide a la IA,
// cómo se revisa lo que contesta y cuándo una tarea repite otra. Prueba: tareas-ia.test.ts.

import { textoParaIA, type MensajeActividad } from "@/lib/whatsapp/actividad";

export const TIPOS_TAREA_IA = {
  llegada: "Avisar cuando llegue un producto",
  material: "Mandar la ficha técnica, un video, fotos o los ingredientes de un producto",
  cotizacion: "Preparar una cotización o dar seguimiento a una",
  consulta: "Averiguar algo con bodega, compras o administración y responderle",
} as const;

/** Como mucho, tantas tareas nuevas por lectura de un chat. */
export const MAX_TAREAS_IA = 2;
/** Cuántos mensajes del final del chat se leen. */
export const MENSAJES_PARA_TAREAS = 25;

export interface TareaDetectada {
  titulo: string;
  detalle: string | null;
}

export function pedidoTareas(mensajes: readonly MensajeActividad[], abiertas: readonly string[]): { instrucciones: string; texto: string } {
  const tipos = Object.entries(TIPOS_TAREA_IA).map(([k, v]) => `- ${k}: ${v}`).join("\n");
  return {
    instrucciones: `Lees un chat de WhatsApp entre un cliente (dropshipper) y el equipo de Ecomfive, que le vende productos. Dices si quedó algo PENDIENTE de parte del equipo, para anotarlo como tarea y que no se olvide.

Solo hay tarea si el cliente pidió algo, o el equipo prometió algo, y en la conversación todavía NO se le entregó ni respondió. Los tipos que cuentan:
${tipos}

No es tarea: saludos, agradecimientos, un pedido o pago normal, una pregunta ya contestada, algo ya enviado, o lo que espera una respuesta del cliente. Ante la duda, no hay tarea.
No repitas ni reformules ninguna de las tareas ya anotadas.

Responde SOLO con JSON: {"tareas":[{"titulo":"verbo en infinitivo y el producto o el asunto, máximo 90 caracteres","detalle":"una frase con lo que pidió o se prometió"}]}. Como mucho ${MAX_TAREAS_IA}. Si no hay nada pendiente: {"tareas":[]}.`,
    texto: `Tareas ya anotadas para este cliente:\n${abiertas.length ? abiertas.map((t) => `- ${t}`).join("\n") : "(ninguna)"}\n\nConversación (la más reciente al final):\n${mensajes.map((m) => `${m.direccion === "entrante" ? "Cliente" : "Equipo"}: ${textoParaIA(m)}`).join("\n")}`,
  };
}

const limpio = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Lo que contestó la IA, revisado: solo tareas con título de verdad. Cualquier otra cosa (texto suelto, JSON roto) = ninguna. */
export function leerTareasIA(texto: string): TareaDetectada[] {
  const ini = texto.indexOf("{");
  const fin = texto.lastIndexOf("}");
  if (ini < 0 || fin <= ini) return [];
  let j: unknown;
  try {
    j = JSON.parse(texto.slice(ini, fin + 1));
  } catch {
    return [];
  }
  const lista = (j as { tareas?: unknown }).tareas;
  if (!Array.isArray(lista)) return [];
  const salida: TareaDetectada[] = [];
  for (const x of lista) {
    const titulo = limpio((x as { titulo?: unknown })?.titulo, 120).replace(/[.\s]+$/, "");
    if (titulo.length < 8) continue;
    salida.push({ titulo, detalle: limpio((x as { detalle?: unknown }).detalle, 300) || null });
    if (salida.length === MAX_TAREAS_IA) break;
  }
  return salida;
}

// Las palabras que no distinguen una tarea de otra: «mandar la ficha de X» y «enviarle ficha de X» son la misma.
const VACIAS = new Set(["avisar", "avisarle", "mandar", "mandarle", "enviar", "enviarle", "cuando", "llegue", "llego", "llegada", "producto", "cliente", "del", "los", "las", "una", "que", "con", "para", "por", "sobre", "sus"]);
const claves = (t: string) => new Set(t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((p) => p.length >= 3 && !VACIAS.has(p)));

/** ¿Esa tarea ya está anotada (abierta o hecha hace poco)? Comparten la mayoría de las palabras que dicen de qué es. */
export function esTareaRepetida(titulo: string, anotadas: readonly string[]): boolean {
  const nueva = claves(titulo);
  if (!nueva.size) return true;
  return anotadas.some((a) => {
    const otra = claves(a);
    const comunes = [...nueva].filter((p) => otra.has(p)).length;
    return comunes > 0 && comunes / Math.min(nueva.size, otra.size) >= 0.6;
  });
}
