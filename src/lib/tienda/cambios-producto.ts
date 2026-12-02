// Generar cambio de producto (2 dic 2026, pedido de Beatriz; prototipo aprobado: https://claude.ai/artifact/7Uv3GKhBtTdJ7BXhjUzPzt, migración 0384).
// Las reglas puras (sin base ni React): motivos y quién paga, el cobro al cliente, el número #1987-C1, cuántos cambios se permiten, el plazo de 10 días,
// las opciones por las que se puede cambiar y el estado que se muestra. Montos de Panamá (tabla de Beatriz, confirmados el 2 dic 2026).

export type MotivoCambio = "fabrica" | "danado" | "equivocado" | "cantidad" | "cliente";
export type TipoCambio = "mismo" | "variante" | "otro";
export type ZonaCambio = "ciudad" | "interior";
export type RetiroEstado = "bueno" | "danado" | "no_vino";

export const MOTIVOS_CAMBIO: { id: MotivoCambio; texto: string; nuestro: boolean }[] = [
  { id: "fabrica", texto: "Defecto de fábrica", nuestro: true },
  { id: "danado", texto: "Llegó dañado", nuestro: true },
  { id: "equivocado", texto: "Envío equivocado", nuestro: true },
  { id: "cantidad", texto: "Cantidad incorrecta", nuestro: true },
  { id: "cliente", texto: "Solicitud del cliente", nuestro: false },
];

export const TIPOS_CAMBIO: { id: TipoCambio; titulo: string; detalle: string }[] = [
  { id: "mismo", titulo: "Mismo producto", detalle: "Se reenvía igual" },
  { id: "variante", titulo: "Otra variante", detalle: "Del mismo producto" },
  { id: "otro", titulo: "Otro producto", detalle: "Del mismo precio" },
];

export const PLAZO_CAMBIO_DIAS = 10;
/** Un envío por el cambio, ida y vuelta, cuando es decisión del cliente. */
export const ENVIO_CAMBIO: Record<ZonaCambio, number> = { ciudad: 3.5, interior: 6.5 };
/** Producto abierto, usado o sin su sello original. */
export const CARGO_ABIERTO = 6.5;
export const MAX_CAMBIOS = 2;

export const esMotivo = (v: unknown): v is MotivoCambio => typeof v === "string" && MOTIVOS_CAMBIO.some((m) => m.id === v);
export const esTipoCambio = (v: unknown): v is TipoCambio => typeof v === "string" && TIPOS_CAMBIO.some((t) => t.id === v);
export const textoMotivo = (m: MotivoCambio) => MOTIVOS_CAMBIO.find((x) => x.id === m)?.texto ?? m;
export const esDelCliente = (m: MotivoCambio) => !MOTIVOS_CAMBIO.find((x) => x.id === m)?.nuestro;
const plata = (n: number) => `$${n.toFixed(2)}`;

/** La zona del cambio a partir de la del pedido («Ciudad» / «Interior» de las etiquetas). */
export function zonaCambio(zona: string | null | undefined): ZonaCambio | null {
  const z = (zona ?? "").toLowerCase();
  if (z.startsWith("ciudad")) return "ciudad";
  if (z.startsWith("interior")) return "interior";
  return null;
}

export interface Cobro {
  envio: number;
  abierto: number;
  total: number;
  /** Para la ficha: «$3.50: envío del cambio (ida y vuelta, ciudad)…» o por qué no se cobra. */
  texto: string;
}

/**
 * Lo que se le cobra al cliente. Decisión del cliente: un envío por el cambio (ida y vuelta) según la zona, más el cargo si lo abrió. Error de la empresa:
 * nada; salvo un envío equivocado que el cliente abrió, que paga el cargo por el sello (sin envío). Defecto o dañado: nada aunque esté abierto.
 */
