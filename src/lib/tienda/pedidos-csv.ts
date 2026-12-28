// El archivo de pedidos que se exporta desde Shopify (Pedidos › Exportar › CSV) → los pedidos del sistema (28 dic 2026, pedido de María José y Hernán:
// ClickSi todavía no tiene su Shopify conectado y sus entregas de ciudad salían sin cliente, teléfono, dirección ni producto en la app del repartidor).
// Cada pedido del archivo se arma con la misma forma que manda la Admin API y pasa por `ordenDeShopify`: la misma llave y el mismo guardado, así que al
// conectar el Shopify la lectura directa actualiza estos pedidos y no los duplica. Lógica pura, con prueba en `pedidos-csv.test.ts`.

import { ordenDeShopify } from "../finanzas/shopify";
import { validarOrden } from "../ventas/guardar";
import type { OrdenVenta } from "../ventas/matriz";

/** Pedidos por envío: al entrar por primera vez, cada uno guarda su fase aparte (con más, la acción podría pasarse del tiempo). */
export const LOTE_PEDIDOS_CSV = 50;
/** Lo mismo que lee la primera conexión con Shopify: lo anterior ya vino de la Matriz. */
export const DIAS_PEDIDOS_CSV = 60;
export const MAX_ARCHIVO_CSV = 40_000_000;

/** Un pedido con la forma de la Admin API de Shopify (solo lo que usa `ordenDeShopify`). */
export type PedidoCsv = Record<string, unknown> & { name: string; created_at: string };

export interface LecturaCsv {
  pedidos: PedidoCsv[];
  /** Pedidos que no se pudieron leer (sin fecha o sin productos), por su número. */
  descartados: string[];
  /** Pedidos de hace más de `DIAS_PEDIDOS_CSV` días: no se suben. */
  viejos: number;
  desde: string;
  hasta: string;
  sinTelefono: number;
  sinDireccion: number;
}

/** Las celdas de un CSV: comillas dobles, saltos de línea dentro de una celda, y coma, punto y coma o tabulador entre celdas. */
export function celdasCsv(texto: string): string[][] {
  const t = texto.replace(/^\uFEFF/, "");
  const primera = t.slice(0, t.search(/\r?\n|$/));
  const separador = [",", ";", "\t"].map((s) => [s, primera.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let dentro = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dentro) {
      if (c !== '"') celda += c;
      else if (t[i + 1] === '"') {
        celda += '"';
        i++;
      } else dentro = false;
    } else if (c === '"') dentro = true;
    else if (c === separador) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n") {
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
    } else if (c !== "\r") celda += c;
  }
  if (celda || fila.length) filas.push([...fila, celda]);
  return filas.filter((f) => f.some((x) => x.trim()));
}

