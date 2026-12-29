/**
 * App de los deliverys (29 dic 2026, pedido de María José, punto 9). Sin base de datos: lo comparten la app y el servidor.
 *  App 6: al recoger el producto de un cambio o retiro, «¿Te lo entregó?» (sí, con foto; o no, con el motivo).
 *  App 7: los avisos que le llegan cuando atención al cliente cambia algo de un pedido que ya va en la calle. Piden «Entendido».
 */

/** «No me lo entregó»: atención al cliente lo contacta; al delivery se le paga el viaje igual. */
export const MOTIVOS_NO_RECOGIDO = ["No lo quiso entregar", "No estaba o no lo tenía listo", "Otro"] as const;

export type Recogido = { recogido: "si"; motivo: null } | { recogido: "no"; motivo: string };

/** Revisa la respuesta de «¿Te lo entregó?». La foto del «sí» se revisa aparte (es un archivo). */
export function leerRecogido(respuesta: unknown, motivo: unknown, otro: unknown): Recogido | { error: string } {
  if (respuesta === "si") return { recogido: "si", motivo: null };
  if (respuesta !== "no") return { error: "Dinos si el cliente te entregó el producto anterior." };
  const m = String(motivo ?? "");
  if (!(MOTIVOS_NO_RECOGIDO as readonly string[]).includes(m)) return { error: "Dinos por qué no te lo entregó." };
  if (m !== "Otro") return { recogido: "no", motivo: m };
  const t = String(otro ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
  if (t.length < 4) return { error: "Escribe por qué no te lo entregó." };
  return { recogido: "no", motivo: t };
}

/** El motivo de «no me lo entregó» en las palabras de la ficha E de Despacho (para cerrar su parte sin que lo reciba). */
export const motivoNoRecogidoDespacho = (motivo: string) => (motivo === "No estaba o no lo tenía listo" ? "no_estaba" : "no_quiso");

export type TipoAviso = "direccion" | "anulado" | "pagado" | "reprogramado";

/** Lo que dice cada aviso (App 7). `detalle`: la dirección nueva o la fecha. */
export function textoAviso(tipo: TipoAviso, detalle: string | null): { titulo: string; grande: string; texto: string } {
  if (tipo === "direccion") return { titulo: "Cambió la dirección", grande: "DIRECCIÓN NUEVA", texto: `${detalle ? `${detalle}. ` : ""}La dirección y el mapa ya están actualizados. Si no puedes llegar, márcalo «Fuera de mi ruta».` };
  if (tipo === "anulado") return { titulo: "Lo anularon", grande: "NO ENTREGAR", texto: "Tráelo de vuelta a Despacho y márcalo «Por devolver a bodega»." };
  if (tipo === "pagado") return { titulo: "Ya pagó", grande: "NO COBRAR", texto: "El pago por adelantado ya está confirmado. Por cobrar: $0.00. No aceptes otro pago por este pedido." };
  return { titulo: "Lo reprogramó", grande: "NO LO LLEVES HOY", texto: `${detalle ? `El cliente pidió el ${detalle}. ` : ""}Tráelo de vuelta a Despacho y márcalo «Por devolver a bodega» con esa fecha.` };
}

export const esTipoAviso = (v: unknown): v is TipoAviso => v === "direccion" || v === "anulado" || v === "pagado" || v === "reprogramado";
