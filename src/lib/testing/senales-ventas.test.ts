import assert from "node:assert/strict";
import test from "node:test";
import type { AnalisisGuardado } from "@/lib/meta-ads/analisis-tipos";
import { ajusteDeTipo, deQueCorto, historialDeTests, notaDeAngulo, queBuscar, recomendarGanchos, senalesDeVentas, senalesParaPantalla, senalesPorTipo, sugerirParaProducto, textoVentasParaImagen, textoDelPeriodo, tipoDeProducto, type SenalesDeVentas } from "./senales-ventas";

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

const hall = (id: string, titulo: string, certeza: "firme" | "probable" | "poca" = "firme", gasto = 500) => ({ id, titulo, certeza, gasto });

test("los hallazgos que cruzan con el tipo de producto dicen qué funciona y qué evitar en cada tipo", () => {
  const porTipo = senalesPorTipo([
    hall("angulo@suplemento:Energía:si", "Ángulo «Energía» en suplementos: funciona 45 %"),
    hall("gancho@suplemento:Pregunta:si", "Gancho «Pregunta» en suplementos: funciona 40 %", "probable"),
    hall("angulo@suplemento:Regalo:no", "Ángulo «Regalo» en suplementos: ninguno funcionó"),
    hall("formato@belleza:Reseña:si", "Formato «Reseña» en belleza: funciona 50 %"),
    hall("angulo:Energía:si", "Ángulo «Energía»: funciona 40 %"), // el general no es de ningún tipo
  ]);
  const sup = porTipo.find((t) => t.tipo === "suplemento")!;
  assert.deepEqual(sup.angulos.map((a) => a.nombre), ["Energía"]);
  assert.equal(sup.angulos[0].nota, "funciona 45 %");
  assert.deepEqual(sup.ganchos.map((a) => a.nombre), ["Pregunta"]);
  assert.deepEqual(sup.evitar.map((e) => `${e.dimension}:${e.nombre}`), ["Ángulo:Regalo"]);
  assert.deepEqual(porTipo.find((t) => t.tipo === "belleza")!.formatos.map((a) => a.nombre), ["Reseña"]);
  assert.equal(porTipo.find((t) => t.tipo === "general"), undefined);
});

const base = (extra: Partial<SenalesDeVentas> = {}): SenalesDeVentas => ({
  generadoEn: "2026-12-23T10:00:00.000Z",
  periodo: { desde: "2025-11-01", hasta: "2026-12-23", campanas: 1052, videos: 2579, compras: 44608 },
  tests: null,
  angulos: [{ nombre: "Salud digestiva", compras: 40, entregadas: null, cpa: null }],
  ganchos: [],
  formatos: [],
  productos: [
    { nombre: "SHILAJIT ULTRA", tipo: "suplemento", compras: 1666, entregadas: null, tasa: 0.73, cpa: 5, tope: 10, dentroDelTope: true, enMarcha: true },
    { nombre: "MINI BICICLETA", tipo: "general", compras: 96, entregadas: null, tasa: 0.8, cpa: 8, tope: 10, dentroDelTope: true, enMarcha: true },
  ],
  productosApagados: [{ nombre: "VIEJO", tipo: "belleza", compras: 300, entregadas: null, tasa: 0.9, cpa: 6, tope: 10, dentroDelTope: true, enMarcha: false }],
  tiposHistorial: [
    { tipo: "suplemento", etiqueta: "Suplementos", compras: 2000, parte: 0.7, productos: 2 },
    { tipo: "belleza", etiqueta: "Belleza y cuidado", compras: 300, parte: 0.2, productos: 1 },
    { tipo: "general", etiqueta: "Otros productos", compras: 96, parte: 0.1, productos: 1 },
  ],
  tipos: [
    { tipo: "suplemento", etiqueta: "Suplementos", compras: 1666, parte: 0.9, productos: 1 },
    { tipo: "general", etiqueta: "Otros productos", compras: 96, parte: 0.1, productos: 1 },
  ],
  resumenPorTipo: [
    { tipo: "suplemento", hoy: { productos: 1, compras: 1666, tasaEntrega: 0.73, top: [{ nombre: "SHILAJIT ULTRA", tipo: "suplemento", compras: 1666, entregadas: null, tasa: 0.73, cpa: 5, tope: 10, dentroDelTope: true, enMarcha: true }] }, historial: { productos: 2, compras: 2000, tasaEntrega: 0.75, top: [] } },
    { tipo: "belleza", hoy: null, historial: { productos: 1, compras: 300, tasaEntrega: 0.9, top: [] } },
  ],
  porTipo: [],
  ...extra,
});

