// Lo que ya funciona en ventas, para Test (23 dic 2026, pedido de Jhokser): el análisis de campañas de Anuncios Meta (qué ángulos, ganchos y formatos de video venden, y qué productos y tipos de
// producto se están vendiendo hoy) se comparte con Testing Lab: Selección de productos (qué traer), los videos y la landing de cada test (con qué ángulo probar). Lógica pura, con prueba; la
// lectura del análisis guardado vive en `senales-ventas-datos.ts`.

import type { AnalisisGuardado } from "@/lib/meta-ads/analisis-tipos";
import type { FilaVentas, Hallazgo, Rankings } from "@/lib/meta-ads/historico";
import { familiaDeProducto, type FamiliaProducto } from "@/lib/publicaciones/ia/fotos-base";

/** Con cuántos meses de historial, campañas y videos se hizo el análisis, en una línea. */
export function textoDelPeriodo(p: PeriodoDelAnalisis): string {
  const partes: string[] = [];
  if (p.desde && p.hasta) {
    const dias = (Date.parse(`${p.hasta}T00:00:00Z`) - Date.parse(`${p.desde}T00:00:00Z`)) / 86_400_000;
    if (Number.isFinite(dias) && dias >= 0) {
      const meses = Math.max(1, Math.round(dias / 30.4));
      partes.push(`${meses} ${meses === 1 ? "mes" : "meses"} de historial`);
    }
  }
  const n = (x: number) => x.toLocaleString("es-PA");
  partes.push(`${n(p.campanas)} campañas`, `${n(p.videos)} videos`);
  return partes.join(" · ");
}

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

/** Un ángulo, gancho o formato de video que funcionó (o no) en un tipo de producto, según los cruces del análisis de campañas. */
export interface CaraDeTipo {
  nombre: string;
  /** Lo que dice el análisis: «funciona 45 %» o «ninguno funcionó». */
  nota: string;
  certeza: "firme" | "probable" | "poca";
}

export interface EvitarDeTipo {
  dimension: string;
  nombre: string;
  nota: string;
}

/** Lo creativo que funciona en cada tipo de producto (suplementos, belleza, otros) y lo que nunca funcionó en él. */
export interface SenalesDeTipo {
  tipo: FamiliaProducto;
  angulos: CaraDeTipo[];
  ganchos: CaraDeTipo[];
  formatos: CaraDeTipo[];
  evitar: EvitarDeTipo[];
}

/** Un grupo de tests ya terminados (por tipo de producto, categoría o ángulo de venta) y cuántos ganaron. */
export interface GrupoTests {
  nombre: string;
  tests: number;
  winners: number;
  /** Winners entre tests terminados (0 a 1). */
  tasa: number;
}

/** Lo que dicen los tests ya terminados (winners y fallidos): qué tipos de producto, categorías y ángulos de venta han funcionado y cuáles no. */
export interface HistorialTests {
  /** Tests terminados (winner o fallido). */
  total: number;
  winners: number;
  /** Tasa general de winner (0 a 1). */
  tasa: number;
  tipos: GrupoTests[];
  categorias: { mejores: GrupoTests[]; peores: GrupoTests[]; /** Todas las que tienen al menos MIN_TESTS_GRUPO.categoria tests terminados. */ todas: GrupoTests[] };
  angulos: { mejores: GrupoTests[]; peores: GrupoTests[] };
  /** Lo mismo, dentro de cada tipo de producto (las categorías y ángulos de venta que más ganan en él, con al menos MIN_TESTS_DE_TIPO tests). */
  porTipo: TestsDeTipo[];
}

export interface TestsDeTipo {
  tipo: FamiliaProducto;
  etiqueta: string;
  tests: number;
  winners: number;
  tasa: number;
  categorias: GrupoTests[];
  angulos: GrupoTests[];
}

