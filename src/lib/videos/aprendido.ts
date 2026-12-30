// Lo que el Generador de videos aprende solo de Anuncios Meta › Videos (30 dic 2026, pedido de Hernán): qué tienen los videos que vendieron y los que no, con qué ángulos se vendió ya cada producto y
// cómo cuentan la historia los mejores. Los números son los mismos de «Qué funciona» (`gruposDeVideos`). Sin base ni red, con prueba. Quien lee la base es `aprendido-servidor.ts`.
//
// A Claude no se le pasa ningún monto (gasto, CPA): el encargo puede ir a la computadora de una persona que no ve Anuncios Meta. Solo sabe qué rindió mejor o peor y en cuántos videos.

import { gruposDeVideos, valoresDeVideo, type DimensionVideo } from "@/lib/meta-ads/atributos-video";
import { cpa, confiable, resultado, sinResultados, sumar, type Resultados } from "@/lib/meta-ads/metricas";
import { claveDeProducto } from "@/lib/meta-ads/nombre";
import type { VideoVista } from "@/lib/meta-ads/vistas";
import { limpio } from "./videos";

/** De cuántos días se aprende. */
export const DIAS_DE_VENTAS = 120;
/** Con menos videos que esto, un rasgo puede ser suerte de uno. */
const MIN_VIDEOS = 3;
/** Cuánto más barata (o más cara) tiene que salir cada compra frente a los demás videos para contarlo. */
const MEJOR = 0.85;
const PEOR = 1.25;
const POR_DIMENSION = 3;

const DIMENSIONES: DimensionVideo[] = ["Ángulo", "Gancho", "Estructura", "Recursos", "Formato", "Duración", "Momento del llamado"];
/** Lo que un video dibujado no puede llevar sin inventar gente, precios u ofertas, y lo que no dice nada: no se aprende aunque venda. */
const NO_APLICA = new Set(["testimonio", "testimonio de cliente", "prueba social", "ugc", "persona hablando a cámara", "autoridad o experto", "experto o autoridad", "antes y después", "oferta o precio", "oferta", "precio mencionado", "garantía", "urgencia", "otro"]);

export interface Pista {
  dimension: DimensionVideo;
  valor: string;
  videos: number;
  /** Lo que cuesta cada compra frente a los demás videos: 0,7 = 30 % menos. `null` si no vendió nada. */
  costo: number | null;
}
export interface AnguloDeProducto {
  angulo: string;
  videos: number;
  vendio: boolean;
}
export interface GuionQueVendio {
  id: string;
  producto: string;
  angulo: string;
  gancho: string;
  /** Lo que dice el video y cómo va por partes. */
  guion: string;
  partes: string;
}
export interface LoQueVende {
  generadoEn: string;
  /** Videos analizados y con gasto suficiente para saber si venden. */
  videos: number;
  /** De esos, los que vendieron dentro de su tope. */
  vendieron: number;
  funciona: Pista[];
  noFunciona: Pista[];
  /** Los ángulos ya probados de cada producto, por la llave de su nombre. */
  productos: Record<string, { nombre: string; angulos: AnguloDeProducto[] }>;
  guiones: GuionQueVendio[];
}

interface Suma {
  r: Resultados;
  resultado: number;
}
const sumaDe = (videos: readonly VideoVista[]): Suma => videos.reduce<Suma>((s, v) => ({ r: sumar(s.r, v.r), resultado: s.resultado + resultado(v.r, v.tope) }), { r: sinResultados(), resultado: 0 });
/** Lo gastado entre lo que se podía gastar con esas compras: cada producto tiene su tope, así que el CPA solo no se puede comparar. `null` sin compras. */
const uso = (s: Suma): number | null => (s.r.compras > 0 && s.resultado + s.r.gasto > 0 ? s.r.gasto / (s.resultado + s.r.gasto) : null);
const vendio = (s: Suma): boolean => (uso(s) ?? Infinity) <= 1;

