// Logística › «Gestionado» (12 dic 2026, pedido de Jhokser: un pedido cancelado con etiquetas, rechazado o que no salió seguía en las listas de
// pendientes y los números no bajaban; solo salía cuando el pedido se recibía). Un pedido gestionado sale de las listas de pendientes y queda en
// «Gestionados», donde se puede reabrir. Sin base: con prueba.

import { etiquetasDe } from "./ordenes-finanzas";

/** Lo que se guarda al marcar un pedido como gestionado. */
export interface RegistroGestion {
  /** Cuándo (ISO). */
  en: string;
  /** Quién lo marcó (nombre); null si no se sabe. */
  por: string | null;
  /** Lo que se hizo, si la persona lo escribió. */
  nota: string | null;
  /** Cómo estaba el pedido al marcarlo (`huellaGestion`): si cambia, vuelve a las listas. */
  huella: string | null;
}

/** La gestión de un pedido ya resuelta para la pantalla: quién, cuándo, por qué y si fue sola (por la etiqueta de motivo). */
export interface GestionLogistica {
  en: string | null;
  por: string | null;
  nota: string | null;
  /** true = nadie lo marcó: el pedido ya trae una etiqueta de motivo de cancelación («MOT-…»). */
  automatica: boolean;
}

/** Las etiquetas «MOT-…» que solo pone la coordinadora (supervisión): no cuentan como gestión del pedido. */
const SOLO_SUPERVISION = /^mot-tienda-no-gestiona$/i;

/**
 * La etiqueta de motivo de cancelación del pedido («MOT-CLIENTE-NO-CONTESTA»): quien cancela un pedido desde su ficha le deja ese motivo, así que el
 * pedido ya está atendido aunque siga «en camino» en Shopify. Null si no hay (o si es la de supervisión).
 */
export function motivoDeCancelacion(etiquetas: string[] | string | null | undefined): string | null {
  const lista = Array.isArray(etiquetas) ? etiquetas : etiquetasDe(etiquetas ?? null);
  return lista.map((e) => e.trim()).find((e) => /^mot-/i.test(e) && !SOLO_SUPERVISION.test(e)) ?? null;
}

/**
 * Cómo estaba el pedido cuando se marcó: su etapa en Logística y el estado de la guía o de Monday. Si después Monday o Servientrega lo cambian (un
 * rechazado que se reprograma, uno en ruta que se devuelve), la marca deja de valer y el pedido vuelve a la lista.
 */
export function huellaGestion(etapa: string | null, estadoGuia: string | null | undefined): string {
  const g = (estadoGuia ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  return `${etapa ?? "-"}|${g || "sin registro"}`.slice(0, 120);
}

/**
 * La gestión que vale hoy para un pedido: la marca de una persona (si el pedido sigue como estaba) o, sin ella, la etiqueta de motivo de cancelación.
 * Null si el pedido sigue pendiente.
 */
export function gestionVigente(
  registro: RegistroGestion | null | undefined,
  huellaActual: string,
  etiquetas: string[] | string | null | undefined,
): GestionLogistica | null {
  if (registro && (!registro.huella || registro.huella === huellaActual)) return { en: registro.en, por: registro.por, nota: registro.nota, automatica: false };
  const motivo = motivoDeCancelacion(etiquetas);
  if (motivo) return { en: null, por: null, nota: `Cancelado con motivo ${motivo}`, automatica: true };
  return null;
}

/** Lo que la persona escribe al gestionar: opcional, sin saltos raros y de hasta 300 letras; `error` si pasa de eso. */
export function leerNotaLogistica(cruda: unknown): { nota: string | null } | { error: string } {
  if (cruda === undefined || cruda === null) return { nota: null };
  if (typeof cruda !== "string") return { error: "La nota no es válida." };
  const nota = cruda.replace(/\s+/g, " ").trim();
  if (nota.length > 300) return { error: "La nota es muy larga (máximo 300 letras)." };
  return { nota: nota || null };
}
