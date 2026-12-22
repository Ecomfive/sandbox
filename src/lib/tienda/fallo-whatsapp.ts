// Por qué no salió un WhatsApp (22 dic 2026): iComfly lo dice en su pantalla y el chat del pedido solo ponía «no salió». No está documentado en qué campo lo entrega su
// conector, así que se busca en cualquier campo de error del mensaje, y el código de Meta se dice en español.

import { ERROR_CUENTA_BLOQUEADA } from "@/lib/whatsapp/cuenta-bloqueada";

const MOTIVOS_META: Record<number, string> = {
  130472: "Este cliente es parte de un experimento de WhatsApp (de Meta) y no recibe plantillas de marketing. Prueba más tarde o espera a que escriba.",
  131047: "Pasaron más de 24 h desde su último mensaje: solo se le puede escribir con una plantilla aprobada.",
  131026: "WhatsApp no pudo entregarlo: el número puede no tener WhatsApp, no haber aceptado las condiciones nuevas o tener la aplicación muy vieja.",
  131049: "WhatsApp decidió no entregarlo: este cliente ya recibió demasiados mensajes de marketing. Prueba más tarde.",
  131050: "El cliente pidió no recibir mensajes de marketing.",
  131042: "Hay un problema con el método de pago de la cuenta de WhatsApp Business.",
  131048: "Meta frenó los envíos de este número porque varios clientes los marcaron como no deseados.",
  131056: "Se le enviaron demasiados mensajes seguidos a este cliente: espera un momento.",
  130429: "Se llegó al límite de envíos del número: espera un momento.",
  131031: ERROR_CUENTA_BLOQUEADA,
  131051: "WhatsApp no admite ese tipo de mensaje.",
  131052: "No se pudo descargar el archivo adjunto.",
  131053: "WhatsApp no aceptó el archivo adjunto (formato o tamaño).",
  132000: "A la plantilla le faltan o le sobran datos.",
  132001: "La plantilla no existe o no está aprobada en ese idioma.",
  132012: "Un dato de la plantilla tiene un formato que WhatsApp no admite.",
  132015: "Meta pausó esta plantilla por mala calidad.",
  132016: "Meta deshabilitó esta plantilla.",
  133010: "El número de la tienda no está registrado en la API de WhatsApp.",
  368: "Meta bloqueó temporalmente el número por incumplir sus políticas.",
};

/** Las llaves de un mensaje donde puede venir el error, sea como se llame. */
const DE_ERROR = /error|fail|reason|motivo/i;
const DE_CODIGO = /code|codigo/i;
const DE_TEXTO = /^(message|mensaje|details|detail|detalle|title|reason|motivo|description|descripcion|text)$/i;

type Hallado = { codigo: number | null; textos: string[] };

function buscar(llave: string, v: unknown, h: Hallado, fondo: number): void {
  if (v === null || v === undefined || typeof v === "boolean" || fondo > 3) return;
  if (typeof v === "number") {
    if (DE_CODIGO.test(llave) || DE_ERROR.test(llave)) h.codigo ??= v in MOTIVOS_META || v >= 100_000 ? v : null;
    return;
  }
  if (typeof v === "string") {
    const t = v.trim();
    if (!t) return;
    if (/^[[{]/.test(t)) {
      try {
        return buscar(llave, JSON.parse(t), h, fondo + 1);
      } catch {
        // No era JSON: es el texto del error.
      }
    }
    if (/^\d+$/.test(t)) return buscar(llave, Number(t), h, fondo);
    const m = /\b(13\d{4})\b/.exec(t);
    if (m) h.codigo ??= Number(m[1]);
    if (DE_TEXTO.test(llave) || DE_ERROR.test(llave)) h.textos.push(t.replace(/\s+/g, " ").slice(0, 300));
    return;
  }
  if (Array.isArray(v)) return v.slice(0, 3).forEach((x) => buscar(llave, x, h, fondo + 1));
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) buscar(k, x, h, fondo + 1);
}

/** Lo que iComfly dice en inglés, por si llega sin código. */
const POR_TEXTO: [RegExp, number][] = [
  [/experiment/i, 130472],
  [/undeliverable/i, 131026],
  [/re-?engagement|24 hours/i, 131047],
  [/healthy ecosystem/i, 131049],
  [/stopped receiving marketing|opted out/i, 131050],
  [/spam rate/i, 131048],
  [/pair rate/i, 131056],
  [/payment/i, 131042],
  [/account has been locked/i, 131031],
];

/** La razón en español: por el código de Meta o por lo que dice el texto; si no se reconoce, el texto tal cual. */
export function motivoEnEspanol(codigo: number | null, texto: string | null): string | null {
  const conocido = codigo !== null && MOTIVOS_META[codigo] ? codigo : (POR_TEXTO.find(([r]) => texto !== null && r.test(texto))?.[1] ?? null);
  if (conocido !== null) return MOTIVOS_META[conocido];
  if (texto) return codigo !== null && !texto.includes(String(codigo)) ? `${texto} (código ${codigo})` : texto;
  return codigo !== null ? `WhatsApp lo rechazó con el código ${codigo}.` : null;
}

/** El motivo en palabras, o null si iComfly no lo mandó. */
export function motivoDeFallo(mensaje: Record<string, unknown>): string | null {
  const h: Hallado = { codigo: null, textos: [] };
  for (const [k, v] of Object.entries(mensaje)) if (DE_ERROR.test(k)) buscar(k, v, h, 0);
  // El texto más largo es el que explica; el título suele ser una o dos palabras.
  return motivoEnEspanol(h.codigo, [...h.textos].sort((a, b) => b.length - a.length)[0] ?? null);
}