export function cobroCambio(d: { motivo: MotivoCambio; zona: ZonaCambio | null; abierto: boolean }): Cobro | { error: string } {
  const cliente = esDelCliente(d.motivo);
  if (cliente && !d.zona) return { error: "El pedido no tiene la etiqueta de zona (CIUDAD o INTERIOR): sin ella no se sabe cuánto cobrar el envío." };
  const envio = cliente && d.zona ? ENVIO_CAMBIO[d.zona] : 0;
  const abierto = d.abierto && (cliente || d.motivo === "equivocado") ? CARGO_ABIERTO : 0;
  const total = envio + abierto;
  const partes = [envio ? `envío del cambio, ida y vuelta (${d.zona}) ${plata(envio)}` : null, abierto ? `producto abierto o usado ${plata(abierto)}` : null].filter(Boolean);
  const texto = total
    ? `${plata(total)}: ${partes.join(" + ")}`
    : d.abierto && !cliente
      ? "Nada: lo cubre la tienda (abrirlo era necesario para ver la falla)"
      : "Nada: lo cubre la tienda";
  return { envio, abierto, total, texto };
}

/** «#1987» y 1 → «#1987-C1». */
export function numeroCambio(numero: string, secuencia: number): string {
  const n = numero.trim().toUpperCase().replace(/^#?\s*/, "");
  return `#${n}-C${secuencia}`;
}

/**
 * Qué número le toca al cambio nuevo: un cambio por pedido; un segundo (C2) solo por envío equivocado; máximo 2. Los cancelados no cuentan y dejan libre
 * su número.
 */
export function siguienteCambio(existentes: { secuencia: number; estado: string }[], motivo: MotivoCambio): { secuencia: number } | { error: string } {
  const activos = existentes.filter((c) => c.estado !== "cancelado");
  if (activos.length >= MAX_CAMBIOS) return { error: `Este pedido ya tiene ${MAX_CAMBIOS} cambios: es el máximo.` };
  if (activos.length === 1 && motivo !== "equivocado") return { error: "Este pedido ya tiene un cambio (C1). Un segundo (C2) solo se permite por «Envío equivocado»." };
  const usados = new Set(activos.map((c) => c.secuencia));
  return { secuencia: usados.has(1) ? 2 : 1 };
}

/** Días desde la entrega (en días de calendario de Panamá) o null si no se sabe cuándo se entregó. */
export function diasDesdeEntrega(entregadaEn: string | null | undefined, ahora = Date.now()): number | null {
  if (!entregadaEn) return null;
  const dia = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  const t = Date.parse(entregadaEn);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((Date.parse(dia(ahora)) - Date.parse(dia(t))) / 86_400_000));
}

/** El aviso del plazo para la ficha. */
export function textoPlazo(dias: number | null): { fuera: boolean; texto: string } {
  if (dias === null) return { fuera: false, texto: `No se sabe la fecha de entrega: revisa que esté dentro de los ${PLAZO_CAMBIO_DIAS} días.` };
  if (dias > PLAZO_CAMBIO_DIAS) return { fuera: true, texto: `Se entregó hace ${dias} días: pasó el plazo de ${PLAZO_CAMBIO_DIAS} días para cambios. Solo con autorización.` };
  const quedan = PLAZO_CAMBIO_DIAS - dias;
  return { fuera: false, texto: `Dentro del plazo: ${quedan === 0 ? "hoy es el último día" : `quedan ${quedan} de ${PLAZO_CAMBIO_DIAS} días`} (sin uso y sin abrir).` };
}

/** Si el pedido se puede cambiar: solo entregado. */
export function pedidoCambiable(o: { estado_entrega?: string | null; fase?: string | null }): string | null {
  if (o.estado_entrega === "entregada" || o.fase === "entregada") return null;
  return "Solo se cambia un pedido entregado.";
}

export interface VarianteCambio {
  id: string;
  productoId: string | null;
  producto: string;
  variante: string | null;
  precio: number | null;
  skuMaestroId: string | null;
  noFisico: boolean;
  /** Disponible en la bodega de la tienda; null si no se sabe (sin producto vinculado o sin bodega). */
  disponible: number | null;
}

export interface OpcionCambio {
  varianteId: string;
  nombre: string;
  precio: number | null;
  skuMaestroId: string | null;
  disponible: number | null;
  sinStock: boolean;
}

export const nombreVariante = (v: Pick<VarianteCambio, "producto" | "variante">) =>
  v.variante && !/^default title$/i.test(v.variante.trim()) ? `${v.producto} · ${v.variante}` : v.producto;

const mismoPrecio = (a: number | null, b: number | null) => a !== null && b !== null && Math.round(a * 100) === Math.round(b * 100);

