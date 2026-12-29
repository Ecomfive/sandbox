import assert from "node:assert/strict";
import { test } from "node:test";
import { lecturasPorCopiar, planReferente, tieneCatalogo, vinculosPrivados, type EventoCatalogo, type GuardadoReferente, type ProductoCatalogo } from "./referentes";
import { ventasEstimadas } from "./recomendar";

const AHORA = "2026-12-29T18:00:00Z";
const L = (id: string, dia: string) => ({ id, inicio: `${dia}T15:00:00Z` });
const producto = (dropiId: number, stock: number, mas: Partial<ProductoCatalogo> = {}): ProductoCatalogo => ({
  dropiId,
  sku: null,
  nombre: `Producto ${dropiId}`,
  foto: null,
  precio: 100,
  precioSugerido: null,
  stock,
  categoria: null,
  creadoEnDropi: null,
  huella: null,
  estado: "activo",
  primeraVez: "2026-10-31T15:00:00Z",
  ultimaVez: AHORA,
  ...mas,
});
const guardado = (id: string, dropiId: number, stock: number, mas: Partial<GuardadoReferente> = {}): GuardadoReferente => ({
  id,
  dropiId,
  nombre: `Producto ${dropiId}`,
  privado: false,
  precio: 100,
  stock,
  estado: "activo",
  huella: null,
  vinculadoA: null,
  vinculoSeguro: false,
  ...mas,
});
const baja = (dropiId: number, lecturaId: string, dia: string, antes: number, ahora: number): EventoCatalogo => ({ dropiId, lecturaId, fecha: `${dia}T15:02:00Z`, evento: "stock", precio: null, stock: ahora, precioAntes: null, stockAntes: antes });

test("se copian las lecturas de después de la última búsqueda; la primera tras un mes parado, sin su stock", () => {
  const todas = [L("d", "2026-12-29"), L("a", "2026-11-03"), L("c", "2026-12-02"), L("b", "2026-12-01")];
  assert.deepEqual(lecturasPorCopiar(todas, "2026-11-03T18:00:00Z", AHORA).map((l) => [l.id, l.conStock]), [["b", false], ["c", true], ["d", true]]);
  assert.deepEqual(lecturasPorCopiar(todas, null, AHORA).map((l) => l.id), ["b", "c", "d"], "lo de hace más de 30 días no se copia");
  assert.deepEqual(lecturasPorCopiar(todas, "2026-12-29T15:00:00Z", AHORA), [], "ya está al día");
});

test("las ventas estimadas salen del historial, sin la baja del mes parado y sin contar dos veces una lectura repetida", () => {
  // La lectura del 23 se procesó dos veces a la vez (mismo inicio): los mismos cambios quedaron repetidos.
  const lecturas = lecturasPorCopiar([L("a", "2026-11-03"), L("b", "2026-12-01"), L("c", "2026-12-23"), L("c2", "2026-12-23"), L("d", "2026-12-29")], "2026-11-03T18:00:00Z", AHORA);
  const plan = planReferente({
    proveedor: "X",
    guardados: [guardado("p1", 1, 1000)],
    catalogo: [producto(1, 70)],
    eventos: [baja(1, "b", "2026-12-01", 1000, 100), baja(1, "c", "2026-12-23", 100, 80), baja(1, "c2", "2026-12-23", 100, 80), baja(1, "d", "2026-12-29", 80, 70), baja(1, "vieja", "2026-11-03", 5, 1)],
    lecturas,
    ahora: AHORA,
  })!;
  const stock = plan.historial.filter((h) => h.evento === "stock");
  assert.equal(ventasEstimadas(stock.map((h) => ({ fecha: h.fecha, stock: h.stock, stockAntes: h.stock_antes })), "2026-11-29T18:00:00Z"), 30);
  assert.deepEqual(stock.map((h) => h.deLaUltima), [false, true]);
  assert.equal(plan.siguen[0].id, "p1");
  assert.equal(plan.cuentas.cambiosStock, 1);
});

