// Agente de Compras: lo que lee de la base (solo lectura). Mismas fuentes que Compras › Reponer, para que el agente y la pantalla
// digan lo mismo, pero sin sesión de usuario (corre desde el cron). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { numeroOC } from "@/app/(app)/compras/def-compras";
import { ETAPAS_LLEGADA_PUERTO } from "@/lib/compras/etapas-puerto";
import { cargarResumenVentas } from "@/lib/publicaciones/ventas-datos";
import { netas, restarDias } from "@/lib/publicaciones/ventas";
import { cargarFotosDeProductos } from "@/lib/compras/fotos-productos-datos";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { plazoPlausible, VENTANA_DIAS, VENTANA_LARGA, type Llegada, type Lote } from "./motor";

export interface PaisAgente {
  id: string;
  codigo: string;
  nombre: string;
}

/** Etapas con la mercancía ya comprometida (pagada o en producción en adelante): esto sí viene. */
export const ETAPAS_COMPROMETIDAS = ["produccion", "tracking", ...ETAPAS_LLEGADA_PUERTO];
/** Etapas de cotización: todavía no es una compra. No cuenta como mercancía en camino, pero se avisa para no duplicar. */
export const ETAPAS_COTIZACION = ["cotizar", "enviado_cotizacion", "cotizado"];

export interface CompraDeSku {
  numero: string;
  etapa: string;
  unidades: number;
}

export interface GrupoSku {
  sku: { id: string; codigo: string; nombre: string };
  dropiIds: number[];
  /** Netas por día de los últimos 30 días, de la más vieja a la de corte. */
  serie: number[];
  /** Netas por día de los últimos 365 días (para la venta sostenida y la rotación de lotes). */
  serieLarga: number[];
  /** Lo vendido cada día (YYYY-MM-DD → netas), para ver cuánto tardó en venderse cada lote. */
  ventasPorDia: Map<string, number>;
  /** Lotes ya llegados de este SKU en el país. */
  lotes: Lote[];
  /** La foto comercial del producto (la de Producto), si tiene. */
  foto: string | null;
  stock: number;
  /** Alguna de sus publicaciones de Dropi está activa (no archivada). */
  activo: boolean;
  comprometidas: (Llegada & CompraDeSku)[];
  cotizaciones: CompraDeSku[];
  /** Días que tardaron las compras que ya llegaron de este SKU. */
  plazos: number[];
}

export interface DatosPais {
  /** El último día con ventas cargadas (hora de Panamá). */
  corte: string;
  stockLeidoEn: string | null;
  grupos: GrupoSku[];
  /** Productos de Dropi que se venden pero no están vinculados a un SKU del sistema: el agente no puede compararlos con Compras. */
  sinVincular: { nombre: string; netas30: number }[];
  /** Días que tardaron todas las compras del país que ya llegaron. */
  plazosPais: number[];
}

/** Hoy en Panamá (YYYY-MM-DD). */
export const hoyPanama = (ahora = Date.now()) => new Date(ahora - 5 * 3600e3).toISOString().slice(0, 10);

/** Días enteros de `desde` a `hasta` (ambas YYYY-MM-DD). */
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 864e5);

type Fila = Record<string, unknown>;
const uno = <T,>(r: unknown): T | null => (Array.isArray(r) ? ((r[0] as T) ?? null) : ((r as T) ?? null));

/**
 * Todo lo que el agente necesita de un país. `null` si todavía no hay ventas cargadas. Lanza si una consulta falla (la corrida lo
 * registra como error: mejor decir «no pude leer» que decidir con datos a medias).
 */