const testsDe = (n: number, ganan: number, nombre: string, categoria: string, angulo: string) =>
  Array.from({ length: n }, (_, i) => ({ nombre, categoria, angulo_venta: angulo, estado: i < ganan ? "winner" : "fallido" }));

test("la sugerencia de un producto usa su tipo, sus tests y lo que funciona en su tipo", () => {
  const h = historialDeTests([
    ...testsDe(10, 2, "Creatina en cápsulas", "Salud/Bienestar", "Energía"),
    ...testsDe(10, 6, "Gomitas NMN", "Salud/Bienestar", "Regalo"),
    ...testsDe(10, 5, "Lámpara LED", "Lamparas", "Ahorro"),
  ])!;
  const s = base({
    tests: h,
    porTipo: [{ tipo: "suplemento", angulos: [{ nombre: "Energía", nota: "funciona 45 %", certeza: "firme" }], ganchos: [], formatos: [], evitar: [{ dimension: "Ángulo", nombre: "Regalo", nota: "ninguno funcionó" }] }],
  });
  const r = sugerirParaProducto({ nombre: "NMN Catakor", categoria: "Salud/Bienestar" }, s)!;
  assert.equal(r.tipo, "suplemento");
  assert.equal(r.deSuTipo, true);
  assert.deepEqual(r.angulos.map((a) => a.nombre), ["Energía"]);
  assert.deepEqual(r.tests && [r.tests.tests, r.tests.winners], [20, 8]);
  assert.deepEqual(r.categoria && [r.categoria.tests, r.categoria.winners], [20, 8]);
  assert.deepEqual(r.angulosDeTests.map((a) => a.nombre), ["Regalo"]); // solo los que ganan más que su tipo
  assert.deepEqual(r.evitar.map((e) => e.nombre), ["Regalo"]);
  assert.deepEqual(r.hoy?.top.map((p) => p.nombre), ["SHILAJIT ULTRA"]);
  assert.equal(r.historial?.compras, 2000);
});

test("sin datos creativos de su tipo, la sugerencia usa los generales y lo dice; sin nada, no hay sugerencia", () => {
  const r = sugerirParaProducto({ nombre: "MINI BICICLETA", categoria: null }, base())!;
  assert.equal(r.deSuTipo, false);
  assert.deepEqual(r.angulos.map((a) => a.nombre), ["Salud digestiva"]);
  assert.equal(sugerirParaProducto({ nombre: "Algo", categoria: null }, base({ angulos: [], productos: [], tipos: [] })), null);
  assert.equal(sugerirParaProducto({ nombre: "  ", categoria: null }, base()), null);
  assert.equal(sugerirParaProducto({ nombre: "Algo" }, null), null);
});

test("qué buscar ordena los tipos por lo que ganan en tests y, si no, por lo que se vende", () => {
  const h = historialDeTests([...testsDe(20, 3, "Creatina en cápsulas", "Salud/Bienestar", "Energía"), ...testsDe(20, 12, "Lámpara LED", "Lamparas", "Ahorro")])!;
  const q = queBuscar(base({ tests: h }))!;
  assert.deepEqual(q.tipos.map((t) => t.tipo), ["general", "suplemento", "belleza"]); // belleza no tiene tests: va al final aunque se venda
  assert.equal(q.tipos[0].tasaTests, 0.6);
  assert.equal(queBuscar(null), null);
});

test("el ajuste de tipo atenúa la tasa de los tests y explica lo que se vende de su tipo sin mover el número", () => {
  const h = historialDeTests([...testsDe(40, 4, "Creatina en cápsulas", "Salud/Bienestar", "Energía"), ...testsDe(40, 28, "Lámpara LED", "Lamparas", "Ahorro")])!;
  const s = base({ tests: h });
  const sup = ajusteDeTipo("NMN Catakor", s)!;
  assert.ok(sup.factor < 1 && sup.factor > 0.5, String(sup.factor));
  assert.match(sup.motivos[0], /Suplementos: 4 de 40 tests ganaron \(10 %\)/);
  assert.match(sup.motivos[1], /1 producto de este tipo/);
  const gen = ajusteDeTipo("Lámpara nueva", s)!;
  assert.ok(gen.factor > 1);
  assert.equal(ajusteDeTipo("x", null), null);
  // Sin historia suficiente (menos de 20 tests de ese tipo) el número no se mueve.
  assert.equal(ajusteDeTipo("NMN Catakor", base({ tests: historialDeTests(testsDe(10, 2, "Creatina", "Salud", "Energía")) }))!.factor, 1);
});

