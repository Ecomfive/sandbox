// Cruces de Testing Lab (14 oct 2026), sin base ni React para poder probarlos:
// * `yaVisto`: si un candidato (de Scraping o de Selección) ya se testeó (Test productos), ya está en Producto, ya se compró
//   (Compras) o ya lo vendemos en Dropi (Gestión de IDs Dropi; las dos últimas desde el 26 oct 2026, pedido de Hernán: «que no
//   testeemos algo que ya tenemos o que ya compramos»), con el detalle para la nota del descarte. Compara el nombre (como el aviso
//   de duplicado de Producto) y, si hay, la huella de la foto.
// * `parecidos`: lo nuestro que se PARECE sin ser igual (60 % del nombre y 2 palabras en común, o una foto cercana): no descarta,
//   se muestra para revisarlo antes de testear.
// * `repetidos`: qué productos aparecen en más de un proveedor o fuente: se está vendiendo fuerte, es prioridad.

import type { IndiceNucleos } from "./ya-tuvimos";
import { distanciaHuella, palabrasClave, parecidoNombre, UMBRAL_FOTO } from "@/lib/wms/duplicados";
import { palabrasParaVincular } from "./comparar";

/**
 * Para «ya testeado» (que descarta solo): 85 % de las palabras del nombre más corto y al menos 2 en común, o la misma foto.
 * Con 75 % (el aviso de duplicado de Producto) se colaban productos distintos de la misma marca o tipo (medido con HYPER MODA,
 * 14 oct 2026: «Truly Glass Skin» con «Truly Glass Skin After Shave Oil», un espejo con luces LED con otras luces).
 */
export const UMBRAL_YA_VISTO = 0.85;
/**
 * O 75 % con 3 palabras en común o más (15 dic 2026, Hernán: «no deben salir los que ya tenemos»): «NeoCell Collagen Bio-Peptides
 * Protein» comparte 4 de 5 palabras con nuestro «Collageno Bio-Peptides en polvo NEOCELL» y con 85 % no se reconocía. Con 3 palabras
 * no pasa lo de «Truly Glass Skin» (2 palabras de una misma marca).
 */
export const UMBRAL_YA_VISTO_LARGO = 0.75;
/** Si dos nombres son del mismo producto para «ya lo tenemos». */
const mismoPorNombre = (parecido: number, enComun: number) => (parecido >= UMBRAL_YA_VISTO && enComun >= 2) || (parecido >= UMBRAL_YA_VISTO_LARGO && enComun >= 3);
/** Para decir que es el mismo producto en otro proveedor se pide más: 85 % y 2 palabras en común, o la misma foto. */
export const UMBRAL_REPETIDO = 0.85;
/** Para «se parece a algo nuestro» (no descarta: avisa): 60 % del nombre y 2 palabras en común, o una foto algo cercana. */
export const UMBRAL_PARECIDO = 0.6;
const UMBRAL_FOTO_PARECIDA = UMBRAL_FOTO + 4;
/** Palabras que no dicen qué producto es (no alcanzan solas para «se parece»). */
const GENERICAS = new Set(["suplemento", "suplementos", "capsulas", "capsula", "crema", "aceite", "viral", "natural", "naturales", "original", "combo", "unidades", "gramos", "tabletas", "gomitas", "pastillas", "caps", "cap", "cp", "softgel", "softgels", "gummies", "tabs"]);

/** De dónde sale lo nuestro: Test productos, Producto, Compras o Gestión de IDs Dropi. */
export type TipoReferencia = "test" | "producto" | "compra" | "publicacion";

/** Si dos se parecen igual, cuál se nombra: lo comprado y lo publicado dicen más que la ficha de Producto. */
const PREFERENCIA: Record<TipoReferencia, number> = { compra: 0.03, publicacion: 0.02, test: 0.01, producto: 0 };

/** Cómo se dice cada uno en una insignia. */
export const ETIQUETA_REFERENCIA: Record<TipoReferencia, string> = { test: "Ya testeado", producto: "En Producto", compra: "Ya comprado", publicacion: "Lo vendemos en Dropi" };

export interface Referencia {
  tipo: TipoReferencia;
  id: string;
  nombre: string;
  huella: string | null;
  /** Lo que se dice en la nota: «Test #3 · 12 mar 2026 · winner» o el SKU. */
  detalle: string;
}

