// Desempeño › Proveeduría (1 ene 2027, pedido de Hernán; prototipo aprobado): las cuentas de sus cinco pestañas (Resumen, Ventas, Inventario, Dropshippers y Dinero).
// Lógica pura, sin base ni React: la usan las páginas de `ventas-dropi` y su prueba. Los datos los trae `ventas-dropi/datos-proveeduria.ts`.

import { DIAS_REPONER, DIAS_SOBRESTOCK, netas, restarDias, type VentaDia } from "@/lib/publicaciones/ventas";

/** Los países donde Ecomfive vende como proveeduría, en el orden en que se muestran. */
export const PAISES_PROVEEDURIA = ["PA", "CR", "MX"] as const;
export type CodigoPais = (typeof PAISES_PROVEEDURIA)[number];
export const NOMBRE_PAIS: Record<CodigoPais, string> = { PA: "Panamá", CR: "Costa Rica", MX: "México" };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const nombreMes = (mes: string) => MESES[Number(mes.slice(5, 7)) - 1];
export const mesCorto = (mes: string) => nombreMes(mes).slice(0, 3);
export const diaCorto = (dia: string) => `${Number(dia.slice(8, 10))} ${mesCorto(dia)}`;

/** El mes (AAAA-MM) `n` meses antes. */
export function mesAnterior(mes: string, n = 1): string {
  const d = new Date(`${mes}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.toISOString().slice(0, 7);
}
export const ultimoDiaDe = (mes: string) => restarDias(`${mesAnterior(mes, -1)}-01`, 1);

/** Desde qué día del mes se muestra el mes en curso: antes casi no hay con qué comparar y se ve el último mes completo. */
export const DIA_MES_EN_CURSO = 7;

/** El mes que se mira: el pedido en la dirección si existe; si no, el que va corriendo o, en sus primeros días, el último completo. */
export function mesElegido(pedido: string | undefined, corte: string, meses: readonly string[]): string {
  if (pedido && meses.includes(pedido)) return pedido;
  const actual = corte.slice(0, 7);
  return Number(corte.slice(8, 10)) >= DIA_MES_EN_CURSO ? actual : mesAnterior(actual);
}

export interface Unidades {
  pedidas: number;
  canceladas: number;
  /** Rechazadas y devueltas. */
  volvieron: number;
  netas: number;
}
const CERO: Unidades = { pedidas: 0, canceladas: 0, volvieron: 0, netas: 0 };
export const sumarUnidades = (l: readonly Unidades[]): Unidades =>
  l.reduce((t, x) => ({ pedidas: t.pedidas + x.pedidas, canceladas: t.canceladas + x.canceladas, volvieron: t.volvieron + x.volvieron, netas: t.netas + x.netas }), CERO);

const deVenta = (d: VentaDia): Unidades => ({ pedidas: d.pedidas, canceladas: d.canceladas, volvieron: d.rechazadas + d.devueltas, netas: netas(d) });

/** Las unidades por mes y por día (los últimos 90 días hasta el corte, con los días sin ventas en 0). */
export function serieDeUnidades(dias: readonly VentaDia[], corte: string): { meses: Record<string, Unidades>; dias: ({ dia: string } & Unidades)[] } {
  const meses: Record<string, Unidades> = {};
  const porDia = new Map<string, Unidades>();
  for (let i = 89; i >= 0; i--) porDia.set(restarDias(corte, i), CERO);
  for (const d of dias) {
    if (d.dia > corte) continue;
    const u = deVenta(d);
    const m = d.dia.slice(0, 7);
    meses[m] = sumarUnidades([meses[m] ?? CERO, u]);
    const x = porDia.get(d.dia);
    if (x) porDia.set(d.dia, sumarUnidades([x, u]));
  }
  return { meses, dias: [...porDia].map(([dia, u]) => ({ dia, ...u })) };
}

export interface ComparacionMes {
  actual: Unidades;
  anterior: Unidades;
  /** El mes todavía corre: se compara con los mismos días del mes anterior. */
  enCurso: boolean;
  /** El último día contado del mes. */
  hasta: number;
}

/** Un mes frente al anterior: completo contra completo, o el que va corriendo contra los mismos días. */
export function compararMes(serie: { meses: Record<string, Unidades>; dias: ({ dia: string } & Unidades)[] }, mes: string, corte: string): ComparacionMes {
  const enCurso = corte.slice(0, 7) === mes && corte < ultimoDiaDe(mes);
  const hasta = Number((enCurso ? corte : ultimoDiaDe(mes)).slice(8, 10));
  const previo = mesAnterior(mes);
  return {
    actual: serie.meses[mes] ?? CERO,
    anterior: enCurso ? sumarUnidades(serie.dias.filter((d) => d.dia.slice(0, 7) === previo && Number(d.dia.slice(8, 10)) <= hasta)) : (serie.meses[previo] ?? CERO),
    enCurso,
    hasta,
  };
}

/** El cambio en % (redondeado); null sin base positiva. */
export const cambioPct = (a: number, b: number): number | null => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
/** Qué parte es `a` de `b`, en % redondeado; null sin base. */
export const partePct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 100) : null);

/** Lo que llevaría el mes completo si sigue al mismo paso. */
export const alPasoActual = (c: ComparacionMes, mes: string) => (c.enCurso && c.hasta > 0 ? Math.round((c.actual.netas / c.hasta) * Number(ultimoDiaDe(mes).slice(8, 10))) : null);

// --- Metas -------------------------------------------------------------------------------------------------

/** La meta que vale en un mes: la suya o la última puesta antes. */
export function metaVigente(metas: readonly { mes: string; netas: number }[], mes: string): { netas: number; desde: string } | null {
  const m = metas.filter((x) => x.mes.slice(0, 7) <= mes).sort((a, b) => b.mes.localeCompare(a.mes))[0];
  return m ? { netas: m.netas, desde: m.mes.slice(0, 7) } : null;
}

/** Lo escrito como meta («15.000»): un entero de 1 a 10 millones, null si está vacío, o un error. */
export function leerMeta(texto: unknown): { netas: number | null } | { error: string } {
  const t = String(texto ?? "").replace(/[\s.,]/g, "");
  if (!t) return { netas: null };
  const n = Number(t);
  return /^\d+$/.test(t) && n >= 1 && n <= 10_000_000 ? { netas: n } : { error: "La meta es un número entero de unidades." };
}

// --- Inventario --------------------------------------------------------------------------------------------

export interface ProductoPais {
  nombre: string;
  /** El producto del sistema (id y código), si alguna publicación lo vincula. */
  skuId: string | null;
  sku: string | null;
  activo: boolean;
  stock: number;
  netas30: number;
  antes: number;
  diasInventario: number | null;
  /** El costo promedio de compra en dólares; null si no tiene costo en Compras. */
  costo: number | null;
}

export type Franja = "agota" | "sano" | "lento" | "quieto";
export const FRANJAS: { id: Franja; etiqueta: string }[] = [
  { id: "agota", etiqueta: `Se agota: menos de ${DIAS_REPONER} días` },
  { id: "sano", etiqueta: `Sano: ${DIAS_REPONER} a ${DIAS_SOBRESTOCK} días` },
  { id: "lento", etiqueta: `Lento: más de ${DIAS_SOBRESTOCK} días` },
  { id: "quieto", etiqueta: "Quieto: sin ventas en 30 días" },
];

/** En qué franja está el stock de un producto; null si no vende ni tiene stock (o está archivado y quieto). */
export function franjaDe(p: Pick<ProductoPais, "activo" | "stock" | "netas30" | "diasInventario">): Franja | null {
  if (p.netas30 > 0 && (p.stock <= 0 || (p.diasInventario !== null && p.diasInventario < DIAS_REPONER))) return "agota";
  if (!p.activo || p.stock <= 0) return null;
  if (p.netas30 <= 0) return "quieto";
  return p.diasInventario !== null && p.diasInventario > DIAS_SOBRESTOCK ? "lento" : "sano";
}

/** La plata de un producto en stock (al costo de compra); null sin costo. */
export const plataEnStock = (p: Pick<ProductoPais, "stock" | "costo">) => (p.costo === null ? null : p.costo * Math.max(0, p.stock));

export interface ResumenInventario {
  plata: Record<Franja, number>;
  unidades: Record<Franja, number>;
  /** Productos lentos o quietos sin costo en Compras: su plata no está sumada. */
  sinCosto: number;
}
export function resumirInventario(productos: readonly ProductoPais[]): ResumenInventario {
  const r: ResumenInventario = { plata: { agota: 0, sano: 0, lento: 0, quieto: 0 }, unidades: { agota: 0, sano: 0, lento: 0, quieto: 0 }, sinCosto: 0 };
  for (const p of productos) {
    const f = franjaDe(p);
    if (!f) continue;
    r.plata[f] += plataEnStock(p) ?? 0;
    r.unidades[f] += Math.max(0, p.stock);
    if ((f === "lento" || f === "quieto") && p.costo === null) r.sinCosto++;
  }
  return r;
}

/** Los que se venden y alcanzan para menos de 15 días, el que más vende primero. */
export const porReponer = <T extends ProductoPais>(l: readonly T[]) => l.filter((p) => franjaDe(p) === "agota").sort((a, b) => b.netas30 - a.netas30);

/** Lo que más sube: con ventas de verdad (20 o más netas), por unidades ganadas. */
export const queSuben = <T extends ProductoPais>(l: readonly T[]) => l.filter((p) => p.netas30 >= 20 && p.netas30 > p.antes).sort((a, b) => b.netas30 - b.antes - (a.netas30 - a.antes));
/** Lo que más cae: vendía 10 o más, por unidades perdidas. */
export const queCaen = <T extends ProductoPais>(l: readonly T[]) => l.filter((p) => p.antes >= 10 && p.netas30 < p.antes).sort((a, b) => a.netas30 - a.antes - (b.netas30 - b.antes));

export interface FilaCruce {
  pais: CodigoPais;
  netas30: number;
  stock: number;
  camino: number;
  franja: Franja | null;
}
export interface CruceProducto {
  sku: string;
  nombre: string;
  filas: FilaCruce[];
}

/** El mismo producto que en un país se agota y en otro sobra (lento o quieto, con más stock del que el primero vende en un mes): el que más vende donde falta, primero. */
export function crucesEntrePaises(porPais: readonly { codigo: CodigoPais; productos: readonly (ProductoPais & { camino: number })[] }[], cuantos = 3): CruceProducto[] {
  const porSku = new Map<string, CruceProducto>();
  for (const { codigo, productos } of porPais)
    for (const p of productos) {
      if (!p.sku) continue;
      const x = porSku.get(p.sku) ?? { sku: p.sku, nombre: p.nombre, filas: [] };
      porSku.set(p.sku, x);
      x.filas.push({ pais: codigo, netas30: p.netas30, stock: p.stock, camino: p.camino, franja: franjaDe(p) });
    }
  const falta = (c: CruceProducto) => Math.max(0, ...c.filas.filter((f) => f.franja === "agota").map((f) => f.netas30));
  return [...porSku.values()]
    .filter((c) => falta(c) >= 20 && c.filas.some((f) => (f.franja === "lento" || f.franja === "quieto") && f.stock >= falta(c)))
    .sort((a, b) => falta(b) - falta(a))
    .slice(0, cuantos);
}

// --- Entregas ----------------------------------------------------------------------------------------------

export interface ConteoEntregas {
  entregadas: number;
  /** Devueltas o rechazadas. */
  volvieron: number;
}
export interface Entregas extends ConteoEntregas {
  /** La transportadora con más pedidos terminados. */
  mayor: ({ nombre: string } & ConteoEntregas) | null;
}

/** De los pedidos ya terminados, cuántos se entregaron y cuántos volvieron. Los cancelados y los que siguen en camino no cuentan. */
export function resumirEntregas(filas: readonly { transportadora: string | null; estado: string; ordenes: number }[]): Entregas {
  const t: ConteoEntregas = { entregadas: 0, volvieron: 0 };
  const por = new Map<string, ConteoEntregas>();
  for (const f of filas) {
    const clave = /^ENTREGAD/i.test(f.estado) ? "entregadas" : /DEVOL|DEVUEL|RECHAZ/i.test(f.estado) ? "volvieron" : null;
    if (!clave) continue;
    t[clave] += f.ordenes;
    const n = f.transportadora?.trim();
    if (!n) continue;
    const x = por.get(n) ?? { entregadas: 0, volvieron: 0 };
    x[clave] += f.ordenes;
    por.set(n, x);
  }
  const mayor = [...por].sort(([, a], [, b]) => b.entregadas + b.volvieron - (a.entregadas + a.volvieron))[0];
  return { ...t, mayor: mayor ? { nombre: mayor[0], ...mayor[1] } : null };
}
export const entregaPct = (l: readonly ConteoEntregas[]) => {
  const e = l.reduce((t, x) => t + x.entregadas, 0);
  return partePct(e, e + l.reduce((t, x) => t + x.volvieron, 0));
};

// --- Dropshippers ------------------------------------------------------------------------------------------

const clavePersona = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
/** «ALVARO MEDINA» o «alvaro medina» → «Alvaro Medina»; un nombre con mayúsculas y minúsculas queda como está. */
const nombreLegible = (s: string) => (s === s.toUpperCase() || s === s.toLowerCase() ? s.toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase()) : s).replace(/\s+/g, " ").trim();

export interface FilaDropshipperMes {
  usuario: number;
  /** AAAA-MM. */
  mes: string;
  pedidas: number;
  noEfectivas: number;
}
export interface PersonaMes {
  nombre: string;
  /** Con cuántas cuentas pidió ese mes. */
  cuentas: number;
  pedidas: number;
  antes: number;
  noEfectivas: number;
}
export interface ResumenDropshippers {
  /** Las personas que pidieron ese mes, la que más pidió primero. */
  activas: PersonaMes[];
  pedidas: number;
  /** Pidieron el mes anterior y este no, la que más pedía primero. */
  dejaron: PersonaMes[];
  /** Cuentas que pidieron y cuántas lo hacían por primera vez, los últimos 8 meses. */
  meses: { mes: string; cuentas: number; nuevas: number }[];
}

/** Quién pide en Dropi un mes: las cuentas con el mismo nombre se juntan como una persona. */
export function resumirDropshippers(filas: readonly FilaDropshipperMes[], nombres: ReadonlyMap<number, string>, mes: string): ResumenDropshippers {
  const previo = mesAnterior(mes);
  const personas = new Map<string, PersonaMes & { ids: Set<number> }>();
  const primero = new Map<number, string>();
  const cuentasDe = new Map<string, Set<number>>();
  for (const f of filas) {
    if (f.pedidas > 0) {
      const p = primero.get(f.usuario);
      if (!p || f.mes < p) primero.set(f.usuario, f.mes);
      const c = cuentasDe.get(f.mes) ?? new Set<number>();
      c.add(f.usuario);
      cuentasDe.set(f.mes, c);
    }
    if (f.mes !== mes && f.mes !== previo) continue;
    const nombre = nombres.get(f.usuario) ?? `Usuario ${f.usuario}`;
    const clave = clavePersona(nombre);
    const x = personas.get(clave) ?? { nombre: nombreLegible(nombre), cuentas: 0, pedidas: 0, antes: 0, noEfectivas: 0, ids: new Set<number>() };
    personas.set(clave, x);
    if (f.mes === mes) {
      x.pedidas += f.pedidas;
      x.noEfectivas += f.noEfectivas;
      if (f.pedidas > 0) x.ids.add(f.usuario);
    } else x.antes += f.pedidas;
  }
  const lista: PersonaMes[] = [...personas.values()].map(({ ids, ...x }) => ({ ...x, cuentas: ids.size }));
  const activas = lista.filter((x) => x.pedidas > 0).sort((a, b) => b.pedidas - a.pedidas);
  const meses = Array.from({ length: 8 }, (_, i) => mesAnterior(mes, 7 - i));
  return {
    activas,
    pedidas: activas.reduce((t, x) => t + x.pedidas, 0),
    dejaron: lista.filter((x) => x.antes > 0 && x.pedidas <= 0).sort((a, b) => b.antes - a.antes),
    meses: meses.map((m) => {
      const c = cuentasDe.get(m) ?? new Set<number>();
      return { mes: m, cuentas: c.size, nuevas: [...c].filter((u) => primero.get(u) === m).length };
    }),
  };
}

// --- Ganancia en dólares -----------------------------------------------------------------------------------

/** La tasa promedio (unidades de la moneda por dólar) de un mes; antes de la primera registrada vale la del primer mes que haya y después, la del último. */
export function tasaDelMes(tasas: readonly { moneda: string; fecha: string; porUsd: number }[], moneda: string, mes: string): number | null {
  if (moneda === "USD") return 1;
  const suyas = tasas.filter((t) => t.moneda === moneda && t.porUsd > 0);
  if (!suyas.length) return null;
  const meses = [...new Set(suyas.map((t) => t.fecha.slice(0, 7)))].sort();
  const cual = meses.includes(mes) ? mes : mes < meses[0] ? meses[0] : meses.filter((m) => m < mes).at(-1)!;
  const del = suyas.filter((t) => t.fecha.slice(0, 7) === cual);
  return del.reduce((t, x) => t + x.porUsd, 0) / del.length;
}

/** Lo que pagó Dropi por mes en dólares (todas las plataformas del país juntas). Un mes sin tasa no sale. */
export function gananciaPorMes(filas: readonly { mes: string; moneda: string; ganancia: number }[], tasas: readonly { moneda: string; fecha: string; porUsd: number }[]): Record<string, number> {
  const r: Record<string, number> = {};
  for (const f of filas) {
    const t = tasaDelMes(tasas, f.moneda, f.mes);
    if (t) r[f.mes] = (r[f.mes] ?? 0) + f.ganancia / t;
  }
  return r;
}

// --- Lo que pide tu decisión -------------------------------------------------------------------------------

export type PestanaProveeduria = "ventas" | "inventario" | "dropshippers";
export interface Alerta {
  tipo: "entrega" | "reponer" | "dependencia" | "sin_concretar" | "caida";
  pais: CodigoPais;
  titulo: string;
  detalle: string;
  ir: { pestana: PestanaProveeduria; texto: string } | null;
  /** Qué tan grave es dentro de su tipo (para elegir la peor). */
  peso: number;
}

/** Desde cuándo algo pide decisión. */
export const UMBRALES_ALERTA = { vuelven: 40, pedidosTerminados: 200, sinCompra: 3, dependencia: 25, dsPedidas: 100, dsNoEfectivas: 50, caida: 30, netasMinimas: 100 } as const;
export const MAXIMO_ALERTAS = 5;

const n = (x: number) => Math.round(x).toLocaleString("es-PA");
const pl = (x: number, uno: string, varios: string) => (x === 1 ? uno : varios);

export interface DatosAlertas {
  codigo: CodigoPais;
  comparacion: ComparacionMes;
  entregas: Entregas | null;
  reponer: readonly (ProductoPais & { camino: number })[];
  dropshippers: ResumenDropshippers | null;
}

/** Lo que se salió de lo normal en cada país, de lo más grave a lo menos: primero lo peor de cada tipo y luego lo demás, hasta cinco. */
export function alertasProveeduria(paises: readonly DatosAlertas[], mes: string, maximo = MAXIMO_ALERTAS): Alerta[] {
  const U = UMBRALES_ALERTA;
  const todas: Alerta[] = [];
  for (const p of paises) {
    const N = NOMBRE_PAIS[p.codigo];
    const e = p.entregas;
    if (e && e.entregadas + e.volvieron >= U.pedidosTerminados) {
      const v = 100 - entregaPct([e])!;
      if (v >= U.vuelven) {
        const terminados = e.entregadas + e.volvieron;
        const m = e.mayor;
        const suyos = m ? m.entregadas + m.volvieron : 0;
        todas.push({
          tipo: "entrega",
          pais: p.codigo,
          titulo: `${N}: ${v >= 48 && v <= 52 ? "la mitad" : `el ${v} %`} de los pedidos vuelve`,
          detalle: `De los pedidos de ${nombreMes(mesAnterior(mes))} ya terminados, el ${v} % no se entregó.${m ? ` ${m.nombre} llevó el ${partePct(suyos, terminados)} % y devolvió el ${partePct(m.volvieron, suyos)} % de los suyos.` : ""}`,
          ir: null,
          peso: v,
        });
      }
    }
    const sin = p.reponer.filter((x) => x.camino <= 0);
    if (sin.length >= U.sinCompra)
      todas.push({
        tipo: "reponer",
        pais: p.codigo,
        titulo: `${N}: se agotan productos que se venden y no hay compra en camino`,
        detalle: `${sin.length} de ${p.reponer.length} por agotarse no tienen una compra vinculada en camino. ${sin[0].nombre} vendió ${n(sin[0].netas30)} netas en 30 días y ${sin[0].stock <= 0 ? "está en cero" : `le ${pl(sin[0].stock, "queda", "quedan")} ${n(sin[0].stock)}`}.`,
        ir: { pestana: "inventario", texto: "Ver cuáles" },
        peso: sin.reduce((t, x) => t + x.netas30, 0),
      });
    const d = p.dropshippers;
    const primero = d?.activas[0];
    if (d && primero && d.pedidas >= U.netasMinimas) {
      const parte = partePct(primero.pedidas, d.pedidas)!;
      if (parte >= U.dependencia)
        todas.push({
          tipo: "dependencia",
          pais: p.codigo,
          titulo: `${N} depende de una sola persona`,
          detalle: `${primero.nombre}${primero.cuentas > 1 ? `, con ${primero.cuentas} cuentas,` : ""} pidió el ${parte} % de las unidades de Dropi en ${nombreMes(mes)}.`,
          ir: { pestana: "dropshippers", texto: "Ver detalle" },
          peso: parte,
        });
      for (const x of d.activas) {
        const no = partePct(x.noEfectivas, x.pedidas)!;
        if (x.pedidas >= U.dsPedidas && no >= U.dsNoEfectivas)
          todas.push({
            tipo: "sin_concretar",
            pais: p.codigo,
            titulo: `${N}: un dropshipper con muchos pedidos que no se concretan`,
            detalle: `${x.nombre} pidió ${n(x.pedidas)} unidades en ${nombreMes(mes)}; en ese mes se registraron ${n(x.noEfectivas)} canceladas o devueltas, también de pedidos anteriores.`,
            ir: { pestana: "dropshippers", texto: "Ver detalle" },
            peso: x.noEfectivas,
          });
      }
    }
    const c = p.comparacion;
    const cambio = cambioPct(c.actual.netas, c.anterior.netas);
    if (cambio !== null && c.anterior.netas >= U.netasMinimas && cambio <= -U.caida)
      todas.push({
        tipo: "caida",
        pais: p.codigo,
        titulo: `${N}: las unidades netas bajaron ${Math.abs(cambio)} %`,
        detalle: `${n(c.actual.netas)} en ${nombreMes(mes)}${c.enCurso ? ` (hasta el ${c.hasta})` : ""}, frente a ${n(c.anterior.netas)} ${c.enCurso ? "en los mismos días" : ""} de ${nombreMes(mesAnterior(mes))}.`.replace("  ", " "),
        ir: { pestana: "ventas", texto: "Ver ventas" },
        peso: Math.abs(cambio),
      });
  }
  const orden: Alerta["tipo"][] = ["entrega", "caida", "reponer", "dependencia", "sin_concretar"];
  todas.sort((a, b) => b.peso - a.peso);
  const peores = orden.flatMap((t) => todas.filter((a) => a.tipo === t).slice(0, 1));
  const resto = orden.flatMap((t) => todas.filter((a) => a.tipo === t).slice(1, t === "sin_concretar" ? 2 : undefined));
  return [...peores, ...resto].slice(0, maximo);
}
