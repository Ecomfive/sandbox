// Despacho › pistoleo y guías de Servientrega (22 dic 2026, punto 13 del pedido de Reportería de pedidos). Reglas puras: los tipos de lectura con su
// color y su explicación, cómo se limpia lo que lee la pistola, a qué guía va cada asignación y cómo se arma la guía para copiar o descargar.

export type TipoPistoleo =
  | "asignacion_servientrega"
  | "asignacion_servientrega_cambio"
  | "devolucion_servientrega"
  | "devolucion_delivery"
  | "no_salio";

export type GrupoPistoleo = "asignacion" | "devolucion" | "no_salio";

export interface DefTipo {
  id: TipoPistoleo;
  etiqueta: string;
  grupo: GrupoPistoleo;
  /** El aviso de color que explica el tipo (se mantiene a la vista, pedido del equipo). */
  explicacion: string;
}

export const TIPOS_PISTOLEO: DefTipo[] = [
  {
    id: "asignacion_servientrega",
    etiqueta: "Asignación Servientrega",
    grupo: "asignacion",
    explicacion: "El pedido sale hoy al interior con Servientrega. Va a la guía Recaudo (contra entrega) o Pagado (ya pagado).",
  },
  {
    id: "asignacion_servientrega_cambio",
    etiqueta: "Asignación Servientrega (cambio)",
    grupo: "asignacion",
    explicacion: "Sale con Servientrega un cambio de un pedido que ya se entregó. Va a la guía Cambios.",
  },
  {
    id: "devolucion_servientrega",
    etiqueta: "Devolución Servientrega",
    grupo: "devolucion",
    explicacion: "El paquete volvió a despacho desde Servientrega (el cliente no lo recibió).",
  },
  {
    id: "devolucion_delivery",
    etiqueta: "Devolución delivery",
    grupo: "devolucion",
    explicacion: "El paquete volvió a despacho desde un repartidor de ciudad.",
  },
  {
    id: "no_salio",
    etiqueta: "No salió (ticket anulado)",
    grupo: "no_salio",
    explicacion: "Se imprimió el ticket pero el pedido no salió, o el cliente ya no lo quiere y se desarmó: queda en despacho y el producto se libera.",
  },
];

export const ETIQUETA_GRUPO: Record<GrupoPistoleo, string> = {
  asignacion: "Asignación",
  devolucion: "Devolución",
  no_salio: "No salió",
};

export function esTipoPistoleo(x: unknown): x is TipoPistoleo {
  return typeof x === "string" && TIPOS_PISTOLEO.some((t) => t.id === x);
}

export function defTipo(tipo: TipoPistoleo): DefTipo {
  return TIPOS_PISTOLEO.find((t) => t.id === tipo) ?? TIPOS_PISTOLEO[0];
}

/**
 * Lo que leyó la pistola, limpio: sin espacios ni «#» delante, en mayúsculas y solo letras, números y guiones (los pedidos de ClickSi llevan
 * «CS»). null si no queda nada que buscar o es demasiado largo para ser un pedido.
 */
