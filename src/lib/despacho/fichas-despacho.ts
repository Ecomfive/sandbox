/**
 * Envíos Delivery › fichas B a E (29 dic 2026, pedido de María José). Reglas sin base de datos, para la pantalla y el servidor.
 *  B: Despacho cambia el estado a mano (siempre con el porqué).
 *  C: falta un paquete que el delivery marcó que devuelve.
 *  D/E: cómo llegó el producto que trae el delivery de un cambio o retiro.
 */
import { MOTIVOS, MOTIVOS_DEVOLVER, MOTIVO_REPROGRAMO, PREVIO_PAGO } from "./panel-repartidor";

/** «¿Por qué lo cambias tú?» (ficha B): lo normal es que lo marque el delivery en su app. */
export const POR_QUE_DESPACHO = ["El delivery se equivocó al marcarlo", "El delivery no pudo usar la app", "Lo confirmó el cliente", "Otro"] as const;
export type PorQueDespacho = (typeof POR_QUE_DESPACHO)[number];

export interface CambioEstado {
  estado: "RECOLECTADO" | "ENTREGADO" | "FALLIDO" | "POSPUESTO";
  /** Entregado: la etiqueta de la forma de pago (EFECTIVO, YAPPY, MiPOS, TRANSFERENCIA) y lo cobrado. */
  forma: string | null;
  cobrado: number | null;
  /** Fallido o Por devolver a bodega: el motivo. */
  motivo: string | null;
  /** Por devolver «Reprogramó»: para cuándo. */
  fecha: string | null;
  porQue: string;
}

const FORMAS = ["EFECTIVO", "YAPPY", "MiPOS", "TRANSFERENCIA"];
const PREVIO = PREVIO_PAGO;

/**
 * Revisa la ficha B. `tienda` para las reglas de pago (Nuvo sin Yappy; MiPOS nunca en ClickSi). En un cambio, retiro o complemento (`reparto`) la forma
 * de pago no cambia: Entregado solo pide lo cobrado, si se cobró algo.
 */