/** Cómo les va a los productos de un tipo en las campañas: cuántos son, cuánto venden, cómo entregan y los que más venden. */
export interface ResumenDeTipo {
  productos: number;
  compras: number;
  /** Tasa de entrega promedio (0 a 1), ponderada por compras, con los productos que tienen tasa; null si ninguno. */
  tasaEntrega: number | null;
  /** Los 3 que más venden. */
  top: ProductoVendido[];
}

/** Los productos de un tipo, separados: los que hoy tienen campaña en marcha y todos los del historial (con los apagados). */
export interface ResumenesDeTipo {
  tipo: FamiliaProducto;
  hoy: ResumenDeTipo | null;
  historial: ResumenDeTipo | null;
}

/** Qué periodo cubre el análisis de campañas: todo el historial leído de las cuentas publicitarias. */
export interface PeriodoDelAnalisis {
  desde: string | null;
  hasta: string | null;
  campanas: number;
  videos: number;
  compras: number;
}

export interface SenalesDeVentas {
  /** De cuándo es el análisis de campañas; null si todavía no hay uno (solo se muestra el historial de tests). */
  generadoEn: string | null;
  /** Lo que cubre el análisis (por ejemplo, 14 meses y 5 cuentas); null sin análisis. */
  periodo: PeriodoDelAnalisis | null;
  tests?: HistorialTests | null;
  angulos: SenalVenta[];
  ganchos: SenalVenta[];
  formatos: SenalVenta[];
  /** Los que se venden hoy: con campaña en marcha. */
  productos: ProductoVendido[];
  /** Los que vendieron bien en el historial y hoy no tienen campaña en marcha: candidatos a volver. */
  productosApagados: ProductoVendido[];
  /** La parte de las compras de cada tipo de producto en TODO el historial (con o sin campaña hoy). */
  tiposHistorial: TipoVendido[];
  /** Lo mismo, solo con lo que se vende hoy. */
  tipos: TipoVendido[];
  /** Cómo les va a los productos de cada tipo, hoy y en todo el historial (con los apagados). */
  resumenPorTipo: ResumenesDeTipo[];
  /** Ángulos, ganchos y formatos que funcionan en cada tipo de producto. */
  porTipo: SenalesDeTipo[];
}

/**
 * Las señales sin dinero (CPA y tope), para quien no tiene Anuncios Meta. Se llama en el servidor ANTES de pasarlas a la pantalla: esconderlas solo al dibujar las deja en la página
 * que recibe el navegador (28 dic 2026, revisión de seguridad).
 */
