// Anuncios Meta › la venta y el costo de cada producto de las campañas, desde los pedidos de la tienda y Compras (27 nov 2026, pedido de Hernán). Solo lee. La cuenta es de `rentabilidad.ts`.
//
// Se usan los pedidos **entregados** de un solo producto (así el total del pedido es lo que de verdad se cobró por ese producto; con menos de 5, los que no se anularon). Las unidades de un «2x1» o un pack del mismo producto (por sus componentes o, sin ellos, por su nombre)
// salen de `unidadesDeLinea`; un combo de productos distintos, de sus componentes por la cantidad. El costo por unidad es el promedio de Compras del producto suelto (`costosDeProductos`, el mismo de Gestión de tienda); si no hay, el costo de la Matriz de esa línea.

import type { SupabaseClient } from "@supabase/supabase-js";
import { costosDeProductos } from "@/lib/tienda/costos";
import { economiaDe, unidadesDeLinea, unidadesPorNombre, MIN_PEDIDOS_RENTABILIDAD, type EconomiaProducto, type FuenteCosto, type PedidoEconomia } from "./rentabilidad";

/** Una línea de pedido, como la lee el análisis. */
export interface LineaVenta {
  orden: string;
  producto: string;
  cantidad: number;
  servicio: boolean;
  sku: string | null;
  costoMatriz: number | null;
  total: number | null;
  /** El pedido se entregó (esos dicen lo que de verdad se cobró). */
  entregado: boolean;
  /** Cancelado o sin gestionar: no dice nada de la venta. */
  anulado: boolean;
  fecha: string | null;
  /** El producto al que pertenece la línea (`agruparVentas`). */
  grupo: string;
}

const trozos = <T>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

/** La venta y el costo de cada producto pedido (por la llave de su grupo). Nunca lanza: lo que falla queda sin costo. */
export async function economiaDeProductos(supabase: SupabaseClient, paisId: string, lineas: readonly LineaVenta[], grupos: ReadonlySet<string>): Promise<Map<string, EconomiaProducto>> {
  // Los pedidos de un solo producto que no se anularon.
  const porOrden = new Map<string, LineaVenta[]>();
  for (const l of lineas) if (!l.servicio && l.producto && !l.anulado) porOrden.set(l.orden, [...(porOrden.get(l.orden) ?? []), l]);
  const solos: (LineaVenta & { clave: string })[] = [];
  for (const ls of porOrden.values()) {
    if (ls.length !== 1 || !ls[0].total || ls[0].total <= 0 || !grupos.has(ls[0].grupo)) continue;
    solos.push({ ...ls[0], clave: ls[0].grupo });
  }
  if (!solos.length) return new Map();

  // Combos: cuántas unidades de qué producto suelto trae cada uno.
  const skus = [...new Set(solos.map((l) => l.sku).filter((s): s is string => !!s))];
  const tipo = new Map<string, string>();
  const componentes = new Map<string, { id: string; cantidad: number }[]>();
  try {
    for (const parte of trozos(skus, 150)) {
      const { data } = await supabase.from("skus_maestros").select("id, tipo").in("id", parte);
      for (const s of data ?? []) tipo.set(String(s.id), String(s.tipo ?? ""));
    }
    const combos = skus.filter((s) => tipo.get(s) === "combo" || tipo.get(s) === "compuesto");
    for (const parte of trozos(combos, 150)) {
      const { data } = await supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").in("combo_id", parte);
      for (const c of data ?? []) componentes.set(String(c.combo_id), [...(componentes.get(String(c.combo_id)) ?? []), { id: String(c.componente_id), cantidad: Number(c.cantidad) || 1 }]);
    }
  } catch {
    // Sin catálogo, cada línea cuenta por su nombre.
  }
  /** De qué productos sueltos está hecha la línea: `veces` por lo que trae cada parte. */
  const partesDe = (l: LineaVenta): { partes: { id: string | null; cantidad: number }[]; veces: number } => {
    const comp = l.sku ? componentes.get(l.sku) : undefined;
    // Un combo de productos distintos: sus componentes, por la cantidad.
    if (comp && (comp.length > 1 || (comp.length === 1 && comp[0].cantidad < 2))) return { partes: comp, veces: l.cantidad };
    const suelto = comp?.[0];
    const porOferta = suelto ? suelto.cantidad : unidadesPorNombre(l.producto);
    const veces = unidadesDeLinea(l.cantidad, porOferta, !!suelto);
    return { partes: [{ id: suelto ? suelto.id : l.sku, cantidad: 1 }], veces };
  };

  const sueltos = [...new Set(solos.flatMap((l) => partesDe(l).partes.map((p) => p.id)).filter((s): s is string => !!s))];
  let costos = new Map<string, { costo: number; fuente: "promedio_pais" | "promedio_todos" }>();
  try {
    costos = await costosDeProductos(supabase, sueltos, paisId);
  } catch {
    // Sin Compras, queda el costo de la Matriz.
  }

  const porClave = new Map<string, (PedidoEconomia & { entregado: boolean; fecha: string | null })[]>();
  for (const l of solos) {
    const { partes, veces } = partesDe(l);
    const unidades = veces * partes.reduce((t, p) => t + p.cantidad, 0);
    let costo: number | null = null;
    let fuente: FuenteCosto | null = null;
    let costoUnitario: number | null = null;
    const deCompras = partes.map((p) => (p.id ? costos.get(p.id) : undefined));
    if (deCompras.every(Boolean)) {
      costo = veces * partes.reduce((t, p, i) => t + p.cantidad * deCompras[i]!.costo, 0);
      fuente = deCompras.some((c) => c!.fuente === "promedio_todos") ? "compras_todos" : "compras_pais";
      costoUnitario = partes.length === 1 ? Math.round(deCompras[0]!.costo * 100) / 100 : null;
    } else if (l.costoMatriz !== null && l.costoMatriz > 0) {
      // El costo de la Matriz es el de la línea entera (no se multiplica por la cantidad).
      costo = l.costoMatriz;
      fuente = "matriz";
      costoUnitario = unidades > 0 ? Math.round((l.costoMatriz / unidades) * 100) / 100 : null;
    }
    porClave.set(l.clave, [...(porClave.get(l.clave) ?? []), { venta: l.total ?? 0, unidades, costo, fuente, costoUnitario, entregado: l.entregado, fecha: l.fecha }]);
  }
  // Con 5 entregados o más, solo ellos; un producto nuevo todavía no los tiene y se calcula con sus pedidos sin anular, avisándolo.
  return new Map(
    [...porClave].map(([clave, todos]) => {
      const entregados = todos.filter((p) => p.entregado);
      const usados = entregados.length >= MIN_PEDIDOS_RENTABILIDAD ? entregados : todos;
      const fechas = usados.map((p) => p.fecha).filter((f): f is string => !!f).sort();
      return [clave, { ...economiaDe(clave, usados), entregados: entregados.length, desde: fechas[0] ?? null, hasta: fechas.at(-1) ?? null, conPendientes: usados !== entregados }];
    }),
  );
}