export interface Coincidencia {
  tipo: TipoReferencia;
  id: string;
  nombre: string;
  detalle: string;
  porFoto: boolean;
  parecido: number;
}

export interface IndiceReferencias {
  refs: (Referencia & { palabras: string[] })[];
  porPalabra: Map<string, number[]>;
  /** Dos palabras seguidas unidas («neura zenx» → «neurazenx»), de 7 letras o más: la marca escrita junta o separada. */
  porUnion: Map<string, number[]>;
  /** El producto (SKU) de cada compra y de cada test, y los productos que ya se trajeron, con o sin stock. Solo desde `cargarReferencias`. */
  skuDe?: (c: { tipo: TipoReferencia; id: string; nombre: string }) => string | null;
  comprados?: Set<string>;
  /** Lo que arma `yaVisto` la primera vez que se compara una foto con este índice. */
  fotos?: IndiceFotos;
  /** Lo que arma `ya-tuvimos.ts` la primera vez que se usa este índice. */
  nucleos?: IndiceNucleos;
}

/** Las referencias con huella de foto: la huella en dos números de 32 bits y sus palabras por sus 4 primeras letras. */
export interface IndiceFotos {
  huellas: { i: number; a: number; b: number }[];
  porInicio: Map<string, { palabra: string; i: number }[]>;
}
const enBits = (h: string) => (h.length === 16 ? { a: parseInt(h.slice(0, 8), 16) | 0, b: parseInt(h.slice(8), 16) | 0 } : null);
function unos(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
function indiceDeFotos(refs: { huella: string | null; palabras: string[] }[]): IndiceFotos {
  const huellas: IndiceFotos["huellas"] = [];
  const porInicio: IndiceFotos["porInicio"] = new Map();
  refs.forEach((r, i) => {
    if (!r.huella) return;
    const bits = enBits(r.huella);
    if (bits) huellas.push({ i, ...bits });
    for (const palabra of r.palabras) if (palabra.length >= 4) (porInicio.get(palabra.slice(0, 4)) ?? porInicio.set(palabra.slice(0, 4), []).get(palabra.slice(0, 4))!).push({ palabra, i });
  });
  return { huellas, porInicio };
}
/**
 * De las que tienen foto, las únicas que pueden ser la misma: la foto casi igual, o una palabra que empieza igual («rodilleras» y «rodillera»).
 * Antes se comparaba el nombre con todas y eran varios segundos con 2.000 productos (30 dic 2026); el resultado es el mismo.
 */
function candidatosDeFoto(palabras: string[], huella: string, fotos: IndiceFotos): number[] {
  const salida: number[] = [];
  const h = enBits(huella);
  if (h) for (const f of fotos.huellas) if (unos(h.a ^ f.a) + unos(h.b ^ f.b) <= UMBRAL_FOTO) salida.push(f.i);
  for (const p of palabras) if (p.length >= 4) for (const x of fotos.porInicio.get(p.slice(0, 4)) ?? []) if (x.palabra.startsWith(p) || p.startsWith(x.palabra)) salida.push(x.i);
  return salida;
}

/** Las uniones de dos palabras seguidas de 7 letras o más («NEURA ZENX» → «neurazenx»). */
const uniones = (palabras: string[]) => palabras.slice(1).map((p, i) => palabras[i] + p).filter((u) => u.length >= 7);

/** Prepara las referencias una vez (sus palabras y un índice por palabra) para cruzar muchos candidatos rápido. */
export function indexar(refs: Referencia[]): IndiceReferencias {
  const conPalabras = refs.map((r) => ({ ...r, palabras: palabrasClave(r.nombre) }));
  const porPalabra = new Map<string, number[]>();
  const porUnion = new Map<string, number[]>();
  conPalabras.forEach((r, i) => {
    for (const p of r.palabras) {
      const lista = porPalabra.get(p) ?? [];
      lista.push(i);
      porPalabra.set(p, lista);
    }
    for (const u of uniones(r.palabras)) porUnion.set(u, [...(porUnion.get(u) ?? []), i]);
  });
  return { refs: conPalabras, porPalabra, porUnion };
}

const comunes = (a: string[], b: string[], parecido: number) => Math.round(parecido * Math.min(a.length, b.length));

/**
 * Si dos nombres son el mismo producto para «ya lo tenemos»: como siempre, o sin las palabras de relleno («pastillas», «suplemento»,
 * «natural»…) cuando a los dos les quedan 2 o más (15 dic 2026: «PASTILLAS SELERB NAD» y nuestro «Suplemento NAD Selerb»). La
 * presentación (cápsulas, gomitas) sí cuenta: unas gomitas de magnesio no son las cápsulas.
 */
const RELLENO = new Set(["suplemento", "suplementos", "pastillas", "natural", "naturales", "original", "viral", "combo"]);
function igualPorNombre(a: string[], b: string[]): { igual: boolean; parecido: number } {
  const parecido = parecidoNombre(a, b);
  if (mismoPorNombre(parecido, comunes(a, b, parecido))) return { igual: true, parecido };
  const af = a.filter((p) => !RELLENO.has(p));
  const bf = b.filter((p) => !RELLENO.has(p));
  if (af.length < 2 || bf.length < 2 || (af.length === a.length && bf.length === b.length)) return { igual: false, parecido };
  const p2 = parecidoNombre(af, bf);
  return mismoPorNombre(p2, comunes(af, bf, p2)) ? { igual: true, parecido: p2 } : { igual: false, parecido };
}

/**
 * Lo nuestro que comparte con el nombre alguna **palabra distintiva** (6 letras o más, no genérica) aunque el resto no se parezca
 * (3 nov 2026, competidores vigilados: «Spray Veneno Abeja Verrugas» de Oferfly y nuestro «Spray Bee Venom para Eliminar Verrugas»).
 * Más suelto que `parecidos`: es una pista («puede ser»), no un vínculo. Gana la que comparte más palabras; a igual número, lo comprado
 * y lo publicado antes que la ficha de Producto.
 */
export function palabraDistintiva(nombre: string, indice: IndiceReferencias): (Coincidencia & { palabras: string[] }) | null {
  const distintivas = palabrasClave(nombre).filter((p) => p.length >= 6 && !GENERICAS.has(p));
  const enComun = new Map<number, string[]>();
  for (const p of distintivas) for (const i of indice.porPalabra.get(p) ?? []) enComun.set(i, [...(enComun.get(i) ?? []), p]);
  let mejor: { i: number; palabras: string[]; puntos: number } | null = null;
  for (const [i, palabras] of enComun) {
    const puntos = palabras.length + PREFERENCIA[indice.refs[i].tipo];
    if (!mejor || puntos > mejor.puntos) mejor = { i, palabras, puntos };
  }
  if (!mejor) return null;
  const r = indice.refs[mejor.i];
  return { tipo: r.tipo, id: r.id, nombre: r.nombre, detalle: r.detalle, porFoto: false, parecido: parecidoNombre(palabrasClave(nombre), r.palabras), palabras: mejor.palabras };
}

/** La referencia más parecida (un test se prefiere a un producto si se parecen igual), o `null`. */
export function yaVisto(nombre: string, huella: string | null, indice: IndiceReferencias): Coincidencia | null {
  const palabras = palabrasClave(nombre);
  const candidatos = new Set<number>();
  for (const p of palabras) for (const i of indice.porPalabra.get(p) ?? []) candidatos.add(i);
  // Por la foto se revisan todas las que tienen huella (no comparten palabras necesariamente).
  if (huella) for (const i of candidatosDeFoto(palabras, huella, (indice.fotos ??= indiceDeFotos(indice.refs)))) candidatos.add(i);
  let mejor: (Coincidencia & { puntos: number }) | null = null;
  for (const i of candidatos) {
    const r = indice.refs[i];
    const { igual: porNombre, parecido } = igualPorNombre(palabras, r.palabras);
    // La foto sola no basta: muchas fotos de Dropi se parecen (fondo blanco, plantilla del proveedor) y daban un tónico
    // facial igual a un suplemento. Cuenta si además comparten alguna palabra del nombre.
    const porFoto = !!huella && !!r.huella && parecido > 0 && distanciaHuella(huella, r.huella) <= UMBRAL_FOTO;
    if (!porNombre && !porFoto) continue;
    const puntos = (porFoto ? 2 : 0) + parecido + PREFERENCIA[r.tipo];
    if (!mejor || puntos > mejor.puntos) mejor = { tipo: r.tipo, id: r.id, nombre: r.nombre, detalle: r.detalle, porFoto, parecido, puntos };
  }
  if (!mejor) return porMarcaUnida(palabras, indice);
  const { puntos: _p, ...coincidencia } = mejor;
  void _p;
  return coincidencia;
}

/** Junta dos palabras seguidas cuando la unión es una palabra del otro nombre («neura», «zenx» → «neurazenx»). */
function juntar(palabras: string[], otras: Set<string>): string[] {
  const salida: string[] = [];
  for (let i = 0; i < palabras.length; i++) {
    const u = palabras[i] + (palabras[i + 1] ?? "");
    if (i + 1 < palabras.length && u.length >= 7 && otras.has(u)) {
      salida.push(u);
      i++;
    } else salida.push(palabras[i]);
  }
  return salida;
}

/**
 * La marca escrita junta en un nombre y separada en el otro (15 dic 2026): Tu Winner trae «NEURA ZENX» y nosotros tenemos «NeuraZenx Nerve
 * Support». Se juntan y se vuelve a comparar como siempre; un nombre que es solo la marca («NEURA ZENX», «MAX CALM») basta. Una marca con
 * otro producto («Micro Ingredients Nattokinase» y nuestro colágeno MicroIngredients) no cuenta. Se prefiere lo comprado y lo publicado.
 */
function porMarcaUnida(palabras: string[], indice: IndiceReferencias): Coincidencia | null {
  const hallados = new Set<number>();
  for (const u of uniones(palabras)) if (!GENERICAS.has(u)) for (const i of indice.porPalabra.get(u) ?? []) hallados.add(i);
  for (const p of palabras) if (p.length >= 7 && !GENERICAS.has(p)) for (const i of indice.porUnion.get(p) ?? []) hallados.add(i);
  let mejor: (Coincidencia & { puntos: number }) | null = null;
  for (const i of hallados) {
    const r = indice.refs[i];
    const a = juntar(palabras, new Set(r.palabras));
    const b = juntar(r.palabras, new Set(palabras));
    const parecido = parecidoNombre(a, b);
    // Solo la marca, sin contar «cápsulas», «pastillas» y parecidas («NEURA ZENX 120 CAPSULAS»).
    const marcaSola = a.filter((p) => !GENERICAS.has(p));
    if (!(marcaSola.length === 1 && b.includes(marcaSola[0])) && !mismoPorNombre(parecido, comunes(a, b, parecido))) continue;
    const puntos = parecido + PREFERENCIA[r.tipo];
    if (!mejor || puntos > mejor.puntos) mejor = { tipo: r.tipo, id: r.id, nombre: r.nombre, detalle: r.detalle, porFoto: false, parecido, puntos };
  }
  if (!mejor) return null;
  const { puntos: _p, ...c } = mejor;
  void _p;
  return c;
}

/** La nota de un descarte por haberse visto antes. */
export function motivoYaVisto(c: Coincidencia): string {
  const como = c.porFoto ? "misma foto" : `${Math.round(c.parecido * 100)} % del nombre`;
  if (c.tipo === "test") return `Ya testeado: «${c.nombre}» en Test productos (${c.detalle}; ${como}).`;
  if (c.tipo === "compra") return `Ya se compró: «${c.nombre}» (${c.detalle}; ${como}).`;
  if (c.tipo === "publicacion") return `Ya lo vendemos en Dropi: «${c.nombre}» (${c.detalle}; ${como}).`;
  return `Ya está en Producto: «${c.nombre}» (${c.detalle}; ${como}).`;
}

/**
 * Lo nuestro que se PARECE sin llegar a ser igual (lo igual lo da `yaVisto`): 60 % del nombre y 2 palabras en común, o una
 * foto algo cercana con alguna palabra en común. Uno por nombre (el de más peso), los más parecidos primero, hasta `max`.
 */
export function parecidos(nombre: string, huella: string | null, indice: IndiceReferencias, max = 3): Coincidencia[] {
  const palabras = palabrasClave(nombre);
  const candidatos = new Set<number>();
  for (const p of palabras) for (const i of indice.porPalabra.get(p) ?? []) candidatos.add(i);
  const salida = new Map<string, Coincidencia & { puntos: number }>();
  for (const i of candidatos) {
    const r = indice.refs[i];
    const parecido = parecidoNombre(palabras, r.palabras);
    const enComun = comunes(palabras, r.palabras, parecido);
    const distancia = huella && r.huella ? distanciaHuella(huella, r.huella) : 64;
    const igual = igualPorNombre(palabras, r.palabras).igual || (parecido > 0 && distancia <= UMBRAL_FOTO);
    if (igual) continue;
    // Además, alguna palabra en común de 5 letras o más: «Pro Max» o «Viral» solas juntaban un dron con un suplemento.
    const fuerte = palabras.some((x) => x.length >= 5 && !GENERICAS.has(x) && r.palabras.some((y) => x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)))));
    const porNombre = parecido >= UMBRAL_PARECIDO && enComun >= 2 && fuerte;
    const porFoto = parecido > 0 && distancia <= UMBRAL_FOTO_PARECIDA;
    if (!porNombre && !porFoto) continue;
    const puntos = (porFoto ? 1 : 0) + parecido + PREFERENCIA[r.tipo];
    const clave = r.nombre.trim().toLowerCase();
    const previo = salida.get(clave);
    if (!previo || puntos > previo.puntos) salida.set(clave, { tipo: r.tipo, id: r.id, nombre: r.nombre, detalle: r.detalle, porFoto, parecido, puntos });
  }
  return [...salida.values()]
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, max)
    .map(({ puntos: _p, ...c }) => (void _p, c));
}

