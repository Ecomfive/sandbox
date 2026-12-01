// «Sobre el producto» en la ficha del pedido (1 dic 2026, pedido de Jhokser): los asesores preguntan una y otra vez qué es el producto, cómo se usa, cada cuánto se toma, cuándo
// se pausa, si la cortadora es de hojilla o de hilo… La IA lee lo que ya dicen del producto la tienda de Shopify (descripción e imágenes: Oferfy trabaja solo con imágenes) y iComfly,
// y arma las preguntas que el cliente puede hacer con sus respuestas, una sola vez por producto; el asesor las ve junto a los productos del pedido. **No inventa**: lo que no está en
// las fuentes (sobre todo dosis, frecuencia, pausas y precauciones de un suplemento) queda en «Falta confirmar»; si el asesor pregunta algo que no está, la IA le sugiere una
// respuesta marcada como sugerida y la pregunta queda abierta para que alguien del equipo la confirme. Lógica pura (el pedido a la IA y la lectura de lo que contesta), con prueba;
// la base y las llamadas viven en `ficha-producto-datos.ts`.

import type { EntradaTexto } from "@/lib/publicaciones/ia/openai";

/** De dónde sale cada respuesta de la ficha. */
export type OrigenRespuesta = "tienda" | "imagen" | "icomfly" | "equipo" | "internet" | "sugerida";

export const ETIQUETA_ORIGEN: Record<OrigenRespuesta, string> = {
  tienda: "Dice la tienda",
  imagen: "Dice la imagen del producto",
  icomfly: "Dice iComfly",
  equipo: "Lo averiguó el equipo",
  internet: "Investigada en internet y elegida por el equipo",
  sugerida: "Sugerida: falta confirmarla",
};

export interface PreguntaProducto {
  pregunta: string;
  respuesta: string;
  origen: OrigenRespuesta;
  /** Quién la puso o la corrigió (las que escribe el equipo). */
  por?: string | null;
}

export interface FichaProducto {
  /** Qué es el producto, en una o dos frases. */
  resumen: string;
  preguntas: PreguntaProducto[];
  /** Lo que un cliente podría preguntar y las fuentes no dicen (por ejemplo, la dosis o cada cuánto pausar). */
  faltan: string[];
}

/** Un texto con su origen, tal como se le pasa a la IA. */
export interface FuenteTexto {
  /** «Shopify · Kenku», «iComfly · Nuvo»… */
  etiqueta: string;
  texto: string;
  /** El origen que se le anota a lo que salga de aquí. */
  origen: Exclude<OrigenRespuesta, "equipo" | "internet" | "sugerida">;
}

export const MAX_PREGUNTAS = 14;
export const MAX_FALTAN = 8;
const MAX_TEXTO_FUENTE = 3500;
const MAX_IMAGENES = 8;

