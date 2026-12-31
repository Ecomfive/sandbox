// La prefactura de Servientrega (22 dic 2026): lo que cobra por cada guía. Se reconoce por sus títulos, no por la posición de las columnas. Comprobada
// el 23 dic 2026 con una real (1.450 guías): el cobro es «Total Neto» (flete + sobreflete + % del recaudo + ITBMS). Trae «Valor Recaudar» igual que el
// informe de pagos; lo que distingue al informe es la consignación. Sin base ni React, con prueba.

import { huella } from "@/lib/finanzas/libro-excel";
import { fechaBanco, montoBanco } from "@/lib/conciliacion/leer-excel";
import type { Celda } from "@/lib/finanzas/libro-excel";
import type { CobroPrefactura } from "./salidas";

export interface FilaPrefactura extends CobroPrefactura {
  numeroPedido: string | null;
  huella: string;
}
export interface LecturaPrefactura {
  filas: FilaPrefactura[];
  descartadas: number;
  total: number;
}

const normal = (v: unknown) =>
  String(v ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();

const GUIA = /^(N |NO |NUM |NUMERO |NUMERO DE |N DE |NRO |NRO DE )?(DE )?GUIAS?$/;
// Del más exacto al más general: el total de la fila antes que el flete solo.
const VALOR = [/^(VALOR |MONTO )?TOTAL( NETO| A PAGAR| FACTURADO| GUIA| FLETE)?$/, /^(VALOR|MONTO|COSTO|PRECIO)( FACTURADO| COBRADO| DEL? (FLETE|ENVIO|SERVICIO))?$/, /^(VALOR )?FLETE( TOTAL)?$/, /^TARIFA$/];
const FECHA = /^FECHA( DE)?( (EMISION|ENVIO|ADMISION|GUIA|FACTURA))?$/;
const PEDIDO = /^((N |NO |NUM |NUMERO |NUMERO DE )?(PEDIDO|ORDEN|FACTURA|REFERENCIA)( CLIENTE)?|DOCUMENTO CLIENTE)$/;
const CONCEPTO = /^(CONCEPTO|SERVICIO|TIPO( DE)?( SERVICIO| COBRO)?|DESCRIPCION|DETALLE)$/;

/** Lee una hoja; null si no es una prefactura (sin columna de guía o de valor, o con la consignación del informe de pagos). */
export function leerPrefactura(filas: readonly (readonly Celda[])[]): LecturaPrefactura | null {
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const t = (filas[i] ?? []).map(normal);
    const guia = t.findIndex((x) => GUIA.test(x));
    if (guia < 0) continue;
    if (t.some((x) => /^(CODIGO )?(DE )?CONSIGNACION$/.test(x))) return null;
    const valor = VALOR.map((re) => t.findIndex((x) => re.test(x))).find((k) => k >= 0) ?? -1;
    if (valor < 0) continue;
    const de = (re: RegExp) => t.findIndex((x) => re.test(x));
    const [fecha, pedido, concepto] = [de(FECHA), de(PEDIDO), de(CONCEPTO)];
    const salida: LecturaPrefactura = { filas: [], descartadas: 0, total: 0 };
    const repetidas = new Map<string, number>();
    for (const f of filas.slice(i + 1)) {
      if (!f || f.every((x) => x === null || x === undefined || String(x).trim() === "")) continue;
      const g = String(f[guia] ?? "").toUpperCase().replace(/[^0-9A-Z-]/g, "");
      const v = montoBanco(f[valor] ?? null);
      // El total del archivo, al final y sin guía, no es una fila perdida.
      if (!g && v !== null && salida.filas.length && Math.abs(v - salida.total) <= Math.max(0.05, salida.filas.length * 0.005)) continue;
      if (!/^(?=.*\d)[0-9A-Z-]{4,40}$/.test(g) || v === null || v < 0) {
        salida.descartadas++;
        continue;
      }
      const dia = fecha >= 0 ? fechaBanco(f[fecha] ?? null) : null;
      const c = concepto >= 0 ? String(f[concepto] ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || null : null;
      const n = pedido >= 0 ? String(f[pedido] ?? "").trim().toUpperCase().slice(0, 40) || null : null;
      // La misma guía cobrada dos veces es justo lo que se busca: la repetición dentro del archivo entra en la huella.
      const k = `prefactura|${g}|${dia ?? ""}|${c ?? ""}|${v.toFixed(2)}`;
      const vez = (repetidas.get(k) ?? 0) + 1;
      repetidas.set(k, vez);
      salida.filas.push({ guia: g, fecha: dia, concepto: c, valor: v, numeroPedido: n, huella: `${huella(k)}#${vez}` });
      salida.total = Math.round((salida.total + v) * 100) / 100;
    }
    return salida.filas.length ? salida : null;
  }
  return null;
}

/** Revisa en el servidor una fila que manda el navegador; null si no es válida. */
export function validarFilaPrefactura(v: unknown): FilaPrefactura | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  const texto = (x: unknown, n: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, n) : null);
  if (typeof m.guia !== "string" || !/^[0-9A-Z-]{4,40}$/.test(m.guia)) return null;
  if (typeof m.valor !== "number" || !Number.isFinite(m.valor) || m.valor < 0 || m.valor > 100_000) return null;
  if (typeof m.huella !== "string" || !/^[0-9a-f]{8,64}#\d{1,4}$/i.test(m.huella)) return null;
  const fecha = typeof m.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(m.fecha) ? m.fecha : null;
  return { guia: m.guia, valor: Math.round(m.valor * 100) / 100, fecha, concepto: texto(m.concepto, 120), numeroPedido: texto(m.numeroPedido, 40), huella: m.huella };
}

/** Una guía que Servientrega ya había cobrado en otra prefactura. */
export interface GuiaRepetida {
  guia: string;
  pedido: string | null;
  valor: number;
  /** El archivo donde ya venía y lo que cobró allí. */
  antes: string;
  valorAntes: number;
}
const sinCopia = (archivo: string) => archivo.replace(/\s*\(\d+\)(?=\.\w+$|$)/, "").trim().toLowerCase();

/** Las guías de este archivo que ya venían en otro. Volver a subir el mismo archivo no es una repetición. */
export function guiasRepetidas(filas: readonly FilaPrefactura[], cobradas: readonly { guia: string; valor: number; huella: string; archivo: string }[], archivo: string): GuiaRepetida[] {
  const huellas = new Set(cobradas.map((c) => c.huella));
  if (filas.every((f) => huellas.has(f.huella))) return [];
  const antes = new Map<string, { archivo: string; valor: number }>();
  for (const c of cobradas) {
    if (sinCopia(c.archivo) === sinCopia(archivo)) continue;
    antes.set(c.guia, { archivo: c.archivo, valor: (antes.get(c.guia)?.valor ?? 0) + c.valor });
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const salida = new Map<string, GuiaRepetida>();
  for (const f of filas) {
    const a = antes.get(f.guia);
    if (!a) continue;
    salida.set(f.guia, { guia: f.guia, pedido: f.numeroPedido ?? null, valor: r2((salida.get(f.guia)?.valor ?? 0) + f.valor), antes: a.archivo, valorAntes: r2(a.valor) });
  }
  return [...salida.values()];
}