export function normalizarNumero(texto: string): string | null {
  const limpio = texto.trim().toUpperCase().replace(/^#+/, "").replace(/\s+/g, "");
  if (!limpio || limpio.length > 30 || !/^[A-Z0-9-]+$/.test(limpio)) return null;
  return limpio;
}

/**
 * El aviso cuando una devolución se lee en la sección equivocada: dice qué debería ser según cómo salió el pedido. Null si cuadra o si no se sabe cómo
 * salió (o si salió de las dos formas).
 */
export function avisoDeSeccion(tipo: TipoPistoleo, salio: { servientrega: boolean; ciudad: boolean }): string | null {
  if (tipo === "devolucion_delivery" && salio.servientrega && !salio.ciudad) return "salió con Servientrega, no con un repartidor: va en «Devolución Servientrega»";
  if (tipo === "devolucion_servientrega" && salio.ciudad && !salio.servientrega) return "salió con un repartidor, no con Servientrega: va en «Devolución delivery»";
  return null;
}

export type TipoGuia = "recaudo" | "pagado" | "cambios";

export const ETIQUETA_GUIA: Record<TipoGuia, string> = { recaudo: "Recaudo", pagado: "Pagado", cambios: "Cambios" };

/** A qué guía de Servientrega va una lectura (solo las asignaciones a Servientrega; las demás no llevan guía). */
export function guiaDe(tipo: TipoPistoleo, pagado: boolean): TipoGuia | null {
  if (tipo === "asignacion_servientrega_cambio") return "cambios";
  if (tipo === "asignacion_servientrega") return pagado ? "pagado" : "recaudo";
  return null;
}

/** Lo que se necesita de cada lectura para la guía. */
export interface LecturaGuia {
  numero: string;
  tienda: string;
  destinatario: string | null;
  telefono: string | null;
  direccion: string | null;
  corregimiento: string | null;
  provincia: string | null;
  /** Lo que cobra Servientrega al entregar (solo en Recaudo). */
  valorRecaudo: number | null;
  /** Los SKU del pedido, con la cantidad si es más de una. */
  sku: string | null;
  notas: string | null;
}

const sinAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const PROVINCIAS_PANAMA = ["BOCAS DEL TORO", "CHIRIQUI", "COCLE", "COLON", "DARIEN", "HERRERA", "LOS SANTOS", "PANAMA", "PANAMA OESTE", "VERAGUAS", "GUNA YALA", "EMBERA", "NGOBE BUGLE"];

/** Lugares que son de una sola provincia: sirven cuando Shopify no la trae. Los que se repiten (San Miguel, Santa Ana…) no están. */
const PROVINCIA_DE_LUGAR: Record<string, string> = {
  DAVID: "CHIRIQUI", BUGABA: "CHIRIQUI", BOQUETE: "CHIRIQUI", BARU: "CHIRIQUI", "PUERTO ARMUELLES": "CHIRIQUI", DOLEGA: "CHIRIQUI", VOLCAN: "CHIRIQUI",
  SANTIAGO: "VERAGUAS", "SANTIAGO DE VERAGUAS": "VERAGUAS", ATALAYA: "VERAGUAS", SONA: "VERAGUAS",
  CHITRE: "HERRERA", OCU: "HERRERA", PARITA: "HERRERA",
  "LAS TABLAS": "LOS SANTOS", "LA VILLA DE LOS SANTOS": "LOS SANTOS", GUARARE: "LOS SANTOS", TONOSI: "LOS SANTOS",
  PENONOME: "COCLE", AGUADULCE: "COCLE", ANTON: "COCLE", NATA: "COCLE",
  CHANGUINOLA: "BOCAS DEL TORO", ALMIRANTE: "BOCAS DEL TORO",
  "LA CHORRERA": "PANAMA OESTE", CHORRERA: "PANAMA OESTE", ARRAIJAN: "PANAMA OESTE", CAPIRA: "PANAMA OESTE", CHAME: "PANAMA OESTE",
  CHEPO: "PANAMA", "SAN MIGUELITO": "PANAMA", "CIUDAD DE PANAMA": "PANAMA", METETI: "DARIEN",
};

/** Shopify nombra Panamá Oeste también en inglés. */
const limpiarProvincia = (t: string | null) => sinAcentos(t ?? "").replace(/^PROVINCIA (DE )?/, "").replace(/^WEST PANAMA$/, "PANAMA OESTE");

/**
 * La provincia del corregimiento o la ciudad («Penonomé», «David, Chiriquí»), si es de una sola. «Panamá» a secas no aclara si es Panamá u Oeste.
 * Hay lugares con nombre de provincia que son de otra: Barrio Colón y Herrera son corregimientos de La Chorrera (Panamá Oeste) e Isla Colón es de Bocas del Toro.
 */
function provinciaDeLugar(corregimiento: string | null): string | null {
  const c = sinAcentos(corregimiento ?? "");
  if (PROVINCIA_DE_LUGAR[c]) return PROVINCIA_DE_LUGAR[c];
  // El ejemplo del formulario de la tienda («David, Arraiján, Chorrera») que el cliente dejó escrito no es un lugar.
  if (/VID ARRAIJAN CHORRERA\b/.test(c)) return null;
  if (/\bISLA COLON\b/.test(c)) return "BOCAS DEL TORO";
  if (/\bCHORRERA\b/.test(c) || /\bBARRIO COLON$/.test(c)) return "PANAMA OESTE";
  // «Herrera» a secas puede ser la provincia o el corregimiento de La Chorrera: la dice la persona.
  if (/^(.*\bCORREGIMIENTO (DE )?)?HERRERA$/.test(c)) return null;
  return PROVINCIAS_PANAMA.find((p) => p !== "PANAMA" && (c === p || c.endsWith(` ${p}`))) ?? null;
}

/** La provincia como la pide Servientrega («CHIRIQUI»). Sin la de Shopify, la del corregimiento o la ciudad si es de una sola provincia; si no, null. */
export function provinciaDeGuia(provincia: string | null, corregimiento: string | null): string | null {
  return limpiarProvincia(provincia) || provinciaDeLugar(corregimiento);
}

/**
 * La provincia guardada no es la del corregimiento: pasa cuando se corrige la dirección, porque la provincia de antes se queda. Solo avisa: la guía sale con la guardada y
 * decide la persona. Un lugar que no está en la lista, o que se repite en varias provincias, no se juzga.
 */
export function provinciaQueNoCoincide(provincia: string | null, corregimiento: string | null): { guardada: string; delLugar: string } | null {
  const guardada = limpiarProvincia(provincia);
  if (!guardada) return null;
  if (sinAcentos(corregimiento ?? "") === "PANAMA") return guardada.startsWith("PANAMA") ? null : { guardada, delLugar: "PANAMA" };
  const delLugar = provinciaDeLugar(corregimiento);
  return delLugar && delLugar !== guardada ? { guardada, delLugar } : null;
}

/** El teléfono sin el código de Panamá ni signos: «+507 6912-1041» → «69121041». */
export function telefonoDeGuia(telefono: string | null): string | null {
  const d = (telefono ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (!d) return null;
  return /^507\d{7,8}$/.test(d) ? d.slice(3) : d;
}

/**
 * Las columnas de la carga de Servientrega, en su orden (23 dic 2026, las pasó María José). Lo que Oceans no usa va vacío; kilos, piezas, valor
 * declarado y medidas llevan siempre el mismo valor. El sistema no guarda el distrito del cliente: queda para completar a mano.
 */
export const COLUMNAS_GUIA: { titulo: string; valor: (l: LecturaGuia, guia: TipoGuia) => string | number | null; dinero?: boolean }[] = [
  { titulo: "OP", valor: () => null },
  { titulo: "OFICINA", valor: () => null },
  { titulo: "CUENTA", valor: () => null },
  { titulo: "FACTURA", valor: (l) => `#${l.numero.replace(/^#+/, "")}` },
  { titulo: "NOMBRE", valor: (l) => l.destinatario },
  { titulo: "DIRECCION", valor: (l) => l.direccion },
  { titulo: "EMPRESA", valor: () => null },
  { titulo: "CEDULA", valor: () => null },
  { titulo: "TELEFONO", valor: (l) => telefonoDeGuia(l.telefono) },
  { titulo: "CORREGIMIENTO", valor: (l) => l.corregimiento },
  { titulo: "PROVINCIA", valor: (l) => provinciaDeGuia(l.provincia, l.corregimiento) },
  { titulo: "DISTRITO", valor: () => null },
  { titulo: "KILOS", valor: () => 1 },
  { titulo: "PIEZAS", valor: () => 1 },
  { titulo: "VOLUMEN", valor: () => null },
  { titulo: "SKU", valor: (l) => l.sku },
  { titulo: "NOTAS", valor: (l) => l.notas },
  { titulo: "CAUX2", valor: () => null },
  { titulo: "CAUX3", valor: () => null },
  { titulo: "VALOR DECLARADO", valor: () => 25 },
  { titulo: "ALTO", valor: () => 1 },
  { titulo: "ANCHO", valor: () => 1 },
  { titulo: "FONDO", valor: () => 1 },
  { titulo: "SOBREPORTE SINO", valor: () => null },
  { titulo: "RECAUDAR", valor: (l, g) => (g === "recaudo" ? (l.valorRecaudo ?? 0) : 0), dinero: true },
];

/** Una celda lista para copiar en una tabla separada por tabuladores (sin tabuladores ni saltos dentro). */
function celdaTsv(v: string | number | null): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return v.toFixed(2).replace(/\.00$/, "");
  return v.replace(/[\t\r\n]+/g, " ").trim();
}

/** La guía como texto para pegar en la carga de Servientrega o en una hoja (con la fila de títulos). */
export function guiaComoTexto(lecturas: LecturaGuia[], guia: TipoGuia): string {
  const filas = [COLUMNAS_GUIA.map((c) => c.titulo), ...lecturas.map((l) => COLUMNAS_GUIA.map((c) => celdaTsv(c.valor(l, guia))))];
  return filas.map((f) => f.join("\t")).join("\n");
}

export interface LecturaDia<T> {
  dia: string;
  lecturas: T[];
}

/** El historial por día, del más nuevo al más viejo; dentro del día, la lectura más nueva primero. */
export function porDia<T extends { dia: string; leidoEn: string }>(lecturas: T[]): LecturaDia<T>[] {
  const mapa = new Map<string, T[]>();
  for (const l of lecturas) {
    const lista = mapa.get(l.dia) ?? [];
    lista.push(l);
    mapa.set(l.dia, lista);
  }
  return [...mapa.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([dia, ls]) => ({ dia, lecturas: [...ls].sort((a, b) => (a.leidoEn < b.leidoEn ? 1 : -1)) }));
}

/** Cuántas lecturas hay de cada tipo (para los conteos de los botones). */
export function conteoPorTipo<T extends { tipo: TipoPistoleo }>(lecturas: T[]): Record<TipoPistoleo, number> {
  const c = Object.fromEntries(TIPOS_PISTOLEO.map((t) => [t.id, 0])) as Record<TipoPistoleo, number>;
  for (const l of lecturas) c[l.tipo] += 1;
  return c;
}

/** Lo que sale con Servientrega (normal o de un cambio). */
export const esAsignacionServientrega = (tipo: string): boolean => tipo.startsWith("asignacion_servientrega");
