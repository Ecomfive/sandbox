import assert from "node:assert/strict";
import test from "node:test";
import type { AnalisisGuardado } from "@/lib/meta-ads/analisis-tipos";
import { historialDeTests, notaDeAngulo, senalesDeVentas, textoVentasParaImagen, tipoDeProducto } from "./senales-ventas";

const fila = (nombre: string, compras: number, extra: Record<string, unknown> = {}) => ({ nombre, compras, parte: 0.1, gasto: compras * 5, cpa: 5, comprasEntregadas: null, entregaReal: false, ...extra });
const ent = (nombre: string, clave: string, compras: number, tasa: number | null, cpa: number | null, tope = 10) => ({ clave, nombre, gasto: 0, compras, cpa, tope, tasa, cerradas: 0, entregadas: 0 });

function guardado(): AnalisisGuardado {
  return {
    generadoEn: "2026-12-23T10:00:00.000Z",
    tiendas: [],
    pedidos: 0,
    analisis: {
      rankings: {
        campanas: [],
        videos: [],
        productos: [],
        angulos: [fila("Salud digestiva", 40, { comprasEntregadas: 30 }), fila("Antes y después", 25, { deQue: "manchas en la cara" }), fila("Regalo", 2), fila("Energía", 12)],
        ganchos: [fila("Pregunta directa", 18)],
        formatos: [fila("Testimonio", 9)],
      },
      entrega: [
        ent("META SUPLEMENTO COLAGENO", "colageno", 30, 0.8, 8),
        ent("META CREMA FACIAL GLOW", "crema", 14, 0.6, 12),
        ent("META LENTES SMART", "lentes", 8, null, 6),
        ent("META ALGO VIEJO", "viejo", 20, 0.9, 5),
        ent("META POCO", "poco", 2, 0.9, 5),
      ],
      enMarcha: { productos: ["colageno", "crema", "lentes", "poco"], campanas: [] },
    },
  } as unknown as AnalisisGuardado;
}

test("los ángulos que venden salen de más a menos compras entregadas y sin los de pocas compras", () => {
  const s = senalesDeVentas(guardado());
  assert.deepEqual(s.angulos.map((a) => a.nombre), ["Salud digestiva", "Antes y después", "Energía"]);
  assert.equal(s.angulos[1].deQue, "manchas en la cara");
  assert.equal(s.ganchos[0].nombre, "Pregunta directa");
  assert.equal(s.formatos[0].nombre, "Testimonio");
});

test("los productos que se venden hoy son los que tienen campaña en marcha y compras suficientes, con su tipo", () => {
  const s = senalesDeVentas(guardado());
  assert.deepEqual(s.productos.map((p) => p.nombre), ["META SUPLEMENTO COLAGENO", "META CREMA FACIAL GLOW", "META LENTES SMART"]);
  assert.equal(s.productos[0].tipo, "suplemento");
  assert.equal(s.productos[0].dentroDelTope, true);
  assert.equal(s.productos[1].dentroDelTope, false);
  assert.equal(s.productos[0].entregadas, 24);
});

test("los tipos de producto suman las compras y su parte del total", () => {
  const s = senalesDeVentas(guardado());
  const total = s.tipos.reduce((a, t) => a + t.compras, 0);
  assert.equal(total, 30 + 14 + 8);
  assert.ok(Math.abs(s.tipos.reduce((a, t) => a + t.parte, 0) - 1) < 1e-9);
  assert.equal(s.tipos[0].tipo, "suplemento");
});

test("sin información de qué está en marcha se miran todos los productos con compras", () => {
  const g = guardado();
  (g.analisis as { enMarcha?: unknown }).enMarcha = undefined;
  assert.equal(senalesDeVentas(g).productos.length, 4);
});

test("el texto para las imágenes y la nota de un ángulo", () => {
  const s = senalesDeVentas(guardado());
  const t = textoVentasParaImagen(s);
  assert.match(t, /Salud digestiva/);
  assert.match(t, /Antes y después \(manchas en la cara\)/);
  assert.equal(textoVentasParaImagen(null), "");
  assert.match(notaDeAngulo(s.angulos[0]), /«Salud digestiva» \(40 compras\)/);
});

test("el tipo de producto reconoce los nombres de campaña de verdad", () => {
  for (const n of ["SHILAJIT ULTRA", "NMN CATAKOR", "ACEITE CALABAZA", "CREATINA MUJERES", "MAGNESIO 8EN1"]) assert.equal(tipoDeProducto(n), "suplemento", n);
  for (const n of ["TENSOR INSTANTANEO DE OJOS", "GOTAS PARA HONGOS", "VARICOX", "BALSAMO FACIAL HIDRATANTE"]) assert.equal(tipoDeProducto(n), "belleza", n);
  for (const n of ["MINI BICICLETA", "LENTES SMART"]) assert.equal(tipoDeProducto(n), "general", n);
});

const t = (nombre: string, estado: string, categoria: string | null = null, angulo_venta: string | null = null) => ({ nombre, estado, categoria, angulo_venta });

test("el historial de tests cuenta solo los terminados, por tipo de producto", () => {
  const h = historialDeTests([
    t("SHILAJIT ULTRA", "winner"),
    t("NMN CATAKOR", "fallido"),
    t("CREATINA MUJERES", "enviado_a_compras"),
    t("MINI BICICLETA", "fallido"),
    t("LENTES SMART", "pendiente"),
    t("ALGO", "descartado"),
  ])!;
  assert.equal(h.total, 4);
  assert.equal(h.winners, 2);
  assert.equal(h.tasa, 0.5);
  const sup = h.tipos.find((g) => g.nombre === "Suplementos")!;
  assert.deepEqual([sup.tests, sup.winners], [3, 2]);
  assert.equal(historialDeTests([t("X", "pendiente")]), null);
});

test("las categorías y los ángulos de venta se comparan con un mínimo de tests y contra la tasa general", () => {
  const lista = [
    ...Array.from({ length: 6 }, (_, i) => t("A" + i, i < 4 ? "winner" : "fallido", "Cocina", "Regalo")),
    ...Array.from({ length: 6 }, (_, i) => t("B" + i, i < 1 ? "winner" : "fallido", "Jardinería", "Ahorro")),
    t("C0", "winner", "Rara", "Rara"),
  ];
  const h = historialDeTests(lista)!;
  assert.deepEqual(h.categorias.mejores.map((g) => g.nombre), ["Cocina"]);
  assert.deepEqual(h.categorias.peores.map((g) => g.nombre), ["Jardinería"]);
  assert.deepEqual(h.angulos.mejores.map((g) => g.nombre), ["Regalo"]);
  // «Rara» tiene un solo test: no se compara.
  assert.ok(![...h.categorias.mejores, ...h.categorias.peores].some((g) => g.nombre === "Rara"));
});