export function senalesParaPantalla(s: SenalesDeVentas | null, verDinero: boolean): SenalesDeVentas | null {
  if (!s || verDinero) return s;
  const senal = (x: SenalVenta): SenalVenta => ({ ...x, cpa: null });
  const producto = (p: ProductoVendido): ProductoVendido => ({ ...p, cpa: null, tope: 0, dentroDelTope: false });
  const resumen = (r: ResumenDeTipo | null) => (r ? { ...r, top: r.top.map(producto) } : null);
  return {
    ...s,
    angulos: s.angulos.map(senal),
    ganchos: s.ganchos.map(senal),
    formatos: s.formatos.map(senal),
    productos: s.productos.map(producto),
    productosApagados: s.productosApagados.map(producto),
    resumenPorTipo: s.resumenPorTipo.map((r) => ({ ...r, hoy: resumen(r.hoy), historial: resumen(r.historial) })),
  };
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

  const todos: ProductoVendido[] = (g.analisis.entrega ?? [])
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
    .sort((a, b) => (b.entregadas ?? b.compras) - (a.entregadas ?? a.compras));
  // Lo que se vende hoy: con campaña en marcha (de más a menos compras entregadas). Lo demás, de todo el historial, queda aparte.
  const productos = todos.filter((p) => p.enMarcha);
  const productosApagados = todos.filter((p) => !p.enMarcha);

  /** Reparte las compras de una lista de productos entre los tipos de producto. */
  const repartirTipos = (lista: readonly ProductoVendido[]): TipoVendido[] => {
    const total = lista.reduce((s, p) => s + p.compras, 0);
    const porTipo = new Map<FamiliaProducto, { compras: number; productos: number }>();
    for (const p of lista) {
      const t = porTipo.get(p.tipo) ?? { compras: 0, productos: 0 };
      t.compras += p.compras;
      t.productos += 1;
      porTipo.set(p.tipo, t);
    }
    return [...porTipo.entries()]
      .map(([tipo, t]) => ({ tipo, etiqueta: ETIQUETA_TIPO[tipo], compras: t.compras, parte: total > 0 ? t.compras / total : 0, productos: t.productos }))
      .sort((a, b) => b.compras - a.compras);
  };
  const tipos = repartirTipos(productos);
  const resumen = g.analisis.resumen;
  const resumirTipo = (lista: readonly ProductoVendido[]): ResumenDeTipo | null => {
    if (!lista.length) return null;
    const conTasa = lista.filter((p) => p.tasa !== null);
    const comprasConTasa = conTasa.reduce((s, p) => s + p.compras, 0);
    return {
      productos: lista.length,
      compras: lista.reduce((s, p) => s + p.compras, 0),
      tasaEntrega: comprasConTasa > 0 ? conTasa.reduce((s, p) => s + (p.tasa ?? 0) * p.compras, 0) / comprasConTasa : null,
      top: lista.slice(0, 3),
    };
  };
  const resumenPorTipo: ResumenesDeTipo[] = (["suplemento", "belleza", "general"] as FamiliaProducto[])
    .map((tipo) => ({ tipo, hoy: resumirTipo(productos.filter((p) => p.tipo === tipo)), historial: resumirTipo(todos.filter((p) => p.tipo === tipo)) }))
    .filter((x) => x.hoy || x.historial);

  return {
    generadoEn: g.generadoEn,
    periodo: resumen ? { desde: resumen.desde, hasta: resumen.hasta, campanas: resumen.campanas, videos: resumen.videos, compras: resumen.compras } : null,
    tests: null,
    angulos: mejores(r?.angulos, max),
    ganchos: mejores(r?.ganchos, max),
    formatos: mejores(r?.formatos, max),
    productos: productos.slice(0, 10),
    productosApagados: productosApagados.slice(0, 8),
    tiposHistorial: repartirTipos(todos),
    tipos,
    resumenPorTipo,
    porTipo: senalesPorTipo(g.analisis.hallazgos ?? [], r?.porTipo),
  };
}

const ID_DE_TIPO = /^(angulo|gancho|formato)@(suplemento|belleza|general):(.+):(si|no)$/;
const NOMBRE_DIMENSION: Record<string, string> = { angulo: "Ángulo", gancho: "Gancho", formato: "Formato" };
const PESO_CERTEZA: Record<CaraDeTipo["certeza"], number> = { firme: 0, probable: 1, poca: 2 };
/** Cuántas caras (ángulos, ganchos, formatos) se muestran de cada tipo de producto. */
const MAX_CARAS_TIPO = 5;

/**
 * Lo creativo que funciona en cada tipo de producto: sale de los hallazgos del análisis que cruzan el ángulo, el gancho y el formato con el tipo (llave `angulo@suplemento:<clave>:si`),
 * que solo existen cuando hay al menos seis videos de ese cruce; con menos datos, el tipo queda sin señal propia. Lo firme va primero.
 */
