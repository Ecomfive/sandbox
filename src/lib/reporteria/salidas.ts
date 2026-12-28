// Reportería › Envíos (22 dic 2026): cada vez que un pedido salió, una fila (primera entrega, reentrega, cambio y retorno, complemento o retiro), con lo
// que costó. En ciudad lo dice el reparto (Monday y la app del repartidor) y cuesta la tarifa del delivery; en el interior lo dice Servientrega y cuesta
// lo que cobra su prefactura. Sin base ni React, con prueba.

import { conceptoDeFila, tarifaDe, TARIFAS_BASE, type Tarifas } from "@/lib/despacho/control-envios";
import { formaNormal, nombreRepartidor } from "@/lib/despacho/panel-repartidor";

export const TIPOS_SALIDA = {
  primera: "Primera entrega",
  reentrega: "Reentrega",
  cambio: "Cambio y retorno",
  complemento: "Complemento",
  retiro: "Retiro",
} as const;
export type TipoSalida = keyof typeof TIPOS_SALIDA;

export type GrupoSalida = "entregado" | "devuelto" | "novedad" | "en_ruta";

export interface FilaReparto {
  itemId: string;
  courier: string | null;
  estado: string | null;
  grupo: string;
  fecha: string | null;
  formaPago: string | null;
  montoCobrado: number | null;
  comprobantes: number;
  causa: string | null;
}

export interface GuiaRep {
  guia: string;
  numeroPedido: string | null;
  estado: string | null;
  grupo: GrupoSalida;
  emision: string | null;
  fechaEstado: string | null;
  servicio: string | null;
  proceso: string | null;
  motivo: string | null;
}

export interface CobroPrefactura {
  guia: string;
  fecha: string | null;
  concepto: string | null;
  valor: number;
}

export interface Salida {
  clave: string;
  tipo: TipoSalida;
  via: "ciudad" | "servientrega";
  fecha: string | null;
  courier: string | null;
  guia: string | null;
  estado: string | null;
  grupo: GrupoSalida;
  causa: string | null;
  /** Lo que costó; null si todavía no se sabe (en ruta, o Servientrega sin prefactura). */
  costo: number | null;
  /** De dónde sale el costo. */
  fuente: string | null;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const FUENTE_CIUDAD = { entrega: "Tarifa del repartidor", compartida: "Entrega compartida (tarifa repartida)", fuera_ruta: "Tarifa fuera de ruta", fallido: "Fallido con evidencia", cambio: "Tarifa de cambio", retiro: "Tarifa de retiro" } as Record<string, string>;

const tipoDeForma = (forma: string | null): TipoSalida | null => {
  const f = formaNormal(forma ?? "");
  if (f.includes("RETIRO")) return "retiro";
  if (f.includes("COMPLEMENTO")) return "complemento";
  if (f.includes("CAMBIO")) return "cambio";
  return null;
};

const grupoDeReparto = (g: string): GrupoSalida => (g === "entregado" ? "entregado" : g === "rechazado" || g === "cancelado" ? "devuelto" : "en_ruta");

/** Las tarifas de un repartidor: las suyas o las de siempre. */
export function tarifasDe(courier: string | null, tarifas: ReadonlyMap<string, Tarifas>): Tarifas {
  return tarifas.get(nombreRepartidor(courier)) ?? TARIFAS_BASE;
}

/** Las salidas de un pedido, de la primera a la última. */
export function salidasDe(reparto: readonly FilaReparto[], guias: readonly GuiaRep[], prefactura: readonly CobroPrefactura[], tarifas: ReadonlyMap<string, Tarifas>): Salida[] {
  const deCiudad = reparto
    // Una fila sin estado todavía no salió; una que Monday canceló, tampoco.
    .filter((f) => f.grupo !== "sin_estado" && f.grupo !== "cancelado")
    .map((f): Omit<Salida, "tipo"> & { tipo: TipoSalida | null } => {
      const t = tarifasDe(f.courier, tarifas);
      const concepto = conceptoDeFila({ estado: f.estado, formaPago: f.formaPago, comprobantes: f.comprobantes });
      return {
        clave: `m:${f.itemId}`,
        tipo: tipoDeForma(f.formaPago),
        via: "ciudad",
        fecha: f.fecha,
        courier: f.courier,
        guia: null,
        estado: f.estado,
        grupo: grupoDeReparto(f.grupo),
        causa: f.causa,
        // Un pospuesto o un fallido sin evidencia no se paga; lo que va en ruta todavía no tiene costo.
        fuente: concepto ? FUENTE_CIUDAD[concepto] : /POSPUEST|FALLID|RECHAZ/i.test(f.estado ?? "") ? (/FALLID/i.test(f.estado ?? "") ? "Fallido sin evidencia: no se paga" : "No se paga al repartidor") : null,
        costo: concepto ? tarifaDe(concepto, t) : /POSPUEST|FALLID|RECHAZ/i.test(f.estado ?? "") ? 0 : null,
      };
    });
  const deInterior = guias
    .filter((g) => !/ANULAD/i.test(g.proceso ?? "") && !/ANULAD/i.test(g.estado ?? ""))
    .map((g): Omit<Salida, "tipo"> & { tipo: TipoSalida | null } => {
      const cobros = prefactura.filter((c) => c.guia === g.guia);
      return {
        clave: `g:${g.guia}`,
        tipo: /-C\d\b/i.test(g.numeroPedido ?? "") || /CAMBIO/i.test(g.servicio ?? "") ? "cambio" : null,
        via: "servientrega",
        fecha: g.emision,
        courier: "Servientrega",
        guia: g.guia,
        estado: g.estado,
        grupo: g.grupo,
        causa: g.motivo,
        fuente: cobros.length ? "Prefactura de Servientrega" : "Falta la prefactura",
        costo: cobros.length ? r2(cobros.reduce((a, c) => a + c.valor, 0)) : null,
      };
    });
  let normales = 0;
  return [...deCiudad, ...deInterior]
    .sort((a, b) => (a.fecha ?? "9").localeCompare(b.fecha ?? "9") || a.clave.localeCompare(b.clave))
    .map((s) => ({ ...s, tipo: s.tipo ?? (normales++ === 0 ? "primera" : "reentrega") }));
}

/** Cuántas veces de más cobró Servientrega: sus cobros por entrega menos las salidas que tuvo con ella (0 si cuadra). */
export function cobrosDeMas(salidas: readonly Salida[], prefactura: readonly CobroPrefactura[]): number {
  if (!prefactura.length) return 0;
  // Un recargo o un seguro de la misma guía no es otra salida: cuentan las guías y las repeticiones del mismo concepto.
  const vistos = new Map<string, number>();
  for (const c of prefactura) {
    const k = `${c.guia}|${(c.concepto ?? "").trim().toUpperCase()}`;
    vistos.set(k, (vistos.get(k) ?? 0) + 1);
  }
  const porGuia = new Map<string, number>();
  for (const [k, n] of vistos) {
    const guia = k.slice(0, k.indexOf("|"));
    porGuia.set(guia, Math.max(porGuia.get(guia) ?? 0, n));
  }
  const cobradas = [...porGuia.values()].reduce((a, n) => a + n, 0);
  return Math.max(0, cobradas - salidas.filter((s) => s.via === "servientrega").length);
}

/** Lo que costaron todas las salidas conocidas; null si ninguna tiene costo. */
export function costoDeSalidas(salidas: readonly Salida[]): number | null {
  const conCosto = salidas.filter((s) => s.costo !== null);
  return conCosto.length ? r2(conCosto.reduce((a, s) => a + (s.costo ?? 0), 0)) : null;
}
