// Lo que ya funciona en ventas, para Test (23 dic 2026, pedido de Jhokser): el análisis de campañas de Anuncios Meta (qué ángulos, ganchos y formatos de video venden, y qué productos y tipos de
// producto se están vendiendo hoy) se comparte con Testing Lab: Selección de productos (qué traer), los videos y la landing de cada test (con qué ángulo probar). Lógica pura, con prueba; la
// lectura del análisis guardado vive en `senales-ventas-datos.ts`.

import type { AnalisisGuardado } from "@/lib/meta-ads/analisis-tipos";
import type { FilaVentas } from "@/lib/meta-ads/historico";
import { familiaDeProducto, type FamiliaProducto } from "@/lib/publicaciones/ia/fotos-base";

/** Con menos compras que esto, un ángulo, gancho o producto no se recomienda: sería casualidad. */
export const MIN_COMPRAS_SENAL = 5;

export interface SenalVenta {
  nombre: string;
  compras: number;
  /** Compras que llegaron a entregarse (con la tasa del producto o la general). */
  entregadas: number | null;
  /** Solo se enseña a quien ve Anuncios Meta. */
  cpa: number | null;
  /** En una táctica general («Antes y después»), de qué son sus videos. */
  deQue?: string;
}

export interface ProductoVendido {
  nombre: string;
  tipo: FamiliaProducto;
  compras: number;
  /** Compras entregadas estimadas con su tasa de entrega. */
  entregadas: number | null;
  /** Tasa de entrega del producto (0 a 1). */
  tasa: number | null;
  cpa: number | null;
  tope: number;
  /** El CPA está dentro de su tope. */
  dentroDelTope: boolean;
  enMarcha: boolean;
}

export interface TipoVendido {
  tipo: FamiliaProducto;
  etiqueta: string;
  compras: number;
  /** De todas las compras de los productos que se miran, la parte de este tipo (0 a 1). */
  parte: number;
  productos: number;
}

export interface SenalesDeVentas {
  generadoEn: string;
  angulos: SenalVenta[];
  ganchos: SenalVenta[];
  formatos: SenalVenta[];
  productos: ProductoVendido[];
  tipos: TipoVendido[];
}

const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Nombres de campaña de suplementos que `familiaDeProducto` no reconoce (ingredientes y fórmulas sueltas). */
const SUPLEMENTO_EXTRA = /shilajit|\bnmn\b|\bnad\b|resveratrol|berberin|moringa|spirulina|chlorella|melaton|tongkat|\bmaca\b|turkesterone|cordyceps|reishi|lion.?s?.?mane|nattokinas|coq10|glutation|quercetin|apigenin|calabaza|lipoico/;
/** Cuidado de la piel, uñas, ojos y cabello que tampoco reconoce. */
const BELLEZA_EXTRA = /tensor|\bojos?\b|ojeras|\bunas?\b|hongos|parche|arruga|mancha|facial|rostro|\bpiel\b|cabello|capilar|varico|varice|depila/;

/** El tipo de un producto por su nombre de campaña (23 dic 2026: con la regla general, «Shilajit» o «NMN» salían como «otros productos»). */
export function tipoDeProducto(nombre: string): FamiliaProducto {
  const base = familiaDeProducto(nombre, null);
  if (base !== "general") return base;
  const n = sinTildes(nombre);
  if (SUPLEMENTO_EXTRA.test(n)) return "suplemento";
  return BELLEZA_EXTRA.test(n) ? "belleza" : "general";
}

export const ETIQUETA_TIPO: Record<FamiliaProducto, string> = { suplemento: "Suplementos", belleza: "Belleza y cuidado", general: "Otros productos" };

const entregadasDe = (f: FilaVentas) => f.comprasEntregadas ?? f.compras;
const aSenal = (f: FilaVentas): SenalVenta => ({ nombre: f.nombre, compras: f.compras, entregadas: f.comprasEntregadas, cpa: f.cpa, ...(f.deQue ? { deQue: f.deQue } : {}) });

/** Lo mejor de una lista: con compras suficientes, de más a menos compras entregadas. */
function mejores(lista: readonly FilaVentas[] | undefined, max: number): SenalVenta[] {
  return [...(lista ?? [])]
    .filter((f) => f.compras >= MIN_COMPRAS_SENAL)
    .sort((a, b) => entregadasDe(b) - entregadasDe(a))
    .slice(0, max)
    .map(aSenal);
}

/** Del análisis guardado, lo que Test necesita saber: ángulos, ganchos y formatos que venden, y qué productos y tipos de producto se venden hoy. */
export function senalesDeVentas(g: AnalisisGuardado, opciones: { maxLista?: number } = {}): SenalesDeVentas {
  const max = opciones.maxLista ?? 6;
  const r = g.analisis.rankings;
  const enMarcha = new Set(g.analisis.enMarcha?.productos ?? []);
  const hayMarcha = enMarcha.size > 0;

  const productos: ProductoVendido[] = (g.analisis.entrega ?? [])
    .filter((e) => e.compras >= MIN_COMPRAS_SENAL)
    .map((e) => ({
      nombre: e.nombre,
      tipo: tipoDeProducto(e.nombre),
      compras: e.compras,
      entregadas: e.tasa === null ? null : Math.round(e.compras * e.tasa),
      tasa: e.tasa,
      cpa: e.cpa,
      tope: e.tope,
      dentroDelTope: e.cpa !== null && e.cpa <= e.tope,
      enMarcha: !hayMarcha || enMarcha.has(e.clave),
    }))
    // Lo que se vende hoy: con campaña en marcha; de más a menos compras entregadas.
    .filter((p) => p.enMarcha)
    .sort((a, b) => (b.entregadas ?? b.compras) - (a.entregadas ?? a.compras));

  const total = productos.reduce((s, p) => s + p.compras, 0);
  const porTipo = new Map<FamiliaProducto, { compras: number; productos: number }>();
  for (const p of productos) {
    const t = porTipo.get(p.tipo) ?? { compras: 0, productos: 0 };
    t.compras += p.compras;
    t.productos += 1;
    porTipo.set(p.tipo, t);
  }
  const tipos: TipoVendido[] = [...porTipo.entries()]
    .map(([tipo, t]) => ({ tipo, etiqueta: ETIQUETA_TIPO[tipo], compras: t.compras, parte: total > 0 ? t.compras / total : 0, productos: t.productos }))
    .sort((a, b) => b.compras - a.compras);

  return { generadoEn: g.generadoEn, angulos: mejores(r?.angulos, max), ganchos: mejores(r?.ganchos, max), formatos: mejores(r?.formatos, max), productos: productos.slice(0, 10), tipos };
}

const nombreDeAngulo = (s: SenalVenta) => (s.deQue ? `${s.nombre} (${s.deQue})` : s.nombre);

/** Una línea para el pedido de las imágenes de la landing: con qué ángulos conviene hablar hoy. Vacía si no hay ninguno con ventas suficientes. */
export function textoVentasParaImagen(s: SenalesDeVentas | null, max = 3): string {
  const angulos = (s?.angulos ?? []).slice(0, max).map(nombreDeAngulo);
  return angulos.length ? `Ángulos que más venden hoy en nuestras campañas (úsalos como guía de enfoque, sin escribir texto en la imagen): ${angulos.join("; ")}.` : "";
}

/** La nota que se agrega a las indicaciones de la landing al pulsar un ángulo. */
export const notaDeAngulo = (s: SenalVenta): string => `Ángulo que más vende hoy en campañas: «${nombreDeAngulo(s)}» (${s.compras} compras).`;