export function senalesPorTipo(hallazgos: readonly Pick<Hallazgo, "id" | "titulo" | "certeza" | "gasto">[], rankingsPorTipo?: Rankings["porTipo"]): SenalesDeTipo[] {
  const mapa = new Map<FamiliaProducto, { angulos: (CaraDeTipo & { gasto: number })[]; ganchos: (CaraDeTipo & { gasto: number })[]; formatos: (CaraDeTipo & { gasto: number })[]; evitar: (EvitarDeTipo & { gasto: number; certeza: CaraDeTipo["certeza"] })[] }>();
  for (const h of hallazgos) {
    const m = ID_DE_TIPO.exec(h.id);
    if (!m) continue;
    const [, dimension, tipo, clave, sentido] = m;
    const entrada = mapa.get(tipo as FamiliaProducto) ?? { angulos: [], ganchos: [], formatos: [], evitar: [] };
    const nota = h.titulo.includes(": ") ? h.titulo.slice(h.titulo.lastIndexOf(": ") + 2) : h.titulo;
    if (sentido === "si") {
      const cara = { nombre: clave, nota, certeza: h.certeza, gasto: h.gasto };
      (dimension === "angulo" ? entrada.angulos : dimension === "gancho" ? entrada.ganchos : entrada.formatos).push(cara);
    } else {
      entrada.evitar.push({ dimension: NOMBRE_DIMENSION[dimension], nombre: clave, nota, gasto: h.gasto, certeza: h.certeza });
    }
    mapa.set(tipo as FamiliaProducto, entrada);
  }
  const orden = (a: { certeza: CaraDeTipo["certeza"]; gasto: number }, b: { certeza: CaraDeTipo["certeza"]; gasto: number }) => PESO_CERTEZA[a.certeza] - PESO_CERTEZA[b.certeza] || b.gasto - a.gasto;
  const limpia = (l: (CaraDeTipo & { gasto: number })[]): CaraDeTipo[] => l.sort(orden).slice(0, MAX_CARAS_TIPO).map(({ nombre, nota, certeza }) => ({ nombre, nota, certeza }));
  // Los rankings por tipo (los videos de ese tipo, de más a menos compras entregadas) mandan cuando existen; los hallazgos de «funciona» quedan como respaldo y los de «ninguno funcionó» siempre se suman.
  const deRanking = (lista: readonly FilaVentas[] | undefined): CaraDeTipo[] =>
    mejores(lista, MAX_CARAS_TIPO).map((s) => ({ nombre: s.deQue ? `${s.nombre} (${deQueCorto(s.deQue)})` : s.nombre, nota: `${s.compras} compras`, certeza: "probable" as const }));
  const tipos = new Set<FamiliaProducto>([...mapa.keys(), ...(Object.keys(rankingsPorTipo ?? {}) as FamiliaProducto[])]);
  return [...tipos]
    .map((tipo) => {
      const e = mapa.get(tipo) ?? { angulos: [], ganchos: [], formatos: [], evitar: [] };
      const r = rankingsPorTipo?.[tipo];
      const o = (propio: CaraDeTipo[], respaldo: (CaraDeTipo & { gasto: number })[]) => (propio.length ? propio : limpia(respaldo));
      return {
        tipo,
        angulos: o(deRanking(r?.angulos), e.angulos),
        ganchos: o(deRanking(r?.ganchos), e.ganchos),
        formatos: o(deRanking(r?.formatos), e.formatos),
        evitar: e.evitar.sort(orden).slice(0, MAX_CARAS_TIPO).map(({ dimension, nombre, nota }) => ({ dimension, nombre, nota })),
      };
    })
    .filter((t) => t.angulos.length + t.ganchos.length + t.formatos.length + t.evitar.length > 0);
}

/** Con menos tests terminados que esto, una categoría o un ángulo de venta no se compara: sería casualidad. */
export const MIN_TESTS_GRUPO = { categoria: 5, angulo: 4 } as const;
/** Dentro de un tipo de producto hay menos tests: con 3 ya se muestra una categoría o un ángulo de venta, siempre con su cuenta a la vista. */
export const MIN_TESTS_DE_TIPO = 3;
const ESTADOS_WINNER = new Set(["winner", "enviado_a_compras"]);
const CLAVE = (t: string | null | undefined) => sinTildes(String(t ?? "")).replace(/\s+/g, " ").trim();