/** Compara cada rasgo con los videos que NO lo tienen. Un solo video grande no decide: tiene que cumplirse también sin él. */
function pistasDe(videos: readonly VideoVista[], dimension: DimensionVideo): { bien: Pista[]; mal: Pista[] } {
  const bien: Pista[] = [];
  const mal: Pista[] = [];
  const conDato = videos.filter((v) => valoresDeVideo(v, dimension).length);
  for (const g of gruposDeVideos(conDato).grupos[dimension]) {
    if (NO_APLICA.has(g.nombre.toLowerCase()) || g.videos < MIN_VIDEOS || g.certeza === "poca") continue;
    const suyos = conDato.filter((v) => valoresDeVideo(v, dimension).includes(g.nombre));
    const demas = sumaDe(conDato.filter((v) => !suyos.includes(v)));
    const deLosDemas = uso(demas);
    if (!confiable(demas.r) || deLosDemas === null) continue;
    const propio = uso(sumaDe(suyos));
    const costo = propio === null ? null : propio / deLosDemas;
    const pista: Pista = { dimension, valor: limpio(g.nombre, 160), videos: g.videos, costo };
    if (costo === null) {
      if (g.certeza === "firme") mal.push(pista);
      continue;
    }
    const mayor = suyos.reduce((a, b) => (b.r.compras > a.r.compras ? b : a));
    const sinMayor = uso(sumaDe(suyos.filter((v) => v !== mayor)));
    if (costo <= MEJOR && (propio ?? Infinity) <= 1 && sinMayor !== null && sinMayor <= deLosDemas) bien.push(pista);
    else if (costo >= PEOR) mal.push(pista);
  }
  bien.sort((a, b) => a.costo! - b.costo!);
  mal.sort((a, b) => (b.costo ?? Infinity) - (a.costo ?? Infinity) || b.videos - a.videos);
  return { bien: bien.slice(0, POR_DIMENSION), mal: mal.slice(0, POR_DIMENSION) };
}

const MAX_GUIONES = 30;
const GUIONES_POR_PRODUCTO = 2;
const COMPRAS_DE_GUION = 5;

export function aprenderDeVentas(todos: readonly VideoVista[], generadoEn: string): LoQueVende {
  const videos = todos.filter((v) => v.analisis?.estado === "analizado" && confiable(v.r));
  const funciona: Pista[] = [];
  const noFunciona: Pista[] = [];
  for (const d of DIMENSIONES) {
    const { bien, mal } = pistasDe(videos, d);
    funciona.push(...bien);
    noFunciona.push(...mal);
  }

  const porProducto = new Map<string, { nombre: string; videos: VideoVista[] }>();
  for (const v of videos) {
    const clave = claveDeProducto(v.producto);
    if (!clave) continue;
    const p = porProducto.get(clave) ?? { nombre: limpio(v.producto, 80), videos: [] };
    p.videos.push(v);
    porProducto.set(clave, p);
  }
  const productos: LoQueVende["productos"] = {};
  for (const [clave, p] of porProducto) {
    const angulos = new Map<string, VideoVista[]>();
    for (const v of p.videos) for (const a of valoresDeVideo(v, "Ángulo")) angulos.set(a, [...(angulos.get(a) ?? []), v]);
    productos[clave] = {
      nombre: p.nombre,
      angulos: [...angulos]
        .map(([angulo, suyos]) => ({ angulo: limpio(angulo, 80), videos: suyos.length, suma: sumaDe(suyos) }))
        .sort((a, b) => b.suma.resultado - a.suma.resultado)
        .slice(0, 12)
        .map((a) => ({ angulo: a.angulo, videos: a.videos, vendio: vendio(a.suma) })),
    };
  }

  const guiones: GuionQueVendio[] = [];
  const usados = new Map<string, number>();
  const ganchos = new Set<string>();
  for (const v of [...videos].sort((a, b) => resultado(b.r, b.tope) - resultado(a.r, a.tope))) {
    const a = v.analisis!;
    const gancho = limpio(a.gancho, 300);
    const guion = limpio(a.transcripcion, 1200);
    const clave = claveDeProducto(v.producto);
    if (guion.length < 120 || v.r.compras < COMPRAS_DE_GUION || (cpa(v.r) ?? Infinity) > v.tope) continue;
    if ((usados.get(clave) ?? 0) >= GUIONES_POR_PRODUCTO || ganchos.has(gancho.toLowerCase())) continue;
    usados.set(clave, (usados.get(clave) ?? 0) + 1);
    ganchos.add(gancho.toLowerCase());
    const partes = a.estructura.slice(0, 8).map((p) => `${p.parte}${p.desde === null || p.hasta === null ? "" : ` (${Math.round(p.desde)}-${Math.round(p.hasta)} s)`}: ${limpio(p.resumen, 140)}`).join("; ");
    guiones.push({ id: v.id, producto: limpio(v.producto, 80), angulo: limpio(a.angulo, 80), gancho, guion, partes });
    if (guiones.length >= MAX_GUIONES) break;
  }

  return { generadoEn, videos: videos.length, vendieron: videos.filter((v) => vendio(sumaDe([v]))).length, funciona, noFunciona, productos, guiones };
}

