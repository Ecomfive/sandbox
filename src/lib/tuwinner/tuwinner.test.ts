import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cambiosDeLectura, diasDeStock, diasGanando, esPrivado, fotoTuWinner, leerLectura, saltoDeStock, ventasPorDia, type ProductoLeido } from "./tuwinner";
import { LECTOR_TUWINNER } from "./lector";

const leido = (dropi_id: string, extra: Partial<ProductoLeido> = {}): ProductoLeido => ({
  tw_id: "abc12def34",
  dropi_id,
  nombre: "Drenaje linfático",
  precio: 6.5,
  sugerido: 20,
  proveedor: "Nibresma",
  proveedor_id: "27844",
  plataforma: "Dropi PA",
  categoria: null,
  stock: 100,
  ventas7: 50,
  imagen_v: 0,
  dias: [],
  ...extra,
});

test("lo que sube el lector: solo Panamá y México, con ID de Dropi y nombre, sin repetir", () => {
  const l = leerLectura({
    leido_en: "2026-11-02T11:00:00Z",
    paises: {
      PA: [
        { tw_id: "2d7kiw4d69hqw1f", dropi_id: "11253", nombre: " DRENAJE LINFÁTICO ", precio: 6.5, sugerido: 20, stock: 9273, ventas7: 1621, imagen_v: 0, dias: [["2026-10-25", 990], ["mal", 3], ["2026-10-26", 964]] },
        { tw_id: "2d7kiw4d69hqw1f", dropi_id: "11253", nombre: "repetido" },
        { tw_id: "x", dropi_id: "1", nombre: "id de Tu Winner raro" },
        { tw_id: "abcdef12345", dropi_id: "no-es-id", nombre: "sin ID de Dropi" },
      ],
      CR: [{ tw_id: "abcdef12345", dropi_id: "1", nombre: "Costa Rica no va" }],
    },
  });
  assert.ok(l);
  assert.deepEqual(Object.keys(l.paises), ["PA"]);
  assert.equal(l.paises.PA!.length, 1);
  assert.equal(l.paises.PA![0].nombre, "DRENAJE LINFÁTICO");
  assert.deepEqual(l.paises.PA![0].dias, [["2026-10-25", 990], ["2026-10-26", 964]]);
  assert.equal(leerLectura({ paises: {} }), null);
  assert.equal(leerLectura("nada"), null);
});

test("las ventas de cada día son lo que bajó el stock; si subió, reabasteció", () => {
  const v = ventasPorDia([
    { dia: "2026-10-26", stock: 964 },
    { dia: "2026-10-25", stock: 990 },
    { dia: "2026-10-27", stock: 10868 },
    { dia: "2026-10-28", stock: 10740 },
  ]);
  assert.deepEqual(v, [
    { dia: "2026-10-26", ventas: 26, reabastecio: 0 },
    { dia: "2026-10-27", ventas: 0, reabastecio: 9904 },
    { dia: "2026-10-28", ventas: 128, reabastecio: 0 },
  ]);
  assert.deepEqual(ventasPorDia([{ dia: "2026-10-25", stock: 5 }]), []);
});

test("la foto de Tu Winner, con su versión", () => {
  assert.equal(fotoTuWinner("PA", "2d7kiw4d69hqw1f", 0), "https://pa.imgtuwinner.xyz/file/imagesPA/2d7kiw4d69hqw1f_thumb.webp");
  assert.equal(fotoTuWinner("MX", "e7mb7z22nonm6nj", 2), "https://mx.imgtuwinner.xyz/file/imagesMX/e7mb7z22nonm6nj_2_thumb.webp");
});

test("qué cambió entre lecturas y desde cuándo gana cada uno", () => {
  const antes = [
    { dropi_id: "1", ganador: true, ganador_desde: "2026-10-30", precio: 7, proveedor: "Nibresma" },
    { dropi_id: "2", ganador: true, ganador_desde: "2026-10-31", precio: 10, proveedor: "Sebastian" },
    { dropi_id: "3", ganador: false, ganador_desde: null, precio: 5, proveedor: "X" },
  ];
  const r = cambiosDeLectura(antes, [leido("1", { precio: 8, proveedor: "Nibresma" }), leido("3", { proveedor: "Y", precio: 5 }), leido("4")], "2026-11-02T11:00:00Z");
  assert.equal(r.ganadorDesde.get("1"), "2026-10-30");
  assert.equal(r.ganadorDesde.get("3"), "2026-11-02");
  assert.equal(r.ganadorDesde.get("4"), "2026-11-02");
  assert.deepEqual(r.salieron, ["2"]);
  assert.deepEqual(
    r.eventos.map((e) => `${e.dropi_id}:${e.tipo}`).sort(),
    ["1:precio", "2:salio", "3:entro", "3:proveedor", "4:entro"],
  );
  assert.equal(r.eventos.find((e) => e.tipo === "precio")?.despues, "8");
});

test("días seguidos ganando, privados y días de stock", () => {
  assert.equal(diasGanando("2026-10-25", "2026-11-02T11:00:00Z"), 9);
  assert.equal(diasGanando("2026-11-02", "2026-11-02"), 1);
  assert.equal(diasGanando(null, "2026-11-02"), 0);
  assert.ok(esPrivado("PRIV-NMN") && esPrivado("Privado 005") && esPrivado("PRIVADO - SM") && esPrivado("PRIV LYM"));
  assert.ok(!esPrivado("Probióticos privados de algo") && !esPrivado("Primavera"));
  assert.equal(diasDeStock(101, 407), 2);
  assert.equal(diasDeStock(100, 0), null);
});

