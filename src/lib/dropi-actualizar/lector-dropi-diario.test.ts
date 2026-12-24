import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

// El lector de pedidos de Dropi (extension/ecomfive-dropi/lectores/dropi-diario.js) corrido contra un Dropi de mentira que cumple su regla de
// 90 días (0.13.0, 19 dic 2026): una lectura larga va por tramos y las órdenes viejas sin terminar se piden una por una.

const codigo = readFileSync(fileURLToPath(new URL("../../../extension/ecomfive-dropi/lectores/dropi-diario.js", import.meta.url)), "utf8");
const dia = (iso: string) => Date.parse(`${iso}T12:00:00Z`);
const mas = (iso: string, n: number) => new Date(dia(iso) + n * 86400000).toISOString().slice(0, 10);

interface Orden {
  id: number;
  created_at: string;
  status: string;
  managed_devolution_app?: unknown;
}

async function leer(ordenes: Orden[], dias: { pedidos: number; cartera: number }, viejas?: unknown, detalles?: unknown, guardadoInicial?: Record<string, string>, hostname = "app.dropi.pa") {
  const llamadas: { from: string; until: string; texto: string }[] = [];
  const pedidasDetalle: string[] = [];
  const subidos: Record<string, unknown> = {};
  const respuesta = (cuerpo: unknown) => ({ ok: true, status: 200, json: async () => cuerpo });
  const fetchFalso = async (url: string, opciones?: { method?: string; body?: unknown }) => {
    if (opciones?.method === "PUT") {
      subidos[url] = JSON.parse(await (opciones.body as Blob).text());
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const u = new URL(url);
    if (u.pathname === "/api/orders/myorders/v2") {
      const p = u.searchParams;
      const from = p.get("from")!;
      const until = p.get("until")!;
      llamadas.push({ from, until, texto: p.get("textToSearch") ?? "" });
      if ((dia(until) - dia(from)) / 86400000 > 90) return respuesta({ isSuccess: true, objects: [], message: "El rango de fechas no puede exceder 90 días" });
      const texto = p.get("textToSearch");
      const delRango = ordenes.filter((o) => o.created_at.slice(0, 10) >= from && o.created_at.slice(0, 10) <= until && (!texto || String(o.id) === texto));
      const start = Number(p.get("start"));
      return respuesta({ isSuccess: true, objects: delRango.slice(start, start + Number(p.get("result_number"))).map((o) => ({ ...o, orderdetails: [] })) });
    }
    // El detalle de una orden (0.15.0): trae la cantidad por producto, lo que Dropi paga al proveedor y el flete.
    const detalle = u.pathname.match(/^\/api\/orders\/myorders\/(\d+)$/);
    if (detalle) {
      pedidasDetalle.push(detalle[1]);
      const o = ordenes.find((x) => String(x.id) === detalle[1]);
      if (!o) return respuesta({ isSuccess: true, objects: null });
      return respuesta({ isSuccess: true, objects: { ...o, amount_earned_supplier: "29.97", shipping_amount: "9.35", discounted_amount: "9.35", orderdetails: [{ product_id: 8980, variation_id: null, quantity: "3.00", supplier_price: "9.99", product: { id: 8980, sku: "X", name: "Producto" } }] } });
    }
    if (u.pathname === "/api/historywallet" || u.pathname === "/api/withdrawal") return respuesta({ objects: [] });
    return respuesta({ is_successful: true, data: { record: [] }, objects: [] });
  };
  const almacen: Record<string, string> = { ...guardadoInicial, DROPI_token: '"t"', DROPI_LoginResult: JSON.stringify({ objects: { id: 7, type_user: "SUPPLIER", store_name: "ECOMFIVE" } }) };
  const ventana: Record<string, unknown> = {};
  const contexto = vm.createContext({
    window: ventana,
    localStorage: { getItem: (k: string) => almacen[k] ?? null, setItem: (k: string, v: string) => { almacen[k] = v; }, removeItem: (k: string) => { delete almacen[k]; } },
    location: { hostname },
    fetch: fetchFalso,
    performance: { now: () => 0 },
    setTimeout: (f: () => void) => {
      f();
      return 0;
    },
    URLSearchParams,
    URL,
    Blob,
    Map,
    JSON,
    Date,
    Promise,
    Number,
    String,
    Array,
    Object,
    Error,
    RegExp,
    Math,
  });
  const dropiDiario = vm.runInContext(`${codigo}\n;dropiDiario`, contexto) as (s: unknown, d: unknown, sa?: unknown, v?: unknown, de?: unknown) => Promise<{ error: string | null; resultado: { pedidos: number; viejas: { pedidas: number; leidas: number; noEncontradas: number } | null } | null }>;
  const subida = { pedidos: "https://x/pedidos", cartera: "https://x/cartera", retiros: "https://x/retiros", stock: "https://x/stock" };
  const estado = await dropiDiario(subida, dias, undefined, viejas, detalles);
  return { estado, llamadas, subidos, almacen, pedidasDetalle };
}

const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Panama" });

test("lector de Dropi: una lectura de 110 días va por tramos de 60 y trae todo (Dropi rechaza más de 90)", async () => {
  const ordenes: Orden[] = [10, 55, 80, 109].map((atras, i) => ({ id: 100 + i, created_at: `${mas(hoy, -atras)}T10:00:00Z`, status: "ENTREGADO" }));
  const { estado, llamadas, subidos } = await leer(ordenes, { pedidos: 110, cartera: 7 });
  assert.equal(estado.error, null);
  assert.equal(estado.resultado?.pedidos, 4);
  for (const l of llamadas) assert.ok((dia(l.until) - dia(l.from)) / 86400000 <= 60, `tramo de más de 60 días: ${l.from} a ${l.until}`);
  assert.equal(((subidos["https://x/pedidos"] as { pedidos: unknown[] }).pedidos).length, 4);
});

test("lector de Dropi: las órdenes viejas sin terminar se piden una por una y se suben con las demás", async () => {
  const vieja = { id: 555, created_at: `${mas(hoy, -80)}T10:00:00Z`, status: "ENTREGADO" };
  const reciente = { id: 556, created_at: `${mas(hoy, -3)}T10:00:00Z`, status: "EN TRANSITO" };
  const { estado, llamadas, subidos } = await leer([vieja, reciente], { pedidos: 30, cartera: 7 }, [[555, mas(hoy, -80)], [556, mas(hoy, -3)], [999, mas(hoy, -90)], ["x", "malo"]]);
  assert.equal(estado.error, null);
  // La 556 ya vino en la lectura de 30 días: no se vuelve a pedir; la 999 no existe en Dropi.
  assert.deepEqual(JSON.parse(JSON.stringify(estado.resultado?.viejas)), { pedidas: 2, leidas: 1, noEncontradas: 1 });
  assert.deepEqual(llamadas.filter((l) => l.texto).map((l) => l.texto), ["555", "999"]);
  const pedida = llamadas.find((l) => l.texto === "555")!;
  assert.equal(pedida.from, mas(hoy, -81));
  assert.equal(pedida.until, mas(hoy, -79));
  const ids = ((subidos["https://x/pedidos"] as { pedidos: { id: number; status: string }[] }).pedidos).map((o) => o.id).sort();
  assert.deepEqual(ids, [555, 556]);
});

test("lector de Dropi: sube la etiqueta «Dev Confirmada por Bodega» en Panamá, y en los demás países no la manda", async () => {
  const o = (id: number, m?: unknown) => ({ id, created_at: `${mas(hoy, -2)}T10:00:00Z`, status: "DEVOLUCION", ...(m === undefined ? {} : { managed_devolution_app: m }) });
  const ordenes = [o(1, true), o(2, false), o(3), o(4, "raro")];
  const pa = await leer(ordenes, { pedidos: 30, cartera: 7 });
  const lista = (s: Record<string, unknown>) => (s["https://x/pedidos"] as { pedidos: { id: number; devolucion_confirmada?: boolean | null }[] }).pedidos;
  assert.deepEqual(lista(pa.subidos).map((x) => x.devolucion_confirmada), [true, false, null, null]);
  const cr = await leer(ordenes, { pedidos: 30, cartera: 7 }, undefined, undefined, undefined, "app.dropi.cr");
  assert.equal(cr.estado.error, null);
  assert.ok(lista(cr.subidos).every((x) => !("devolucion_confirmada" in x)));
});

test("lector de Dropi: sin órdenes viejas lee lo de siempre", async () => {
  const { estado, llamadas } = await leer([{ id: 1, created_at: `${mas(hoy, -2)}T10:00:00Z`, status: "ENTREGADO" }], { pedidos: 30, cartera: 7 });
  assert.equal(estado.resultado?.pedidos, 1);
  assert.equal(estado.resultado?.viejas, null);
  assert.ok(llamadas.every((l) => !l.texto));
});

test("lector de Dropi: pide el detalle de cada orden y sube su cantidad, pago esperado y flete", async () => {
  const ordenes = [{ id: 701, created_at: `${mas(hoy, -2)}T10:00:00Z`, status: "ENTREGADO" }, { id: 702, created_at: `${mas(hoy, -3)}T10:00:00Z`, status: "ENTREGADO" }];
  const { estado, subidos } = await leer(ordenes, { pedidos: 30, cartera: 7 }, undefined, [701, 702, 999, 701, "x", -4]);
  assert.equal(estado.error, null);
  // La 701 repetida se pide una vez; «x» y -4 no valen; la 999 no existe en Dropi.
  assert.deepEqual(JSON.parse(JSON.stringify(estado.resultado)).detalle, { pedidas: 3, leidas: 2, noEncontradas: 1, retomadas: 0 });
  const subido = subidos["https://x/pedidos"] as { detalles: { id: number; ganancia: number; flete: number; lineas: { quantity: number; precio_proveedor: number }[] }[] };
  const d = subido.detalles.find((x) => x.id === 701)!;
  assert.deepEqual([d.ganancia, d.flete, d.lineas[0].quantity, d.lineas[0].precio_proveedor], [29.97, 9.35, 3, 9.99]);
  assert.deepEqual(subido.detalles.map((x) => x.id).sort(), [701, 702]);
});

test("lector de Dropi: sin detalles no los pide y sube una lista vacía", async () => {
  const { estado, subidos } = await leer([{ id: 1, created_at: `${mas(hoy, -2)}T10:00:00Z`, status: "ENTREGADO" }], { pedidos: 30, cartera: 7 });
  assert.equal(estado.resultado?.pedidos, 1);
  assert.deepEqual((subidos["https://x/pedidos"] as { detalles: unknown[] }).detalles, []);
});

test("lector de Dropi: retoma el detalle guardado de una lectura que se cortó y lo borra al subir", async () => {
  const ordenes = [701, 702, 703].map((id, i) => ({ id, created_at: `${mas(hoy, -2 - i)}T10:00:00Z`, status: "ENTREGADO" }));
  const guardado = { id: 701, status: "ENTREGADO", ganancia: 10, flete: 1, descuento: 1, lineas: [{ product_id: 1, variation_id: null, quantity: 2, precio_proveedor: 5 }] };
  const vencido = { ...guardado, id: 702, ganancia: 99 };
  const inicial = { ecomfive_detalles_pa: JSON.stringify({ 701: { t: Date.now() - 1000, d: guardado }, 702: { t: Date.now() - 2 * 86400000, d: vencido } }) };
  const { estado, subidos, almacen, pedidasDetalle } = await leer(ordenes, { pedidos: 30, cartera: 7 }, undefined, [701, 702, 703], inicial);
  assert.equal(estado.error, null);
  // La 701 vino de lo guardado (no se pidió); la 702 estaba vencida y la 703 no estaba: esas dos se piden.
  assert.deepEqual([...pedidasDetalle].sort(), ["702", "703"]);
  const subido = subidos["https://x/pedidos"] as { detalles: { id: number; ganancia: number }[] };
  assert.deepEqual(subido.detalles.map((x) => x.id).sort(), [701, 702, 703]);
  assert.equal(subido.detalles.find((x) => x.id === 701)!.ganancia, 10);
  assert.equal(subido.detalles.find((x) => x.id === 702)!.ganancia, 29.97);
  assert.deepEqual(JSON.parse(JSON.stringify(estado.resultado)).detalle.retomadas, 1);
  // Todo subido: el guardado se borra.
  assert.equal(almacen.ecomfive_detalles_pa, undefined);
});