/**
 * El historial de los tests terminados (winners y fallidos) para complementar lo que vende en campañas: sirve para buscar productos nuevos (qué tipos y categorías suelen ganar) y para
 * decidir con qué probar (qué ángulos de venta han ganado). Lógica pura, con prueba.
 */
export function historialDeTests(tests: readonly { nombre: string; categoria: string | null; angulo_venta: string | null; estado: string }[]): HistorialTests | null {
  const hechos = tests.filter((t) => ESTADOS_WINNER.has(t.estado) || t.estado === "fallido");
  if (!hechos.length) return null;
  const gano = (t: { estado: string }) => ESTADOS_WINNER.has(t.estado);
  const winners = hechos.filter(gano).length;

  const agrupar = (clave: (t: (typeof hechos)[number]) => { llave: string; nombre: string } | null, lista: readonly (typeof hechos)[number][] = hechos): GrupoTests[] => {
    const m = new Map<string, GrupoTests>();
    for (const t of lista) {
      const k = clave(t);
      if (!k || !k.llave) continue;
      const g = m.get(k.llave) ?? { nombre: k.nombre, tests: 0, winners: 0, tasa: 0 };
      g.tests++;
      if (gano(t)) g.winners++;
      m.set(k.llave, g);
    }
    return [...m.values()].map((g) => ({ ...g, tasa: g.winners / g.tests }));
  };
  const mejoresYPeores = (grupos: GrupoTests[], minimo: number) => {
    const base = winners / hechos.length;
    const validos = grupos.filter((g) => g.tests >= minimo);
    const orden = (a: GrupoTests, b: GrupoTests) => b.tasa - a.tasa || b.tests - a.tests;
    return {
      mejores: validos.filter((g) => g.tasa > base).sort(orden).slice(0, 5),
      peores: validos.filter((g) => g.tasa < base).sort((a, b) => a.tasa - b.tasa || b.tests - a.tests).slice(0, 5),
    };
  };
  const tipos = agrupar((t) => {
    const tipo = tipoDeProducto(t.nombre);
    return { llave: tipo, nombre: ETIQUETA_TIPO[tipo] };
  }).sort((a, b) => b.tests - a.tests);
  const categorias = agrupar((t) => (t.categoria?.trim() ? { llave: CLAVE(t.categoria), nombre: t.categoria.trim() } : null));
  const angulos = agrupar((t) => (t.angulo_venta?.trim() ? { llave: CLAVE(t.angulo_venta), nombre: t.angulo_venta.trim() } : null));
  return {
    total: hechos.length,
    winners,
    tasa: winners / hechos.length,
    tipos,
    categorias: { ...mejoresYPeores(categorias, MIN_TESTS_GRUPO.categoria), todas: categorias.filter((g) => g.tests >= MIN_TESTS_GRUPO.categoria).sort((a, b) => b.tests - a.tests) },
    angulos: mejoresYPeores(angulos, MIN_TESTS_GRUPO.angulo),
    porTipo: (["suplemento", "belleza", "general"] as FamiliaProducto[])
      .map((tipo) => {
        const suyos = hechos.filter((t) => tipoDeProducto(t.nombre) === tipo);
        const ganadores = suyos.filter(gano).length;
        const tasaTipo = suyos.length ? ganadores / suyos.length : 0;
        const mejoresDe = (grupos: GrupoTests[]) =>
          grupos
            .filter((g) => g.tests >= MIN_TESTS_DE_TIPO && g.tasa > tasaTipo)
            .sort((a, b) => b.tasa - a.tasa || b.tests - a.tests)
            .slice(0, 4);
        return {
          tipo,
          etiqueta: ETIQUETA_TIPO[tipo],
          tests: suyos.length,
          winners: ganadores,
          tasa: tasaTipo,
          categorias: mejoresDe(agrupar((t) => (t.categoria?.trim() ? { llave: CLAVE(t.categoria), nombre: t.categoria.trim() } : null), suyos)),
          angulos: mejoresDe(agrupar((t) => (t.angulo_venta?.trim() ? { llave: CLAVE(t.angulo_venta), nombre: t.angulo_venta.trim() } : null), suyos)),
        };
      })
      .filter((t) => t.tests > 0),
  };
}

