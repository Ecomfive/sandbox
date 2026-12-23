// WhatsApp por 360dialog (28 oct 2026): un socio oficial de Meta que conecta los números de la empresa por QR (también con
// coexistencia, sin la revisión de proveedor tecnológico) y expone la misma API que la Cloud API de Meta. Con `D360_API_KEY` en el
// servidor, todo el envío y los archivos van por 360dialog; sin ella, directo con Meta (`WHATSAPP_TOKEN`). Una clave de 360dialog es de
// un solo número: con varios números (29 oct 2026: Comercial +58, de la líder comercial; Atención +507), cada uno lleva la suya.
//   D360_API_KEY       la clave del número principal (o la de prueba del sandbox); también la de las plantillas.
//   D360_API_KEY_<n>   la clave de otro número, con sus dígitos en el nombre: D360_API_KEY_50761234567 para el +507 6123-4567.
//   D360_SANDBOX       «1» mientras se prueba con el sandbox (otro dominio; no entrega archivos; solo se le escribe al propio teléfono).
//   D360_WEBHOOK_CLAVE una palabra larga inventada: va en la dirección del webhook, porque 360dialog no firma los avisos.
//   D360_WEBHOOK_CLAVE_<n> la palabra propia del webhook de un número (32 caracteres o más; auditoría de seguridad, 7 dic 2026): con ella,
//                      ese número solo entra por su dirección y la compartida ya no le sirve (ver `webhook-360.ts`).

import { credenciales, sonLasDelPrincipal, type Credenciales } from "@/lib/espacios/credenciales";

export interface Config360 {
  clave: string;
  sandbox: boolean;
}

/** El número de la empresa cuando el aviso de 360dialog no lo trae (el sandbox no manda `metadata`). */
export const NUMERO_360_SIN_ID = "360dialog";

const ORIGEN = "https://waba-v2.360dialog.io";
const ORIGEN_SANDBOX = "https://waba-sandbox.360dialog.io";

/**
 * Las formas en que puede venir un número: WhatsApp escribe los celulares de México con un «1» después del 52 (+52 1 55…) y la clave se suele guardar
 * sin él (9 nov 2026: `D360_API_KEY_525540921878` para el +5215540921878; sin esto se respondía con la clave principal, desde otro número). Primero la tal cual.
 */
/**
 * Un número de la empresa como se guarda (9 nov 2026, pedido de Hernán): «+» y los dígitos, y un celular de México **sin el «1»** que WhatsApp pone después del 52
 * («+52 1 55 4092 1878» → «+525540921878»), que es como se escribe el número y como se nombra su clave. Null si no hay dígitos.
 */
export function numeroEmpresaNormal(numero: string | null | undefined): string | null {
  const d = (numero ?? "").replace(/\D/g, "");
  if (!d) return null;
  return `+${/^521\d{10}$/.test(d) ? `52${d.slice(3)}` : d}`;
}

export function variantesNumero(numero: string): string[] {
  const d = numero.replace(/\D/g, "");
  if (/^521\d{10}$/.test(d)) return [d, `52${d.slice(3)}`];
  if (/^52\d{10}$/.test(d)) return [d, `521${d.slice(2)}`];
  return [d];
}

/** El nombre de la variable con la clave propia de un número de la empresa: «D360_API_KEY_584220350576». */
export const variableClave360 = (numero: string) => `D360_API_KEY_${numero.replace(/\D/g, "")}`;

/**
 * La clave de 360dialog para hablar por un número de la empresa (`numero`, como «+584220350576»): la suya propia si está cargada, si no la
 * principal. Sin `numero`, la principal (plantillas, el sandbox).
 */
export async function config360(numero?: string | null): Promise<Config360 | null> {
  const env = await credenciales();
  const propia = numero && /\d{7,}/.test(numero) ? variantesNumero(numero).map((n) => env[variableClave360(n)]?.trim()).find(Boolean) : undefined;
  // En un espacio nuevo no hay «principal» aparte: sin número, la primera de las suyas; con un número que no es suyo, ninguna (nunca se contesta desde otro).
  const primera = !numero && !sonLasDelPrincipal(env) ? clavesDe(env)[0]?.config.clave : undefined;
  const clave = propia || env.D360_API_KEY?.trim() || primera;
  return clave ? { clave, sandbox: env.D360_SANDBOX === "1" } : null;
}

/** Todas las claves cargadas, cada una con el nombre de su variable (para registrar el webhook en cada número). */
export async function claves360(): Promise<{ variable: string; config: Config360 }[]> {
  return clavesDe(await credenciales());
}
function clavesDe(env: Credenciales): { variable: string; config: Config360 }[] {
  const sandbox = env.D360_SANDBOX === "1";
  return Object.keys(env)
    .filter((v) => /^D360_API_KEY(_\d{7,})?$/.test(v) && env[v]?.trim())
    .sort()
    .map((variable) => ({ variable, config: { clave: env[variable]!.trim(), sandbox } }));
}

/** La dirección base de 360dialog (las plantillas se administran en `<base>/message_templates`; el sandbox no las maneja). */
export const urlBase360 = (c: Config360) => (c.sandbox ? ORIGEN_SANDBOX : ORIGEN);

/** Donde se mandan los mensajes. */
export const urlMensajes360 = (c: Config360) => (c.sandbox ? `${ORIGEN_SANDBOX}/v1/messages` : `${ORIGEN}/messages`);

/** Donde se registra la dirección del webhook. */
export const urlWebhook360 = (c: Config360) => `${c.sandbox ? ORIGEN_SANDBOX : ORIGEN}/v1/configs/webhook`;

/** Los datos de un archivo (devuelve una dirección temporal de Meta que se baja por 360dialog). */
export const urlMedia360 = (mediaId: string) => `${ORIGEN}/${encodeURIComponent(mediaId)}`;

/**
 * La descarga del archivo: 360dialog pide cambiar el dominio de Meta (`lookaside.fbsbx.com`) por el suyo y mandar la clave. Solo se
 * acepta una dirección de Meta; cualquier otra da null.
 */
export function urlDescarga360(urlMeta: string): string | null {
  let u: URL;
  try {
    u = new URL(urlMeta);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !/(^|\.)fbsbx\.com$/i.test(u.hostname)) return null;
  return `${ORIGEN}${u.pathname}${u.search}`;
}