export interface ItemRepetible {
  id: string;
  /** El proveedor o la fuente de donde salió: dos ítems del mismo grupo no cuentan como repetición. */
  grupo: string;
  nombre: string;
  huella: string | null;
}

/** Para cada ítem, los otros grupos (proveedores o fuentes) donde aparece el mismo producto. Solo trae los repetidos. */
export function repetidos(items: ItemRepetible[], ignorar = ""): Map<string, Set<string>> {
  const palabras = items.map((it) => palabrasParaVincular(it.nombre, ignorar));
  const porPalabra = new Map<string, number[]>();
  palabras.forEach((ps, i) => ps.forEach((p) => porPalabra.set(p, [...(porPalabra.get(p) ?? []), i])));
  const fotos = indiceDeFotos(items.map((it, i) => ({ huella: it.huella, palabras: palabras[i] })));
  const salida = new Map<string, Set<string>>();
  const marcar = (i: number, j: number) => {
    const a = salida.get(items[i].id) ?? new Set<string>();
    a.add(items[j].grupo);
    salida.set(items[i].id, a);
  };
  items.forEach((it, i) => {
    const vistos = new Set<number>();
    for (const p of palabras[i]) for (const j of porPalabra.get(p) ?? []) vistos.add(j);
    if (it.huella) for (const j of candidatosDeFoto(palabras[i], it.huella, fotos)) vistos.add(j);
    for (const j of vistos) {
      if (j === i || items[j].grupo === it.grupo) continue;
      const parecido = parecidoNombre(palabras[i], palabras[j]);
      const porNombre = parecido >= UMBRAL_REPETIDO && comunes(palabras[i], palabras[j], parecido) >= 2;
      const porFoto = !!it.huella && !!items[j].huella && parecido > 0 && distanciaHuella(it.huella, items[j].huella!) <= UMBRAL_FOTO;
      if (porNombre || porFoto) marcar(i, j);
    }
  });
  return salida;
}