export interface CaraSugerida {
  nombre: string;
  nota: string;
}

/** Con qué probar un producto, según su tipo, lo que han dado los tests de su tipo y lo que ya vende en campañas. */
export interface SugerenciaProducto {
  tipo: FamiliaProducto;
  etiqueta: string;
  /** Cómo les ha ido a los tests de su tipo. */
  tests: GrupoTests | null;
  /** Cómo les ha ido a los tests de su categoría (con al menos MIN_TESTS_GRUPO.categoria tests terminados). */
  categoria: GrupoTests | null;
  /** Los ángulos de venta que más han ganado en tests de su tipo. */
  angulosDeTests: GrupoTests[];
  angulos: CaraSugerida[];
  ganchos: CaraSugerida[];
  formatos: CaraSugerida[];
  evitar: EvitarDeTipo[];
  /** true si los ángulos, ganchos y formatos salen de su tipo; false si todavía no hay datos de su tipo y son los generales de campañas. */
  deSuTipo: boolean;
  /** Cómo les va hoy a los productos de su tipo con campaña en marcha. Null si hoy no hay ninguno. */
  hoy: ResumenDeTipo | null;
  /** Cómo les ha ido a los productos de su tipo en todo el historial de campañas, con los apagados. */
  historial: ResumenDeTipo | null;
}

const aCaraGeneral = (s: SenalVenta): CaraSugerida => ({ nombre: nombreDeAngulo(s), nota: `${s.compras} compras` });

/**
 * La sugerencia para un producto que se va a testear (23 dic 2026, pedido de Jhokser): con su nombre se deduce su tipo; de ahí salen cómo les ha ido a los tests de su tipo y de su categoría,
 * qué ángulos de venta han ganado en ellos y qué ángulos, ganchos y formatos funcionan en campañas para su tipo (o, si no hay datos de su tipo, los generales). Null si no hay nada que decir.
 */
export function sugerirParaProducto(producto: { nombre: string; categoria?: string | null }, s: SenalesDeVentas | null): SugerenciaProducto | null {
  if (!s || !producto.nombre.trim()) return null;
  const tipo = tipoDeProducto(producto.nombre);
  const deTests = s.tests?.porTipo.find((t) => t.tipo === tipo) ?? null;
  const tests: GrupoTests | null = deTests ? { nombre: ETIQUETA_TIPO[tipo], tests: deTests.tests, winners: deTests.winners, tasa: deTests.tasa } : null;
  const clave = CLAVE(producto.categoria);
  const categoria = clave ? (s.tests?.categorias.todas.find((g) => CLAVE(g.nombre) === clave) ?? null) : null;
  const propio = s.porTipo.find((t) => t.tipo === tipo);
  const hayPropio = !!propio && propio.angulos.length + propio.ganchos.length + propio.formatos.length > 0;
  const deSuTipo = hayPropio;
  const resumen = s.resumenPorTipo.find((r) => r.tipo === tipo);
  const sugerencia: SugerenciaProducto = {
    tipo,
    etiqueta: ETIQUETA_TIPO[tipo],
    tests,
    categoria,
    angulosDeTests: deTests?.angulos ?? [],
    angulos: hayPropio ? propio!.angulos.map(({ nombre, nota }) => ({ nombre, nota })) : s.angulos.map(aCaraGeneral),
    ganchos: hayPropio ? propio!.ganchos.map(({ nombre, nota }) => ({ nombre, nota })) : s.ganchos.map(aCaraGeneral),
    formatos: hayPropio ? propio!.formatos.map(({ nombre, nota }) => ({ nombre, nota })) : s.formatos.map(aCaraGeneral),
    evitar: propio?.evitar ?? [],
    deSuTipo,
    hoy: resumen?.hoy ?? null,
    historial: resumen?.historial ?? null,
  };
  const algo = tests || categoria || sugerencia.angulosDeTests.length || sugerencia.angulos.length || sugerencia.ganchos.length || sugerencia.formatos.length || sugerencia.hoy || sugerencia.historial;
  return algo ? sugerencia : null;
}