/** «2026-12-15 10:23:11 -0500» (la hora de la tienda) como momento ISO; null si no tiene esa forma. */
export function momentoCsv(v: string | undefined): string | null {
  const m = (v ?? "").trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}) ?([+-]\d{2}):?(\d{2})$/);
  if (!m) return null;
  const ms = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Las letras del número de pedido («#CS21643» → «CS»): cada tienda usa las suyas. */
export const letrasDePedido = (numero: string) => (numero.trim().toUpperCase().match(/^#?([A-Z]*)\d+/)?.[1] ?? "");

const COLUMNAS = ["Name", "Created at", "Total", "Lineitem name", "Lineitem quantity", "Shipping Name", "Shipping Phone", "Shipping Address1"];

/** Lee el archivo exportado de Shopify. Los pedidos con varios productos vienen en varias filas con el mismo «Name»; solo la primera trae lo demás. */
export function leerPedidosCsv(texto: string, ahora = new Date()): LecturaCsv | { error: string } {
  const filas = celdasCsv(texto);
  const titulos = (filas[0] ?? []).map((x) => x.trim());
  const faltan = COLUMNAS.filter((c) => !titulos.includes(c));
  if (faltan.length) return { error: `Este archivo no es el de pedidos de Shopify: le falta ${faltan.slice(0, 3).map((c) => `«${c}»`).join(", ")}. En Shopify: Pedidos › Exportar › CSV.` };
  const col = new Map(titulos.map((t, i) => [t, i]));
  const grupos = new Map<string, string[][]>();
  for (const f of filas.slice(1)) {
    const n = (f[col.get("Name")!] ?? "").trim();
    if (n) grupos.set(n, [...(grupos.get(n) ?? []), f]);
  }
  if (!grupos.size) return { error: "El archivo no trae ningún pedido." };

  const limite = ahora.getTime() - DIAS_PEDIDOS_CSV * 86_400_000;
  const r: LecturaCsv = { pedidos: [], descartados: [], viejos: 0, desde: "", hasta: "", sinTelefono: 0, sinDireccion: 0 };
  for (const [name, suyas] of grupos) {
    // El teléfono y el código postal vienen con un apóstrofo adelante para que Excel no los cambie.
    const v = (columna: string, f = suyas[0]) => (f[col.get(columna) ?? -1] ?? "").trim().replace(/^'/, "");
    const telefono = v("Shipping Phone") || v("Billing Phone") || v("Phone");
    if (/^\d([.,]\d+)?E\+\d+$/i.test(telefono)) return { error: "El archivo se guardó con Excel y perdió los teléfonos. Sube el CSV tal como lo entrega Shopify, sin abrirlo." };
    const creado = momentoCsv(v("Created at"));
    if (!creado && v("Created at")) return { error: "Las fechas del archivo cambiaron de forma (pasa al guardarlo con Excel). Sube el CSV tal como lo entrega Shopify, sin abrirlo." };
    const lineas = suyas
      .filter((f) => v("Lineitem name", f))
      .map((f) => ({
        title: v("Lineitem name", f),
        quantity: v("Lineitem quantity", f),
        price: v("Lineitem price", f),
        sku: v("Lineitem sku", f),
        discount_allocations: v("Lineitem discount", f) ? [{ amount: v("Lineitem discount", f) }] : [],
      }));
    if (!creado || !lineas.length) {
      r.descartados.push(name);
      continue;
    }
    if (Date.parse(creado) < limite) {
      r.viejos++;
      continue;
    }
    // Sin dirección de envío (retiro, producto digital) se usa la de facturación, como en la lectura directa.
    const de = v("Shipping Address1") || v("Shipping Name") ? "Shipping" : "Billing";
    const direccion = v(`${de} Address1`);
    const preparado = momentoCsv(v("Fulfilled at"));
    r.pedidos.push({
      name,
      created_at: creado,
      financial_status: v("Financial Status"),
      fulfillment_status: v("Fulfillment Status"),
      cancelled_at: momentoCsv(v("Cancelled at")),
      subtotal_price: v("Subtotal"),
      total_price: v("Total"),
      total_discounts: v("Discount Amount"),
      total_shipping_price_set: { shop_money: { amount: v("Shipping") } },
      payment_gateway_names: v("Payment Method") ? v("Payment Method").split(" + ") : [],
      refunds: Number(v("Refunded Amount")) > 0 ? [{ transactions: [{ kind: "refund", status: "success", amount: v("Refunded Amount") }] }] : [],
      fulfillments: preparado ? [{ status: "success", created_at: preparado }] : [],
      tags: v("Tags"),
      note: v("Notes"),
      line_items: lineas,
      shipping_address: {
        first_name: v(`${de} Name`),
        phone: telefono,
        address1: direccion,
        address2: v(`${de} Address2`),
        city: v(`${de} City`),
        province: v(`${de} Province Name`) || v(`${de} Province`),
      },
    });
    if (!telefono) r.sinTelefono++;
    if (!direccion) r.sinDireccion++;
  }
  const fechas = r.pedidos.map((p) => p.created_at).sort();
  const dia = (iso: string | undefined) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Panama" }) : "");
  r.desde = dia(fechas[0]);
  r.hasta = dia(fechas.at(-1));
  return r;
}

/**
 * Lo que mandó el navegador, revisado en el servidor: no se le cree nada (la tienda la pone el servidor). Los números tienen que llevar las letras de
 * los pedidos de ese cliente (`letras`, null si todavía no tiene ninguno): subir el archivo de otra tienda mezclaría sus pedidos.
 */
export function ordenesDeCsv(tienda: string, pedidos: unknown, letras: string | null, ahora = new Date()): OrdenVenta[] | { error: string } {
  if (!Array.isArray(pedidos) || !pedidos.length || pedidos.length > LOTE_PEDIDOS_CSV) return { error: "El archivo llegó con otra forma: vuelve a subirlo." };
  const ordenes: OrdenVenta[] = [];
  const limite = ahora.getTime() - (DIAS_PEDIDOS_CSV + 1) * 86_400_000;
  for (const p of pedidos) {
    const o = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
    const creado = typeof o.created_at === "string" ? Date.parse(o.created_at) : Number.NaN;
    const orden = Number.isFinite(creado) && creado >= limite && creado <= ahora.getTime() + 86_400_000 ? ordenDeShopify(tienda, o) : null;
    if (!orden || !/^#?[A-Z]{0,8}\d{1,12}$/.test(orden.numero) || !validarOrden(orden).ok) return { error: `El pedido ${String(o.name ?? "").slice(0, 40) || "sin número"} no se pudo leer. No se guardó este grupo.` };
    if (letras !== null && letrasDePedido(orden.numero) !== letras)
      return { error: `El pedido ${orden.numero} no parece de ${tienda}: sus pedidos empiezan por «#${letras}». Revisa que el archivo sea de su tienda.` };
    ordenes.push(orden);
  }
  return ordenes;
}