test("la extensión conoce el lector de Tu Winner y lo corre igual que la consola", () => {
  const ext = (f: string) => readFileSync(`extension/ecomfive-dropi/${f}`, "utf8");
  assert.equal(ext(LECTOR_TUWINNER.archivo), readFileSync("scripts/tuwinner-navegador.js", "utf8"));
  const l = LECTOR_TUWINNER;
  assert.ok(ext("fondo.js").includes(`tuwinner: { pais: "${l.pais}", archivo: "${l.archivo}", funcion: "${l.funcion}", estado: "${l.estado}", archivos: ${JSON.stringify(l.archivos)} }`));
  assert.ok(ext(l.archivo).includes(`async function ${l.funcion}(`));
  const m = JSON.parse(ext("manifest.json")) as { host_permissions: string[] };
  assert.ok(m.host_permissions.includes("https://app.tuwinner.com/*"));
});

test("marca «Salto de stock» cuando casi todo salió en un solo día, y no cuando las ventas están repartidas", () => {
  const de = (...stock: number[]) => saltoDeStock(ventasPorDia(stock.map((s, i) => ({ dia: `2026-12-${21 + i}`, stock: s }))));
  // Casos reales del 29 dic 2026 (Tu Winner esconde los tres primeros y muestra los otros).
  assert.deepEqual(de(7705, 1670, 1617, 1853, 1837, 1833, 1780, 1715, 1655)?.dia, "2026-12-22");
  assert.equal(Math.round(de(5000, 337, 321, 309, 301, 298, 258, 239, 210)!.parte * 100), 97);
  assert.ok(de(169, 1926, 1849, 1778, 1750, 1703, 1679, 1569, 1230));
  assert.equal(de(3473, 3444, 3359, 3264, 3269, 3267, 3277, 3275, 3262), null);
  assert.equal(de(185, 176, 173, 171, 169, 167, 165, 164), null);
  // Reponer no es vender, y sin ventas o con muy pocos días no hay qué marcar.
  assert.equal(de(10, 500, 490, 480, 470, 460), null);
  assert.equal(de(10, 10, 10, 10), null);
  assert.equal(de(100, 5), null);
});

test("el lector lee la página nueva de Tu Winner: recorre todas las páginas y saca producto, proveedor, ventas y stock por día", async () => {
  const correr = async (respuesta: (u: URL) => unknown, user: string | null = '{"token":"t"}') => {
    const pedidos: string[] = [];
    let subido = "";
    const ventana: Record<string, { error: string | null; resultado: Record<string, number> | null }> = {};
    const falso = async (url: string, o?: { method?: string; body?: Blob }) => {
      if (o?.method === "PUT") {
        subido = await o.body!.text();
        return { ok: true, status: 200 };
      }
      pedidos.push(url);
      return { ok: true, status: 200, json: async () => respuesta(new URL(url)) };
    };
    const leer = new Function("window", "localStorage", "location", "fetch", "setTimeout", `${readFileSync("scripts/tuwinner-navegador.js", "utf8")}; return leerTuWinner;`)(
      ventana, { getItem: (k: string) => (k === "user" ? user : null) }, { pathname: "/dashboard/home" }, falso, (f: () => void) => f(),
    ) as (s: { tuwinner: string }) => Promise<unknown>;
    await leer({ tuwinner: "https://subida.test/x" });
    return { pedidos, subido, estado: ventana.__tuwinner };
  };
  const producto = (n: number) => ({ pbId: `abcde${n}`, internalId: String(n), name: `P${n}`, price: 6.5, suggestedPrice: 16, stock: 10, sales: 70, imageVersion: 1, categoriesNames: "", entries: [{ date: "2026-12-28 00:00:00.000Z", countNumber: 12 }], supplier: { internalId: "29257", name: "Blue", platform: { name: "Dropi PA" } } });
  // «totalPages» dice 2 aunque haya más: manda «hasMore».
  const r = await correr((u) => ({ totalPages: 2, hasMore: u.searchParams.get("country") === "MX" && Number(u.searchParams.get("page")) < 3, items: [producto(Number(u.searchParams.get("page")))] }));
  assert.equal(r.estado.error, null);
  assert.deepEqual(r.estado.resultado, { PA: 1, MX: 3, CO: 1, EC: 1, GT: 1 });
  assert.ok(r.pedidos.every((u) => u.startsWith("https://newapi.tuwinner.com/api/winners/products?")));
  const p = leerLectura(JSON.parse(r.subido))!.paises.PA![0];
  assert.deepEqual([p.tw_id, p.dropi_id, p.proveedor, p.proveedor_id, p.plataforma, p.ventas7, p.stock, p.imagen_v, p.dias], ["abcde1", "1", "Blue", "29257", "Dropi PA", 70, 10, 1, [["2026-12-28", 12]]]);
  // Si vuelve a cambiar, o no hay sesión, se dice y no se sube nada.
  const otra = await correr(() => ({ productos: [] }));
  assert.match(otra.estado.error!, /cambió su página/);
  assert.equal(otra.subido, "");
  assert.match((await correr(() => ({ items: [] }), null)).estado.error!, /No hay sesión/);
});

test("un stock de relleno (más de mil millones) queda vacío y no frena la lectura", () => {
  const l = leerLectura({
    leido_en: "2026-12-14T18:00:00Z",
    paises: { CO: [{ tw_id: "abc12345", dropi_id: "1640456", nombre: "Producto de Colombia", precio: 100000, stock: 3148897911, ventas7: 12, dias: [["2026-12-13", 3148897911], ["2026-12-14", 40]] }] },
  });
  const p = l!.paises.CO![0];
  assert.equal(p.stock, null);
  assert.equal(p.precio, 100000);
  assert.equal(p.ventas7, 12);
  assert.deepEqual(p.dias, [["2026-12-14", 40]]);
});
