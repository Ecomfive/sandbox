/**
 * Droplatam (mx.droplatam.com.br, México; 4 dic 2026, pedido de Hernán): lo que mandan los lectores de Dropi corridos en la pestaña de Droplatam, revisado. Droplatam es
 * Dropi México con otra marca: la lectura tiene la forma de la de Dropi. Viene de una página de internet: nada se da por bueno sin revisarlo. Sin base ni red, con prueba
 * (lectura.test.ts).
 * - **Productos** (el archivo `stock` de `dropiDiario`): los de la cuenta, activos y archivados, con su stock por bodega y, de los privatizados, a qué dropshipper y
 *   cuántas unidades.
 * - **Ventas** (`resumen` y `movimientos` de `ventasDropi`, el historial de existencias): por producto y día, por dropshipper y, de cada producto, lo vendido en 30
 *   días por cada dropshipper (para «Verificar con dropshipper»). Se arma con `armarVentas`, lo mismo que Dropi.
 */

import { armarVentas, HORAS_DETRAS_UTC, type MovimientosDropi, type ResumenDropi } from "@/lib/dropi-actualizar/ingerir-ventas";
import { galeriaDeProducto } from "@/lib/publicaciones/fotos-dropi";
import { netas, restarDias } from "@/lib/publicaciones/ventas";

/** Droplatam solo está en México. */
export const PAIS_DE_DROPLATAM = "MX";

export interface LecturaProductosDroplatam {
  tipo: "nuestros";
  pais: string;
  inicio: string;
  productos: unknown[];
}

export interface PrivatizacionDroplatam {
  /** El id del dropshipper en Dropi México. */
  usuario: number;
  nombre: string;
  correo: string | null;
  stock: number;
}

export interface ProductoDroplatam {
  dropiId: string;
  nombre: string;
  tipo: string | null;
  categoria: string | null;
  precio: number | null;
  precioSugerido: number | null;
  stock: number;
  stockPrivado: number;
  bodegas: { nombre: string; stock: number }[];
  privatizaciones: PrivatizacionDroplatam[];
  privado: boolean;
  archivado: boolean;
  fotoUrl: string | null;
  creado: string | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const lista = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const texto = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : null);
const entero = (v: unknown): number => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const monto = (v: unknown): number | null => {
  const n = Number(v);
  return v !== null && v !== "" && Number.isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) / 100 : null;
};
const fecha = (v: unknown): string | null => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** Las privatizaciones de un producto: a quién están reservadas sus unidades (sin las vacías), juntando las variaciones de un mismo dropshipper. */
export function privatizacionesDe(p: Obj): PrivatizacionDroplatam[] {
  const m = new Map<number, PrivatizacionDroplatam>();
  for (const x of lista(obj(p.detalle_privado).private_product_inventories)) {
    const u = obj(x.user);
    const usuario = entero(x.user_id ?? u.id);
    const stock = entero(x.stock);
    if (!usuario || !stock) continue;
    const nombre = [texto(u.name, 80), texto(u.surname, 80)].filter(Boolean).join(" ") || `Usuario ${usuario}`;
    const previa = m.get(usuario);
    m.set(usuario, { usuario, nombre: previa?.nombre ?? nombre, correo: previa?.correo ?? texto(x.email ?? u.email, 120), stock: (previa?.stock ?? 0) + stock });
  }
  return [...m.values()].sort((a, b) => b.stock - a.stock || a.nombre.localeCompare(b.nombre));
}

/** Los productos de la lectura, revisados y sin repetir (Dropi a veces repite uno en dos páginas). */
export function productosDeLectura(productos: unknown[]): ProductoDroplatam[] {
  const vistos = new Map<string, ProductoDroplatam>();
  for (const p of lista(productos)) {
    const id = entero(p.id);
    const nombre = texto(p.name, 300);
    if (!id || !nombre || vistos.has(String(id))) continue;
    const bodegas = lista(p.warehouses)
      .map((w) => ({ nombre: texto(w.name, 120) ?? "Bodega", stock: entero(w.stock) }))
      .filter((w) => w.stock > 0);
    const privatizaciones = privatizacionesDe(p);
    const stockLista = Number(p.total_stock);
    vistos.set(String(id), {
      dropiId: String(id),
      nombre,
      tipo: texto(p.type, 20),
      categoria:
        lista(p.categories)
          .map((c) => texto(c.name, 80))
          .filter(Boolean)
          .join(", ") || null,
      precio: monto(p.sale_price),
      precioSugerido: monto(p.suggested_price),
      stock: Number.isFinite(stockLista) && stockLista >= 0 ? Math.round(stockLista) : bodegas.reduce((a, w) => a + w.stock, 0),
      stockPrivado: Math.max(entero(p.private_stock), privatizaciones.reduce((a, x) => a + x.stock, 0)),
      bodegas,
      privatizaciones,
      privado: p.private_product === true || obj(p.detalle_privado).privated_product === true,
      archivado: p.archivado === true,
      fotoUrl: galeriaDeProducto(p, "mx")[0]?.url ?? null,
      creado: fecha(p.created_at),
    });
  }
  return [...vistos.values()];
}

export interface VentaDropshipperProducto {
  usuario: number;
  nombre: string;
  /** Pedidas menos canceladas, rechazadas y devueltas en los últimos 30 días (hasta el corte). */
  netas30: number;
}