/** El texto de una descripción de Shopify (HTML) como texto plano, sin etiquetas ni enlaces, para pasárselo a la IA. */
export function textoPlano(html: string | null | undefined): string {
  return String(html ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/tr)\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Solo imágenes públicas de la red de archivos de Shopify; sin repetidas y con tope. */
export function imagenesValidas(urls: readonly string[]): string[] {
  const salida: string[] = [];
  for (const u of urls) {
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" || !/(^|\.)shopify\.com$|(^|\.)shopifycdn\.com$/i.test(url.hostname)) continue;
    const limpia = `${url.origin}${url.pathname}${url.search}`;
    if (!salida.includes(limpia)) salida.push(limpia);
    if (salida.length >= MAX_IMAGENES) break;
  }
  return salida;
}

const ESTANDAR = [
  "¿Qué es y para qué sirve?",
  "¿Cómo se usa?",
  "¿Cada cuánto y por cuánto tiempo se usa o se toma?",
  "¿Cuándo se debe pausar y cuánto antes de volver a empezar?",
  "¿Qué trae o qué incluye? (cantidad, medidas, tamaño, colores)",
  "¿De qué tipo o material es? (por ejemplo, si una cortadora es de hojilla o de hilo, o si un producto es de tela o de plástico)",
  "¿Precauciones o quién no debe usarlo?",
  "¿Cuándo se ven resultados?",
  "¿Cómo se guarda o se cuida?",
];

/** El pedido a la IA para armar la ficha de un producto. Solo van el nombre del producto, lo que dicen las fuentes y las imágenes (nada de clientes). */
export function pedidoFichaProducto(d: { nombre: string; paisNombre: string; fuentes: readonly FuenteTexto[]; imagenes: readonly string[] }): EntradaTexto {
  const instrucciones = [
    `Eres una asesora de atención al cliente de una tienda en línea de ${d.paisNombre}. Vas a preparar la ficha de un producto para que las asesoras contesten rápido lo que los clientes preguntan.`,
    "Reglas:",
    "- Usa SOLO lo que dicen los textos y las imágenes que te paso (ahí puede haber información en la imagen: cómo tomarlo, modo de uso, características; léela). No uses lo que sepas del producto de otras fuentes.",
    "- Cada respuesta lleva su origen: «tienda» si sale del texto de una tienda, «imagen» si sale de una imagen del producto, «icomfly» si sale del texto de iComfly.",
    "- Si una respuesta no está en las fuentes, NO la inventes ni la deduzcas: ponla en «faltan» (como la pregunta que el cliente haría). Esto vale sobre todo para dosis, frecuencia, tiempo de uso, pausas, precauciones y contraindicaciones de suplementos o productos de salud: solo si lo dicen las fuentes, tal cual.",
    "- No prometas resultados ni cures ni trates enfermedades: si la fuente lo dice, escríbelo como lo dice («según la tienda: …»), sin reforzarlo.",
    "- Respuestas cortas y claras, en español, como se las diría una asesora a un cliente por WhatsApp. Sin viñetas largas y sin enlaces.",
    `- Preguntas que sueles cubrir si hay información: ${ESTANDAR.join(" · ")}. Agrega las que tengan sentido para este producto. Máximo ${MAX_PREGUNTAS} preguntas y ${MAX_FALTAN} en «faltan».`,
    "- Las preguntas de la lista son una guía, no un formulario: SOLO las que tengan sentido para ESTE tipo de producto, tanto en «preguntas» como en «faltan». No preguntes cada cuánto se toma, cuándo se pausa o cuándo se ven resultados de algo que no se toma ni se aplica (una cortadora, un tapete, un irrigador); para esos productos pregunta lo que sí importa (cómo se monta, medidas, batería o energía, accesorios, garantía, cuidado). En «faltan» solo lo que un cliente de este producto de verdad podría preguntar y las fuentes no dicen.",
    "- Si dos fuentes se contradicen, di las dos en la respuesta y que la asesora confirme.",
    "Responde SOLO un JSON, sin texto antes ni después: {\"resumen\": \"qué es el producto en una o dos frases\", \"preguntas\": [{\"pregunta\": \"…\", \"respuesta\": \"…\", \"origen\": \"tienda|imagen|icomfly\"}], \"faltan\": [\"…\"]}",
  ].join("\n");
  const fuentes = d.fuentes
    .map((f) => `--- ${f.etiqueta} (origen «${f.origen}») ---\n${f.texto.slice(0, MAX_TEXTO_FUENTE) || "(sin texto)"}`)
    .join("\n\n");
  const texto = [`Producto: ${d.nombre}`, fuentes || "(las tiendas no traen texto del producto: usa las imágenes)", d.imagenes.length ? `Imágenes del producto adjuntas: ${d.imagenes.length} (origen «imagen»).` : "No hay imágenes."].join("\n\n");
  return { instrucciones, texto, imagenes: [...d.imagenes] };
}

/**
 * Una respuesta para decírsela al cliente: sin enlaces ni citas de la búsqueda en internet («([sitio](https://…))»), sin paréntesis vacíos y, si pasa del largo, cortada
 * al final de una frase (1 dic 2026: la IA metía los enlaces dentro del texto y la respuesta salía larguísima).
 */
export function respuestaNatural(v: unknown, max: number): string {
  let t = typeof v === "string" ? v : "";
  t = t
    .replace(/\(\s*\[[^\]]*\]\(\s*https?:\/\/[^)]*\)\s*\)/gi, " ")
    .replace(/\[([^\]]+)\]\(\s*[^)]*\)/g, "$1")
    .replace(/\(?\s*https?:\/\/\S+/gi, " ")
    // Una cita que la respuesta dejó cortada al final.
    .replace(/\(?\s*\[[^\]]*\]?\(?[^)]*$/, " ")
    .replace(/\(\s*\)/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const punto = Math.max(corte.lastIndexOf(". "), corte.lastIndexOf("? "), corte.lastIndexOf("! "));
  if (punto >= max * 0.4) return corte.slice(0, punto + 1).trim();
  const espacio = corte.lastIndexOf(" ");
  return `${corte.slice(0, espacio > 0 ? espacio : max).trim()}…`;
}

const limpiar = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
const ORIGENES_IA: OrigenRespuesta[] = ["tienda", "imagen", "icomfly"];

/** Lee y valida lo que contesta la IA; null si no sirve. Todo se vuelve a limpiar y se limita. */
export function leerFichaProducto(texto: string): FichaProducto | null {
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
  const resumen = limpiar(j.resumen, 400);
  const preguntas: PreguntaProducto[] = [];
  for (const p of Array.isArray(j.preguntas) ? (j.preguntas as unknown[]) : []) {
    const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
    const pregunta = limpiar(o.pregunta, 200);
    const respuesta = respuestaNatural(o.respuesta, 700);
    const origen = String(o.origen ?? "").toLowerCase() as OrigenRespuesta;
    if (!pregunta || !respuesta) continue;
    // Lo que la IA dice de otra forma («sugerida», «equipo»…) no cuenta como sacado de las fuentes: se vuelve «tienda» solo si es una de las tres; si no, se descarta.
    if (!ORIGENES_IA.includes(origen)) continue;
    if (!preguntas.some((x) => x.pregunta.toLowerCase() === pregunta.toLowerCase())) preguntas.push({ pregunta, respuesta, origen });
    if (preguntas.length >= MAX_PREGUNTAS) break;
  }
  const faltan = (Array.isArray(j.faltan) ? (j.faltan as unknown[]) : []).map((x) => limpiar(x, 200)).filter(Boolean).slice(0, MAX_FALTAN);
  if (!resumen && !preguntas.length) return null;
  return { resumen, preguntas, faltan };
}

/** El pedido para contestar la pregunta de una asesora con lo que ya dice la ficha. */
export function pedidoPreguntaProducto(d: { nombre: string; ficha: FichaProducto; pregunta: string }): EntradaTexto {
  const instrucciones = [
    "Eres una asesora de atención al cliente. Una compañera te hace una pregunta sobre un producto que un cliente quiere o ya compró.",
    "- Si la ficha del producto contesta la pregunta, contéstala con lo que dice («ficha»), corto, listo para decírselo al cliente por WhatsApp.",
    "- Contesta directo a lo que preguntó, en una o dos frases, sin enlaces.",
    "- Si la ficha NO la contesta, sugiere una respuesta prudente y general («sugerida») y dilo claro: que no está confirmada. En dosis, frecuencia, pausas, precauciones o contraindicaciones NO des números ni indicaciones médicas: sugiere pedirle al cliente que siga lo que dice el empaque y, si tiene una condición de salud o toma medicamentos, que consulte a su médico, y deja la pregunta para que el equipo la confirme.",
    "- Nunca inventes datos del producto que no estén en la ficha (medidas, ingredientes, materiales).",
    "Responde SOLO un JSON, sin texto antes ni después: {\"respuesta\": \"…\", \"origen\": \"ficha|sugerida\"}",
  ].join("\n");
  const ficha = [
    `Resumen: ${d.ficha.resumen || "(sin resumen)"}`,
    ...d.ficha.preguntas.map((p) => `P: ${p.pregunta}\nR: ${p.respuesta}`),
    d.ficha.faltan.length ? `Sin confirmar: ${d.ficha.faltan.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { instrucciones, texto: `Producto: ${d.nombre}\n\nFicha:\n${ficha}\n\nPregunta de la asesora: ${d.pregunta}`, imagenes: [] };
}

export interface RespuestaPregunta {
  respuesta: string;
  /** «ficha»: sale de la ficha; «sugerida»: la IA propone y falta confirmarla. */
  origen: "ficha" | "sugerida";
}

export function leerRespuestaPregunta(texto: string): RespuestaPregunta | null {
  const t = String(texto ?? "");
  const ini = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (ini < 0 || fin <= ini) return null;
  try {
    const j = JSON.parse(t.slice(ini, fin + 1)) as Record<string, unknown>;
    const respuesta = respuestaNatural(j.respuesta, 600);
    if (!respuesta) return null;
    // Ante la duda, sugerida: lo que no dice claro «ficha» necesita confirmación.
    return { respuesta, origen: String(j.origen ?? "").toLowerCase() === "ficha" ? "ficha" : "sugerida" };
  } catch {
    return null;
  }
}

/** Una pregunta que una asesora hizo, para limpiarla antes de guardarla (sin teléfonos ni correos: es del producto, no del cliente). */
export function limpiarPregunta(v: unknown): string {
  return limpiar(v, 300)
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "")
    .replace(/\+?\d[\d\s().-]{7,}\d/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Las respuestas que puso una persona del equipo: se conservan al armar la ficha de nuevo. */
export const esDelEquipo = (p: Pick<PreguntaProducto, "origen">) => p.origen === "equipo" || p.origen === "internet";

/**
 * La ficha con la respuesta de una persona del equipo (averiguada por ella o elegida entre las que encontró la IA en internet): se agrega arriba, o reemplaza la que ya había
 * de esa pregunta (también para **corregir** una respuesta), y la pregunta deja de estar en «faltan».
 */
export function conRespuestaDelEquipo(ficha: FichaProducto, pregunta: string, respuesta: string, opciones: { origen?: "equipo" | "internet"; por?: string | null } = {}): FichaProducto {
  const p = limpiar(pregunta, 200);
  const r = limpiar(respuesta, 700);
  const clave = p.toLowerCase();
  const resto = ficha.preguntas.filter((x) => x.pregunta.toLowerCase() !== clave);
  const nueva: PreguntaProducto = { pregunta: p, respuesta: r, origen: opciones.origen ?? "equipo", por: opciones.por ? limpiar(opciones.por, 120) : null };
  return {
    ...ficha,
    preguntas: [nueva, ...resto].slice(0, MAX_PREGUNTAS + 20),
    faltan: ficha.faltan.filter((f) => f.toLowerCase() !== clave),
  };
}

export interface CandidataInvestigada {
  respuesta: string;
  /** De qué página salió, en una frase corta («Fabricante», «Blog de salud»). */
  fuente: string;
}

/** El pedido para investigar en internet una pregunta que la ficha no contesta. La IA busca y propone posibles respuestas; la persona decide. */
export function pedidoInvestigarPregunta(d: { nombre: string; paisNombre: string; resumen: string; pregunta: string }): EntradaTexto {
  const instrucciones = [
    `Eres una asesora de atención al cliente de una tienda en línea de ${d.paisNombre}. Una compañera necesita contestarle a un cliente algo sobre un producto y la ficha del producto no lo dice. Busca en internet (página del fabricante o del proveedor, tiendas serias, fichas técnicas) y propone hasta 3 posibles respuestas.`,
    "Reglas:",
    "- Cada respuesta debe salir de lo que encontraste: no inventes. Si las fuentes se contradicen, da una respuesta por cada versión. Si no encuentras nada confiable, devuelve la lista vacía.",
    "- Cada respuesta contesta DIRECTAMENTE lo que pregunta el cliente, como lo diría una asesora por WhatsApp: una o dos frases cortas (máximo 300 caracteres), en español, sin explicar lo que no preguntó. Si la cifra cambia según el modelo, da el dato más usual o el rango en una frase. NUNCA pongas enlaces, URL, citas entre paréntesis ni nombres de páginas dentro de la respuesta: la página va solo en «fuente» (su nombre, corto, sin enlace).",
    "- En dosis, frecuencia, pausas, precauciones o contraindicaciones de suplementos o productos de salud, solo repite lo que diga una fuente seria (fabricante, etiqueta, ficha técnica), tal cual; no deduzcas ni des consejos médicos propios. No prometas resultados ni cures.",
    "- Si es el mismo producto que dice la ficha pero la fuente habla de otro modelo o marca, dilo en la respuesta.",
    'Responde SOLO un JSON, sin texto antes ni después: {"candidatas": [{"respuesta": "…", "fuente": "…"}]}',
  ].join("\n");
  return { instrucciones, texto: `Producto: ${d.nombre}\nQué es (según la ficha): ${d.resumen || "(sin resumen)"}\n\nPregunta del cliente: ${d.pregunta}`, imagenes: [] };
}

/** Lee las posibles respuestas de la IA; lista vacía si no hay o no sirven. Todo se limpia y se limita. */
export function leerCandidatas(texto: string): CandidataInvestigada[] {
  const t = String(texto ?? "");
  const ini = t.indexOf("{");
  const fin = t.lastIndexOf("}");
  if (ini < 0 || fin <= ini) return [];
  try {
    const j = JSON.parse(t.slice(ini, fin + 1)) as Record<string, unknown>;
    const salida: CandidataInvestigada[] = [];
    for (const c of Array.isArray(j.candidatas) ? (j.candidatas as unknown[]) : []) {
      const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
      const respuesta = respuestaNatural(o.respuesta, 350);
      if (respuesta.length < 3 || salida.some((x) => x.respuesta.toLowerCase() === respuesta.toLowerCase())) continue;
      salida.push({ respuesta, fuente: respuestaNatural(o.fuente, 120) });
      if (salida.length >= 3) break;
    }
    return salida;
  } catch {
    return [];
  }
}