export async function cargarDatosPais(supabase: SupabaseClient, pais: PaisAgente, hoy: string): Promise<DatosPais | null> {
  const ventas = await cargarResumenVentas(supabase, pais.id);
  if (!ventas) return null;

  const [diasR, pubsR, abiertasR, destinoR, llegadasR] = await Promise.all([
    // Un año de ventas, día por día (la venta sostenida y la rotación de los lotes necesitan más que los últimos 90 días).
    traerTodasConError<Fila>((d, h) =>
      supabase
        .from("dropi_ventas_diarias")
        .select("dropi_producto_id, dia, pedidas, canceladas, rechazadas, devueltas")
        .eq("pais_id", pais.id)
        .gte("dia", restarDias(ventas.corte, VENTANA_LARGA - 1))
        .order("dropi_producto_id")
        .order("dia")
        .range(d, h),
    ),
    traerTodasConError<Fila>((d, h) => supabase.from("dropi_publicaciones").select("dropi_id, skus_maestros(id, codigo, nombre)").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h)),
    leerComprasAbiertas(supabase, (q) => q.eq("pais_id", pais.id)),
    leerComprasAbiertas(supabase, (q) => q.contains("paises_destino", [pais.codigo])),
    traerTodasConError<Fila>((d, h) =>
      supabase
        .from("wms_compras")
        .select("numero, fecha_inicio, creado_en, fecha_llegada, wms_compra_items(sku_maestro_id, cantidad_pedida)")
        .eq("tipo", "pais")
        .eq("pais_id", pais.id)
        .is("anulada_en", null)
        .not("fecha_llegada", "is", null)
        .order("id")
        .range(d, h),
    ),
  ]);
  if (diasR.error) throw new Error("No se pudieron leer las ventas diarias.");
  if (pubsR.error) throw new Error("No se pudieron leer las publicaciones de Dropi.");
  if (abiertasR.error || destinoR.error) throw new Error("No se pudieron leer las compras abiertas.");
  if (llegadasR.error) throw new Error("No se pudieron leer las compras que ya llegaron.");

  // El SKU del sistema de cada producto de Dropi (el vínculo de Gestión de IDs Dropi), igual que Compras › Reponer.
  const skuDe = new Map<number, { id: string; codigo: string; nombre: string }>();
  for (const p of pubsR.data ?? []) {
    const sku = uno<{ id: string; codigo: string; nombre: string }>(p.skus_maestros);
    if (!sku) continue;
    for (const id of String(p.dropi_id ?? "").match(/\d{3,6}/g) ?? []) skuDe.set(Number(id), sku);
  }

  // Netas por día de cada producto de Dropi (un año; las últimas 30 son la ventana corta).
  const dias: string[] = [];
  for (let i = VENTANA_LARGA - 1; i >= 0; i--) dias.push(restarDias(ventas.corte, i));
  const posicion = new Map(dias.map((d, i) => [d, i]));
  const seriePorProducto = new Map<number, number[]>();
  for (const f of diasR.data ?? []) {
    const i = posicion.get(String(f.dia));
    if (i === undefined) continue;
    const id = Number(f.dropi_producto_id);
    const s = seriePorProducto.get(id) ?? Array<number>(VENTANA_LARGA).fill(0);
    s[i] += netas({ pedidas: Number(f.pedidas), canceladas: Number(f.canceladas), rechazadas: Number(f.rechazadas), devueltas: Number(f.devueltas) });
    seriePorProducto.set(id, s);
  }

  // Compras abiertas por código de SKU (sin repetir una compra que sale en las dos lecturas).
  const comprometidas = new Map<string, (Llegada & CompraDeSku)[]>();
  const cotizaciones = new Map<string, CompraDeSku[]>();
  const vistas = new Set<string>();
  for (const c of [...(abiertasR.data ?? []), ...(destinoR.data ?? [])]) {
    const numero = numeroOC(Number(c.numero));
    if (vistas.has(numero)) continue;
    vistas.add(numero);
    const etapa = String(c.etapa);
    const llega = c.fecha_llegada ? diasEntre(hoy, String(c.fecha_llegada).slice(0, 10)) : null;
    const etaDias = llega !== null && llega >= 0 ? llega : null;
    for (const l of (c.wms_compra_items as { cantidad_pedida: number; skus_maestros: unknown }[] | null) ?? []) {
      const codigo = uno<{ codigo: string }>(l.skus_maestros)?.codigo;
      const unidades = Number(l.cantidad_pedida);
      if (!codigo || !(unidades > 0)) continue;
      if (ETAPAS_COMPROMETIDAS.includes(etapa)) comprometidas.set(codigo, [...(comprometidas.get(codigo) ?? []), { numero, etapa, unidades, etaDias }]);
      else if (ETAPAS_COTIZACION.includes(etapa)) cotizaciones.set(codigo, [...(cotizaciones.get(codigo) ?? []), { numero, etapa, unidades }]);
    }
  }

  // Lo que tardó cada compra en llegar (de su inicio a su llegada), en general y por SKU.
  const plazosPais: number[] = [];
  const plazosPorSku = new Map<string, number[]>();
  // Los lotes ya llegados de cada SKU (para ver cuánto tardó en venderse cada uno).
  const lotesPorSku = new Map<string, Lote[]>();
  for (const c of llegadasR.data ?? []) {
    const inicio = String(c.fecha_inicio ?? c.creado_en ?? "").slice(0, 10);
    const llegada = String(c.fecha_llegada ?? "").slice(0, 10);
    if (!inicio || !llegada) continue;
    const items = (c.wms_compra_items as { sku_maestro_id: string; cantidad_pedida: number }[] | null) ?? [];
    for (const l of items) {
      const unidades = Number(l.cantidad_pedida);
      if (unidades > 0) lotesPorSku.set(l.sku_maestro_id, [...(lotesPorSku.get(l.sku_maestro_id) ?? []), { numero: numeroOC(Number(c.numero)), unidades, llegada }]);
    }
    const d = diasEntre(inicio, llegada);
    if (!plazoPlausible(d)) continue;
    plazosPais.push(d);
    for (const l of items) plazosPorSku.set(l.sku_maestro_id, [...(plazosPorSku.get(l.sku_maestro_id) ?? []), d]);
  }
  const fotos = (await cargarFotosDeProductos(supabase)).porId;

  // Un grupo por SKU del sistema (suma todas sus publicaciones de Dropi, como Reponer).
  const grupos = new Map<string, GrupoSku>();
  const sinVincular: DatosPais["sinVincular"] = [];
  for (const r of ventas.resumen.values()) {
    const sku = skuDe.get(r.id);
    if (!sku) {
      if (r.lista === "activo" && r.netas30 > 0) sinVincular.push({ nombre: r.nombre, netas30: r.netas30 });
      continue;
    }
    const g = grupos.get(sku.id) ?? {
      sku,
      dropiIds: [],
      serie: Array<number>(VENTANA_DIAS).fill(0),
      serieLarga: Array<number>(VENTANA_LARGA).fill(0),
      ventasPorDia: new Map<string, number>(),
      lotes: lotesPorSku.get(sku.id) ?? [],
      foto: fotos.get(sku.id) ?? null,
      stock: 0,
      activo: false,
      comprometidas: comprometidas.get(sku.codigo) ?? [],
      cotizaciones: cotizaciones.get(sku.codigo) ?? [],
      plazos: plazosPorSku.get(sku.id) ?? [],
    };
    g.dropiIds.push(r.id);
    g.stock += Math.max(r.stock, 0);
    g.activo ||= r.lista === "activo";
    const s = seriePorProducto.get(r.id);
    if (s) {
      for (let i = 0; i < VENTANA_LARGA; i++) {
        g.serieLarga[i] += s[i];
        if (s[i]) g.ventasPorDia.set(dias[i], (g.ventasPorDia.get(dias[i]) ?? 0) + s[i]);
      }
      for (let i = 0; i < VENTANA_DIAS; i++) g.serie[i] = g.serieLarga[VENTANA_LARGA - VENTANA_DIAS + i];
    }
    grupos.set(sku.id, g);
  }
  sinVincular.sort((a, b) => b.netas30 - a.netas30);
  return { corte: ventas.corte, stockLeidoEn: ventas.stockLeidoEn, grupos: [...grupos.values()], sinVincular, plazosPais };
}

/** Las compras de un país que todavía no llegaron (de cotizar a llegada a puerto), sin las anuladas. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function leerComprasAbiertas(supabase: SupabaseClient, filtro: (q: any) => any) {
  return traerTodasConError<Fila>((d, h) =>
    filtro(
      supabase
        .from("wms_compras")
        .select("numero, etapa, fecha_llegada, wms_compra_items(cantidad_pedida, skus_maestros(codigo))")
        .eq("tipo", "pais")
        .is("anulada_en", null)
        .in("etapa", [...ETAPAS_COMPROMETIDAS, ...ETAPAS_COTIZACION]),
    )
      .order("numero")
      .range(d, h),
  );
}