/** Lo guardado puede ser de una versión anterior: lo que no se entienda cuenta como que no hay nada. */
export function leerLoGuardado(v: unknown): LoQueVende | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<LoQueVende>;
  const bien = typeof o.generadoEn === "string" && typeof o.videos === "number" && Array.isArray(o.funciona) && Array.isArray(o.noFunciona) && Array.isArray(o.guiones) && !!o.productos && typeof o.productos === "object";
  return bien ? (o as LoQueVende) : null;
}

/** Palabras que lleva el nombre de muchos productos: por sí solas no dicen que sea el mismo. */
const COMUNES = new Set("CREMA SPRAY SUERO SERUM GEL ACEITE CAPSULAS GOTAS PASTILLAS POLVO KIT PACK COMBO PARA CON SIN LOS LAS DEL MASAJEADOR CORRECTOR SUPLEMENTO SUPLEMENTOS NATURAL ORIGINAL PREMIUM PLUS MINI PRO".split(" "));
const palabrasDe = (t: string) => t.split(/[^\p{L}\p{N}]+/u).map((p) => claveDeProducto(p)).filter((p) => p.length >= 3 && !COMUNES.has(p));

/** ¿El producto de una campaña («ADEUS») es el del pedido («Crema reafirmante Adeus»)? Todas sus palabras propias tienen que estar en el nombre del pedido. */
export function esElMismoProducto(pedido: string, campana: string): boolean {
  if (claveDeProducto(pedido) === claveDeProducto(campana)) return true;
  const suyas = palabrasDe(campana);
  const del = new Set(palabrasDe(pedido));
  return suyas.length > 0 && suyas.every((p) => del.has(p));
}

const GUIONES_EN_PEDIDO = 3;
export interface VentasParaIdeas {
  mejor: string[];
  peor: string[];
  yaVendieron: string[];
  noVendieron: string[];
  guiones: string[];
}

const enTexto = (p: Pista) => `${p.dimension}: ${p.valor} (${p.videos} videos)`;

/** Lo que de todo eso le sirve a las ideas de un producto. `null` si todavía no hay nada que decir. */
export function ventasParaIdeas(v: LoQueVende | null, producto: string): VentasParaIdeas | null {
  if (!v) return null;
  const suyos = Object.values(v.productos).filter((p) => esElMismoProducto(producto, p.nombre));
  const angulos = suyos.flatMap((p) => p.angulos);
  const yaVendieron = [...new Set(angulos.filter((a) => a.vendio).map((a) => a.angulo))].slice(0, 8);
  const noVendieron = [...new Set(angulos.filter((a) => !a.vendio).map((a) => a.angulo))].filter((a) => !yaVendieron.includes(a)).slice(0, 8);
  // Primero los del mismo producto; el resto, los que más dejaron.
  const guiones = [...v.guiones]
    .sort((a, b) => Number(esElMismoProducto(producto, b.producto)) - Number(esElMismoProducto(producto, a.producto)))
    .slice(0, GUIONES_EN_PEDIDO)
    .map((g) => [`Producto: ${g.producto}`, `Ángulo: ${g.angulo}`, g.gancho && `Gancho: ${g.gancho}`, `Lo que dice: ${g.guion}`, g.partes && `Partes: ${g.partes}`].filter(Boolean).join("\n"));
  const r = { mejor: v.funciona.map(enTexto), peor: v.noFunciona.map(enTexto), yaVendieron, noVendieron, guiones };
  return Object.values(r).some((x) => x.length) ? r : null;
}
