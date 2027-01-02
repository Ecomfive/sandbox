import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsuarioActual } from "@/lib/auth";
import { conTtl } from "@/lib/cache-ttl";
import { cargarEnCaminoDatos } from "@/lib/compras/en-camino-datos";
import {
  NOMBRE_PAIS, PAISES_PROVEEDURIA, gananciaPorMes, mesAnterior, resumirEntregas, serieDeUnidades, ultimoDiaDe,
  type CodigoPais, type Entregas, type FilaDropshipperMes, type ProductoPais, type Unidades,
} from "@/lib/desempeno/proveeduria";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { campoVisible } from "@/lib/permisos/afinado";
import { plataformasDePais } from "@/lib/plataformas";
import { dineroPorMes, type DineroDia } from "@/lib/publicaciones/dinero";
import { cargarStockProveedor, stockVigente } from "@/lib/publicaciones/proveedor-datos";
import { agruparProductos, netas, resumirProductos, restarDias, type ProductoDropi, type VentaDia } from "@/lib/publicaciones/ventas";
import { traerDineroPorMes, traerVentasDiarias } from "@/lib/publicaciones/ventas-compactas";
import { NOMBRE_PLATAFORMA_VENTAS, type PlataformaVentas } from "@/lib/publicaciones/ventas-plataformas";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { costosDeProductos } from "@/lib/tienda/costos";
import { cargarVentasPlataforma } from "./datos-plataformas";

// Los datos de Desempeño › Proveeduría, por país y solo lectura. Lo pesado se guarda 5 minutos en el servidor (`conTtl`, separado por espacio): cambia cuando se
// actualiza Dropi. Lo que depende de la persona (en camino, según su alcance en Compras, y si ve costos) nunca se guarda.

const TTL_MS = 5 * 60 * 1000;
type Fila = Record<string, unknown>;
const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** El id de cada país de Proveeduría. */
const idsDePaises = conTtl(
  TTL_MS,
  () => "paises",
  async (_: string, supabase: SupabaseClient): Promise<Partial<Record<CodigoPais, string>>> => {
    const { data } = await supabase.from("paises").select("id, codigo").in("codigo", [...PAISES_PROVEEDURIA]);
    return Object.fromEntries((data ?? []).map((p) => [p.codigo, p.id]));
  },
  { esValido: (r) => Object.keys(r).length > 0 },
);

export interface PaisProveeduria {
  codigo: CodigoPais;
  nombre: string;
  id: string;
}

/** Los países que se miran: los de Proveeduría que la persona puede ver y, con `?pais=`, solo ese. */
export async function paisesProveeduria(supabase: SupabaseClient, permitidos: string[] | null, pedido: string | undefined): Promise<{ suyos: PaisProveeduria[]; mirados: PaisProveeduria[]; elegido: CodigoPais | null }> {
  const ids = await idsDePaises("paises", supabase);
  const suyos = PAISES_PROVEEDURIA.filter((c) => ids[c] && puedeVerPais(permitidos, c)).map((c) => ({ codigo: c, nombre: NOMBRE_PAIS[c], id: ids[c]! }));
  const elegido = suyos.find((p) => p.codigo === pedido) ?? (suyos.length === 1 ? suyos[0] : null);
  return { suyos, mirados: elegido ? [elegido] : suyos, elegido: elegido?.codigo ?? null };
}

/** Si ve lo que costó la mercancía: lo que en Compras se le esconde a su rol tampoco se le muestra aquí. */
export const veCostosDeCompra = (u: Pick<UsuarioActual, "afinado">): boolean => ["unitario", "monto"].every((c) => campoVisible(u.afinado.compras, c));

export interface VentasPais {
  /** El último día leído de Dropi. */
  corte: string;
  plataformas: { nombre: string; netas30: number; antes: number; hasta: string | null }[];
  serie: { meses: Record<string, Unidades>; dias: ({ dia: string } & Unidades)[] };
  /** Un renglón por producto del sistema, con sus publicaciones de todas las plataformas juntas (lo que no está vinculado va suelto). */
  productos: ProductoPais[];
}

