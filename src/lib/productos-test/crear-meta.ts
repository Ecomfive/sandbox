// Test productos › Por lanzar › «Crear en Meta (en pausa)» (24 dic 2026, pedido de Hernán). Lo que se le manda a Meta para armar la campaña de un test, y cómo se
// lee la campaña modelo del equipo: de ella salen el píxel, la página, los intereses y las ubicaciones, así que aquí no hay ids inventados. Lógica pura, con prueba.

import { CONFIG_TEST, PRESUPUESTO_DIARIO_TEST, conjuntosTest } from "./por-lanzar";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idDe = (v: unknown): string | null => (/^\d{5,25}$/.test(String(v ?? "")) ? String(v) : null);

/** Dónde se crean los tests. La cuenta va por su número; el nombre de la cuenta, la página y el píxel se comprueban en Meta antes de crear nada. */
export const DESTINO_TEST = {
  act: "act_2623327561200626",
  cuenta: "OCEANS OFERFY V",
  tienda: "Oferfy Store",
  pais: "PA",
  /** La campaña del equipo que se copia (leída con Hernán el 15 dic 2026). */
  modelo: "Organizador de Pastillas Semanal",
} as const;

export const TEXTO_MIN = 20;
export const TEXTO_MAX = 2000;

const plano = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
export const mismoNombre = (a: unknown, b: string) => plano(a) === plano(b);
/** «Pixel Oferfy Store» es el píxel de «Oferfy Store». */
export const nombraTienda = (nombre: unknown) => plano(nombre).replace(/^pixel( de)? /, "") === plano(DESTINO_TEST.tienda);

export interface ModeloTest {
  pixelId: string;
  pageId: string;
  instagramId: string | null;
  /** Los intereses, como los guarda Meta (`flexible_spec`). */
  intereses: Obj[];
  /** Ubicaciones elegidas a mano (Advantage+ apagado). */
  ubicaciones: Obj;
}

const CAMPOS_UBICACION = [
  "publisher_platforms", "facebook_positions", "instagram_positions", "messenger_positions", "audience_network_positions", "threads_positions", "whatsapp_positions", "device_platforms",
];

/** Lo que se copia de la campaña modelo, o por qué no sirve de modelo. */
export function leerModelo(conjuntos: unknown[], anuncios: unknown[]): { modelo: ModeloTest; error?: undefined } | { error: string; modelo?: undefined } {
  const filas = conjuntos.map(obj);
  const conIntereses = filas.find((c) => lista(obj(c.targeting).flexible_spec).some((f) => lista(obj(f).interests).length));
  if (!conIntereses) return { error: "La campaña modelo no tiene un conjunto con intereses de compras." };
  const pixelId = idDe(obj(conIntereses.promoted_object).pixel_id);
  if (!pixelId) return { error: "La campaña modelo no dice qué píxel usa." };
  const intereses = lista(obj(conIntereses.targeting).flexible_spec).flatMap((f) => {
    const i = lista(obj(f).interests).map(obj).flatMap((x) => (idDe(x.id) ? [{ id: String(x.id), name: String(x.name ?? "") }] : []));
    return i.length ? [{ interests: i }] : [];
  });
  if (!intereses.length) return { error: "No se pudieron leer los intereses de la campaña modelo." };
  const objetivo = obj(conIntereses.targeting);
  const ubicaciones: Obj = {};
  for (const c of CAMPOS_UBICACION) if (lista(objetivo[c]).length) ubicaciones[c] = objetivo[c];
  if (!ubicaciones.publisher_platforms) return { error: "La campaña modelo no tiene ubicaciones elegidas a mano." };
  for (const a of anuncios) {
    const cr = obj(obj(a).creative);
    const historia = obj(cr.object_story_spec);
    const pageId = idDe(String(cr.effective_object_story_id ?? "").split("_")[0]) ?? idDe(historia.page_id);
    if (pageId) return { modelo: { pixelId, pageId, instagramId: idDe(cr.instagram_user_id) ?? idDe(historia.instagram_user_id), intereses, ubicaciones } };
  }
  return { error: "La campaña modelo no dice con qué página publica." };
}