/**
 * Por qué se puede cambiar una línea: el mismo producto; otra variante del mismo producto de Shopify; u otro producto de la tienda con el mismo precio.
 * Los sin stock se ven pero no se eligen (arriba los que tienen); los que no son físicos no salen.
 */
export function opcionesCambio(tipo: TipoCambio, original: VarianteCambio, variantes: VarianteCambio[], cantidad: number): OpcionCambio[] {
  const lista =
    tipo === "mismo"
      ? [original]
      : tipo === "variante"
        ? variantes.filter((v) => v.id !== original.id && !!original.productoId && v.productoId === original.productoId)
        : variantes.filter((v) => v.productoId !== original.productoId && mismoPrecio(v.precio, original.precio));
  return lista
    .filter((v) => !v.noFisico)
    .map((v) => ({ varianteId: v.id, nombre: nombreVariante(v), precio: v.precio, skuMaestroId: v.skuMaestroId, disponible: v.disponible, sinStock: v.disponible !== null && v.disponible < cantidad }))
    .sort((a, b) => Number(a.sinStock) - Number(b.sinStock) || a.nombre.localeCompare(b.nombre, "es"));
}

export interface EstadoCambioEntrada {
  estado: string;
  retira: boolean;
  retiroEstado: RetiroEstado | null;
  /** Del reparto (Envíos Delivery) o de la guía de Servientrega. */
  entregado: boolean;
  programado: boolean;
}

/** El estado para la ficha y Despacho, y los pasos (el actual primero sin marcar). */
export function estadoCambio(c: EstadoCambioEntrada): { clave: string; texto: string; pasos: { texto: string; hecho: boolean; actual: boolean }[] } {
  const pasosTexto = ["Por despachar", "En ruta", "Entregado", c.retira ? "Retiro recibido" : "Sin retiro"];
  if (c.estado === "cancelado") return { clave: "cancelado", texto: "Cancelado", pasos: [] };
  const enRuta = c.estado === "despachado" || c.programado;
  const retiroListo = !c.retira || c.retiroEstado !== null;
  const indice = !enRuta && !c.entregado ? 0 : !c.entregado ? 1 : !retiroListo ? 2 : 3;
  const clave = indice === 0 ? "por_despachar" : indice === 1 ? "en_ruta" : indice === 2 ? "falta_retiro" : "terminado";
  const texto = indice === 0 ? "Por despachar" : indice === 1 ? "En ruta" : indice === 2 ? "Entregado · falta retiro" : c.retira ? "Terminado" : "Entregado";
  return { clave, texto, pasos: pasosTexto.map((t, i) => ({ texto: t, hecho: i < indice || (i === 3 && indice === 3), actual: i === indice && indice < 3 })) };
}

export const TEXTO_RETIRO: Record<RetiroEstado, string> = { bueno: "volvió en buen estado", danado: "volvió dañado (Defectuosos)", no_vino: "no se retiró" };

/** La línea de la cronología del pedido original. */
export function lineaCronologiaCambio(d: { numero: string; tipo: TipoCambio; original: string; nuevo: string; motivo: MotivoCambio; abierto: boolean; retira: boolean; cobro: number }): string {
  const que = d.tipo === "mismo" ? `reenvío de ${d.original}` : `${d.original} → ${d.nuevo}`;
  return [`Cambio ${d.numero}: ${que}`, textoMotivo(d.motivo), d.abierto ? "producto abierto" : null, d.retira ? "se retira el original" : "sin retiro", d.cobro ? `cobrar al entregar ${plata(d.cobro)}` : "sin cobro al cliente"]
    .filter(Boolean)
    .join(" · ");
}

/** Lo que dice cada pedido sobre los costos (para la ficha): el original conserva su venta; el costo del original sale solo si vuelve bien. */
export function textoCostoOriginal(retira: boolean, retiroEstado: RetiroEstado | null): string {
  if (!retira || retiroEstado === "no_vino") return "Costo del producto original: se queda en el pedido (no se retiró: es la pérdida).";
  if (retiroEstado === "bueno") return "Costo del producto original: se quitó, volvió en buen estado al inventario.";
  if (retiroEstado === "danado") return "Costo del producto original: volvió dañado, quedó en Defectuosos como merma.";
  return "Costo del producto original: se quita cuando el retiro vuelve en buen estado (si vuelve dañado, va a Defectuosos como merma).";
}
