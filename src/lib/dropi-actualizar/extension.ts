// Cómo habla el panel «Actualizar Dropi» con la extensión de Chrome «Ecomfive · Dropi» (extension/ecomfive-dropi/): la extensión
// pone en las páginas del sistema un puente (puente.js) que pasa los mensajes de la página a la extensión y le devuelve la
// respuesta, siempre por `window.postMessage` dentro de la misma página y solo con el canal «ecomfive-dropi». La sesión de Dropi
// nunca llega aquí: la extensión solo responde si hay sesión, de qué cuenta y cuándo vence.
// Solo en el navegador.

import type { ClaveLector, Sitio } from "./partes";

const CANAL = "ecomfive-dropi";

export type MensajeExtension =
  | { tipo: "hola" }
  | { tipo: "sesion"; pais: Sitio | "tw" | "siscore"; abrir: boolean }
  | { tipo: "mostrar"; pais: Sitio | "tw" | "siscore" }
  | { tipo: "lanzar"; lector: ClaveLector | "tuwinner" | "siscore" | "competencia_drop"; subida: Record<string, string>; dias?: { pedidos: number; cartera: number } | null; /** SISCORE (0.8.3): guía → estado de las ya cerradas, que no se vuelven a rastrear. */ saltar?: Record<string, string>; viejas?: [number, string][]; /** Las órdenes que el sistema todavía no tiene leídas al detalle (0.15.0): el lector pide la cantidad, el pago esperado y el flete de cada una. */ detalles?: number[] }
  | { tipo: "avance"; lector: ClaveLector | "tuwinner" | "siscore" | "competencia_drop" }
  /** La actualización automática terminó o no tocaba (0.10.0): la extensión cierra su pestaña y anota cuándo volver a intentar (`proxima`, ISO). */
  | { tipo: "auto-fin"; proxima: string | null }
  /** Rastreo de una guía de Costa Rica en la página de la transportadora (0.11.0). */
  | { tipo: "rastrear"; empresa: "wyn" | "moovin" | "pap"; guia: string; apellidos: string[]; frente?: boolean }
  | { tipo: "rastrear-seguir"; pestana: number; empresa: "wyn" | "moovin" | "pap"; guia: string; apellidos: string[] }
  | { tipo: "rastrear-mostrar"; pestana: number }
  | { tipo: "rastrear-cerrar"; pestana: number }
  // Costa Rica (0.12.0): cambia la dirección de un pedido en Drop, en su pestaña con la cuenta de dropshipper de la tienda.
  | {
      tipo: "drop-direccion";
      numero: string;
      provincia: string;
      canton: string;
      distrito: string;
      direccion: string;
      tienda: string;
      antes: { provincia: string | null; canton: string | null; distrito: string | null; direccion: string | null } | null;
      forzar: boolean;
    }
  /** «Llamar» por la web (0.14.0): marca el número (con su código de país, solo dígitos) en el teléfono web de Zadarma de este Chrome. */
  | { tipo: "zadarma-llamar"; numero: string }
  /** «Buscar 10 videos» de Selección (0.16.0): lee los videos de una búsqueda de Ads Library o TikTok en una ventana aparte. */
  | { tipo: "buscar-videos"; sitio: "meta" | "tiktok" | "etiqueta"; q: string; inactivos?: boolean }
  | { tipo: "buscar-videos-fin" };

export interface SesionDropi {
  /** false = no hay ninguna pestaña de Dropi de ese país abierta (y no se pidió abrirla). */
  pestana: boolean;
  hay: boolean;
  tipoUsuario: string | null;
  tienda: string | null;
  vence: string | null;
}

/** El avance de un lector en la pestaña de Dropi (lo que deja en window.__dropiDiario / __ventasDropi, sin el detalle). */
export interface AvanceLector {
  fase?: string;
  pedidos?: number;
  cartera?: number;
  retiros?: number;
  productos?: number;
  hechos?: number;
  movimientos?: number;
  errores?: number;
  fin: string | null;
  error: string | null;
  resultado: Record<string, unknown> | null;
}

/** Le pide algo a la extensión y espera su respuesta (error si no está instalada o no responde a tiempo). */
export function pedirExtension<T>(msg: MensajeExtension, esperaMs = 20000): Promise<T> {
  return new Promise((ok, mal) => {
    const id = crypto.randomUUID();
    const alRecibir = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin || e.data?.canal !== CANAL || e.data?.dir !== "respuesta" || e.data?.id !== id) return;
      clearTimeout(reloj);
      window.removeEventListener("message", alRecibir);
      const r = e.data.resp as { error?: string } | undefined;
      // «EXTENSION_ACTUALIZADA»: la extensión se recargó con la página abierta (el panel pide recargar la página).
      if (r && typeof r === "object" && "error" in r && r.error) mal(new Error(String(r.error)));
      else ok(r as T);
    };
    const reloj = setTimeout(() => {
      window.removeEventListener("message", alRecibir);
      mal(new Error("La extensión «Ecomfive · Dropi» no respondió."));
    }, esperaMs);
    window.addEventListener("message", alRecibir);
    window.postMessage({ canal: CANAL, dir: "pedido", id, msg }, window.location.origin);
  });
}