/**
 * Las ventas de Droplatam: las filas por producto y día (para `plataforma_ventas_diarias`: salidas = pedidas; devueltas = canceladas, rechazadas y devueltas),
 * los dropshippers y, de cada producto, lo vendido por cada dropshipper en 30 días. La devolución o cancelación se le carga a quien creó la orden, como en Dropi.
 */
export function ventasDroplatam(M: MovimientosDropi, R: ResumenDropi, paisId: string) {
  const horas = HORAS_DETRAS_UTC[PAIS_DE_DROPLATAM];
  const a = armarVentas(M, R, paisId, horas);
  const diarias = (a.diarias as { dropi_producto_id: number; dia: string; pedidas: number; canceladas: number; rechazadas: number; devueltas: number }[])
    .map((d) => ({ producto_id: String(d.dropi_producto_id), dia: d.dia, salidas: d.pedidas, devueltas: d.canceladas + d.rechazadas + d.devueltas }))
    .filter((d) => d.salidas > 0 || d.devueltas > 0);

  const diaPais = (utc: string) => new Date(new Date(`${utc}:00Z`).getTime() - horas * 3600e3).toISOString().slice(0, 10);
  const desde30 = restarDias(a.corteFecha, 29);
  const porProducto = new Map<string, VentaDropshipperProducto[]>();
  for (const [producto, movs] of Object.entries(M.movimientos ?? {})) {
    const clase = (i: number) => M.clases[i];
    const creador = new Map(movs.filter((m) => clase(m[1]) === "pedido" && m[4] !== null && m[5] !== null).map((m) => [m[4]!, m[5]!]));
    const suma = new Map<number, number>();
    for (const m of movs) {
      const c = clase(m[1]);
      if (c !== "pedido" && c !== "cancelada" && c !== "rechazada" && c !== "devolucion") continue;
      const dia = diaPais(m[3]);
      if (dia < desde30 || dia > a.corteFecha) continue;
      const quien = c === "pedido" ? m[5] : m[4] !== null ? (creador.get(m[4]) ?? null) : null;
      if (quien === null) continue;
      suma.set(quien, (suma.get(quien) ?? 0) + (c === "pedido" ? 1 : -1) * m[2]);
    }
    if (suma.size)
      porProducto.set(
        producto,
        [...suma].map(([usuario, n]) => ({ usuario, nombre: M.usuarios[String(usuario)] ?? `Usuario ${usuario}`, netas30: n })).sort((x, y) => y.netas30 - x.netas30),
      );
  }
  const dropshippers = (a.dropshippers as Obj[]).map((d) => ({
    dropi_usuario_id: Number(d.dropi_usuario_id),
    nombre: String(d.nombre ?? "").slice(0, 200) || `Usuario ${d.dropi_usuario_id}`,
    pedidas: Number(d.pedidas) || 0,
    ordenes: Number(d.ordenes) || 0,
    no_efectivas: Number(d.no_efectivas) || 0,
    netas_30d: Number(d.netas_30d) || 0,
    productos: Number(d.productos) || 0,
    ultima_venta: typeof d.ultima_orden === "string" ? d.ultima_orden : null,
  }));
  return { corteFecha: a.corteFecha, diarias, dropshippers, porProducto, movimientos: a.movimientos, netasTotal: a.diarias.reduce((s, d) => s + netas(d as never), 0) };
}

export interface PrivatizacionConVentas extends PrivatizacionDroplatam {
  /** Lo vendido por ese dropshipper en 30 días; null sin lectura de ventas. */
  netas30: number | null;
  /** Con unidades reservadas, el producto no es nuevo y sin ventas en 30 días: hay que preguntarle. */
  verificar: boolean;
}

/** Cada privatización con las ventas de su dropshipper y si hay que verificarla (la regla de Dropi: privatizado y sin ventas en 30 días, si el producto no es nuevo). */
export function privatizacionesConVentas(
  privatizaciones: PrivatizacionDroplatam[],
  ventas: VentaDropshipperProducto[] | null,
  creado: string | null,
  hoy: string,
  reglas: { dias_nuevo: number },
): PrivatizacionConVentas[] {
  const dias = creado ? (Date.parse(`${hoy}T12:00:00Z`) - Date.parse(creado)) / 86_400_000 : Infinity;
  return privatizaciones.map((p) => {
    const netas30 = ventas ? (ventas.find((v) => v.usuario === p.usuario)?.netas30 ?? 0) : null;
    return { ...p, netas30, verificar: netas30 !== null && p.stock > 0 && dias >= reglas.dias_nuevo && netas30 <= 0 };
  });
}

/** Lo guardado en la base, sin confiar en la forma. */
export function normalizarPrivatizaciones(v: unknown): PrivatizacionDroplatam[] {
  return lista(v)
    .map((x) => ({ usuario: entero(x.usuario), nombre: texto(x.nombre, 160) ?? "", correo: texto(x.correo, 120), stock: entero(x.stock) }))
    .filter((x) => x.usuario && x.nombre);
}

export function normalizarVentasDropshippers(v: unknown): VentaDropshipperProducto[] {
  return lista(v)
    .map((x) => ({ usuario: entero(x.usuario), nombre: texto(x.nombre, 160) ?? "", netas30: Math.round(Number(x.netas30) || 0) }))
    .filter((x) => x.usuario);
}
