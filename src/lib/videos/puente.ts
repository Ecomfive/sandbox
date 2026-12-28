// El puente con la computadora de una persona (28 dic 2026, migración 1237): sus videos los hace Claude ahí, con su plan, en vez de la nube. Aquí está lo que
// se puede probar solo: la llave, lo que puede pedir la computadora y cuándo se la da por apagada. Sin base ni React.

import { createHash } from "node:crypto";
import { limpio } from "./videos";

/** Quién hace un pedido. */
export type Hace = "nube" | "computadora";

/** La llave la inventa la computadora (`agentes/puente/puente.py`) y no sale de ahí más que en la cabecera de sus peticiones: 32 bytes al azar. */
const LLAVE = /^evp_[A-Za-z0-9_-]{43}$/;
/**
 * Lo que se pega en «Tu computadora»: la huella de la llave. Con ella no se puede entrar, pero quien la vea podría pegarla en SU cuenta. Por eso la computadora no obedece
 * a quien la pegó: pregunta quién fue (`quien`) y solo trabaja para la cuenta que se confirmó allá (`puente.py confirmar`), que manda en cada petición.
 */
const CODIGO = /^PC-([0-9a-f]{64})$/i;

/** La huella de una llave, o `null` si no tiene su forma. */
export const huellaDeLlave = (llave: unknown): string | null => (typeof llave === "string" && LLAVE.test(llave) ? createHash("sha256").update(llave, "utf8").digest("hex") : null);
/** La huella que trae el código que se pega, o `null` si no es un código. */
export const huellaDeCodigo = (codigo: unknown): string | null => (typeof codigo === "string" ? (CODIGO.exec(codigo.trim())?.[1]?.toLowerCase() ?? null) : null);

/** Las etapas que puede contar. Las mismas que muestra la nube. */
export const PASOS = ["Preparando", "Grabando la voz", "Creando las escenas", "Dibujando las escenas", "Poniendo música y textos", "Revisando el video"] as const;
/** Sin señal en este tiempo, el trabajo se vuelve a entregar: la ventana que lo hacía se cerró. */
export const SIN_SENAL_MS = 60 * 60_000;
/** Sin preguntar en este tiempo, se avisa que la computadora está apagada. */
export const APAGADA_MS = 3 * 60 * 60_000;
const hace = (iso: string | null | undefined, ahora: number) => (iso ? ahora - Date.parse(iso) : Infinity);
export const sinSenal = (pulso: string | null | undefined, ahora: number) => !(hace(pulso, ahora) < SIN_SENAL_MS);
export const apagada = (visto: string | null | undefined, ahora: number) => !(hace(visto, ahora) < APAGADA_MS);

/** Lo que lleva en `paso` una idea que se pidió cambiar por otra. */
export const OTRA = "otra";

/** La cabecera con la conexión que se confirmó en la computadora (`gv_computadoras.id`). */
export const CABECERA_CUENTA = "x-cuenta";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
export type Peticion =
  | { que: "quien" }
  | { que: "ver" }
  | { que: "tomar" }
  | { que: "ideas"; pedidoId: string; ideas: unknown }
  | { que: "paso"; trabajoId: string; paso: (typeof PASOS)[number] }
  | { que: "subir"; trabajoId: string }
  | { que: "entregar"; trabajoId: string; resultado: unknown }
  | { que: "fallar"; trabajoId: string; motivo: string }
  | { que: "fallar-ideas"; pedidoId: string; motivo: string };

/** Lo que pide la computadora. Lo que no tenga forma exacta no pasa. */
export function leerPeticion(v: unknown): Peticion | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (o.que === "quien" || o.que === "ver" || o.que === "tomar") return { que: o.que };
  const motivo = limpio(o.motivo, 200) || "No se pudo hacer.";
  if (o.que === "ideas") return esUuid(o.pedidoId) ? { que: "ideas", pedidoId: o.pedidoId, ideas: o.ideas } : null;
  if (o.que === "fallar-ideas") return esUuid(o.pedidoId) ? { que: "fallar-ideas", pedidoId: o.pedidoId, motivo } : null;
  if (!esUuid(o.trabajoId)) return null;
  const trabajoId = o.trabajoId;
  if (o.que === "subir") return { que: "subir", trabajoId };
  if (o.que === "entregar") return { que: "entregar", trabajoId, resultado: o.resultado };
  if (o.que === "paso") {
    const paso = PASOS.find((p) => p === o.paso);
    return paso ? { que: "paso", trabajoId, paso } : null;
  }
  if (o.que === "fallar") return { que: "fallar", trabajoId, motivo };
  return null;
}
