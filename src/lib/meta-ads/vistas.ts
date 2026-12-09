// Anuncios Meta: lo que las pantallas reciben ya armado (serializable: cruza de servidor a cliente).

import type { GuiaDeTope } from "./limite";
import type { CuentaDeCampana, FuenteCosto, LimiteProducto } from "./rentabilidad";
import type { Decision } from "./decision-anuncio";
import type { Resultados } from "./metricas";
import type { Pendiente } from "./prioridad";
import type { Estructura, Etapa, Puja } from "./nombre";

/** De qué pedidos de la tienda sale la ganancia: lo que se sabe aunque todavía no alcance para calcularla. */
export interface OrigenGanancia {
  venta: number | null;
  costoUnitario: number | null;
  fuente: FuenteCosto | null;
  pedidos: number;
  entregados: number;
  desde: string | null;
  hasta: string | null;
  /** Con pocos entregados se usaron también pedidos que siguen en camino. */
  conPendientes: boolean;
  /** El precio publicado en la tienda (producto sin pedidos todavía). */
  precioCatalogo: number | null;
}

export interface CampanaVista {
  id: string;
  cuentaId: string;
  cuentaNombre: string;
  metaId: string;
  nombre: string;
  estado: string;
  activa: boolean;
  etapa: Etapa | null;
  /** Encendida y gastando en los últimos 8 días (o recién montada). */
  enMarcha?: boolean;
  /** Lo más urgente de «Para decidir hoy» sobre esta campaña. */
  pendiente?: Pendiente | null;
  /** Por qué tiene esa etapa (lo que dice el nombre, el producto en Producto o lo corregido a mano). */
  etapaMotivo: string | null;
  /** Veces que, en promedio, una persona vio la campaña en los últimos 8 días (null si Meta todavía no se lo dijo al sistema). */
  frecuencia: number | null;
  estructura: Estructura | null;
  puja: Puja | null;
  producto: string | null;
  /** El ángulo con que se clasifica la campaña: el que domina entre sus videos (60 % o más), «Mezcla de ángulos» si ninguno domina, o el corregido a mano. */
  angulo: string | null;
  /** De qué ángulos está hecha, por el ángulo de cada uno de sus videos (los videos distintos de sus anuncios). */
  angulos: ComposicionAngulo[];
  /** Videos distintos que usa la campaña y cuántos de ellos ya tienen ángulo. */
  videosTotal: number;
  videosConAngulo: number;
  presupuestoDiario: number | null;
  creadaEn: string | null;
  /** Quién la montó: la persona que dice el nombre («ARIANNY») y, si el nombre no la trae, quien la creó según el registro de actividad de Meta. */
  persona: string | null;
  /** Quién tenía la sesión de Meta cuando se creó (el registro de actividad); puede ser distinta de la persona del nombre. */
  personaMeta: string | null;
  /** «ALL PA»: a quién se le muestra y dónde, según el nombre. */
  mercado: string | null;
  /** De dónde sale el ángulo: el nombre, una corrección a mano o lo que vio la IA en sus videos. */
  anguloOrigen: "nombre" | "manual" | "video" | null;
  /** La tanda de videos que lleva, según el nombre («RT V1 AL V5»). */
  videos: string | null;
  /** Resultados del periodo elegido. */
  r: Resultados;
  tope: number;
  topeDefinido: boolean;
  /** El tope se bajó del general por el envío y la entrega del producto, y por qué. */
  topeAjustado?: boolean;
  guiaTope?: GuiaDeTope | null;
  /** Lo que dejó en el periodo con su producto (venta, costo, envíos, utilidad bruta, ganancia) y las reglas que no cumple; o qué falta para saberlo. */
  ganancia?: { limite: LimiteProducto; cuenta: CuentaDeCampana; incumple: string[]; origen: OrigenGanancia | null; envioDeLaTienda: boolean; entregaDeLaTienda: boolean } | { falta: string; origen?: OrigenGanancia | null } | null;
  /** Qué etiquetas se corrigieron a mano (la lectura de Meta no las pisa): `producto`, `angulo`, `etapa`. */
  manual: string[];
  /** Resultados del periodo anterior, del mismo largo; solo hasta 3 meses y si gastó entonces. */
  antes?: Resultados;
}

/** Un producto con lo que sumaron sus campañas en el periodo (vista por producto). */
export interface ProductoVista {
  /** La llave del producto (sin acentos, mayúsculas ni signos): vacía para «Sin producto». */
  clave: string;
  nombre: string;
  tope: number;
  topeDefinido: boolean;
  topeAjustado?: boolean;
  guiaTope?: GuiaDeTope | null;
  r: Resultados;
  campanas: number;
  activas: number;
  /** Tiene una campaña activa que gastó en los últimos 8 días. */
  enMarcha: boolean;
  /** Lo más urgente entre sus campañas. */
  pendiente?: Pendiente | null;
  /** Videos distintos de sus campañas (los últimos 30 días). */
  videos: number;
  anuncios: number;
}