/** Los ganchos de video que venden en el tipo de un producto (para elegir los videos del banco), y los que casi no venden. */
export interface RecomendacionDeGanchos {
  tipo: FamiliaProducto;
  etiqueta: string;
  /** true = de su tipo de producto; false = todavía no hay datos de su tipo y son los generales. */
  deSuTipo: boolean;
  venden: CaraSugerida[];
  /** Ganchos que nunca funcionaron en su tipo de producto. */
  evitar: string[];
}

export function recomendarGanchos(producto: { nombre: string; categoria?: string | null }, s: SenalesDeVentas | null): RecomendacionDeGanchos | null {
  const r = sugerirParaProducto(producto, s);
  if (!r) return null;
  const evitar = r.evitar.filter((e) => e.dimension === "Gancho").map((e) => e.nombre);
  if (!r.ganchos.length && !evitar.length) return null;
  return { tipo: r.tipo, etiqueta: r.etiqueta, deSuTipo: r.deSuTipo, venden: r.ganchos, evitar };
}

export interface TipoParaBuscar {
  tipo: FamiliaProducto;
  etiqueta: string;
  /** Tests terminados de ese tipo y cuántos ganaron; 0 si todavía no se testeó ninguno. */
  tests: number;
  winners: number;
  tasaTests: number | null;
  /** La parte de las compras de todo el historial de campañas que es de este tipo (0 a 1); null sin análisis de campañas. */
  parteCompras: number | null;
  productosVendiendo: number;
}

/** Qué conviene buscar para traer productos nuevos: los tipos de producto con mejor historial y lo que se vende hoy, y las categorías que más ganan y que más fallan. */
export interface QueBuscar {
  tipos: TipoParaBuscar[];
  categorias: GrupoTests[];
  evitar: GrupoTests[];
}

/** Con menos tests que esto, la tasa de un tipo de producto no se usa para ordenar: se ordena por lo que vende en campañas. */
const MIN_TESTS_PARA_ORDENAR = 10;

export function queBuscar(s: SenalesDeVentas | null): QueBuscar | null {
  if (!s) return null;
  const tipos = (["suplemento", "belleza", "general"] as FamiliaProducto[])
    .map((tipo): TipoParaBuscar => {
      const t = s.tests?.porTipo.find((x) => x.tipo === tipo);
      const hoy = s.tipos.find((x) => x.tipo === tipo);
      const historial = s.tiposHistorial.find((x) => x.tipo === tipo);
      return { tipo, etiqueta: ETIQUETA_TIPO[tipo], tests: t?.tests ?? 0, winners: t?.winners ?? 0, tasaTests: t ? t.tasa : null, parteCompras: s.tiposHistorial.length ? (historial?.parte ?? 0) : null, productosVendiendo: hoy?.productos ?? 0 };
    })
    .filter((t) => t.tests > 0 || t.productosVendiendo > 0 || (t.parteCompras ?? 0) > 0);
  if (!tipos.length && !s.tests) return null;
  const tasaDe = (t: TipoParaBuscar) => (t.tests >= MIN_TESTS_PARA_ORDENAR && t.tasaTests !== null ? t.tasaTests : -1);
  tipos.sort((a, b) => tasaDe(b) - tasaDe(a) || (b.parteCompras ?? 0) - (a.parteCompras ?? 0));
  return { tipos, categorias: s.tests?.categorias.mejores ?? [], evitar: s.tests?.categorias.peores ?? [] };
}