/** El estado (PAUSED) no va aquí: lo pone siempre el cliente que crea (`meta-ads/crear.ts`). */
export const datosCampana = (nombre: string): Obj => ({
  name: nombre,
  objective: "OUTCOME_SALES",
  buying_type: "AUCTION",
  special_ad_categories: [],
  // En centavos de la moneda de la cuenta (que se comprueba que sea USD).
  daily_budget: PRESUPUESTO_DIARIO_TEST * 100,
  bid_strategy: "LOWEST_COST_WITHOUT_CAP",
});

export function datosConjunto(c: { nombre: string; intereses: boolean }, campanaId: string, m: ModeloTest): Obj {
  return {
    name: c.nombre,
    campaign_id: campanaId,
    billing_event: "IMPRESSIONS",
    optimization_goal: "OFFSITE_CONVERSIONS",
    promoted_object: { pixel_id: m.pixelId, custom_event_type: "PURCHASE" },
    attribution_spec: ["CLICK_THROUGH", "VIEW_THROUGH", "ENGAGED_VIDEO_VIEW"].map((event_type) => ({ event_type, window_days: 1 })),
    targeting: {
      geo_locations: { countries: [DESTINO_TEST.pais] },
      age_min: 18,
      age_max: 65,
      ...m.ubicaciones,
      ...(c.intereses ? { flexible_spec: m.intereses } : {}),
      targeting_automation: { advantage_audience: 1 },
    },
  };
}

export const datosCreativo = (p: { nombre: string; videoId: string; miniatura: string; texto: string; landingUrl: string }, m: ModeloTest): Obj => ({
  name: p.nombre,
  object_story_spec: {
    page_id: m.pageId,
    ...(m.instagramId ? { instagram_user_id: m.instagramId } : {}),
    video_data: { video_id: p.videoId, image_url: p.miniatura, title: CONFIG_TEST.titulo, message: p.texto, call_to_action: { type: "SHOP_NOW", value: { link: p.landingUrl } } },
  },
});

export const datosAnuncio = (nombre: string, conjuntoId: string, creativoId: string): Obj => ({ name: nombre, adset_id: conjuntoId, creative: { creative_id: creativoId } });

/** Qué dice Meta de un video subido: listo (con su miniatura), procesando o fallido. */
export function estadoVideo(v: unknown): { listo: string } | { error: string } | null {
  const o = obj(v);
  const e = obj(o.status).video_status;
  if (e === "error" || e === "expired") return { error: "Meta no pudo procesar el video." };
  if (e !== undefined && e !== "ready") return null;
  const minis = lista(obj(o.thumbnails).data).map(obj);
  const url = (minis.find((t) => t.is_preferred) ?? minis[0])?.uri ?? o.picture;
  return typeof url === "string" && url.startsWith("https://") ? { listo: url } : null;
}

/** La revisión final contra lo que Meta dice que quedó: todo completo y todo en pausa. null = bien. */
export function revisarCreada(campana: unknown, conjuntos: unknown[], anuncios: unknown[], videos: number): string | null {
  const activos = [campana, ...conjuntos, ...anuncios].filter((x) => obj(x).status !== "PAUSED").length;
  if (activos) return `OJO: ${activos} ${activos === 1 ? "pieza no quedó" : "piezas no quedaron"} en pausa. Revísalo ya en Ads Manager.`;
  const c = conjuntosTest().length;
  if (conjuntos.length !== c || anuncios.length !== c * videos) return `Meta muestra ${conjuntos.length} de ${c} conjuntos y ${anuncios.length} de ${c * videos} anuncios. Todo está en pausa; pulsa «Continuar».`;
  return null;
}

/** Un primer texto para el anuncio, con lo que ya dice la landing; la persona lo corrige antes de crear. */
export function textoSugerido(nombre: string, contenido: unknown): string {
  const c = obj(contenido);
  const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const beneficios = lista(c.beneficios).map((b) => t(obj(b).titulo)).filter(Boolean);
  return [`✨ ${t(c.titular) || nombre}`, t(c.subtitulo), beneficios.map((b) => `✔️ ${b}`).join("\n")].filter(Boolean).join("\n\n").slice(0, TEXTO_MAX);
}

export const urlCampana = (id: string) => `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${DESTINO_TEST.act.replace("act_", "")}&selected_campaign_ids=${id}`;