/** Un ángulo dentro de una campaña: cuántos de sus videos lo usan y qué parte de los videos con ángulo es. Los porcentajes de una campaña suman 100. */
export interface ComposicionAngulo {
  angulo: string;
  videos: number;
  pct: number;
  gasto: number;
  /** En una táctica general, de qué son sus videos (el más repetido primero). */
  detalles?: string[];
}

export interface AnuncioVista {
  id: string;
  campanaId: string;
  nombre: string;
  activo: boolean;
  videoId: string | null;
  miniatura: string | null;
  copy: string | null;
  titulo: string | null;
  landing: string | null;
  /** «V3»: el número del video dentro de su tanda, según el nombre del anuncio. */
  numero: string | null;
  /** El ángulo de su video, según el análisis de la IA. */
  angulo: string | null;
  /** Qué toca hacer con este anuncio según la escalera del documento «Métrica» (solo anuncios activos de campañas activas) y por qué. */
  decision: Decision | null;
  decisionMotivo: string | null;
  /** Veces que, en promedio, una persona vio el anuncio en los últimos 8 días. */
  frecuencia: number | null;
  r: Resultados;
}

/** Lo que la IA vio en un video. `sin_archivo`: Meta no dejó bajarlo y se analizó solo el texto y la miniatura (el ángulo es provisional). */
export interface AnalisisVideoVista {
  estado: "analizado" | "sin_archivo" | "error";
  origen: "video" | "texto";
  angulo: string | null;
  /** Una persona corrigió el ángulo: un nuevo análisis no lo pisa. */
  anguloManual: boolean;
  promesa: string | null;
  gancho: string | null;
  /** Qué tipo de gancho es (pregunta, problema o dolor, resultado…), de una lista fija; null si todavía no se clasificó. */
  ganchoTipo: string | null;
  /** Solo en las tácticas generales (Antes y después, Testimonio de cliente, Experto o autoridad): de qué es. */
  anguloDetalle: string | null;
  resumen: string | null;
  transcripcion: string | null;
  publico: string | null;
  formato: string | null;
  duracionS: number | null;
  error: string | null;
  analizadoEn: string;
  /** 1 = análisis anterior, sin estructura ni llamado a la acción; 2 = con ellos. */
  version: number;
  /** El llamado a la acción tal como lo dice el video, el segundo en que aparece y de qué tipo es. */
  cta: string | null;
  ctaSegundo: number | null;
  ctaTipo: string | null;
  oferta: string | null;
  recursos: string[];
  /** Cómo se arma el video, parte por parte y con sus segundos. */
  estructura: { parte: string; desde: number | null; hasta: number | null; resumen: string }[];
}

export interface VideoVista {
  /** El id del video en Meta. */
  id: string;
  nombre: string;
  miniatura: string | null;
  producto: string | null;
  angulo: string | null;
  campanas: number;
  anuncios: number;
  /** «V3»: el número del video dentro de su tanda, si el nombre del anuncio lo dice. */
  numero: string | null;
  /** Tiene un anuncio activo en una campaña en marcha. */
  enMarcha?: boolean;
  /** Lo más urgente de «Para decidir hoy» sobre este video o sus anuncios. */
  pendiente?: Pendiente | null;
  /** El análisis de la IA, si ya se hizo. */
  analisis: AnalisisVideoVista | null;
  /** Los anuncios que usan este video y a qué campaña pertenece cada uno (últimos 30 días). */
  anunciosDetalle: {
    id: string;
    nombre: string;
    activo: boolean;
    campanaId: string;
    campanaNombre: string;
    etapa: Etapa | null;
    r: Resultados;
    /** El anuncio o su campaña dicen «TEAM IA»: es uno de los videos generados con IA que se están probando. */
    teamIA?: boolean;
    /** Quién generó el video, si el nombre lo dice (Luis o Jesús). */
    creador?: string | null;
    /** Lo que sacó la campaña entera en el periodo, para medir cuánto pesó este anuncio en ella. */
    campanaR?: Resultados;
  }[];
  r: Resultados;
  tope: number;
  /** Alguno de sus anuncios es de Team IA (los videos generados con IA que se están probando). */
  teamIA?: boolean;
  /** Quién lo generó (Luis o Jesús), si los nombres de sus anuncios lo dicen; null si no. */
  creadorIA?: string | null;
}

export interface Grupo {
  nombre: string;
  /** En un ángulo que es una táctica general, de qué son sus videos. */
  deQue?: string;
  campanas: number;
  /** Videos distintos del grupo (solo cuenta cuando el elemento trae su video: el ángulo). */
  videos: number;
  r: Resultados;
  resultado: number;
  confiable: boolean;
  /** Qué tan seguro es lo que dice el grupo: firme (mucho gasto, varias unidades y compras suficientes), probable o poca data. */
  certeza: "firme" | "probable" | "poca";
}

export interface ActividadVista {
  fecha: string;
  actor: string | null;
  tipo: string;
  objeto: string | null;
  detalle: string | null;
}
