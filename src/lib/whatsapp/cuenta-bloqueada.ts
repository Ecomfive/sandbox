// Cuenta de WhatsApp bloqueada (17 dic 2026, pedido de Jhokser: el chat de William Retana mostraba «131031: Business account has been locked»).
// Meta devuelve el 131031 cuando se manda un mensaje desde una cuenta de WhatsApp Business restringida o deshabilitada por una infracción de su política.
// Ningún mensaje sale hasta que Meta la levante, y la apelación se hace en Business Support Home de Meta (no en este sistema ni en 360dialog).
// Sin base ni red, para poder probarlo: src/lib/whatsapp/cuenta-bloqueada.test.ts.

import type { AlertaNueva } from "./eventos";

export const CODIGO_CUENTA_BLOQUEADA = 131031;

/** Donde se ve la infracción y se pide la revisión (apelación): la página de Meta, con la cuenta de Meta que administra el portafolio. */
export const URL_BUSINESS_SUPPORT_HOME = "https://www.facebook.com/business-support-home";

/** Los pasos para pedir que Meta levante el bloqueo, en palabras para el equipo. */
export const PASOS_DESBLOQUEO = [
  "Entra a Business Support Home de Meta con la cuenta que administra el portafolio de Ecomfive.",
  "Elige la cuenta de WhatsApp afectada y abre la infracción (con «Ver detalles» se ve el motivo).",
  "Pulsa «Request Review», escribe por qué se equivocaron o qué se corrigió y envía. Meta responde en 24 a 48 horas.",
  "Si no sale ninguna infracción, escríbele al soporte de 360dialog con el número y el error 131031.",
];

/** El error 131031 de un mensaje que WhatsApp no entregó («131031: Business account has been locked.»). */
export const esCuentaBloqueada = (error: string | null | undefined): boolean => /^\s*131031\b/.test(error ?? "");

/** El motivo del error 131031 en palabras para el equipo (lo que se ve en el chat). */
export const ERROR_CUENTA_BLOQUEADA =
  "Meta bloqueó la cuenta de WhatsApp de este número (error 131031): no sale ningún mensaje hasta que la levante. Hay que pedir la revisión en Business Support Home de Meta (tarda 24 a 48 h) o, si no aparece allí, escribirle al soporte de 360dialog. No es una falla del sistema.";

export type EstadoSalud = "disponible" | "limitado" | "bloqueado" | "desconocido";

export interface SaludDeNumero {
  estado: EstadoSalud;
  /** Qué parte está bloqueada o limitada y la solución que da 360dialog, si la da. */
  detalle: string | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const texto = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function estadoDe(v: unknown): EstadoSalud {
  switch (texto(v)?.toUpperCase()) {
    case "AVAILABLE":
      return "disponible";
    case "LIMITED":
      return "limitado";
    case "BLOCKED":
      return "bloqueado";
    default:
      return "desconocido";
  }
}

const NOMBRE_ENTIDAD: Record<string, string> = { PHONE_NUMBER: "el número", WABA: "la cuenta de WhatsApp", BUSINESS: "el portafolio de Meta", APP: "la app" };

/**
 * La respuesta de `GET /health_status` de 360dialog (la misma de Meta): `health_status.can_send_message` (AVAILABLE, LIMITED o BLOCKED) y, por
 * entidad (número, cuenta, portafolio, app), lo mismo con `errors[]` (`error_description`, `possible_solution`) o `additional_info`. Lo que no
 * se entiende queda «desconocido»: nunca se avisa de un bloqueo que no se leyó.
 */
export function interpretarSalud(cuerpo: unknown): SaludDeNumero {
  const raiz = obj(cuerpo);
  const salud = obj(raiz.health_status ?? raiz);
  const general = estadoDe(salud.can_send_message);
  const partes: string[] = [];
  const entidades = Array.isArray(salud.entities) ? salud.entities.map(obj) : [];
  for (const e of entidades) {
    const estado = estadoDe(e.can_send_message);
    if (estado !== "bloqueado" && estado !== "limitado") continue;
    const que = NOMBRE_ENTIDAD[texto(e.entity_type)?.toUpperCase() ?? ""] ?? "una parte de la cuenta";
    const errores = Array.isArray(e.errors) ? e.errors.map(obj) : [];
    const motivos = errores.map((x) => [texto(x.error_description), texto(x.possible_solution)].filter(Boolean).join(" → ")).filter(Boolean);
    const extra = Array.isArray(e.additional_info) ? e.additional_info.map((x) => texto(x)).filter(Boolean) : [];
    const detalle = [...motivos, ...extra].join("; ");
    partes.push(`${estado === "bloqueado" ? "Bloqueado" : "Limitado"}: ${que}${detalle ? ` (${detalle})` : ""}`);
  }
  // Si alguna parte está bloqueada, el general también lo dice; si no lo dijo, se toma de las partes.
  const estado: EstadoSalud =
    general !== "desconocido" ? general : entidades.some((e) => estadoDe(e.can_send_message) === "bloqueado") ? "bloqueado" : entidades.some((e) => estadoDe(e.can_send_message) === "limitado") ? "limitado" : "desconocido";
  return { estado, detalle: partes.length ? partes.join(" · ") : null };
}

/** El título de la alerta de un número bloqueado: es el mismo cada vez, así una sola alerta cubre todos los mensajes fallidos del número. */
export const tituloBloqueo = (numero: string) => `WhatsApp bloqueó el número ${numero}`;

/** La alerta de un número bloqueado (crítica). */
export function alertaDeBloqueo(numero: string, detalle: string | null): AlertaNueva {
  return {
    tipo: "cuenta_bloqueada",
    severidad: "critica",
    titulo: tituloBloqueo(numero),
    detalle: `No sale ningún mensaje por ese número. ${detalle ? `${detalle}. ` : ""}Pide la revisión en Business Support Home de Meta (24 a 48 h) o escribe al soporte de 360dialog.`,
  };
}

/** La alerta de un número con el envío limitado (de aviso), o null si no hace falta. */
export function alertaDeLimitado(numero: string, detalle: string | null): AlertaNueva {
  return {
    tipo: "cuenta_limitada",
    severidad: "aviso",
    titulo: `WhatsApp limitó el envío del número ${numero}`,
    detalle: `${detalle ? `${detalle}. ` : ""}Revisa Business Support Home de Meta antes de que pase a bloqueado.`,
  };
}

/** Los tipos de alerta de cuenta que se ven arriba de la bandeja mientras no se marquen como vistas. */
export const TIPOS_ALERTA_CUENTA = ["cuenta_bloqueada", "cuenta_restringida", "cuenta_violacion", "cuenta_deshabilitada"] as const;