/**
 * El ajuste de la probabilidad de winner de un candidato de Selección por su tipo de producto: la tasa de los tests de su tipo contra la general, suavizada y atenuada (raíz cuadrada) para
 * no contar dos veces lo que ya dice su categoría. Aparte, suma como motivo, sin mover el número, lo que se vende hoy de su tipo en campañas. Null si no hay nada que decir.
 */
export function ajusteDeTipo(nombre: string, s: SenalesDeVentas | null): { factor: number; motivos: string[] } | null {
  if (!s) return null;
  const tipo = tipoDeProducto(nombre);
  const motivos: string[] = [];
  let factor = 1;
  const t = s.tests?.porTipo.find((x) => x.tipo === tipo);
  if (s.tests && t && t.tests >= 20 && s.tests.tasa > 0) {
    factor = Math.sqrt((t.winners + 10 * s.tests.tasa) / (t.tests + 10) / s.tests.tasa);
    motivos.push(`${ETIQUETA_TIPO[tipo]}: ${t.winners} de ${t.tests} tests ganaron (${Math.round(t.tasa * 100)} %)`);
  }
  const vendiendo = s.productos.filter((p) => p.tipo === tipo && p.enMarcha).length;
  if (s.productos.length > 0) {
    const parte = s.tipos.find((x) => x.tipo === tipo)?.parte ?? 0;
    motivos.push(vendiendo ? `En campañas se venden hoy ${vendiendo} ${vendiendo === 1 ? "producto" : "productos"} de este tipo (${Math.round(parte * 100)} % de las compras)` : "En campañas no se vende hoy ningún producto de este tipo");
  }
  const historia = s.tiposHistorial.find((x) => x.tipo === tipo);
  if (historia) motivos.push(`En todo el historial de campañas, este tipo suma ${historia.compras.toLocaleString("es-PA")} compras de ${historia.productos} ${historia.productos === 1 ? "producto" : "productos"} (${Math.round(historia.parte * 100)} % del total)`);
  return motivos.length ? { factor, motivos } : null;
}

/**
 * Una táctica general («Antes y después») trae la lista de todos sus temas («piel más firme (35 videos), hongos en las uñas (3 videos) y 275 temas más»): aquí quedan los `max` primeros.
 * Un texto que no sigue ese formato se deja como está (recortado).
 */
export function deQueCorto(deQue: string, max = 2): string {
  const items = (deQue.match(/[^()]*?\(\d+ videos?\)/g) ?? []).map((x) => x.replace(/^(?:\s*,\s*|\s+y\s+)/, "").replace(/\s*\(\d+ videos?\)/, "").trim()).filter(Boolean);
  if (!items.length) return deQue.length > 70 ? `${deQue.slice(0, 67).trimEnd()}…` : deQue;
  const mas = items.length > max || /\by \d+ temas? más\b/.test(deQue);
  return `${items.slice(0, max).join(", ")}${mas ? " y otros" : ""}`;
}

const nombreDeAngulo = (s: SenalVenta) => (s.deQue ? `${s.nombre} (${deQueCorto(s.deQue)})` : s.nombre);

/** Una línea para el pedido de las imágenes de la landing: con qué ángulos conviene hablar hoy. Vacía si no hay ninguno con ventas suficientes. */
export function textoVentasParaImagen(s: SenalesDeVentas | null, max = 3): string {
  const angulos = (s?.angulos ?? []).slice(0, max).map(nombreDeAngulo);
  return angulos.length ? `Ángulos que más venden hoy en nuestras campañas (úsalos como guía de enfoque, sin escribir texto en la imagen): ${angulos.join("; ")}.` : "";
}

/** La nota que se agrega a las indicaciones de la landing al pulsar un ángulo. */
export const notaDeAngulo = (s: SenalVenta): string => `Ángulo que más vende hoy en campañas: «${nombreDeAngulo(s)}»${s.compras > 0 ? ` (${s.compras} compras)` : ""}.`;
