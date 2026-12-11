import { nombreDeAngulo } from "@/lib/meta-ads/angulo-detalle";
import { resultado, type Resultados } from "@/lib/meta-ads/metricas";
import { resultadoDeCampana, veredictoCon, type Veredicto } from "@/lib/meta-ads/veredicto";
import { NOMBRE_ETAPA, NOMBRE_PUJA } from "@/lib/meta-ads/nombre";
import { margenBruto } from "@/lib/meta-ads/rentabilidad";
import type { CampanaVista } from "@/lib/meta-ads/vistas";
import type { DefTabla } from "@/lib/tabla/motor";
import { campoPrioridad } from "./def-prioridad";
import { nombreEstado } from "./piezas";

/** Cómo le va a una campaña en el periodo: deja, pierde, o todavía no hay datos para decirlo (`src/lib/meta-ads/veredicto.ts`). */
export type { Veredicto } from "@/lib/meta-ads/veredicto";
export const veredictoDeResultados = (r: Resultados, tope: number): Veredicto => veredictoCon(r, tope);
/** La ganancia de la campaña con los costos reales de su producto; null si falta algún dato (entonces se mide contra el tope). */
export const gananciaRealDe = (c: CampanaVista): number | null => (c.ganancia && "limite" in c.ganancia ? c.ganancia.cuenta.ganancia : null);
/** Lo que dejó la campaña y con qué se calculó: los costos reales de su producto o, si faltan, su CPA tope. */
export const resultadoDe = (c: CampanaVista) => resultadoDeCampana(c.r, c.tope, gananciaRealDe(c));
export const veredictoDe = (c: CampanaVista): Veredicto => veredictoCon(c.r, c.tope, gananciaRealDe(c));
export const NOMBRE_VEREDICTO: Record<Veredicto, string> = { deja: "Deja ganancia", pierde: "Está perdiendo", poca_data: "Poca data", sin_gasto: "Sin gasto en el periodo" };

const SIN = "__sin_valor__";

/** Lo que se sabe de la ganancia de una campaña con su producto; null si falta algún dato. */
const conGanancia = (c: CampanaVista) => (c.ganancia && "limite" in c.ganancia ? c.ganancia : null);
const NOMBRE_REGLAS = { no_cumple: "No cumple las reglas", cumple: "Cumple las reglas", sin_datos: "Sin datos del producto" } as const;
const reglasDe = (c: CampanaVista): keyof typeof NOMBRE_REGLAS => (!conGanancia(c) ? "sin_datos" : conGanancia(c)!.incumple.length ? "no_cumple" : "cumple");