export function leerCambioEstado(
  d: { estado: unknown; forma?: unknown; cobrado?: unknown; motivo?: unknown; fecha?: unknown; porQue: unknown; otro?: unknown },
  tienda: string | null,
  hoy: string,
  reparto = false,
): CambioEstado | { error: string } {
  const estado = String(d.estado ?? "");
  if (!["RECOLECTADO", "ENTREGADO", "FALLIDO", "POSPUESTO"].includes(estado)) return { error: "Elige el estado." };
  const base = String(d.porQue ?? "").trim();
  if (!(POR_QUE_DESPACHO as readonly string[]).includes(base)) return { error: "Dinos por qué lo cambias tú." };
  const otro = String(d.otro ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (base === "Otro" && otro.length < 4) return { error: "Escribe por qué lo cambias tú." };
  const porQue = base === "Otro" ? otro : base;
  const res: CambioEstado = { estado: estado as CambioEstado["estado"], forma: null, cobrado: null, motivo: null, fecha: null, porQue };
  if (estado === "ENTREGADO" && reparto) {
    const t = String(d.cobrado ?? "").replace(/[$\s]/g, "").replace(",", ".");
    const n = t ? Number(t) : 0;
    if (!Number.isFinite(n) || n < 0 || n > 10_000) return { error: "Escribe un monto válido." };
    res.cobrado = Math.round(n * 100) / 100;
  } else if (estado === "ENTREGADO") {
    const forma = String(d.forma ?? "");
    if (forma !== PREVIO && !FORMAS.includes(forma)) return { error: "Elige la forma de pago." };
    if (forma === "YAPPY" && /NUVO/i.test(tienda ?? "")) return { error: "Nuvo no cobra por Yappy." };
    if (forma === "MiPOS" && /CLICK\s*SI/i.test(tienda ?? "")) return { error: "En ClickSi no se cobra por MiPOS." };
    const n = Number(String(d.cobrado ?? "").replace(/[$\s]/g, "").replace(",", "."));
    if (forma !== PREVIO && (!Number.isFinite(n) || n < 0 || n > 10_000)) return { error: "Escribe el monto cobrado." };
    res.forma = forma;
    res.cobrado = forma === PREVIO ? 0 : Math.round(n * 100) / 100;
  }
  if (estado === "FALLIDO") {
    const m = String(d.motivo ?? "");
    if (!(MOTIVOS as readonly string[]).includes(m)) return { error: "Elige el motivo del fallido." };
    res.motivo = m;
  }
  if (estado === "POSPUESTO") {
    const m = String(d.motivo ?? "");
    if (!(MOTIVOS_DEVOLVER as readonly string[]).includes(m)) return { error: "Elige por qué vuelve a bodega." };
    res.motivo = m;
    if (m === MOTIVO_REPROGRAMO) {
      const f = String(d.fecha ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || f <= hoy) return { error: "Elige para cuándo lo reprogramó (desde mañana)." };
      res.fecha = f;
    }
  }
  return res;
}

/** Ficha C: qué pasó con el paquete que falta. «Marcó mal» abre la ficha B con Entregado. */
export const FALTA_PAQUETE = [
  { id: "lo_trae", texto: "Lo trae después" },
  { id: "marco_mal", texto: "Sí lo entregó, marcó mal" },
  { id: "perdido", texto: "Se perdió o se lo robaron" },
] as const;

/** Ficha D: qué tiene el producto que llegó dañado. */
export const DANOS = ["Roto o golpeado", "Abierto o usado", "Incompleto", "Vencido", "Mojado o sucio", "Otro"] as const;

/**
 * Ficha E: por qué no lo trajo. El motivo decide quién responde:
 *  cliente: va a atención al cliente y la solicitud sigue abierta;
 *  espera: se le quedó al delivery, solo se espera (no se contacta al cliente);
 *  delivery: se le descuenta el costo y la solicitud del cliente sigue su curso (él sí lo entregó).
 */
export const NO_LO_TRAJO = [
  { id: "no_quiso", texto: "El cliente no lo quiso entregar", responde: "cliente" },
  { id: "no_estaba", texto: "El cliente no estaba", responde: "cliente" },
  { id: "se_le_quedo", texto: "Se le quedó al delivery", responde: "espera" },
  { id: "perdido", texto: "Se perdió con el delivery", responde: "delivery" },
] as const;
export type NoLoTrajo = (typeof NO_LO_TRAJO)[number]["id"];

export type RecibirProducto =
  | { estado: "bueno"; motivo: null; nota: string }
  | { estado: "danado"; motivo: string; nota: string }
  | { estado: "no_vino"; motivo: NoLoTrajo; nota: string };

/** Revisa la ficha D/E. La foto del dañado se revisa aparte (es un archivo). */
export function leerRecibirProducto(d: { estado: unknown; motivo?: unknown; nota?: unknown }): RecibirProducto | { error: string } {
  const nota = String(d.nota ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  const motivo = String(d.motivo ?? "");
  if (d.estado === "bueno") return { estado: "bueno", motivo: null, nota };
  if (d.estado === "danado") {
    if (!(DANOS as readonly string[]).includes(motivo)) return { error: "Dinos qué tiene el producto." };
    if (motivo === "Otro" && nota.length < 4) return { error: "Escribe en la nota qué tiene." };
    return { estado: "danado", motivo, nota };
  }
  if (d.estado === "no_vino") {
    if (!NO_LO_TRAJO.some((m) => m.id === motivo)) return { error: "Dinos por qué no lo trajo." };
    return { estado: "no_vino", motivo: motivo as NoLoTrajo, nota };
  }
  return { error: "Elige cómo llegó el producto." };
}

export const textoNoLoTrajo = (id: string | null | undefined) => NO_LO_TRAJO.find((m) => m.id === id)?.texto ?? null;
export const respondeNoLoTrajo = (id: string | null | undefined) => NO_LO_TRAJO.find((m) => m.id === id)?.responde ?? null;
