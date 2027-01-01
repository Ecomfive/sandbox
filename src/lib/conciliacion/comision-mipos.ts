// La comisión de MiPOS (y su ITBMS) es un gasto de la tienda que vendió (María José, 31 dic 2026). No viene en el panel de MiPOS:
// BAC la descuenta en líneas aparte de la cuenta del punto de venta, con la misma liquidación del depósito («… AFI LIQ63123» entra,
// «… COM LIQ63123» e «… ITBMS L63123» salen) o, con Clave, con la misma referencia y el mismo día («VTA-…», «COM-…», «ITB-…»).
// Aquí se une cada una con su depósito y se dice de qué tienda es. Puro; lo guarda `comision-mipos-servidor.ts`.
import type { ParteReparto } from "@/lib/finanzas/reparto-elegido";

export interface LineaMipos {
  id: string;
  fecha: string;
  monto: number;
  descripcion: string;
  referencia: string | null;
}
/** Lo cobrado de cada tienda dentro de un depósito, en centavos. */
export type TiendasDelDeposito = Map<string, number>;
export interface ComisionMipos {
  linea: LineaMipos;
  /** Las tiendas del depósito y su parte (una sola = 100). */
  partes: ParteReparto[];
}

const normal = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();

/** Con qué se une una línea a su depósito, o null si no es de MiPOS. */
export function claveDeMipos(l: LineaMipos): { clave: string; clase: "deposito" | "comision" } | null {
  const d = normal(l.descripcion);
  const liq = d.match(/^\d{6,12} (AFI LIQ|COM LIQ|ITBMS L(?:IQ)?)(\d{6,})/);
  if (liq) return { clave: `liq:${liq[2]}`, clase: liq[1].startsWith("AFI") ? "deposito" : "comision" };
  const clave = d.match(/^(VTA|COM|ITB|ITBMS)-/);
  const referencia = (l.referencia ?? "").replace(/^0+/, "").trim();
  if (clave && referencia) return { clave: `ref:${referencia}|${l.fecha}`, clase: clave[1] === "VTA" ? "deposito" : "comision" };
  return null;
}

/** Cada comisión con las tiendas de su depósito. La que no tiene un depósito ya conciliado con pedidos espera. */
export function comisionesDeMipos(lineas: readonly LineaMipos[], tiendasDe: ReadonlyMap<string, TiendasDelDeposito>): ComisionMipos[] {
  const depositos = new Map<string, Map<string, number>>();
  const sinCompletar = new Set<string>();
  for (const l of lineas) {
    const k = claveDeMipos(l);
    if (!k || k.clase !== "deposito" || l.monto <= 0) continue;
    const suyas = tiendasDe.get(l.id);
    // Con Clave, dos ventas del mismo día comparten referencia: hasta conocer las dos no se sabe el reparto.
    if (!suyas?.size) sinCompletar.add(k.clave);
    const junto = depositos.get(k.clave) ?? new Map<string, number>();
    for (const [t, c] of suyas ?? []) junto.set(t, (junto.get(t) ?? 0) + c);
    depositos.set(k.clave, junto);
  }
  const salida: ComisionMipos[] = [];
  for (const linea of lineas) {
    const k = claveDeMipos(linea);
    if (!k || k.clase !== "comision" || linea.monto >= 0 || sinCompletar.has(k.clave)) continue;
    const partes = enPartes(depositos.get(k.clave) ?? new Map());
    if (partes.length) salida.push({ linea, partes });
  }
  return salida;
}

/** Lo de cada tienda en porcentaje, que suma exactamente 100. */
export function enPartes(tiendas: TiendasDelDeposito): ParteReparto[] {
  const con = [...tiendas].filter(([, c]) => c > 0).sort(([a], [b]) => a.localeCompare(b));
  const total = con.reduce((s, [, c]) => s + c, 0);
  let falta = 100;
  return con.map(([unidadId, c], i) => {
    const porcentaje = i === con.length - 1 ? Math.round(falta * 10_000) / 10_000 : Math.round((c * 1_000_000) / total) / 10_000;
    falta -= porcentaje;
    return { unidadId, porcentaje };
  });
}

/** La tienda principal del movimiento: la que más vendió en el depósito. */
export const tiendaPrincipal = (partes: readonly ParteReparto[]) => [...partes].sort((a, b) => b.porcentaje - a.porcentaje || a.unidadId.localeCompare(b.unidadId))[0].unidadId;

export const mismasPartes = (a: readonly ParteReparto[], b: readonly ParteReparto[]) => {
  const como = (x: readonly ParteReparto[]) => [...x].map((p) => `${p.unidadId}:${p.porcentaje.toFixed(4)}`).sort().join("|");
  return como(a) === como(b);
};