export const DEF_CAMPANAS: DefTabla<CampanaVista> = {
  clave: "anuncios-meta-campanas",
  vistaInicial: { agrupar: "prioridad" },
  campos: [
    { id: "nombre", etiqueta: "Nombre", tipo: "texto", valor: (c) => c.nombre },
    campoPrioridad<CampanaVista>((c) => c.pendiente),
    { id: "veredicto", etiqueta: "Cómo le va", tipo: "seleccion", valores: (c) => [veredictoDe(c)], opciones: () => (Object.keys(NOMBRE_VEREDICTO) as Veredicto[]).map((v) => ({ valor: v, etiqueta: NOMBRE_VEREDICTO[v] })), agrupable: true, ordenGrupos: ["pierde", "deja", "poca_data", "sin_gasto"] },
    { id: "reglas", etiqueta: "Reglas de producto", tipo: "seleccion", valores: (c) => [reglasDe(c)], opciones: () => (Object.keys(NOMBRE_REGLAS) as (keyof typeof NOMBRE_REGLAS)[]).map((v) => ({ valor: v, etiqueta: NOMBRE_REGLAS[v] })), agrupable: true, ordenGrupos: ["no_cumple", "cumple", "sin_datos"] },
    { id: "etapa", etiqueta: "Etapa", tipo: "seleccion", valores: (c) => [c.etapa ?? SIN], opciones: () => [...(Object.keys(NOMBRE_ETAPA) as (keyof typeof NOMBRE_ETAPA)[]).map((e) => ({ valor: e, etiqueta: NOMBRE_ETAPA[e] })), { valor: SIN, etiqueta: "Sin etapa" }], etiquetaSinValor: "Sin etapa", agrupable: true, ordenGrupos: ["testing", "escala", "retargeting"] },
    { id: "estado", etiqueta: "Estado en Meta", tipo: "seleccion", valores: (c) => [c.activa ? "activa" : "apagada"], opciones: () => [{ valor: "activa", etiqueta: "Activa" }, { valor: "apagada", etiqueta: "Pausada o archivada" }], agrupable: true },
    { id: "estructura", etiqueta: "CBO o ABO", tipo: "seleccion", valores: (c) => [c.estructura ?? SIN], etiquetaSinValor: "Sin dato", agrupable: true },
    { id: "puja", etiqueta: "Puja", tipo: "seleccion", valores: (c) => [c.puja ? NOMBRE_PUJA[c.puja] : SIN], etiquetaSinValor: "Sin dato", agrupable: true },
    { id: "producto", etiqueta: "Producto", tipo: "seleccion", valores: (c) => [c.producto ?? SIN], etiquetaSinValor: "Sin producto", agrupable: true },
    { id: "angulo", etiqueta: "Ángulo", tipo: "seleccion", valores: (c) => [c.angulo ?? SIN], etiquetaSinValor: "Sin ángulo", agrupable: true },
    { id: "anguloDetalle", etiqueta: "Ángulo con su detalle (de sus videos)", tipo: "seleccion", valores: (c) => (c.angulos.length ? c.angulos.flatMap((a) => (a.detalles?.length ? a.detalles.map((d) => nombreDeAngulo(a.angulo, d)) : [a.angulo])) : [SIN]), etiquetaSinValor: "Sin ángulo", agrupable: true },
    { id: "mercado", etiqueta: "Audiencia y país", tipo: "seleccion", valores: (c) => [c.mercado ?? SIN], etiquetaSinValor: "Sin dato", agrupable: true },
    { id: "videos", etiqueta: "Tanda de videos", tipo: "seleccion", valores: (c) => [c.videos ?? SIN], etiquetaSinValor: "Sin tanda", agrupable: true },
    { id: "cuenta", etiqueta: "Cuenta publicitaria", tipo: "seleccion", valores: (c) => [c.cuentaNombre || SIN], agrupable: true },
    { id: "persona", etiqueta: "Quién la montó (por el nombre)", tipo: "seleccion", valores: (c) => [c.persona ?? SIN], etiquetaSinValor: "No se sabe", agrupable: true },
    { id: "meta", etiqueta: "Estado exacto", tipo: "seleccion", valores: (c) => [nombreEstado(c.estado)], agrupable: false, sinCsv: true },
    { id: "gasto", etiqueta: "Gasto del periodo", tipo: "numero", sinCsv: true, valor: (c) => c.r.gasto },
    { id: "compras", etiqueta: "Compras del periodo", tipo: "numero", sinCsv: true, valor: (c) => c.r.compras },
    { id: "creada", etiqueta: "Creada", tipo: "fecha", valor: (c) => (c.creadaEn ? c.creadaEn.slice(0, 10) : null) },
  ],
  csvAntes: [
    { etiqueta: "Campaña", valor: (c) => c.nombre },
    { etiqueta: "Gasto", valor: (c) => Number(c.r.gasto.toFixed(2)) },
    { etiqueta: "Compras", valor: (c) => c.r.compras },
    { etiqueta: "CPA", valor: (c) => (c.r.compras > 0 ? Number((c.r.gasto / c.r.compras).toFixed(2)) : null) },
    { etiqueta: "CPA tope", valor: (c) => c.tope },
    { etiqueta: "Resultado estimado", valor: (c) => Number(resultado(c.r, c.tope).toFixed(2)) },
    { etiqueta: "Ganancia con costos reales", valor: (c) => { const g = gananciaRealDe(c); return g == null ? "" : Number(g.toFixed(2)); } },
    { etiqueta: "Venta por pedido", valor: (c) => conGanancia(c)?.limite.venta ?? null },
    { etiqueta: "Costo del producto", valor: (c) => conGanancia(c)?.limite.producto ?? null },
    { etiqueta: "% de envío", valor: (c) => (conGanancia(c) ? Math.round(conGanancia(c)!.limite.envio * 100) : null) },
    { etiqueta: "% de entrega", valor: (c) => (conGanancia(c) ? Math.round(conGanancia(c)!.limite.entrega * 100) : null) },
    { etiqueta: "Utilidad bruta por venta", valor: (c) => conGanancia(c)?.limite.paraAnuncios ?? null },
    { etiqueta: "Margen bruto %", valor: (c) => (conGanancia(c) ? Math.round(margenBruto(conGanancia(c)!.limite) * 100) : null) },
    { etiqueta: "Ganancia estimada del periodo", valor: (c) => conGanancia(c)?.cuenta.ganancia ?? null },
  ],
  pdf: ["Campaña", "Cómo le va", "Etapa", "Producto", "Gasto", "Compras", "CPA", "Resultado estimado"],
  total: (c) => c.r.gasto,
};