const ventasGuardadas = conTtl(
  TTL_MS,
  (paisId: string) => paisId,
  async (paisId: string, supabase: SupabaseClient, codigo: CodigoPais): Promise<VentasPais | null> => {
    const { data: carga, error } = await supabase.from("dropi_ventas_cargas").select("corte").eq("pais_id", paisId).order("corte", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    if (!carga) return null;
    const corte = new Date(new Date(carga.corte as string).getTime() - 5 * 3600e3).toISOString().slice(0, 10);
    const otras = plataformasDePais(codigo)
      .map((p) => p.id)
      .filter((p): p is PlataformaVentas => p !== "dropi" && p in NOMBRE_PLATAFORMA_VENTAS);
    const [filasProductos, diasR, pubs, stock, ...extras] = await Promise.all([
      traerTodasLasFilas<Fila>((d, h) => supabase.from("dropi_ventas_productos").select("dropi_producto_id, nombre, lista, privado, variable, stock, primera_venta, ultima_venta").eq("pais_id", paisId).order("dropi_producto_id").range(d, h)),
      traerVentasDiarias(supabase, paisId, corte),
      traerTodasLasFilas<Fila>((d, h) => supabase.from("dropi_publicaciones").select("dropi_id, sku_maestro_id, skus_maestros(codigo, nombre)").eq("pais_id", paisId).not("sku_maestro_id", "is", null).order("id").range(d, h)),
      cargarStockProveedor(supabase, paisId),
      ...otras.map(async (p) => ({ p, datos: await cargarVentasPlataforma(supabase, paisId, p) })),
    ]);
    if (diasR.error) throw diasR.error;

    const skuDe = new Map<number, { clave: string; nombre: string }>();
    const idDeSku = new Map<string, string>();
    for (const p of pubs) {
      const sku = uno(p.skus_maestros as { codigo: string; nombre: string | null } | null);
      if (!sku?.codigo) continue;
      idDeSku.set(sku.codigo, String(p.sku_maestro_id));
      for (const id of String(p.dropi_id ?? "").match(/\d{3,6}/g) ?? []) skuDe.set(Number(id), { clave: sku.codigo, nombre: sku.nombre || sku.codigo });
    }
    const productos: ProductoDropi[] = filasProductos.map((p) => ({
      id: Number(p.dropi_producto_id),
      nombre: p.nombre as string,
      lista: p.lista === "archivado" ? "archivado" : "activo",
      privado: !!p.privado,
      variable: !!p.variable,
      stock: stockVigente(Number(p.dropi_producto_id), Number(p.stock), stock?.stock),
      primeraVenta: (p.primera_venta as string | null) ?? null,
      ultimaVenta: (p.ultima_venta as string | null) ?? null,
    }));
    const dias: VentaDia[] = (diasR.data ?? []).map((d) => ({
      producto: Number(d.dropi_producto_id),
      dia: d.dia as string,
      pedidas: Number(d.pedidas),
      ordenes: Number(d.ordenes),
      canceladas: Number(d.canceladas),
      rechazadas: Number(d.rechazadas),
      devueltas: Number(d.devueltas),
    }));
    const treinta = (l: VentaDia[]) => {
      const [a, b] = [restarDias(corte, 29), restarDias(corte, 59)];
      let netas30 = 0;
      let antes = 0;
      for (const d of l) {
        if (d.dia > corte) continue;
        if (d.dia >= a) netas30 += netas(d);
        else if (d.dia >= b) antes += netas(d);
      }
      return { netas30, antes };
    };
    const plataformas: VentasPais["plataformas"] = [{ nombre: "Dropi", ...treinta(dias), hasta: corte }];
    for (const { p, datos } of extras) {
      if (!datos?.ultimoDia) continue;
      plataformas.push({ nombre: NOMBRE_PLATAFORMA_VENTAS[p], ...treinta(datos.dias), hasta: datos.ultimoDia });
      productos.push(...datos.productos);
      for (const d of datos.dias) dias.push(d);
      for (const [id, sku] of datos.skuDe) skuDe.set(id, { clave: sku.codigo, nombre: sku.nombre });
    }

    const grupos = agruparProductos(productos, dias, (id) => skuDe.get(id) ?? null);
    const resumen = resumirProductos(grupos.productos, grupos.dias, corte);
    const claveDe = (id: number) => grupos.clave.get(id) ?? null;
    const sinId = [...new Set(resumen.map((r) => claveDe(r.id)).filter((c): c is string => !!c && !idDeSku.has(c)))];
    for (let i = 0; i < sinId.length; i += 100) {
      const { data } = await supabase.from("skus_maestros").select("id, codigo").in("codigo", sinId.slice(i, i + 100));
      for (const s of data ?? []) idDeSku.set(s.codigo as string, s.id as string);
    }
    const costos = await costosDeProductos(supabase, [...idDeSku.values()], paisId);
    return {
      corte,
      plataformas,
      serie: serieDeUnidades(dias, corte),
      productos: resumen.map((r) => {
        const sku = claveDe(r.id);
        const skuId = sku ? (idDeSku.get(sku) ?? null) : null;
        return {
          nombre: r.nombre,
          sku,
          skuId,
          activo: r.lista === "activo",
          stock: r.stock,
          netas30: r.netas30,
          antes: r.netas30Antes,
          diasInventario: r.diasInventario,
          costo: skuId ? (costos.get(skuId)?.costo ?? null) : null,
        };
      }),
    };
  },
  { esValido: (r) => r !== null },
);

export type ConVentas = PaisProveeduria & { ventas: VentasPais };

/** Las ventas de cada país; `fallaron` son los que no se pudieron leer y `sinVentas` los que no tienen ninguna cargada. Sin permiso de costos, los productos van sin su costo. */
export async function cargarVentas(supabase: SupabaseClient, paises: PaisProveeduria[], verCostos: boolean): Promise<{ paises: ConVentas[]; fallaron: string[]; sinVentas: string[] }> {
  const r = await Promise.allSettled(paises.map((p) => ventasGuardadas(p.id, supabase, p.codigo)));
  const listos: ConVentas[] = [];
  const fallaron: string[] = [];
  const sinVentas: string[] = [];
  r.forEach((x, i) => {
    const p = paises[i];
    if (x.status === "rejected") {
      console.error(`Proveeduría: no se leyeron las ventas de ${p.codigo}`, x.reason);
      fallaron.push(p.nombre);
    } else if (!x.value) sinVentas.push(p.nombre);
    else listos.push({ ...p, ventas: verCostos ? x.value : { ...x.value, productos: x.value.productos.map((q) => ({ ...q, costo: null })) } });
  });
  return { paises: listos, fallaron, sinVentas };
}

export type ProductoConCamino = ProductoPais & { camino: number };

/** Los productos del país con las unidades que vienen en camino, según lo que la persona ve en Compras. */
export async function conEnCamino(supabase: SupabaseClient, usuario: UsuarioActual, p: ConVentas): Promise<ProductoConCamino[]> {
  const { porProducto } = await cargarEnCaminoDatos(supabase, usuario, p.id);
  return p.ventas.productos.map((x) => ({ ...x, camino: x.skuId ? (porProducto.get(x.skuId) ?? []).reduce((t, a) => t + a.unidades, 0) : 0 }));
}

const entregasGuardadas = conTtl(TTL_MS, (clave: string) => clave, async (_clave: string, supabase: SupabaseClient, paisId: string, mes: string): Promise<Entregas> => {
  const [desde, hasta] = [`${mes}-01`, ultimoDiaDe(mes)];
  const r = await supabase.rpc("ordenes_por_estado", { p_pais: paisId, p_desde: desde, p_hasta: hasta });
  if (!r.error) return resumirEntregas(((r.data ?? []) as Fila[]).map((x) => ({ transportadora: (x.transportadora as string | null) ?? null, estado: String(x.estado ?? ""), ordenes: Number(x.ordenes) })));
  // Sin la migración 1280 se cuentan aquí.
  const filas = await traerTodasLasFilas<{ estado: string | null; transportadora: string | null }>((d, h) =>
    supabase.from("ordenes").select("estado, transportadora").eq("pais_id", paisId).gte("fecha", desde).lte("fecha", hasta).order("id").range(d, h),
  );
  return resumirEntregas(filas.map((x) => ({ transportadora: x.transportadora, estado: String(x.estado ?? ""), ordenes: 1 })));
});

/** Cómo terminaron los pedidos de Dropi del mes anterior al que se mira (los del propio mes todavía van en camino). */
export const cargarEntregas = (supabase: SupabaseClient, paisId: string, mes: string): Promise<Entregas | null> => {
  const m = mesAnterior(mes);
  return entregasGuardadas(`${paisId}|${m}`, supabase, paisId, m).catch(() => null);
};

const dropshippersGuardados = conTtl(TTL_MS, (paisId: string) => paisId, async (paisId: string, supabase: SupabaseClient): Promise<{ filas: FilaDropshipperMes[]; nombres: Map<number, string> }> => {
  const [meses, cuentas] = await Promise.all([
    traerTodasLasFilas<Fila>((d, h) =>
      supabase.from("dropi_ventas_dropshipper_mes").select("dropi_usuario_id, mes, pedidas, no_efectivas").eq("pais_id", paisId).order("mes").order("dropi_usuario_id").order("dropi_producto_id").range(d, h),
    ),
    traerTodasLasFilas<Fila>((d, h) => supabase.from("dropi_ventas_dropshippers").select("dropi_usuario_id, nombre").eq("pais_id", paisId).order("dropi_usuario_id").range(d, h)),
  ]);
  return {
    filas: meses.map((x) => ({ usuario: Number(x.dropi_usuario_id), mes: String(x.mes).slice(0, 7), pedidas: Number(x.pedidas), noEfectivas: Number(x.no_efectivas) })),
    nombres: new Map(cuentas.map((x) => [Number(x.dropi_usuario_id), String(x.nombre ?? "")])),
  };
});
export const cargarDropshippers = (supabase: SupabaseClient, paisId: string) => dropshippersGuardados(paisId, supabase).catch(() => null);

const gananciasGuardadas = conTtl(TTL_MS, () => "ganancias", async (_: string, supabase: SupabaseClient): Promise<Map<string, Record<string, number>>> => {
  const [filas, tasas] = await Promise.all([
    traerTodasLasFilas<Fila>((d, h) => supabase.from("fin_dropi_mensual").select("periodo, pais_id, plataforma, moneda, ganancias").order("periodo").order("pais_id").order("plataforma").range(d, h)),
    traerTodasLasFilas<Fila>((d, h) => supabase.from("tipos_cambio").select("moneda, fecha, por_usd").in("moneda", ["CRC", "MXN"]).order("fecha").order("moneda").range(d, h)),
  ]);
  const t = tasas.map((x) => ({ moneda: String(x.moneda), fecha: String(x.fecha), porUsd: Number(x.por_usd) }));
  const porPais = new Map<string, { mes: string; moneda: string; ganancia: number }[]>();
  for (const f of filas) porPais.set(String(f.pais_id), [...(porPais.get(String(f.pais_id)) ?? []), { mes: String(f.periodo).slice(0, 7), moneda: String(f.moneda), ganancia: Number(f.ganancias) }]);
  return new Map([...porPais].map(([pais, l]) => [pais, gananciaPorMes(l, t)]));
});
/** Lo que pagó Dropi cada mes, en dólares, por id de país. */
export const cargarGanancias = (supabase: SupabaseClient) => gananciasGuardadas("ganancias", supabase).catch(() => new Map<string, Record<string, number>>());

export type UtilidadMes = { mes: string; ordenes: number; ganancia: number; comision: number; coste: number; descuentos: number; utilidad: number };
/** La utilidad de cada mes completo del Excel de la oficina (migración 0130) y hasta qué día llega; null si el país no lo tiene. */
export const cargarUtilidad = conTtl(TTL_MS, (paisId: string) => paisId, async (paisId: string, supabase: SupabaseClient): Promise<{ hasta: string; meses: UtilidadMes[] } | null> => {
  const [filas, { data: carga }] = await Promise.all([
    traerDineroPorMes(supabase, paisId),
    supabase.from("dropi_ventas_dinero_cargas").select("hasta").eq("pais_id", paisId).order("cargado_en", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (filas.error || !carga || !filas.data?.length) return null;
  const hasta = String(carga.hasta).slice(0, 10);
  const dias: DineroDia[] = filas.data.map((d) => ({
    producto: Number(d.dropi_producto_id),
    dia: String(d.dia),
    entregadas: Number(d.entregadas),
    unidades: Number(d.unidades),
    ganancia: Number(d.ganancia),
    comision: Number(d.comision),
    coste: Number(d.coste),
    descuentos: Number(d.descuentos),
  }));
  const meses = [...dineroPorMes(dias)].sort(([a], [b]) => a.localeCompare(b)).filter(([m]) => hasta >= ultimoDiaDe(m));
  return meses.length ? { hasta, meses: meses.map(([mes, x]) => ({ mes, ordenes: x.entregadas, ganancia: x.ganancia, comision: x.comision, coste: x.coste, descuentos: x.descuentos, utilidad: x.utilidad })) } : null;
});

/** Las metas de cada país (migración 1280); `listas` es false si falta la migración. */
export async function cargarMetas(supabase: SupabaseClient, paisIds: string[]): Promise<{ listas: boolean; porPais: Map<string, { mes: string; netas: number }[]> }> {
  const porPais = new Map<string, { mes: string; netas: number }[]>();
  if (!paisIds.length) return { listas: true, porPais };
  const { data, error } = await supabase.from("desempeno_metas").select("pais_id, mes, netas").in("pais_id", paisIds);
  if (error) return { listas: false, porPais };
  for (const m of data ?? []) porPais.set(m.pais_id as string, [...(porPais.get(m.pais_id as string) ?? []), { mes: String(m.mes), netas: Number(m.netas) }]);
  return { listas: true, porPais };
}