test("una táctica con cientos de temas se muestra con los dos primeros", () => {
  const largo = "piel más firme (35 videos), hongos en las uñas (3 videos), caída del cabello (33 videos) y 275 temas más";
  assert.equal(deQueCorto(largo), "piel más firme, hongos en las uñas y otros");
  assert.equal(deQueCorto("médica, salud masculina (1 video), médico, hongos y cándida (4 videos)"), "médica, salud masculina, médico, hongos y cándida");
  assert.equal(deQueCorto("manchas en la cara"), "manchas en la cara");
  assert.ok(deQueCorto("x".repeat(200)).length <= 70);
});

test("los rankings por tipo mandan sobre los hallazgos, y lo que nunca funcionó se conserva", () => {
  const f = (nombre: string, compras: number, extra: Record<string, unknown> = {}) => ({ nombre, compras, parte: 0.1, gasto: compras * 5, cpa: 5, comprasEntregadas: null, entregaReal: false, ...extra });
  const porTipo = senalesPorTipo(
    [hall("angulo@suplemento:Regalo:no", "Ángulo «Regalo» en suplementos: ninguno funcionó"), hall("gancho@suplemento:Pregunta:si", "Gancho «Pregunta» en suplementos: funciona 40 %")],
    {
      suplemento: { angulos: [f("Energía", 80), f("Poco", 2), f("Antes y después", 60, { deQue: "piel más firme (35 videos), caída del cabello (33 videos) y 100 temas más" })], ganchos: [], formatos: [f("Reseña", 30)] },
      belleza: { angulos: [f("Piel más firme", 50)], ganchos: [], formatos: [] },
    },
  );
  const sup = porTipo.find((t) => t.tipo === "suplemento")!;
  assert.deepEqual(sup.angulos.map((a) => a.nombre), ["Energía", "Antes y después (piel más firme, caída del cabello y otros)"]);
  assert.deepEqual(sup.ganchos.map((a) => a.nombre), ["Pregunta"]); // sin ranking de ganchos: el hallazgo de respaldo
  assert.deepEqual(sup.formatos.map((a) => a.nombre), ["Reseña"]);
  assert.deepEqual(sup.evitar.map((e) => e.nombre), ["Regalo"]);
  assert.deepEqual(porTipo.find((t) => t.tipo === "belleza")!.angulos.map((a) => a.nombre), ["Piel más firme"]);
  assert.equal(porTipo.find((t) => t.tipo === "general"), undefined);
});

test("el análisis de todo el historial separa lo que se vende hoy de lo que vendió bien y hoy está apagado", () => {
  const g = guardado();
  g.analisis.enMarcha = { productos: ["A"] } as never;
  g.analisis.entrega = [ent("Producto A", "A", 100, 0.8, 5), ent("Producto B", "B", 300, 0.9, 6), ent("Chico", "C", 2, 0.9, 5)] as never;
  g.analisis.resumen = { campanas: 1052, videos: 2579, gasto: 342223, compras: 44608, desde: "2025-11-01", hasta: "2026-12-23", tasaEntrega: 0.84, tasaFuncionaron: 0.61, campanasMedibles: 501 } as never;
  const s = senalesDeVentas(g);
  assert.deepEqual(s.productos.map((p) => p.nombre), ["Producto A"]);
  assert.deepEqual(s.productosApagados.map((p) => p.nombre), ["Producto B"]); // «Chico» tiene menos de 5 compras: no cuenta
  assert.equal(s.tipos.length, 1);
  assert.equal(s.tiposHistorial[0].compras, 400); // el historial suma también lo apagado
  assert.equal(s.periodo?.campanas, 1052);
  assert.equal(textoDelPeriodo(s.periodo!), "14 meses de historial · 1,052 campañas · 2,579 videos");
});

