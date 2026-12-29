// Test productos › Por lanzar (15 dic 2026, fase 4 del Testing Lab): los productos enviados a Test que todavía no tienen campaña,
// con lo que les falta para lanzarse y lo que el sistema va a crear en Meta. Lo que se le manda a Meta está en `crear-meta.ts` y el
// orden en que se crea, siempre en pausa, en `lanzar-meta.ts`.
// Lógica pura, con prueba.

import { VIDEOS_MAX_TEST, VIDEOS_MIN_TEST } from "@/lib/testing/banco-videos";
import { GASTO_TEST_COMPLETO } from "./automatico";

/** Presupuesto diario de la campaña de test (proceso del equipo: 30 USD al día, el test termina a los 20 USD, unas 12 h). */
export const PRESUPUESTO_DIARIO_TEST = 30;
export { GASTO_TEST_COMPLETO };

export interface EstadoParaLanzar {
  /** Videos elegidos para el test que están aptos y tienen archivo. */
  videosListos: number;
  /** Elegidos que ya no sirven (no aptos o sin archivo): hay que cambiarlos. */
  videosQueNoSirven: number;
  landingUrl: string | null;
  ofertasConPrecio: number;
}

export interface Requisito {
  clave: "videos" | "landing" | "oferta";
  ok: boolean;
  texto: string;
}

/** Lo que pide un test para lanzarse: de 7 a 10 videos aptos elegidos, la landing publicada y una oferta con precio. */
export function requisitosLanzar(e: EstadoParaLanzar): { listo: boolean; requisitos: Requisito[] } {
  const n = e.videosListos;
  const videosOk = n >= VIDEOS_MIN_TEST && n <= VIDEOS_MAX_TEST && e.videosQueNoSirven === 0;
  const textoVideos = e.videosQueNoSirven
    ? `${e.videosQueNoSirven} ${e.videosQueNoSirven === 1 ? "video elegido ya no sirve" : "videos elegidos ya no sirven"}`
    : n < VIDEOS_MIN_TEST
      ? `${n} videos aptos: faltan ${VIDEOS_MIN_TEST - n}`
      : n > VIDEOS_MAX_TEST
        ? `${n} videos: sobran ${n - VIDEOS_MAX_TEST}`
        : `${n} videos aptos`;
  const requisitos: Requisito[] = [
    { clave: "videos", ok: videosOk, texto: textoVideos },
    { clave: "landing", ok: !!e.landingUrl, texto: e.landingUrl ? "Landing publicada" : "Landing sin publicar" },
    { clave: "oferta", ok: e.ofertasConPrecio > 0, texto: e.ofertasConPrecio > 0 ? (e.ofertasConPrecio === 1 ? "1 oferta" : `${e.ofertasConPrecio} ofertas`) : "Sin oferta con precio" },
  ];
  return { listo: requisitos.every((r) => r.ok), requisitos };
}

/**
 * Cómo arma el equipo cada campaña de test (leído de la campaña modelo «Organizador de Pastillas Semanal…», 15 dic 2026):
 * una campaña CBO de Ventas con 6 conjuntos (5 con intereses de compras y 1 libre) y los mismos videos en cada conjunto,
 * usados como publicaciones de la página para que junten interacción entre conjuntos.
 */
export const CONFIG_TEST = {
  objetivo: "Ventas",
  puja: "Volumen más alto",
  evento: "Compra (sitio web)",
  atribucion: "1 día tras clic, vista o interacción",
  conjuntosIntereses: 5,
  intereses: "Compras o Compras online (comercio minorista)",
  publico: "18 a 65+, todos los sexos, público Advantage+",
  ubicaciones: "Advantage+ desactivado",
  titulo: "🚚 Envío GRATIS. 💵 Pago Contra Entrega.",
  boton: "Comprar",
} as const;

/** Conjuntos de la campaña: 5 «COMPRAS + COMPRAS ONLINE» (con intereses) y 1 «LIBRE» (solo el país). */
export function conjuntosTest(): { nombre: string; intereses: boolean }[] {
  return [
    ...Array.from({ length: CONFIG_TEST.conjuntosIntereses }, (_, i) => ({ nombre: i ? `COMPRAS + COMPRAS ONLINE ${i + 1}` : "COMPRAS + COMPRAS ONLINE", intereses: true })),
    { nombre: "LIBRE", intereses: false },
  ];
}

/** «Masajeador de cuello| ALL PA | CBO TEST | V1 AL V7| LUIS»: el nombre como lo pone el equipo (el cron la encuentra por su id). */
export function nombreCampanaTest(nombre: string, pais: string, videos: number, responsable: string | null): string {
  const quien = (responsable ?? "").trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  const partes = [nombre.replace(/\s+/g, " ").trim().slice(0, 90), ` ALL ${pais.toUpperCase()} `, " CBO TEST ", ` V1 AL V${Math.max(videos, 1)}`];
  return (quien ? [...partes, ` ${quien}`] : partes).join("|");
}

/** Sitios donde se buscan productos: nunca son una landing nuestra. */
const SITIO_DE_FUENTE = /(^|\.)(tuwinner|dropi|soydrop|effi|effisystems|alibaba|1688|aliexpress|amazon|temu|ebay|tiktok|facebook|instagram|youtube|google)\.[a-z.]+$/;

/**
 * La dirección de la landing: la publicada en Shopify desde el Generador o, si no, la página que tenga el test. La página de donde salió el producto (`paginaFuente`,
 * que el test copia al crearse) no cuenta: el 29 dic 2026 un test salía «Listo» y sus anuncios iban a llevar a Tu Winner.
 */
export function urlLanding(landings: { estado: string; shopify: unknown }[], paginaTest: string | null, paginaFuente: string | null = null): string | null {
  for (const l of landings) {
    const url = l.shopify && typeof l.shopify === "object" ? (l.shopify as { url?: unknown }).url : null;
    if (l.estado === "publicada" && typeof url === "string" && /^https:\/\//.test(url)) return url;
  }
  if (!paginaTest || !/^https?:\/\//.test(paginaTest) || paginaTest === paginaFuente) return null;
  try {
    return SITIO_DE_FUENTE.test(new URL(paginaTest).hostname.toLowerCase()) ? null : paginaTest;
  } catch {
    return null;
  }
}