/**
 * Todas las referencias que son el mismo producto (no solo la mejor), de la más parecida a la menos: con las mismas reglas
 * que `yaVisto` (85 % del nombre y 2 palabras en común, o la misma foto con alguna palabra en común). La usa la competencia de
 * un producto de Producto o de una compra.
 */
export function todasLasCoincidencias(nombre: string, huella: string | null, indice: IndiceReferencias): Coincidencia[] {
  const palabras = palabrasClave(nombre);
  const candidatos = new Set<number>();
  for (const p of palabras) for (const i of indice.porPalabra.get(p) ?? []) candidatos.add(i);
  const salida: (Coincidencia & { puntos: number })[] = [];
  for (const i of candidatos) {
    const r = indice.refs[i];
    const { igual: porNombre, parecido } = igualPorNombre(palabras, r.palabras);
    const porFoto = !!huella && !!r.huella && parecido > 0 && distanciaHuella(huella, r.huella) <= UMBRAL_FOTO;
    if (porNombre || porFoto) salida.push({ tipo: r.tipo, id: r.id, nombre: r.nombre, detalle: r.detalle, porFoto, parecido, puntos: (porFoto ? 2 : 0) + parecido });
  }
  return salida.sort((a, b) => b.puntos - a.puntos).map(({ puntos: _p, ...c }) => (void _p, c));
}