test("qué buscar reparte las compras de todo el historial, no solo lo que hoy tiene campaña", () => {
  const q = queBuscar(base())!;
  assert.equal(q.tipos.find((t) => t.tipo === "suplemento")!.parteCompras, 0.7);
  assert.equal(q.tipos.find((t) => t.tipo === "belleza")!.parteCompras, 0.2);
  assert.equal(q.tipos.find((t) => t.tipo === "belleza")!.productosVendiendo, 0);
});

test("el resumen por tipo separa lo de hoy de todo el historial, con los apagados", () => {
  const g = guardado();
  g.analisis.enMarcha = { productos: ["SH"] } as never;
  g.analisis.entrega = [ent("SHILAJIT ULTRA", "SH", 100, 0.8, 5), ent("NMN CATAKOR", "NM", 300, 0.6, 6), ent("MINI BICICLETA", "MB", 50, 0.9, 5)] as never;
  const s = senalesDeVentas(g);
  const sup = s.resumenPorTipo.find((r) => r.tipo === "suplemento")!;
  // Hoy solo el Shilajit; en el historial también el NMN (apagado), de más a menos compras entregadas.
  assert.deepEqual([sup.hoy!.productos, sup.hoy!.compras], [1, 100]);
  assert.deepEqual([sup.historial!.productos, sup.historial!.compras], [2, 400]);
  assert.deepEqual(sup.historial!.top.map((p) => p.nombre), ["NMN CATAKOR", "SHILAJIT ULTRA"]);
  assert.equal(sup.historial!.top[0].enMarcha, false);
  // La tasa de entrega es la ponderada por compras: (0,8 × 100 + 0,6 × 300) / 400 = 0,65.
  assert.equal(Math.round(sup.historial!.tasaEntrega! * 100), 65);
  // La bicicleta (otros productos) no tiene campaña en marcha: sin «hoy», con historial.
  const general = s.resumenPorTipo.find((r) => r.tipo === "general")!;
  assert.equal(general.hoy, null);
  assert.equal(general.historial!.productos, 1);
});

test("los ganchos recomendados salen de los de su tipo, o de los generales, con los que no funcionaron", () => {
  const s = base({
    ganchos: [{ nombre: "pregunta", compras: 500, entregadas: null, cpa: null }],
    porTipo: [{ tipo: "suplemento", angulos: [], ganchos: [{ nombre: "problema o dolor", nota: "2482 compras", certeza: "probable" }], formatos: [], evitar: [{ dimension: "Gancho", nombre: "testimonio", nota: "ninguno funcionó" }, { dimension: "Ángulo", nombre: "Regalo", nota: "ninguno funcionó" }] }],
  });
  const sup = recomendarGanchos({ nombre: "NMN Catakor" }, s)!;
  assert.equal(sup.deSuTipo, true);
  assert.deepEqual(sup.venden.map((c) => c.nombre), ["problema o dolor"]);
  assert.deepEqual(sup.evitar, ["testimonio"]); // solo los ganchos, no los ángulos
  const general = recomendarGanchos({ nombre: "MINI BICICLETA" }, s)!;
  assert.equal(general.deSuTipo, false);
  assert.deepEqual(general.venden.map((c) => c.nombre), ["pregunta"]);
  assert.equal(recomendarGanchos({ nombre: "MINI BICICLETA" }, base({ ganchos: [] })), null);
  assert.equal(recomendarGanchos({ nombre: "x" }, null), null);
});

test("sin Anuncios Meta, ni el CPA ni el tope salen del servidor, en ninguna parte", () => {
  const s = senalesDeVentas(guardado());
  const limpio = senalesParaPantalla(s, false)!;
  const conDinero: string[] = [];
  const mirar = (v: unknown, ruta: string) => {
    if (!v || typeof v !== "object") return;
    for (const [k, x] of Object.entries(v)) {
      if ((k === "cpa" && x !== null) || (k === "tope" && x !== 0) || (k === "dentroDelTope" && x !== false)) conDinero.push(`${ruta}.${k}`);
      mirar(x, `${ruta}.${k}`);
    }
  };
  mirar(limpio, "s");
  assert.deepEqual(conDinero, []);
  mirar(s, "s");
  assert.ok(conDinero.length > 0, "el análisis de prueba sí trae dinero");
  assert.equal(limpio.productos.length, s.productos.length);
  assert.equal(senalesParaPantalla(s, true), s);
  assert.equal(senalesParaPantalla(null, false), null);
});
