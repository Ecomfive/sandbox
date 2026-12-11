// Comprobantes de pago del pedido (11 dic 2026, pedido de Jhokser): se adjuntan en la ficha y quedan en el pedido de Shopify, en el campo
// «Comprobantes» (Shopify no deja escribir en la cronología desde otro sistema). Reglas puras, sin base ni Shopify; con prueba.

import { detectarImagen } from "@/lib/seguridad/imagen";

export const BUCKET_TEMPORAL = "comprobantes-shopify";
export const MAX_BYTES_COMPROBANTE = 10 * 1024 * 1024;
export const MAX_COMPROBANTES = 20;
export const NAMESPACE = "ecomfive";
export const CLAVE = "comprobantes";

export interface ArchivoComprobante {
  mime: "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
  extension: "jpg" | "png" | "webp" | "pdf";
  esImagen: boolean;
}

/** Qué es el archivo según sus primeros bytes (foto JPG, PNG o WebP, o PDF); null si es otra cosa, diga lo que diga su nombre. */
export function detectarComprobante(bytes: Uint8Array): ArchivoComprobante | null {
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return { mime: "application/pdf", extension: "pdf", esImagen: false };
  const imagen = detectarImagen(bytes);
  if (!imagen || imagen.tipo === "image/gif") return null;
  return { mime: imagen.tipo, extension: imagen.extension as "jpg" | "png" | "webp", esImagen: true };
}

/**
 * El nombre del archivo en Shopify: dice de qué pedido es, así se encuentra también en Contenido › Archivos. Lleva además una parte al azar: los archivos
 * de Shopify se abren sin iniciar sesión, y con solo el número de pedido y la hora un tercero podría adivinar la dirección del comprobante de otro.
 */
export function nombreEnShopify(numero: string, extension: string, ahora = new Date(), azar: string = crypto.randomUUID()): string {
  const pedido = numero.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 30) || "pedido";
  return `comprobante-${pedido}-${ahora.toISOString().replace(/\D/g, "").slice(0, 14)}-${azar.replace(/-/g, "")}.${extension}`;
}

export const rutaTemporal = (ordenId: string, uuid = crypto.randomUUID()) => `${ordenId}/${uuid}`;

/** La ruta que vuelve del navegador es una subida de ese pedido y de ningún otro lado. */
export const rutaEsTemporalDe = (ruta: unknown, ordenId: string): ruta is string =>
  typeof ruta === "string" && ruta.startsWith(`${ordenId}/`) && /^[0-9a-f-]{36}\/[0-9a-f-]{36}$/i.test(ruta);

export const esIdDeArchivo = (id: unknown): id is string => typeof id === "string" && /^gid:\/\/shopify\/(MediaImage|GenericFile)\/\d{1,24}$/.test(id);

/** Los archivos que ya tiene el campo (su valor es una lista JSON de identificadores). */
export function leerLista(valor: string | null | undefined): string[] {
  if (!valor) return [];
  try {
    const v: unknown = JSON.parse(valor);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