test("lo nuevo conserva cuándo apareció; lo que ya se seguía no vuelve a ser «primera vez»", () => {
  const primera = (dropiId: number): EventoCatalogo => ({ dropiId, lecturaId: "c", fecha: "2026-12-20T15:02:00Z", evento: "primera_vez", precio: 100, stock: 9, precioAntes: null, stockAntes: null });
  const plan = planReferente({
    proveedor: "X",
    guardados: [guardado("p1", 1, 9)],
    catalogo: [producto(1, 9), producto(2, 9, { primeraVez: "2026-12-20T15:02:00Z" })],
    eventos: [primera(1), primera(2)],
    lecturas: [{ ...L("c", "2026-12-20"), conStock: true }],
    ahora: AHORA,
  })!;
  assert.deepEqual(plan.nuevos.map((n) => [n.dropiId, n.primeraVez]), [[2, "2026-12-20T15:02:00Z"]]);
  assert.deepEqual(plan.historial.map((h) => [h.dropiId, h.evento]), [[2, "primera_vez"]]);
});

test("lo que ya no está: agotado si le quedaba poco en el catálogo, y una sola anotación", () => {
  const plan = planReferente({
    proveedor: "X",
    guardados: [guardado("p1", 1, 500), guardado("p2", 2, 500), guardado("p3", 3, 50)],
    catalogo: [producto(1, 4, { estado: "desaparecido" }), producto(2, 300, { estado: "desaparecido" }), producto(9, 1)],
    eventos: [{ ...baja(1, "c", "2026-12-20", 4, 0), evento: "desaparecio", stock: null }],
    lecturas: [{ ...L("c", "2026-12-20"), conStock: true }],
    ahora: AHORA,
  })!;
  assert.deepEqual(plan.desaparecidos, [{ id: "p1", motivo: "agotado" }, { id: "p2", motivo: "desconocido" }, { id: "p3", motivo: "desconocido" }]);
  assert.deepEqual(plan.historial.map((h) => [h.dropiId, h.detalle, h.fecha.slice(0, 10)]), [[1, "Se agotó", "2026-12-20"], [2, "Dejó de aparecer", "2026-12-29"], [3, "Dejó de aparecer", "2026-12-29"]]);
});

test("si el catálogo no trae nada del proveedor no se toca nada", () => {
  assert.equal(planReferente({ proveedor: "X", guardados: [guardado("p1", 1, 5)], catalogo: [producto(1, 5, { estado: "desaparecido" })], eventos: [], lecturas: [], ahora: AHORA }), null);
});

test("los privados se reconocen por el nombre y se vinculan con su producto con foto; solo se devuelve lo que cambia", () => {
  const plan = planReferente({ proveedor: "Hyper Moda", guardados: [], catalogo: [producto(1, 5, { nombre: "Full Privado Masajeador Cervical Eléctrico" }), producto(2, 5, { nombre: "Masajeador Cervical Eléctrico" })], eventos: [], lecturas: [], ahora: AHORA })!;
  assert.deepEqual(plan.nuevos.map((n) => n.privado), [true, false]);
  const filas = plan.nuevos.map((n) => ({ id: `id${n.dropiId}`, nombre: n.nombre, privado: n.privado }));
  assert.deepEqual(vinculosPrivados(filas, new Map(), "Hyper Moda"), [{ id: "id1", vinculadoA: "id2", parecido: 100, seguro: true }]);
  assert.deepEqual(vinculosPrivados(filas, new Map([["id1", { vinculadoA: "id2", vinculoSeguro: true }]]), "Hyper Moda"), []);
});

test("solo hay catálogo de México, Panamá y Costa Rica", () => {
  assert.ok(tieneCatalogo("mx") && tieneCatalogo("pa") && tieneCatalogo("cr"));
  assert.ok(!tieneCatalogo("co") && !tieneCatalogo("ec"));
});
